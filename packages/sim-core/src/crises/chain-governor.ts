import { SIM_CONSTANTS, renderMemorialFallback } from '@emperor-sim/content';
import type { GameState, ProvinceState } from '../state/types.js';
import { addModifier, nextId, pushChronicle } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { spendEmergencySilver } from '../economy/fiscal.js';
import { computeCabinetDraft, computeMinistryBonus } from '../politics/cabinet.js';
import { retireAndReplaceOfficial } from '../politics/memorials.js';
import { syncFactions } from '../politics/factions.js';

function provinceHasThreat(prov: Readonly<ProvinceState>): boolean {
  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_2;
  return (
    prov.garrison >= cfg.minGarrisonThreat ||
    prov.facilities.barracks.level >= cfg.minBarracksThreat ||
    prov.localTreasury >= cfg.minLocalTreasuryThreat
  );
}

/**
 * 督抚是否抗旨（绝不读取任何 ambition 字段，仅由低忠诚 + 兵权/财力推导）。
 */
export function isGovernorDefiant(state: Readonly<GameState>, officialId: string): boolean {
  const off = state.officials[officialId];
  if (!off || off.status !== 'active' || off.post.kind !== 'governor') return false;
  const prov = state.provinces[off.post.provinceId];
  if (!prov) return false;
  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_2;
  return (
    (off.hiddenStats.loyalty < cfg.stage2Loyalty && provinceHasThreat(prov)) ||
    (prov.governorDefianceProgress ?? 0) >= 20
  );
}

/**
 * 抗旨二阶以上督抚截留中央起运比例（如 35%）。
 */
export function getGovernorTaxWithholdingMultiplier(
  state: Readonly<GameState>,
  provinceId: string
): number {
  const prov = state.provinces[provinceId];
  if (!prov || !prov.governorId) return 1;
  if (isGovernorDefiant(state, prov.governorId)) {
    return 1 - SIM_CONSTANTS.CRISIS_CHAIN_2.taxWithholdingRatio;
  }
  return 1;
}

/**
 * 危机链二：督抚低忠拥兵 → 截税 → 抗旨不入京 → 传檄清君侧 / 谋反断代
 */
