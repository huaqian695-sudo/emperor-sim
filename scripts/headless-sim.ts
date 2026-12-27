import fs from 'node:fs';
import {
  bucketToMidpoint,
  computeCabinetApproval,
  computeNationalMorale,
  computeProjectedFiscal,
  createInitialState,
  getLocalPrice,
  getNationalAverageGrainPrice,
  getSecretPoliceMaxSlots,
  step,
  validateAnnualBudget,
  validateCabinetSelection,
  type BankruptcyPoisonId,
  type BudgetLineKey,
  type BudgetTier,
  type GameCommand,
  type GameState,
  type MinistryId,
  type Official,
} from '../packages/sim-core/src/index.js';
import { SIM_CONSTANTS } from '../packages/content/src/index.js';

export type StrategyName =
  | 'AlwaysAcceptCabinet'
  | 'HeavyTaxer'
  | 'WuWeiPassive'
  | 'AggressiveReformer'
  | 'PrudentEmperor'
  | 'CentralizerSpymaster'
  | 'OpportunistTaxSqueezer'
  | 'TyrantConfiscator';

export interface YearlySample {
  strategy: StrategyName;
  seed: number;
  year: number;
  treasury: number;
  nationalMorale: number;
  grainPrice: number;
  cabinetApproval: number;
  ipCurrent: number;
  ipCap: number;
  wuweiScore: number;
  maxRebellion: number;
  absentAutoResolutions: number;
  emperorHealth: number;
  emperorHealthCap: number;
  emperorAge: number;
  facilityUpgrades: number;
  unexplainedShortfall: number;
  gameOver: string | null;
}

export interface RunSummary {
  strategy: StrategyName;
  seed: number;
  yearsSurvived: number;
  gameOverReason: string | null;
  finalTreasury: number;
  peakTreasury: number;
  minMorale: number;
  finalMorale: number;
  peakGrainPrice: number;
  maxRebellion: number;
  avgIpCap: number;
  maxWuwei: number;
  absentAutoResolutions: number;
  finalHealth: number;
  finalHealthCap: number;
  facilityUpgrades: number;
  forcedDecrees: number;
  overdraftAp: number;
  goalsCompleted: number;
  goalsTotal: number;
  totalUnexplainedShortfall: number;
  intelDiscovered: number;
  avgIntegrityEnd: number;
  avgGovernorLoyaltyEnd: number;
  emperorWisdomEnd: number;
  generationEnd: number;
  reformsUnlocked: number;
  maxUsurpationStage: number;
  bankruptcyResolutions: number;
  yearlySamples: YearlySample[];
  finalState: GameState;
}

function dispatch(state: GameState, cmd: GameCommand): GameState {
  const res = step(state, cmd);
  return res.nextState;
}

function handlePendingBankruptcy(state: GameState, strategy: StrategyName): GameState {
  let cur = state;
  let guard = 0;
  while (cur.fiscal.pendingBankruptcyGap > 0 && cur.gameOver === null && guard < 10) {
    guard += 1;
    const canSellPalace =
      cur.fiscal.palaceAssetsSoldThisYear < SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsMaxPerYear;
    let poison: BankruptcyPoisonId;
    if (strategy === 'PrudentEmperor') {
      poison = canSellPalace ? 'sell_palace_assets' : cur.fiscal.merchantLoansCount < 2 ? 'merchant_loan' : 'arrears_pay';
    } else if (strategy === 'CentralizerSpymaster') {
      poison = canSellPalace ? 'sell_palace_assets' : 'arrears_pay';
    } else if (strategy === 'OpportunistTaxSqueezer') {
      poison = cur.fiscal.merchantLoansCount < 2 ? 'merchant_loan' : guard % 2 === 0 ? 'extra_levy' : 'sell_offices';
    } else if (strategy === 'HeavyTaxer') {
      poison = guard % 2 === 1 ? 'extra_levy' : 'arrears_pay';
    } else {
      poison = canSellPalace ? 'sell_palace_assets' : cur.fiscal.merchantLoansCount < 2 ? 'merchant_loan' : 'sell_offices';
    }
    const res = step(cur, { type: 'RESOLVE_BANKRUPTCY', poison });
    if (!res.ok) {
      // Fallback safely to merchant_loan if capped
      cur = dispatch(cur, { type: 'RESOLVE_BANKRUPTCY', poison: 'merchant_loan' });
    } else {
      cur = res.nextState;
    }
  }
  return cur;
}

function getBucketCountForTier(tier: 'low' | 'mid' | 'high'): number {
  return SIM_CONSTANTS.WISDOM_TIERS[tier].buckets;
}

/** 仅从玩家已知信息层（东厂情报 → 观感档中值 → 中性先验）获取清廉度估计 */
function getKnownIntegrity(state: Readonly<GameState>, offId: string): number {
  const intel = state.knowledge.intelByOfficialId[offId];
  if (intel) return intel.integrity;
  const imp = state.knowledge.impressionByOfficialId[offId];
  if (imp && imp.integrityBucket !== undefined) {
    return bucketToMidpoint(imp.integrityBucket, getBucketCountForTier(imp.wisdomTierAtObservation));
  }
  return 60;
}

/** 仅从玩家已知信息层（东厂情报 → 观感档中值 → 中性先验）获取忠诚度估计 */
function getKnownLoyalty(state: Readonly<GameState>, offId: string): number {
  const intel = state.knowledge.intelByOfficialId[offId];
  if (intel) return intel.loyalty;
  const imp = state.knowledge.impressionByOfficialId[offId];
  if (imp) {
    return bucketToMidpoint(imp.loyaltyBucket, getBucketCountForTier(imp.wisdomTierAtObservation));
  }
  return 65;
}

function getMinProvinceMorale(state: Readonly<GameState>): number {
  const provs = Object.values(state.provinces);
  if (provs.length === 0) return 50;
  return Math.min(...provs.map((p) => p.morale));
}

function getMaxProvinceRebellion(state: Readonly<GameState>): number {
  const provs = Object.values(state.provinces);
  if (provs.length === 0) return 0;
  return Math.max(...provs.map((p) => p.rebellionLevel));
}

function curTreasuryLow(state: Readonly<GameState>): boolean {
  return state.treasury < 85;
}

