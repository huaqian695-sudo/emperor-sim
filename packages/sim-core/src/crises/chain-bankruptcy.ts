import { SIM_CONSTANTS } from '@emperor-sim/content';
import { ERROR_CODES } from '@emperor-sim/shared';
import type { BankruptcyPoisonId, GameState, Official } from '../state/types.js';
import { addModifier, nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { recalculateLivingStandardsAndMorale } from '../economy/living-standard.js';

function applyFundsToGap(state: GameState, amount: number, allowOverflowToTreasury = true): number {
  const paid = Math.min(state.fiscal.pendingBankruptcyGap, amount);
  state.fiscal.pendingBankruptcyGap = Math.max(
    0,
    Math.round((state.fiscal.pendingBankruptcyGap - paid) * 10) / 10
  );
  if (allowOverflowToTreasury && amount > paid) {
    state.treasury = Math.round((state.treasury + (amount - paid)) * 10) / 10;
  }
  return paid;
}

function spawnCorruptReserveOfficial(state: GameState, seq: number): Official {
  const id = nextId(state, 'donated');
  const surnames = ['钱', '赵', '孙', '吴', '冯', '陈', '褚', '卫'];
  const given = ['万贯', '金宝', '文通', '禄寿', '得福', '承恩'];
  const name = `${surnames[(state.stats.bankruptcyResolutionsTotal + seq) % surnames.length]}${given[(state.calendar.turnIndex + seq) % given.length]}`;
  return {
    id,
    name,
    originProvinceId: 'jiangnan',
    ageYears: 38 + (seq % 10),
    socialClass: 'landlord',
    status: 'reserve',
    post: { kind: 'none' },
    transit: null,
    factionId: null,
    tier: 'cold',
    publicStats: { admin: 42, military: 24, intrigue: 48, prestige: 32 },
    hiddenStats: { loyalty: 55, integrity: 28 },
    traitTags: ['捐纳', '贪墨'],
    wealth: null,
  };
}

/**
 * 危机链三：国库告罄 · 强制平账五毒药
 */
export function resolveBankruptcyPoison(
  state: GameState,
  poison: BankruptcyPoisonId
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  if (state.fiscal.pendingBankruptcyGap <= 0) {
    return {
      ok: false,
      code: ERROR_CODES.INVALID_COMMAND,
      reason: '当前并无待平账的破产亏空。',
    };
  }

  const cfg = SIM_CONSTANTS.BANKRUPTCY_POISONS;
  let summary = '';
  const affectedIds: string[] = [];

  switch (poison) {
    case 'merchant_loan': {
      applyFundsToGap(state, cfg.merchantLoanSilver, true);
      state.fiscal.debtAnnualService = Math.round(
        (state.fiscal.debtAnnualService + cfg.merchantLoanAnnualService) * 10
      ) / 10;
      state.fiscal.debtYearsRemaining = Math.max(
        state.fiscal.debtYearsRemaining,
        cfg.merchantLoanYears
      );
      state.fiscal.merchantLoansCount += 1;

      const decId = recordDecision(state, {
        kind: 'bankruptcy_poison_merchant_loan',
        summary: `国库告罄，向大商帮举债 ${cfg.merchantLoanSilver} 万两（年还本息 ${cfg.merchantLoanAnnualService} 万）`,
        affectedIds: Object.keys(state.provinces),
        causeDecisionIds: [],
        impactScore: 15,
      });

      for (const prov of Object.values(state.provinces)) {
        addModifier(state, {
          target: { kind: 'living_standard', provinceId: prov.id, socialClass: 'capitalist' },
          delta: 6,
          sourceType: 'decision',
          sourceId: decId,
          label: '商帮举债放权',
          expiresTurn: state.calendar.turnIndex + 36,
        });
      }

      if (
        state.fiscal.merchantLoansCount >= 2 &&
        !state.unlockedReformIds.includes('open_merchant_exam')
      ) {
        state.unlockedReformIds.push('open_merchant_exam');
        pushChronicle(state, 'fiscal', '商帮屡次救驾举债，趁势逼请「开放商籍科考」已解锁！');
      }

      summary = `向商帮举债 ${cfg.merchantLoanSilver} 万两平账；今后 ${cfg.merchantLoanYears} 年须年付本息 ${cfg.merchantLoanAnnualService} 万两，资本家话语权上升。`;
      linkCrisisDecision(state, decId);
      break;
    }

    case 'sell_offices': {
      applyFundsToGap(state, cfg.sellOfficesSilver, true);
      const off1 = spawnCorruptReserveOfficial(state, 1);
      const off2 = spawnCorruptReserveOfficial(state, 2);
      state.officials[off1.id] = off1;
      state.officials[off2.id] = off2;

      for (const off of Object.values(state.officials)) {
        if (off.status === 'active') {
          off.hiddenStats.integrity = clamp(
            off.hiddenStats.integrity - cfg.sellOfficesIntegrityPenalty,
            5,
            100
          );
          off.publicStats.prestige = clamp(
            off.publicStats.prestige - cfg.sellOfficesPrestigePenalty,
            5,
            100
          );
        }
      }

      const decId = recordDecision(state, {
        kind: 'bankruptcy_poison_sell_offices',
        summary: `国库告罄，开例捐纳筹银 ${cfg.sellOfficesSilver} 万两（吏治大坏）`,
        affectedIds: [off1.id, off2.id],
        causeDecisionIds: [],
        impactScore: 15,
      });
      summary = `开例捐纳筹银 ${cfg.sellOfficesSilver} 万两；储备库混入 2 名低能贪墨捐纳官，全朝清廉与声望下滑。`;
      linkCrisisDecision(state, decId);
      break;
    }

    case 'extra_levy': {
      applyFundsToGap(state, cfg.extraLevySilver, true);
      const decId = recordDecision(state, {
        kind: 'bankruptcy_poison_extra_levy',
        summary: `国库告罄，强加「三饷」刮银 ${cfg.extraLevySilver} 万两（民怨沸腾）`,
        affectedIds: Object.keys(state.provinces),
        causeDecisionIds: [],
        impactScore: 18,
      });
      for (const prov of Object.values(state.provinces)) {
        addModifier(state, {
          target: { kind: 'living_standard', provinceId: prov.id, socialClass: 'tenant' },
          delta: cfg.extraLevyTenantPenalty,
          sourceType: 'decision',
          sourceId: decId,
          label: '临时加派三饷',
          expiresTurn: state.calendar.turnIndex + cfg.extraLevyDurationXuns,
        });
        addModifier(state, {
          target: { kind: 'living_standard', provinceId: prov.id, socialClass: 'townsman' },
          delta: cfg.extraLevyTownsmanPenalty,
          sourceType: 'decision',
          sourceId: decId,
          label: '临时加派三饷',
          expiresTurn: state.calendar.turnIndex + cfg.extraLevyDurationXuns,
        });
        prov.priceShockMultiplier.grain = clamp(
          prov.priceShockMultiplier.grain + cfg.extraLevyGrainShock,
          0.5,
          2.2
        );
      }
      summary = `临时加派「三饷」强刮 ${cfg.extraLevySilver} 万两；佃农小市民生计暴跌、各省粮价上涨。`;
      linkCrisisDecision(state, decId);
      break;
    }

    case 'arrears_pay': {
      const paid = applyFundsToGap(state, cfg.arrearsPaySilver, false);
      for (const off of Object.values(state.officials)) {
        if (off.status === 'active') {
          off.hiddenStats.loyalty = clamp(
            off.hiddenStats.loyalty - cfg.arrearsLoyaltyPenalty,
            5,
            100
          );
          off.hiddenStats.integrity = clamp(
            off.hiddenStats.integrity - cfg.arrearsIntegrityPenalty,
            5,
            100
          );
          affectedIds.push(off.id);
        }
      }
      for (const prov of Object.values(state.provinces)) {
        prov.garrison = Math.max(
          5,
          Math.round(prov.garrison * (1 - cfg.arrearsGarrisonLossRatio))
        );
        if (prov.morale < 48) {
          prov.rebellionLevel = clamp(prov.rebellionLevel + 6, 0, 100);
        }
      }
      const decId = recordDecision(state, {
        kind: 'bankruptcy_poison_arrears_pay',
        summary: `国库告罄，欠发官俸军饷抵账 ${paid.toFixed(0)} 万两（军心官心俱丧）`,
        affectedIds: affectedIds.slice(0, 6),
        causeDecisionIds: [],
        impactScore: 16,
      });
      summary = `欠发官俸军饷抵账 ${paid.toFixed(0)} 万两；全朝忠诚与清廉暴跌，各地兵员逃散。`;
      linkCrisisDecision(state, decId);
      break;
    }

    case 'sell_palace_assets': {
      if (state.fiscal.palaceAssetsSoldThisYear >= cfg.palaceAssetsMaxPerYear) {
        return {
          ok: false,
          code: ERROR_CODES.POISON_LIMIT_REACHED,
          reason: `本年内帑已变卖 ${cfg.palaceAssetsMaxPerYear} 次，无可再裁`,
        };
      }
      state.fiscal.palaceAssetsSoldThisYear += 1;
      applyFundsToGap(state, cfg.palaceAssetsSilver, true);
      state.imperialPower.current = Math.max(
        0,
        Math.round((state.imperialPower.current - cfg.palaceAssetsIpCost) * 10) / 10
      );
      state.emperor.health = Math.max(
        1,
        Math.round((state.emperor.health - cfg.palaceAssetsHealthCost) * 10) / 10
      );
      const decId = recordDecision(state, {
        kind: 'bankruptcy_poison_sell_palace_assets',
        summary: `国库告罄，变卖内帑裁减宫用筹银 ${cfg.palaceAssetsSilver} 万两`,
        affectedIds: [],
        causeDecisionIds: [],
        impactScore: 12,
      });
      summary = `变卖内帑筹银 ${cfg.palaceAssetsSilver} 万两（耗皇权 ${cfg.palaceAssetsIpCost}、损龙体 ${cfg.palaceAssetsHealthCost}），不激怒外朝与民间。`;
      linkCrisisDecision(state, decId);
      break;
    }
  }

  state.stats.bankruptcyResolutionsTotal += 1;
  recalculateLivingStandardsAndMorale(state, false);
  pushChronicle(state, 'fiscal', `【强制平账】${summary}`);
  return { ok: true, summary };
}

function linkCrisisDecision(state: GameState, decId: string): void {
  const c3 = state.crises.find((c) => c.id === 'chain_bankruptcy');
  if (c3) {
    c3.stage = Math.min(3, Math.max(1, c3.stage));
    if (!c3.triggerDecisionIds.includes(decId)) {
      c3.triggerDecisionIds.push(decId);
    }
    if (c3.startedTurn === null) c3.startedTurn = state.calendar.turnIndex;
    c3.lastEscalatedTurn = state.calendar.turnIndex;
  }
}