export function advanceCrisisChainGovernor(state: GameState): void {
  const c2 = state.crises.find((c) => c.id === 'chain_governor_rebellion');
  if (!c2) return;

  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_2;
  let worstStage = 0;
  let worstProv: ProvinceState | null = null;
  let worstProgress = -1;

  for (const prov of Object.values(state.provinces)) {
    const gov = prov.governorId ? state.officials[prov.governorId] : undefined;
    if (!gov || gov.status !== 'active') {
      prov.governorDefianceProgress = Math.max(0, (prov.governorDefianceProgress ?? 0) - 8);
      continue;
    }

    const threat = provinceHasThreat(prov);
    const loy = gov.hiddenStats.loyalty;
    let provStage = 0;
    const prog = prov.governorDefianceProgress ?? 0;

    if (threat && (loy < cfg.stage3Loyalty || prog >= 45)) {
      provStage = 3;
      prov.governorDefianceProgress = clamp(prog + cfg.rebellionEscalationPerXun, 0, 100);
    } else if (threat && loy < cfg.stage2Loyalty) {
      provStage = 2;
      prov.governorDefianceProgress = clamp(prog + 1.5, 0, 100);
      // 截留部分银两归地方与主官私囊
      prov.localTreasury = Math.round((prov.localTreasury + 2.5) * 10) / 10;
      if (gov.wealth) {
        gov.wealth.realBalance = Math.round((gov.wealth.realBalance + 1.2) * 10) / 10;
        gov.wealth.grayIncomeTotal = Math.round((gov.wealth.grayIncomeTotal + 1.2) * 10) / 10;
      }
    } else if (threat && loy < cfg.stage1Loyalty) {
      provStage = 1;
      prov.governorDefianceProgress = Math.max(0, prog - 1.5);
    } else if (loy >= 54 || !threat) {
      prov.governorDefianceProgress = Math.max(0, prog - 8);
    }

    if (
      provStage > worstStage ||
      (provStage === worstStage && (prov.governorDefianceProgress ?? 0) > worstProgress)
    ) {
      worstStage = provStage;
      worstProv = prov;
      worstProgress = prov.governorDefianceProgress ?? 0;
    }

    // 谋反成功断代！
    if ((prov.governorDefianceProgress ?? 0) >= cfg.gameOverProgress) {
      state.gameOver = {
        reason: 'official_rebellion',
        turnIndex: state.calendar.turnIndex,
        year: state.calendar.year,
        templeName: '哀帝',
        summary: `${prov.name}督抚${gov.name}拥兵截税，终传檄“清君侧”攻入京师。${state.dynastyName}${state.eraName}${state.calendar.year}年，社稷易主！`,
      };
      pushChronicle(state, 'crisis', state.gameOver.summary);
      return;
    }
  }

  const prevStage = c2.stage;
  c2.stage = worstStage;
  c2.targetId = worstStage > 0 ? (worstProv?.id ?? null) : null;

  if (worstStage > 0 && worstProv && worstProv.governorId) {
    if (c2.startedTurn === null) c2.startedTurn = state.calendar.turnIndex;
    if (worstStage >= 2 && c2.triggerDecisionIds.length === 0) {
      const triggers = state.decisionLog
        .filter(
          (d) =>
            d.kind === 'secret_police_confiscate' ||
            d.kind.startsWith('court_punish_') ||
            d.kind === 'proposal_propose_adjust_remittance'
        )
        .slice(-3)
        .map((d) => d.id);
      if (triggers.length > 0) {
        c2.triggerDecisionIds.push(...triggers);
      }
    }
    if (
      worstStage > prevStage &&
      (c2.lastEscalatedTurn === null || state.calendar.turnIndex - c2.lastEscalatedTurn >= 5)
    ) {
      c2.lastEscalatedTurn = state.calendar.turnIndex;
      const gov = state.officials[worstProv.governorId];
      const censor = Object.values(state.officials).find(
        (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'censorate'
      );
      const params = {
        provinceId: worstProv.id,
        provinceName: worstProv.name,
        governorName: gov?.name ?? '督抚',
        garrison: worstProv.garrison,
      };

      if (worstStage === 1) {
        state.memorials.push({
          id: nextId(state, 'mem'),
          templateId: 'governor_expansion_warning',
          category: 'info',
          senderId: censor?.id ?? 'off_censor_1',
          createdTurn: state.calendar.turnIndex,
          params,
          status: 'unread',
          renderedText: renderMemorialFallback({
            templateId: 'governor_expansion_warning',
            senderName: censor?.name ?? '御史',
            senderTitle: '都察院',
            params,
          }),
        });
        pushChronicle(
          state,
          'crisis',
          `【藩镇预警】${worstProv.name}督抚${gov?.name ?? ''}怨望渐生且手握重兵（${worstProv.garrison}千），须早加防备。`
        );
      } else if (worstStage === 3) {
        state.memorials.push({
          id: nextId(state, 'mem'),
          templateId: 'governor_rebellion_alert',
          category: 'info',
          senderId: censor?.id ?? 'off_war_1',
          createdTurn: state.calendar.turnIndex,
          params,
          status: 'unread',
          renderedText: renderMemorialFallback({
            templateId: 'governor_rebellion_alert',
            senderName: censor?.name ?? '兵部',
            senderTitle: '急递塘报',
            params,
          }),
        });
        if (
          !state.agendaQueue.some(
            (a) =>
              a.templateId === 'suppress_governor_rebellion' &&
              a.params.provinceId === worstProv!.id
          )
        ) {
          state.agendaQueue.push({
            id: nextId(state, 'agd'),
            templateId: 'suppress_governor_rebellion',
            scope: 'major_state',
            origin: 'crisis',
            proposerId: null,
            params,
            cabinetDraft: computeCabinetDraft(state, {
              templateId: 'suppress_governor_rebellion',
              params,
            }),
            createdTurn: state.calendar.turnIndex,
          });
        }
        pushChronicle(
          state,
          'crisis',
          `【藩镇作乱】${worstProv.name}督抚${gov?.name ?? ''}截税传檄“清君侧”，急待招抚或发兵征讨！`
        );
      }
    }
  }
}

export function executeSuppressGovernorRebellion(
  state: GameState,
  provinceId: string,
  level: number,
  sourceDecisionId: string
): string {
  const prov = state.provinces[provinceId];
  if (!prov) return '目标行省不存在。';
  const gov = prov.governorId ? state.officials[prov.governorId] : undefined;
  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_2;

  if (level < 2) {
    spendEmergencySilver(state, 50, false);
    prov.remittanceRate = Math.max(SIM_CONSTANTS.REMITTANCE_RATE.min, Math.round((prov.remittanceRate - 0.08) * 100) / 100);
    prov.governorDefianceProgress = Math.max(0, (prov.governorDefianceProgress ?? 0) - 35);
    if (gov && gov.status === 'active') {
      gov.hiddenStats.loyalty = clamp(gov.hiddenStats.loyalty + 14, 5, 100);
    }
    return `遣使招抚${prov.name}（赏银 50 万、让渡 8% 起运分成），督抚暂息异心。`;
  }

  // 发兵征讨
  spendEmergencySilver(state, cfg.suppressSilverCost, false);
  const milUsed = Math.min(state.strategicReserves.military, cfg.suppressMilitaryCost);
  state.strategicReserves.military = Math.max(0, state.strategicReserves.military - milUsed);

  const warOfficials = Object.values(state.officials).filter(
    (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'war'
  );
  const warIntegrity =
    warOfficials.length > 0
      ? warOfficials.reduce((a, o) => a + o.hiddenStats.integrity, 0) / warOfficials.length
      : 60;
  const loyaltyPower =
    (0.6 + (warIntegrity / 100) * 0.45) *
    (0.5 + 0.5 * (milUsed / cfg.suppressMilitaryCost)) *
    (1 + computeMinistryBonus(state, 'war'));
  const reduction = Math.round(65 * loyaltyPower);
  prov.governorDefianceProgress = Math.max(0, (prov.governorDefianceProgress ?? 0) - reduction);

  addModifier(state, {
    target: { kind: 'province_morale', provinceId: prov.id },
    delta: -3,
    sourceType: 'decision',
    sourceId: sourceDecisionId,
    label: '平叛兵锋',
    expiresTurn: state.calendar.turnIndex + 12,
  });

  if ((prov.governorDefianceProgress ?? 0) <= 0 && gov && gov.status === 'active') {
    const oldName = gov.name;
    retireAndReplaceOfficial(state, gov);
    gov.status = 'dead';
    syncFactions(state);
    state.stats.governorRebellionsTotal += 1;
    const c2 = state.crises.find((c) => c.id === 'chain_governor_rebellion');
    if (c2 && c2.targetId === prov.id) {
      c2.stage = 0;
      c2.targetId = null;
    }
    return `王师平定${prov.name}叛镇，诛除逆臣${oldName}并委派新官赴任！`;
  }

  return `大军征讨${prov.name}叛镇，敌势重挫（剩余抗旨度 ${(prov.governorDefianceProgress ?? 0).toFixed(0)}）。`;
}