function buildValidDefaultCabinet(
  state: Readonly<GameState>
): { chiefId: string; secretaryIds: [string, string, string] } {
  const activeMinisters = Object.values(state.officials).filter(
    (o) => o.status === 'active' && o.post.kind === 'ministry'
  );
  const picked: Official[] = [];
  const usedMinistries = new Set<MinistryId>();

  const tryAdd = (id: string | null | undefined): void => {
    if (!id || picked.length >= 4) return;
    const off = state.officials[id];
    if (!off || off.status !== 'active' || off.post.kind !== 'ministry') return;
    if (usedMinistries.has(off.post.ministry)) return;
    if (picked.some((p) => p.id === off.id)) return;
    picked.push(off);
    usedMinistries.add(off.post.ministry);
  };

  tryAdd(state.cabinet.chiefGrandSecretaryId);
  for (const sId of state.cabinet.grandSecretaryIds) {
    tryAdd(sId);
  }
  for (const off of activeMinisters) {
    if (picked.length >= 4) break;
    tryAdd(off.id);
  }

  return {
    chiefId: picked[0]?.id ?? 'off_personnel_1',
    secretaryIds: [
      picked[1]?.id ?? 'off_revenue_1',
      picked[2]?.id ?? 'off_rites_1',
      picked[3]?.id ?? 'off_war_1',
    ],
  };
}

function pickSmartCabinet(
  state: Readonly<GameState>,
  mode: 'prudent' | 'centralizer' | 'opportunist'
): { chiefId: string; secretaryIds: [string, string, string] } {
  const fallback = buildValidDefaultCabinet(state);

  // Pick the best candidate per ministry (up to 7 ministries -> tiny C(7,4)*4 = 140 search space)
  const byMinistry = new Map<MinistryId, Official[]>();
  for (const off of Object.values(state.officials)) {
    if (off.status !== 'active' || off.post.kind !== 'ministry') continue;
    const list = byMinistry.get(off.post.ministry) ?? [];
    list.push(off);
    byMinistry.set(off.post.ministry, list);
  }

  const scoreSingle = (off: Official): number => {
    const knownInt = getKnownIntegrity(state, off.id);
    const knownLoy = getKnownLoyalty(state, off.id);
    if (mode === 'centralizer') {
      return knownInt * 1.4 + off.publicStats.admin * 0.7 + knownLoy * 0.4;
    }
    if (mode === 'opportunist') {
      return off.publicStats.prestige * 1.2 + off.publicStats.admin * 0.8 + knownLoy * 0.3;
    }
    return off.publicStats.admin * 1.1 + knownInt * 1.0 + off.publicStats.prestige * 0.3;
  };

  const candidates: Official[] = [];
  for (const list of byMinistry.values()) {
    list.sort((a, b) => scoreSingle(b) - scoreSingle(a));
    if (list[0]) candidates.push(list[0]);
  }
  if (candidates.length < 4) return fallback;

  let bestScore = -Infinity;
  let best: { chiefId: string; secretaryIds: [string, string, string] } = fallback;

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      for (let k = j + 1; k < candidates.length; k += 1) {
        for (let l = k + 1; l < candidates.length; l += 1) {
          const group = [candidates[i]!, candidates[j]!, candidates[k]!, candidates[l]!];
          const ministries = new Set(
            group.map((o) => (o.post.kind === 'ministry' ? o.post.ministry : ''))
          );
          for (let ci = 0; ci < 4; ci += 1) {
            const chief = group[ci]!;
            const secs = group.filter((_, idx) => idx !== ci);
            const secIds: [string, string, string] = [secs[0]!.id, secs[1]!.id, secs[2]!.id];
            if (!validateCabinetSelection(state, chief.id, secIds).ok) continue;

            const approval = computeCabinetApproval(state, chief.id, secIds);
            const avgAdmin = group.reduce((a, o) => a + o.publicStats.admin, 0) / 4;
            const avgInt = group.reduce((a, o) => a + getKnownIntegrity(state, o.id), 0) / 4;
            const chiefInt = getKnownIntegrity(state, chief.id);
            const chiefAdmin = chief.publicStats.admin;

            let score = 0;
            if (mode === 'prudent') {
              const ministryBonus =
                (ministries.has('revenue') ? 6 : 0) +
                (ministries.has('works') ? 4 : 0) +
                (ministries.has('personnel') ? 4 : 0) +
                (ministries.has('rites') ? 2 : 0);
              const approvalPenalty = approval < 74 ? (74 - approval) * 5 : 0;
              score =
                approval * 0.65 +
                avgAdmin * 0.9 +
                avgInt * 0.85 +
                chiefAdmin * 0.25 +
                chiefInt * 0.2 +
                ministryBonus -
                approvalPenalty;
            } else if (mode === 'centralizer') {
              const ministryBonus =
                (ministries.has('censorate') ? 7 : 0) +
                (ministries.has('war') ? 6 : 0) +
                (ministries.has('revenue') ? 5 : 0);
              const approvalPenalty = approval < 68 ? (68 - approval) * 2.2 : 0;
              score =
                approval * 0.5 +
                avgInt * 1.25 +
                chiefInt * 0.35 +
                avgAdmin * 0.7 +
                ministryBonus -
                approvalPenalty;
            } else {
              const ministryBonus =
                (ministries.has('revenue') ? 6 : 0) + (ministries.has('personnel') ? 4 : 0);
              score = approval * 1.6 + avgAdmin * 0.55 + chiefAdmin * 0.2 + ministryBonus;
            }

            if (score > bestScore) {
              bestScore = score;
              best = { chiefId: chief.id, secretaryIds: secIds };
            }
          }
        }
      }
    }
  }

  return best;
}

function fitBudgetToIncome(
  state: Readonly<GameState>,
  taxRate: number,
  targetTiers: Record<BudgetLineKey, BudgetTier>,
  trimOrder: readonly BudgetLineKey[],
  remittanceOverrides?: Record<string, number>,
  minBuffer = 0
): Record<BudgetLineKey, BudgetTier> {
  const tiers: Record<BudgetLineKey, BudgetTier> = { ...targetTiers };
  for (let guard = 0; guard < 25; guard += 1) {
    const proj = computeProjectedFiscal(state, taxRate, tiers, remittanceOverrides);
    if (
      validateAnnualBudget(proj.projectedIncome, proj.projectedExpense) &&
      proj.projectedIncome - proj.projectedExpense >= minBuffer
    ) {
      break;
    }
    let trimmed = false;
    for (const key of trimOrder) {
      if (tiers[key] > 0) {
        tiers[key] = (tiers[key] - 1) as BudgetTier;
        trimmed = true;
        break;
      }
    }
    if (!trimmed) break;
  }
  return tiers;
}

function manageSpies(state: GameState, priority: 'ministry_first' | 'governor_first'): GameState {
  let cur = state;
  const maxSlots = getSecretPoliceMaxSlots(cur);
  const targets = Object.values(cur.officials).filter(
    (o) =>
      (o.status === 'active' || o.status === 'in_transit') &&
      (o.post.kind === 'ministry' || o.post.kind === 'governor')
  );

  // Unassign targets with fresh intel when uninvestigated candidates remain
  const uninvestigated = targets.filter((o) => !cur.knowledge.intelByOfficialId[o.id]);
  if (uninvestigated.length > 0) {
    for (const activeId of [...cur.secretPolice.activeTargetIds]) {
      const intel = cur.knowledge.intelByOfficialId[activeId];
      if (intel && cur.calendar.turnIndex - intel.updatedAtTurn < 18) {
        cur = dispatch(cur, { type: 'UNASSIGN_SPY', officialId: activeId });
      }
    }
  }

  const available = maxSlots - cur.secretPolice.activeTargetIds.length;
  if (available <= 0) return cur;

  const pool = [...(uninvestigated.length > 0 ? uninvestigated : targets)]
    .filter((o) => !cur.secretPolice.activeTargetIds.includes(o.id))
    .sort((a, b) => {
      const aPri =
        priority === 'governor_first'
          ? a.post.kind === 'governor'
            ? 0
            : 1
          : a.post.kind === 'ministry'
            ? 0
            : 1;
      const bPri =
        priority === 'governor_first'
          ? b.post.kind === 'governor'
            ? 0
            : 1
          : b.post.kind === 'ministry'
            ? 0
            : 1;
      if (aPri !== bPri) return aPri - bPri;
      const aUpdated = cur.knowledge.intelByOfficialId[a.id]?.updatedAtTurn ?? -1;
      const bUpdated = cur.knowledge.intelByOfficialId[b.id]?.updatedAtTurn ?? -1;
      return aUpdated - bUpdated;
    });

  for (const target of pool.slice(0, available)) {
    cur = dispatch(cur, { type: 'ASSIGN_SPY', officialId: target.id });
  }
  return cur;
}

function handleNewYearCourt(state: GameState, strategy: StrategyName): GameState {
  let cur = state;

  if (cur.newYearCourt.pendingStep === 'fiscal_settlement') {
    cur = dispatch(cur, { type: 'NEW_YEAR_ACK_SETTLEMENT' });
  }

  if (cur.newYearCourt.pendingStep === 'cabinet_formation') {
    const safeDefault = buildValidDefaultCabinet(cur);
    if (strategy === 'AggressiveReformer') {
      // Push non-landlord reformers into cabinet to test approval/IP tension
      const res = step(cur, {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: 'off_censor_2', // townsman
        secretaryIds: ['off_revenue_2', 'off_works_2', 'off_rites_1'], // capitalist, worker, landlord
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_FORM_CABINET',
            chiefId: safeDefault.chiefId,
            secretaryIds: safeDefault.secretaryIds,
          });
    } else if (
      strategy === 'PrudentEmperor' ||
      strategy === 'CentralizerSpymaster' ||
      strategy === 'OpportunistTaxSqueezer'
    ) {
      const mode =
        strategy === 'PrudentEmperor'
          ? 'prudent'
          : strategy === 'CentralizerSpymaster'
            ? 'centralizer'
            : 'opportunist';
      const pick = pickSmartCabinet(cur, mode);
      const res = step(cur, {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: pick.chiefId,
        secretaryIds: pick.secretaryIds,
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_FORM_CABINET',
            chiefId: safeDefault.chiefId,
            secretaryIds: safeDefault.secretaryIds,
          });
    } else {
      cur = dispatch(cur, {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: safeDefault.chiefId,
        secretaryIds: safeDefault.secretaryIds,
      });
    }
  }

  if (cur.newYearCourt.pendingStep === 'budget_and_tax') {
    const draft = cur.newYearCourt.cabinetBudgetDraft ?? {
      budgetTiers: { ...SIM_CONSTANTS.DEFAULT_BUDGET_TIERS },
      taxRate: SIM_CONSTANTS.TAX_RATE.default,
      qualityTag: 'optimal' as const,
    };

    if (strategy === 'HeavyTaxer') {
      const nextTax = Math.min(
        SIM_CONSTANTS.TAX_RATE.max,
        Math.round((cur.fiscal.taxRate + 0.02) * 100) / 100
      );
      const tiers: Record<BudgetLineKey, BudgetTier> = {
        militaryPay: 3,
        publicWorks: 2,
        reliefReserve: 0,
        secretPolice: 1,
        palaceUpkeep: 2,
      };
      // Trim only if exceeding income (hard budget constraint)
      while (true) {
        const proj = computeProjectedFiscal(cur, nextTax, tiers);
        if (validateAnnualBudget(proj.projectedIncome, proj.projectedExpense)) break;
        if (tiers.publicWorks > 0) tiers.publicWorks = (tiers.publicWorks - 1) as BudgetTier;
        else if (tiers.militaryPay > 0) tiers.militaryPay = (tiers.militaryPay - 1) as BudgetTier;
        else break;
      }
      const res = step(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'modify',
        budgetTiers: tiers,
        taxRate: nextTax,
      });
      if (res.ok) {
        cur = res.nextState;
      } else {
        // Fallback adopt if IP insufficient
        cur = dispatch(cur, {
          type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
          decision: 'adopt',
          budgetTiers: draft.budgetTiers,
          taxRate: draft.taxRate,
        });
      }
    } else if (strategy === 'WuWeiPassive') {
      const tiers: Record<BudgetLineKey, BudgetTier> = {
        ...draft.budgetTiers,
        publicWorks: Math.min(draft.budgetTiers.publicWorks, 1) as BudgetTier,
      };
      cur = dispatch(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'adopt',
        budgetTiers: tiers,
        taxRate: draft.taxRate,
      });
    } else if (strategy === 'AggressiveReformer') {
      const tiers: Record<BudgetLineKey, BudgetTier> = {
        militaryPay: 2,
        publicWorks: 2,
        reliefReserve: 2,
        secretPolice: 2,
        palaceUpkeep: 1,
      };
      while (true) {
        const proj = computeProjectedFiscal(cur, draft.taxRate, tiers);
        if (validateAnnualBudget(proj.projectedIncome, proj.projectedExpense)) break;
        if (tiers.publicWorks > 0) tiers.publicWorks = (tiers.publicWorks - 1) as BudgetTier;
        else break;
      }
      const res = step(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'veto',
        budgetTiers: tiers,
        taxRate: draft.taxRate,
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
            decision: 'adopt',
            budgetTiers: draft.budgetTiers,
            taxRate: draft.taxRate,
          });
    } else if (strategy === 'PrudentEmperor') {
      const grainPrice = getNationalAverageGrainPrice(cur);
      const minMorale = getMinProvinceMorale(cur);
      let nextTax = cur.fiscal.taxRate;
      if (cur.treasury > 260 && grainPrice > 1.15) {
        nextTax = Math.max(0.08, Math.round((nextTax - 0.02) * 100) / 100);
      } else if (cur.treasury < 75 && minMorale >= 50 && nextTax < 0.12) {
        nextTax = Math.min(0.12, Math.round((nextTax + 0.02) * 100) / 100);
      }
      const tiers = fitBudgetToIncome(
        cur,
        nextTax,
        {
          militaryPay: 2,
          publicWorks: 2,
          reliefReserve: 3,
          secretPolice: 2,
          palaceUpkeep: 1,
        },
        ['palaceUpkeep', 'publicWorks', 'militaryPay', 'secretPolice', 'reliefReserve'],
        undefined,
        110
      );
      const isSameAsDraft =
        Math.abs(nextTax - draft.taxRate) < 0.005 &&
        (Object.keys(tiers) as BudgetLineKey[]).every((k) => tiers[k] === draft.budgetTiers[k]);
      const res = step(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: isSameAsDraft ? 'adopt' : 'modify',
        budgetTiers: tiers,
        taxRate: nextTax,
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
            decision: 'adopt',
            budgetTiers: draft.budgetTiers,
            taxRate: draft.taxRate,
          });
    } else if (strategy === 'CentralizerSpymaster') {
      const nextTax = Math.min(0.14, Math.max(0.12, cur.fiscal.taxRate));
      const remittanceOverrides: Record<string, number> = {};
      for (const prov of Object.values(cur.provinces)) {
        if (prov.localTreasury >= 40 && prov.morale >= 55 && prov.remittanceRate < 0.78) {
          remittanceOverrides[prov.id] = Math.min(
            0.78,
            Math.round((prov.remittanceRate + 0.05) * 100) / 100
          );
        }
      }
      const tiers = fitBudgetToIncome(
        cur,
        nextTax,
        {
          militaryPay: 3,
          publicWorks: 1,
          reliefReserve: 2,
          secretPolice: 3,
          palaceUpkeep: 1,
        },
        ['palaceUpkeep', 'publicWorks', 'reliefReserve', 'militaryPay', 'secretPolice'],
        remittanceOverrides
      );
      const res = step(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'modify',
        budgetTiers: tiers,
        taxRate: nextTax,
        remittanceOverrides,
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
            decision: 'adopt',
            budgetTiers: draft.budgetTiers,
            taxRate: draft.taxRate,
          });
    } else if (strategy === 'OpportunistTaxSqueezer') {
      const minMorale = getMinProvinceMorale(cur);
      const maxReb = getMaxProvinceRebellion(cur);
      let nextTax = cur.fiscal.taxRate;
      if (minMorale >= 44 && maxReb < 15) {
        nextTax = Math.min(0.22, Math.round((nextTax + 0.02) * 100) / 100);
      } else if (minMorale < 40 || maxReb >= 20) {
        nextTax = Math.max(0.1, Math.round((nextTax - 0.02) * 100) / 100);
      }
      const tiers = fitBudgetToIncome(
        cur,
        nextTax,
        {
          militaryPay: 3,
          publicWorks: 1,
          reliefReserve: 4,
          secretPolice: 1,
          palaceUpkeep: 1,
        },
        ['palaceUpkeep', 'publicWorks', 'secretPolice', 'militaryPay', 'reliefReserve']
      );
      const res = step(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'modify',
        budgetTiers: tiers,
        taxRate: nextTax,
      });
      cur = res.ok
        ? res.nextState
        : dispatch(cur, {
            type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
            decision: 'adopt',
            budgetTiers: draft.budgetTiers,
            taxRate: draft.taxRate,
          });
    } else {
      cur = dispatch(cur, {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'adopt',
        budgetTiers: draft.budgetTiers,
        taxRate: draft.taxRate,
      });
    }
  }

  return cur;
}

export function runStrategySimulation(
  strategy: StrategyName,
  seed: number,
  maxYears = 20
): RunSummary {
  let state = createInitialState('peaceful_succession', { seed });
  const maxXuns = maxYears * 36;
  const yearlySamples: YearlySample[] = [];
  let peakTreasury = state.treasury;
  let ipCapSum = 0;
  let ipCapCount = 0;
  let maxWuwei = 0;
  let totalUnexplainedShortfall = 0;
  let lastAntiCorruptionYear = -1;
  let lastDismissYear = -1;
  let lastSettlementYear = -1;

  for (let x = 0; x < maxXuns && state.gameOver === null; x += 1) {
    if (state.fiscal.pendingBankruptcyGap > 0) {
      state = handlePendingBankruptcy(state, strategy);
    }

    if (
      state.newYearCourt.pendingStep === 'fiscal_settlement' &&
      state.newYearCourt.settlementReport &&
      state.newYearCourt.settlementReport.settledYear !== lastSettlementYear
    ) {
      totalUnexplainedShortfall += Math.max(
        0,
        state.newYearCourt.settlementReport.unexplainedShortfall
      );
      lastSettlementYear = state.newYearCourt.settlementReport.settledYear;
    }

    if (state.newYearCourt.pendingStep !== null) {
      state = handleNewYearCourt(state, strategy);
    }

    // Handle memorials (0 AP)
    const unread = state.memorials.filter((m) => m.status === 'unread').slice(0, 4);
    for (const mem of unread) {
      if (strategy === 'HeavyTaxer' && mem.category === 'request') {
        state = dispatch(state, {
          type: 'RESOLVE_MEMORIAL',
          memorialId: mem.id,
          action: 'reject',
        });
      } else if (strategy === 'WuWeiPassive') {
        // File info memorials; approve non-urgent requests into agendaQueue so skipped courts trigger cabinet auto-resolve
        state = dispatch(state, {
          type: 'RESOLVE_MEMORIAL',
          memorialId: mem.id,
          action: mem.category === 'request' ? 'approve' : 'file',
        });
      } else if (strategy === 'PrudentEmperor') {
        if (
          mem.templateId === 'request_waterworks_grant' &&
          curTreasuryLow(state)
        ) {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'file',
          });
        } else if (
          mem.category === 'request' ||
          mem.templateId === 'official_retirement_request'
        ) {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'approve',
          });
        } else if (mem.templateId === 'drought_report') {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'vermilion_note',
            intentToken: 'appease',
          });
        } else {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'file',
          });
        }
      } else if (
        strategy === 'CentralizerSpymaster' ||
        strategy === 'OpportunistTaxSqueezer'
      ) {
        if (mem.category === 'request') {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'approve',
          });
        } else {
          state = dispatch(state, {
            type: 'RESOLVE_MEMORIAL',
            memorialId: mem.id,
            action: 'file',
          });
        }
      } else if (mem.category === 'request') {
        state = dispatch(state, {
          type: 'RESOLVE_MEMORIAL',
          memorialId: mem.id,
          action: 'approve',
        });
      } else {
        state = dispatch(state, {
          type: 'RESOLVE_MEMORIAL',
          memorialId: mem.id,
          action: 'file',
        });
      }
    }

    // Spy management (0 AP)
    if (strategy === 'PrudentEmperor') {
      state = manageSpies(state, 'ministry_first');
    } else if (strategy === 'CentralizerSpymaster') {
      state = manageSpies(state, 'governor_first');
    }

    // Monthly court handling on xun 3 (months 2..12)
    if (state.calendar.month !== 1 && state.calendar.xun === 3 && state.agendaQueue.length > 0) {
      if (strategy === 'WuWeiPassive') {
        // Intentionally skip monthly court to exercise absentCourtStreak & routine auto-resolve
      } else {
        state = dispatch(state, { type: 'OPEN_MONTHLY_COURT', mode: 'normal' });
        const ids = [...state.monthlyCourt.agendaIds];
        for (const agId of ids) {
          if (strategy === 'AggressiveReformer') {
            const vetoRes = step(state, {
              type: 'RESOLVE_AGENDA',
              agendaId: agId,
              resolution: 'veto',
            });
            state = vetoRes.ok
              ? vetoRes.nextState
              : dispatch(state, {
                  type: 'RESOLVE_AGENDA',
                  agendaId: agId,
                  resolution: 'adopt',
                });
          } else if (strategy === 'HeavyTaxer') {
            const ag = state.agendaQueue.find((a) => a.id === agId);
            if (
              ag &&
              (ag.templateId === 'emergency_disaster_relief' ||
                ag.templateId === 'provincial_tax_exemption' ||
                ag.templateId === 'rebellion_appeasement')
            ) {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'shelve',
              });
            } else {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'adopt',
              });
            }
          } else if (strategy === 'PrudentEmperor') {
            const ag = state.agendaQueue.find((a) => a.id === agId);
            if (
              ag &&
              (ag.templateId === 'emergency_disaster_relief' ||
                ag.templateId === 'provincial_tax_exemption' ||
                ag.templateId === 'rectify_corruption_audit' ||
                ag.templateId === 'rebellion_appeasement')
            ) {
              const targetLevel =
                ag.templateId === 'emergency_disaster_relief' ? 3 : 2;
              if (ag.cabinetDraft.numericLevel < targetLevel && state.imperialPower.current >= 25) {
                const modRes = step(state, {
                  type: 'RESOLVE_AGENDA',
                  agendaId: agId,
                  resolution: 'modify',
                  modifiedLevel: targetLevel,
                  intentToken: 'reason',
                });
                state = modRes.ok
                  ? modRes.nextState
                  : dispatch(state, {
                      type: 'RESOLVE_AGENDA',
                      agendaId: agId,
                      resolution: 'adopt',
                    });
              } else {
                state = dispatch(state, {
                  type: 'RESOLVE_AGENDA',
                  agendaId: agId,
                  resolution: 'adopt',
                });
              }
            } else if (
              ag &&
              ag.templateId === 'granary_inspection' &&
              state.strategicReserves.grain < 120 &&
              ag.cabinetDraft.numericLevel < 2 &&
              state.imperialPower.current >= 20
            ) {
              const modRes = step(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'modify',
                modifiedLevel: 2,
              });
              state = modRes.ok
                ? modRes.nextState
                : dispatch(state, {
                    type: 'RESOLVE_AGENDA',
                    agendaId: agId,
                    resolution: 'adopt',
                  });
            } else if (
              ag &&
              (ag.templateId === 'provincial_waterworks_subsidy' ||
                ag.templateId === 'local_yamen_rectification' ||
                ag.templateId === 'official_commendation') &&
              curTreasuryLow(state)
            ) {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'shelve',
              });
            } else {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'adopt',
              });
            }
          } else if (strategy === 'CentralizerSpymaster') {
            const ag = state.agendaQueue.find((a) => a.id === agId);
            if (
              ag &&
              (ag.templateId === 'rebellion_suppression' ||
                ag.templateId === 'emergency_disaster_relief' ||
                ag.templateId === 'rectify_corruption_audit' ||
                ag.templateId === 'granary_inspection') &&
              ag.cabinetDraft.numericLevel < 2 &&
              state.imperialPower.current >= 25
            ) {
              const modRes = step(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'modify',
                modifiedLevel: 2,
                intentToken: 'pressure',
              });
              state = modRes.ok
                ? modRes.nextState
                : dispatch(state, {
                    type: 'RESOLVE_AGENDA',
                    agendaId: agId,
                    resolution: 'adopt',
                  });
            } else if (
              ag &&
              (ag.templateId === 'provincial_waterworks_subsidy' ||
                ag.templateId === 'local_yamen_rectification' ||
                ag.templateId === 'official_commendation') &&
              curTreasuryLow(state)
            ) {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'shelve',
              });
            } else {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'adopt',
              });
            }
          } else if (strategy === 'OpportunistTaxSqueezer') {
            const ag = state.agendaQueue.find((a) => a.id === agId);
            if (
              ag &&
              (ag.templateId === 'emergency_disaster_relief' ||
                ag.templateId === 'provincial_tax_exemption' ||
                ag.templateId === 'rebellion_appeasement' ||
                ag.templateId === 'rebellion_suppression')
            ) {
              const maxLvl = ag.templateId === 'emergency_disaster_relief' ? 3 : 2;
              if (ag.cabinetDraft.numericLevel < maxLvl && state.imperialPower.current >= 15) {
                const modRes = step(state, {
                  type: 'RESOLVE_AGENDA',
                  agendaId: agId,
                  resolution: 'modify',
                  modifiedLevel: maxLvl,
                });
                state = modRes.ok
                  ? modRes.nextState
                  : dispatch(state, {
                      type: 'RESOLVE_AGENDA',
                      agendaId: agId,
                      resolution: 'adopt',
                    });
              } else {
                state = dispatch(state, {
                  type: 'RESOLVE_AGENDA',
                  agendaId: agId,
                  resolution: 'adopt',
                });
              }
            } else {
              state = dispatch(state, {
                type: 'RESOLVE_AGENDA',
                agendaId: agId,
                resolution: 'adopt',
              });
            }
          } else {
            state = dispatch(state, {
              type: 'RESOLVE_AGENDA',
              agendaId: agId,
              resolution: 'adopt',
            });
          }
        }
        state = dispatch(state, { type: 'CLOSE_COURT' });
      }
    }

    // Strategy-specific proactive edicts and AP usage
    if (strategy === 'AggressiveReformer') {
      if (state.calendar.xun === 1 && state.calendar.month % 3 === 0) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId: 'propose_anti_corruption_drive',
          numericLevel: 2,
          forceIfOpposed: true,
          intentToken: 'pressure',
        });
        if (res.ok) state = res.nextState;
      }
      // Spend AP actively and overdraft modestly once per quarter to stress health curve without wiping out all heirs
      while (
        state.emperor.ap >= 2 &&
        state.gameOver === null &&
        state.newYearCourt.pendingStep === null &&
        state.fiscal.pendingBankruptcyGap <= 0
      ) {
        const beforeAp = state.emperor.ap;
        state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'study' });
        if (state.emperor.ap === beforeAp) break;
      }
      if (
        state.calendar.month % 3 === 0 &&
        state.calendar.xun === 2 &&
        state.emperor.apOverdraftThisXun < 2
      ) {
        const od = step(state, { type: 'EMPEROR_ACTIVITY', activity: 'martial_drill' });
        if (od.ok) state = od.nextState;
      }
    } else if (strategy === 'PrudentEmperor') {
      // Proactive crisis relief / exemption / appeasement / suppression
      const worstProv = [...Object.values(state.provinces)].sort(
        (a, b) =>
          b.rebellionLevel * 2 +
          (50 - b.morale) +
          (getLocalPrice(state, b.id, 'grain') - 1) * 40 -
          (a.rebellionLevel * 2 +
            (50 - a.morale) +
            (getLocalPrice(state, a.id, 'grain') - 1) * 40)
      )[0];
      if (worstProv && state.imperialPower.current >= 22) {
        const localGrain = getLocalPrice(state, worstProv.id, 'grain');
        if (worstProv.rebellionLevel >= 12) {
          const tpl =
            state.treasury >= 65 ? 'propose_appease_rebels' : 'propose_suppress_rebellion';
          const res = step(state, {
            type: 'PROPOSE_EDICT',
            templateId: tpl,
            targetId: worstProv.id,
            numericLevel: 2,
            forceIfOpposed: true,
            intentToken: 'reason',
          });
          if (res.ok) state = res.nextState;
        } else if (
          (localGrain >= 1.32 || worstProv.morale < 40) &&
          (worstProv.taxExemptionUntilTurn === null ||
            worstProv.taxExemptionUntilTurn <= state.calendar.turnIndex)
        ) {
          const res = step(state, {
            type: 'PROPOSE_EDICT',
            templateId:
              state.strategicReserves.grain >= 30 || state.fiscal.reliefReserveRemaining >= 40
                ? 'propose_disaster_relief'
                : 'propose_tax_exemption',
            targetId: worstProv.id,
            numericLevel:
              state.strategicReserves.grain >= 30 || state.fiscal.reliefReserveRemaining >= 40
                ? 2
                : 18,
            forceIfOpposed: true,
            intentToken: 'reason',
          });
          if (res.ok) state = res.nextState;
        }
      }

      // Annual anti-corruption check based only on visible shortfall or known integrity
      const hasKnownLowIntegrity = Object.values(state.officials).some(
        (o) =>
          o.status === 'active' &&
          (state.knowledge.intelByOfficialId[o.id] !== undefined ||
            state.knowledge.impressionByOfficialId[o.id]?.integrityBucket !== undefined) &&
          getKnownIntegrity(state, o.id) < 55
      );
      if (
        lastAntiCorruptionYear !== state.calendar.year &&
        state.imperialPower.current >= 55 &&
        (state.fiscal.unexplainedShortfallLastYear >= 20 || hasKnownLowIntegrity)
      ) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId: 'propose_anti_corruption_drive',
          numericLevel: 2,
          forceIfOpposed: true,
          intentToken: 'reason',
        });
        if (res.ok) {
          state = res.nextState;
          lastAntiCorruptionYear = state.calendar.year;
        }
      }

      // Conservative AP spending (never overdraft; preserve health when below 85% cap)
      const reserveAp =
        state.calendar.month !== 1 && state.calendar.xun === 3 && state.agendaQueue.length > 0
          ? 2
          : 0;
      const healthyEnough = state.emperor.health >= state.emperor.healthCap * 0.85;
      if (healthyEnough && state.emperor.ap - reserveAp >= 2) {
        if (!state.unlockedReformIds.includes('open_merchant_exam')) {
          state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'suburb_inspection' });
        } else if (state.emperor.wisdom < 72) {
          state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'study' });
        }
      }
      if (healthyEnough && state.emperor.ap - reserveAp >= 1 && state.calendar.xun === 1) {
        const lowKnownOff = Object.values(state.officials).find(
          (o) =>
            o.status === 'active' &&
            (o.post.kind === 'governor' ||
              o.id === state.cabinet.chiefGrandSecretaryId ||
              state.cabinet.grandSecretaryIds.includes(o.id)) &&
            getKnownLoyalty(state, o.id) < 62
        );
        if (lowKnownOff) {
          state = dispatch(state, {
            type: 'PRIVATE_AUDIENCE',
            officialId: lowKnownOff.id,
            intentToken: 'appease',
          });
        } else {
          const unprobed = Object.values(state.officials).find(
            (o) =>
              o.status === 'active' &&
              o.post.kind === 'ministry' &&
              !state.knowledge.intelByOfficialId[o.id] &&
              !state.knowledge.impressionByOfficialId[o.id]
          );
          if (unprobed) {
            state = dispatch(state, {
              type: 'PRIVATE_AUDIENCE',
              officialId: unprobed.id,
              intentToken: 'probe',
            });
          }
        }
      }
    } else if (strategy === 'CentralizerSpymaster') {
      // Dismiss corrupt non-cabinet officials caught by East Depot intel (max once per year)
      const cabinetIds = new Set<string>([
        ...(state.cabinet.chiefGrandSecretaryId ? [state.cabinet.chiefGrandSecretaryId] : []),
        ...state.cabinet.grandSecretaryIds,
      ]);
      const caughtCorrupt = Object.values(state.officials).find((o) => {
        if (o.status !== 'active' || cabinetIds.has(o.id)) return false;
        const intel = state.knowledge.intelByOfficialId[o.id];
        return intel !== undefined && intel.integrity < 50;
      });
      if (
        caughtCorrupt &&
        lastDismissYear !== state.calendar.year &&
        state.imperialPower.current >= 45
      ) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId: 'propose_dismiss_official',
          targetId: caughtCorrupt.id,
          forceIfOpposed: true,
          intentToken: 'pressure',
        });
        if (res.ok) {
          state = res.nextState;
          lastDismissYear = state.calendar.year;
        }
      } else if (
        lastAntiCorruptionYear !== state.calendar.year &&
        state.fiscal.unexplainedShortfallLastYear >= 18 &&
        state.imperialPower.current >= 50
      ) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId: 'propose_anti_corruption_drive',
          numericLevel: 2,
          forceIfOpposed: true,
          intentToken: 'pressure',
        });
        if (res.ok) {
          state = res.nextState;
          lastAntiCorruptionYear = state.calendar.year;
        }
      }

      // Control low-loyalty governors caught by East Depot intel
      const disloyalGov = Object.values(state.officials).find((o) => {
        if (o.status !== 'active' || o.post.kind !== 'governor') return false;
        const intel = state.knowledge.intelByOfficialId[o.id];
        return intel !== undefined && intel.loyalty < 55;
      });
      if (disloyalGov) {
        if (state.treasury > 90 && state.imperialPower.current >= 20 && state.calendar.xun === 1) {
          const res = step(state, {
            type: 'PROPOSE_EDICT',
            templateId: 'propose_reward_official',
            targetId: disloyalGov.id,
            forceIfOpposed: true,
            intentToken: 'appease',
          });
          if (res.ok) state = res.nextState;
        } else if (state.emperor.ap >= 3) {
          state = dispatch(state, {
            type: 'PRIVATE_AUDIENCE',
            officialId: disloyalGov.id,
            intentToken: state.emperor.martial >= 50 ? 'pressure' : 'appease',
          });
        }
      }

      // Suppress or relieve rebelling provinces
      const rebProv = Object.values(state.provinces).find((p) => p.rebellionLevel >= 15);
      if (rebProv && state.imperialPower.current >= 24) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId:
            rebProv.rebellionLevel >= 25
              ? 'propose_suppress_rebellion'
              : 'propose_disaster_relief',
          targetId: rebProv.id,
          numericLevel: 2,
          forceIfOpposed: true,
          intentToken: 'pressure',
        });
        if (res.ok) state = res.nextState;
      }

      // Spend spare AP on study without overdrawing
      const reserveAp =
        state.calendar.month !== 1 && state.calendar.xun === 3 && state.agendaQueue.length > 0
          ? 2
          : 0;
      if (
        state.emperor.health >= state.emperor.healthCap * 0.8 &&
        state.emperor.ap - reserveAp >= 2 &&
        state.emperor.wisdom < 80
      ) {
        state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'study' });
      }
    } else if (strategy === 'OpportunistTaxSqueezer') {
      // Aggressive fire-fighting with squeezed tax revenue
      const hotProv = [...Object.values(state.provinces)].sort(
        (a, b) =>
          b.rebellionLevel * 3 +
          (50 - b.morale) +
          (getLocalPrice(state, b.id, 'grain') - 1) * 35 -
          (a.rebellionLevel * 3 +
            (50 - a.morale) +
            (getLocalPrice(state, a.id, 'grain') - 1) * 35)
      )[0];
      if (hotProv && state.imperialPower.current >= 18) {
        const localGrain = getLocalPrice(state, hotProv.id, 'grain');
        if (hotProv.rebellionLevel >= 8) {
          const tpl =
            hotProv.rebellionLevel >= 35
              ? 'propose_suppress_rebellion'
              : 'propose_appease_rebels';
          const res = step(state, {
            type: 'PROPOSE_EDICT',
            templateId: tpl,
            targetId: hotProv.id,
            numericLevel: 2,
            forceIfOpposed: true,
            intentToken: 'reason',
          });
          if (res.ok) state = res.nextState;
        } else if (localGrain >= 1.25 || hotProv.morale < 44) {
          const exemptActive =
            hotProv.taxExemptionUntilTurn !== null &&
            hotProv.taxExemptionUntilTurn > state.calendar.turnIndex;
          const tpl =
            !exemptActive && hotProv.morale < 42
              ? 'propose_tax_exemption'
              : 'propose_disaster_relief';
          const res = step(state, {
            type: 'PROPOSE_EDICT',
            templateId: tpl,
            targetId: hotProv.id,
            numericLevel: tpl === 'propose_tax_exemption' ? 18 : 3,
            forceIfOpposed: true,
            intentToken: 'reason',
          });
          if (res.ok) state = res.nextState;
        }
      }

      // Spare AP on study or troop inspection without overdrawing
      const reserveAp =
        state.calendar.month !== 1 && state.calendar.xun === 3 && state.agendaQueue.length > 0
          ? 2
          : 0;
      if (state.emperor.ap - reserveAp >= 2 && state.emperor.wisdom < 65) {
        state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'study' });
      } else if (state.emperor.ap - reserveAp >= 1 && state.calendar.xun === 2) {
        state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'inspect_troops' });
      }
    } else if (strategy === 'TyrantConfiscator') {
      // 养猪抄家流：高频抄家榨银（测“兔死狐悲”与督抚叛乱反噬）
      if (state.calendar.xun === 2 && state.calendar.month % 3 === 0) {
        const target = Object.values(state.officials).find(
          (o) =>
            o.status === 'active' &&
            o.id !== state.cabinet.chiefGrandSecretaryId &&
            !state.cabinet.grandSecretaryIds.includes(o.id) &&
            o.post.kind !== 'none'
        );
        if (target && state.imperialPower.current >= 22) {
          const res = step(state, {
            type: 'SECRET_POLICE_CONFISCATE',
            officialId: target.id,
          });
          if (res.ok) state = res.nextState;
        }
      }
      // If governor turns rebellious, send army to suppress
      const rebelProv = Object.values(state.provinces).find(
        (p) => (p.governorDefianceProgress ?? 0) >= 35
      );
      if (rebelProv && state.imperialPower.current >= 24) {
        const res = step(state, {
          type: 'PROPOSE_EDICT',
          templateId: 'propose_suppress_governor',
          targetId: rebelProv.id,
          numericLevel: 2,
          forceIfOpposed: true,
        });
        if (res.ok) state = res.nextState;
      }
    }

    // Track rolling metrics
    if (state.treasury > peakTreasury) peakTreasury = state.treasury;
    if (state.imperialPower.wuweiScore > maxWuwei) maxWuwei = state.imperialPower.wuweiScore;
    ipCapSum += state.imperialPower.cap;
    ipCapCount += 1;

    // Sample at end of year (month 12, xun 3)
    if (state.calendar.month === 12 && state.calendar.xun === 3) {
      yearlySamples.push({
        strategy,
        seed,
        year: state.calendar.year,
        treasury: Math.round(state.treasury),
        nationalMorale: Math.round(computeNationalMorale(state) * 10) / 10,
        grainPrice: Math.round(getNationalAverageGrainPrice(state) * 100) / 100,
        cabinetApproval: Math.round(state.cabinet.approval),
        ipCurrent: Math.round(state.imperialPower.current),
        ipCap: state.imperialPower.cap,
        wuweiScore: Math.round(state.imperialPower.wuweiScore),
        maxRebellion: state.stats.maxRebellionLevel,
        absentAutoResolutions: state.absentCourtAutoResolutions,
        emperorHealth: Math.round(state.emperor.health * 10) / 10,
        emperorHealthCap: Math.round(state.emperor.healthCap * 10) / 10,
        emperorAge: state.emperor.ageYears,
        facilityUpgrades: state.stats.facilityUpgradesTotal,
        unexplainedShortfall: Math.round(state.fiscal.unexplainedShortfallLastYear),
        gameOver: state.gameOver?.reason ?? null,
      });
    }

    state = dispatch(state, { type: 'END_XUN' });
    if (state.fiscal.pendingBankruptcyGap > 0) {
      state = handlePendingBankruptcy(state, strategy);
    }
  }

  const activeOfficials = Object.values(state.officials).filter((o) => o.status === 'active');
  const activeGovs = activeOfficials.filter((o) => o.post.kind === 'governor');
  const avgIntegrityEnd =
    activeOfficials.length > 0
      ? Math.round(
          (activeOfficials.reduce((a, o) => a + o.hiddenStats.integrity, 0) /
            activeOfficials.length) *
            10
        ) / 10
      : 0;
  const avgGovernorLoyaltyEnd =
    activeGovs.length > 0
      ? Math.round(
          (activeGovs.reduce((a, o) => a + o.hiddenStats.loyalty, 0) / activeGovs.length) * 10
        ) / 10
      : 0;
  const goalsCompleted = state.scenarioGoals.filter((g) => g.completed).length;

  return {
    strategy,
    seed,
    yearsSurvived: state.calendar.year,
    gameOverReason: state.gameOver?.reason ?? null,
    finalTreasury: Math.round(state.treasury),
    peakTreasury: Math.round(peakTreasury),
    minMorale: Math.round(state.stats.minNationalMorale * 10) / 10,
    finalMorale: Math.round(computeNationalMorale(state) * 10) / 10,
    peakGrainPrice: Math.round(state.stats.peakGrainPrice * 100) / 100,
    maxRebellion: Math.round(state.stats.maxRebellionLevel * 10) / 10,
    avgIpCap: Math.round((ipCapSum / Math.max(1, ipCapCount)) * 10) / 10,
    maxWuwei: Math.round(maxWuwei),
    absentAutoResolutions: state.absentCourtAutoResolutions,
    finalHealth: Math.round(state.emperor.health * 10) / 10,
    finalHealthCap: Math.round(state.emperor.healthCap * 10) / 10,
    facilityUpgrades: state.stats.facilityUpgradesTotal,
    forcedDecrees: state.stats.forcedDecreesTotal,
    overdraftAp: state.stats.overdraftApTotal,
    goalsCompleted,
    goalsTotal: state.scenarioGoals.length,
    totalUnexplainedShortfall: Math.round(totalUnexplainedShortfall),
    intelDiscovered: Object.keys(state.knowledge.intelByOfficialId).length,
    avgIntegrityEnd,
    avgGovernorLoyaltyEnd,
    emperorWisdomEnd: Math.round(state.emperor.wisdom * 10) / 10,
    generationEnd: state.generation,
    reformsUnlocked: state.unlockedReformIds.length,
    maxUsurpationStage: state.stats.maxUsurpationStage,
    bankruptcyResolutions: state.stats.bankruptcyResolutionsTotal,
    yearlySamples,
    finalState: state,
  };
}

function main(): void {
  const args = process.argv.slice(2);
  const csvIdx = args.indexOf('--csv');
  const jsonIdx = args.indexOf('--json');
  const csvPath = csvIdx !== -1 ? args[csvIdx + 1] : undefined;
  const jsonPath = jsonIdx !== -1 ? args[jsonIdx + 1] : undefined;

  const strategies: StrategyName[] = [
    'AlwaysAcceptCabinet',
    'HeavyTaxer',
    'WuWeiPassive',
    'AggressiveReformer',
    'PrudentEmperor',
    'CentralizerSpymaster',
    'OpportunistTaxSqueezer',
    'TyrantConfiscator',
  ];
  const seeds = [1001, 2002, 3003];

  const allSummaries: RunSummary[] = [];
  for (const strategy of strategies) {
    for (const seed of seeds) {
      allSummaries.push(runStrategySimulation(strategy, seed, 20));
    }
  }

  console.log('\n=== 《御极录》无头数值试跑汇总（承平继位 × 8 策略 × 3 种子 × 20 年） ===\n');
  console.table(
    allSummaries.map((s) => ({
      策略: s.strategy,
      种子: s.seed,
      存活年: s.yearsSurvived,
      终局: s.gameOverReason ?? '满20年',
      末期国库: s.finalTreasury,
      最低民心: s.minMorale,
      末期民心: s.finalMorale,
      峰值粮价: `${Math.round(s.peakGrainPrice * 100)}%`,
      最高民变: s.maxRebellion,
      均值IP上限: s.avgIpCap,
      峰值垂拱: s.maxWuwei,
      休朝代批: s.absentAutoResolutions,
      末期健康: `${s.finalHealth}/${s.finalHealthCap}`,
      地方升级: s.facilityUpgrades,
      强推次数: s.forcedDecrees,
      透支AP: s.overdraftAp,
    }))
  );

  console.log('\n=== 智能策略深度诊断（目标达成 / 清廉亏损 / 情报与代际） ===\n');
  console.table(
    allSummaries.map((s) => ({
      策略: s.strategy,
      种子: s.seed,
      阶段目标: `${s.goalsCompleted}/${s.goalsTotal}`,
      累计不明亏空: s.totalUnexplainedShortfall,
      东厂查明: s.intelDiscovered,
      末期均廉: s.avgIntegrityEnd,
      督抚均忠: s.avgGovernorLoyaltyEnd,
      末期智慧: s.emperorWisdomEnd,
      代际: s.generationEnd,
      解锁改革: s.reformsUnlocked,
      架空峰值: s.maxUsurpationStage,
      平账毒药: s.bankruptcyResolutions,
    }))
  );

  if (jsonPath) {
    const payload = allSummaries.map(({ finalState: _ignored, ...rest }) => rest);
    fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`已导出 JSON 曲线至: ${jsonPath}`);
  }

  if (csvPath) {
    const headers = [
      'strategy',
      'seed',
      'year',
      'treasury',
      'nationalMorale',
      'grainPrice',
      'cabinetApproval',
      'ipCurrent',
      'ipCap',
      'wuweiScore',
      'maxRebellion',
      'absentAutoResolutions',
      'emperorHealth',
      'emperorHealthCap',
      'emperorAge',
      'facilityUpgrades',
      'unexplainedShortfall',
      'gameOver',
    ];
    const rows = [headers.join(',')];
    for (const s of allSummaries) {
      for (const y of s.yearlySamples) {
        rows.push(
          [
            y.strategy,
            y.seed,
            y.year,
            y.treasury,
            y.nationalMorale,
            y.grainPrice,
            y.cabinetApproval,
            y.ipCurrent,
            y.ipCap,
            y.wuweiScore,
            y.maxRebellion,
            y.absentAutoResolutions,
            y.emperorHealth,
            y.emperorHealthCap,
            y.emperorAge,
            y.facilityUpgrades,
            y.unexplainedShortfall,
            y.gameOver ?? '',
          ].join(',')
        );
      }
    }
    fs.writeFileSync(csvPath, rows.join('\n'), 'utf8');
    console.log(`已导出 CSV 曲线至: ${csvPath}`);
  }
}

// Run only when invoked directly via tsx scripts/headless-sim.ts
const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('headless-sim.ts') || process.argv[1].endsWith('headless-sim.js'));
if (isDirectRun) {
  main();
}
