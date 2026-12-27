import { SIM_CONSTANTS } from '@emperor-sim/content';
import {
  BUDGET_LINE_KEYS,
  type BudgetLineKey,
  type BudgetTier,
  type FiscalSettlementReport,
  type GameState,
  type MinistryId,
} from '../state/types.js';
import { sumModifiersForTarget } from '../state/modifiers.js';
import { clamp, getProvinceTotalPopulation } from './market.js';

export function getBudgetTierCost(key: BudgetLineKey, tier: BudgetTier): number {
  return SIM_CONSTANTS.BUDGET_TIER_COSTS[key][tier];
}

export function getMinistryIntegrity(state: Readonly<GameState>, ministry: MinistryId): number {
  const officials = Object.values(state.officials).filter(
    (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === ministry
  );
  if (officials.length === 0) return 60;
  let sum = 0;
  for (const o of officials) sum += o.hiddenStats.integrity;
  return sum / officials.length;
}

export function getRevenueIntegrityFactor(state: Readonly<GameState>): number {
  const revInt = getMinistryIntegrity(state, 'revenue');
  const governors = Object.values(state.officials).filter(
    (o) => o.status === 'active' && o.post.kind === 'governor'
  );
  const govInt =
    governors.length > 0
      ? governors.reduce((acc, g) => acc + g.hiddenStats.integrity, 0) / governors.length
      : 65;
  return revInt * 0.6 + govInt * 0.4;
}

export function getExpenseIntegrityFactor(state: Readonly<GameState>): number {
  const revInt = getMinistryIntegrity(state, 'revenue');
  const warInt = getMinistryIntegrity(state, 'war');
  const worksInt = getMinistryIntegrity(state, 'works');
  return revInt * 0.35 + warInt * 0.35 + worksInt * 0.3;
}

export function computeCollectionLossRate(state: Readonly<GameState>): number {
  const integrity = getRevenueIntegrityFactor(state);
  const raw =
    SIM_CONSTANTS.CORRUPTION.baseCollectionLoss +
    ((100 - integrity) / 100) * SIM_CONSTANTS.CORRUPTION.maxCollectionLossRate;
  return clamp(raw, 0.01, 0.3);
}

export function computeExpenseInflationRate(state: Readonly<GameState>): number {
  const integrity = getExpenseIntegrityFactor(state);
  const raw =
    SIM_CONSTANTS.CORRUPTION.baseExpenseInflation +
    ((100 - integrity) / 100) * SIM_CONSTANTS.CORRUPTION.maxExpenseInflationRate;
  return clamp(raw, 0.01, 0.32);
}

/**
 * 纯账面预计收支编制（绝不剧透隐藏清廉度！）
 */
export function computeProjectedFiscal(
  state: Readonly<GameState>,
  taxRate: number,
  budgetTiers: Record<BudgetLineKey, BudgetTier>,
  remittanceOverrides?: Record<string, number>
): { projectedIncome: number; projectedExpense: number } {
  const approvalMult = 0.92 + (state.cabinet.approval / 100) * 0.16;
  const fiscalMod = sumModifiersForTarget(state, { kind: 'fiscal_income' });

  let income = 0;
  for (const prov of Object.values(state.provinces)) {
    const exempted =
      prov.taxExemptionUntilTurn !== null && prov.taxExemptionUntilTurn > state.calendar.turnIndex;
    const effTax = exempted ? 0 : taxRate;
    const totalPop = getProvinceTotalPopulation(prov);
    const otherPop = totalPop - prov.populationByClass.tenant;
    const rem =
      remittanceOverrides && remittanceOverrides[prov.id] !== undefined
        ? clamp(
            remittanceOverrides[prov.id]!,
            SIM_CONSTANTS.REMITTANCE_RATE.min,
            SIM_CONSTANTS.REMITTANCE_RATE.max
          )
        : prov.remittanceRate;

    const agTax =
      prov.populationByClass.tenant * SIM_CONSTANTS.REVENUE.perCapitaTenantSilver * (effTax / 0.1);
    const otherTax = otherPop * SIM_CONSTANTS.REVENUE.perCapitaOtherSilver * (effTax / 0.1);
    const commerce =
      prov.facilities.workshop.level * SIM_CONSTANTS.REVENUE.workshopCommerceFactor +
      prov.facilities.market.level * SIM_CONSTANTS.REVENUE.marketCommerceFactor;

    // 高民心稳产正反馈（减少逃户与实征损耗）
    const moraleFactor =
      prov.morale >= SIM_CONSTANTS.HIGH_MORALE.threshold
        ? 1.04
        : prov.morale < 38
          ? 0.85
          : 0.96;

    income += (agTax + otherTax + commerce) * rem * moraleFactor;
  }

  const projectedIncome = Math.max(0, Math.round((income * approvalMult + fiscalMod) * 10) / 10);

  let projectedExpense =
    state.fiscal.fixedExpensesAnnual.salaries + state.fiscal.fixedExpensesAnnual.nobleStipends;
  for (const key of BUDGET_LINE_KEYS) {
    projectedExpense += getBudgetTierCost(key, budgetTiers[key]);
  }
  projectedExpense = Math.round(projectedExpense * 10) / 10;

  return { projectedIncome, projectedExpense };
}

export function validateAnnualBudget(projectedIncome: number, projectedExpense: number): boolean {
  return projectedExpense <= projectedIncome;
}

/**
 * 旬末滚动累计本年实收/实支，收支两头均受隐藏清廉度损耗影响（P0 记为财政黑洞）。
 */
export function accrueXunFiscal(state: GameState): void {
  const { projectedIncome, projectedExpense } = computeProjectedFiscal(
    state,
    state.fiscal.taxRate,
    state.fiscal.budgetTiers
  );
  state.fiscal.projectedAnnualIncome = projectedIncome;
  state.fiscal.projectedAnnualExpense = projectedExpense;

  const xunPaperIncome = projectedIncome / 36;
  const xunPaperExpense = projectedExpense / 36;

  const collectionLossRate = computeCollectionLossRate(state);
  const expenseInflationRate = computeExpenseInflationRate(state);

  const actualXunIncome = xunPaperIncome * (1 - collectionLossRate);
  const actualXunExpense = xunPaperExpense * (1 + expenseInflationRate);

  state.fiscal.actualIncomeYtd = Math.round((state.fiscal.actualIncomeYtd + actualXunIncome) * 100) / 100;
  state.fiscal.actualRoutineExpenseYtd =
    Math.round((state.fiscal.actualRoutineExpenseYtd + actualXunExpense) * 100) / 100;
  state.fiscal.lastAnnualCollectionLoss =
    Math.round((state.fiscal.lastAnnualCollectionLoss + (xunPaperIncome - actualXunIncome)) * 100) / 100;
  state.fiscal.lastAnnualExpenseInflation =
    Math.round((state.fiscal.lastAnnualExpenseInflation + (actualXunExpense - xunPaperExpense)) * 100) / 100;
}

/**
 * 扣除年中突发支出（先扣赈灾预备金，不足从国库直拨），同样受支出端清廉膨胀影响。
 */
export function spendEmergencySilver(
  state: GameState,
  paperSilverCost: number,
  useReliefReserve: boolean
): { actualSpent: number; fromTreasury: number } {
  const inflation = computeExpenseInflationRate(state);
  const inflated = Math.round(paperSilverCost * (1 + inflation) * 10) / 10;

  let remaining = inflated;
  if (useReliefReserve && state.fiscal.reliefReserveRemaining > 0) {
    const used = Math.min(state.fiscal.reliefReserveRemaining, remaining);
    state.fiscal.reliefReserveRemaining =
      Math.round((state.fiscal.reliefReserveRemaining - used) * 10) / 10;
    remaining -= used;
  }

  let fromTreasury = 0;
  if (remaining > 0) {
    fromTreasury = Math.min(state.treasury, remaining);
    state.treasury = Math.round((state.treasury - fromTreasury) * 10) / 10;
    const shortfall = remaining - fromTreasury;
    if (shortfall > 0) {
      state.fiscal.pendingBankruptcyGap =
        Math.round((state.fiscal.pendingBankruptcyGap + shortfall) * 10) / 10;
    }
  }

  state.fiscal.emergencyExpenseYtd =
    Math.round((state.fiscal.emergencyExpenseYtd + inflated) * 10) / 10;

  return { actualSpent: inflated, fromTreasury };
}

/**
 * 次年初年度决算：单列突发支出，突出展示「不明亏空」。
 */
export function runAnnualFiscalSettlement(state: GameState): FiscalSettlementReport {
  const settledYear = state.calendar.year - 1;
  const projectedIncome = state.fiscal.projectedAnnualIncome;
  const projectedExpense = state.fiscal.projectedAnnualExpense;
  const actualIncome = Math.round(state.fiscal.actualIncomeYtd * 10) / 10;
  const actualRoutineExpense = Math.round(state.fiscal.actualRoutineExpenseYtd * 10) / 10;
  const emergencyExpense = Math.round(state.fiscal.emergencyExpenseYtd * 10) / 10;

  const expectedBalance = projectedIncome - projectedExpense;
  const expectedRoutineNet = actualIncome - actualRoutineExpense;
  const unexplainedShortfall = Math.max(
    0,
    Math.round((expectedBalance - expectedRoutineNet) * 10) / 10
  );

  // Return unused relief reserve into treasury
  const reliefReturned = Math.round(state.fiscal.reliefReserveRemaining * 10) / 10;
  const treasuryBefore = Math.round(state.treasury * 10) / 10;
  const routineNetBalance = Math.round((actualIncome - actualRoutineExpense) * 10) / 10;
  const netBalance = Math.round((actualIncome - actualRoutineExpense - emergencyExpense) * 10) / 10;

  // Note: emergencyExpense paid from treasury was already deducted during the year,
  // and emergencyExpense paid from reliefReserve already reduced reliefReturned.
  // Therefore treasury settlement only applies routineNetBalance + reliefReturned.
  let treasuryAfter = treasuryBefore + routineNetBalance + reliefReturned;
  let bankruptcyGap = 0;
  if (treasuryAfter < 0) {
    bankruptcyGap = Math.round(Math.abs(treasuryAfter) * 10) / 10;
    treasuryAfter = 0;
    state.fiscal.pendingBankruptcyGap = Math.round(
      (state.fiscal.pendingBankruptcyGap + bankruptcyGap) * 10
    ) / 10;
  } else {
    treasuryAfter = Math.round(treasuryAfter * 10) / 10;
  }

  state.treasury = treasuryAfter;
  state.fiscal.unexplainedShortfallLastYear = unexplainedShortfall;

  if (netBalance >= 0) {
    state.stats.consecutiveSurplusYears += 1;
  } else {
    state.stats.consecutiveSurplusYears = 0;
  }

  if (state.stats.absentMonthsThisYear === 0) {
    state.stats.consecutiveNoAbsentYears += 1;
  } else {
    state.stats.consecutiveNoAbsentYears = 0;
  }
  state.stats.absentMonthsThisYear = 0;

  // Reset YTD accumulators for the new year
  state.fiscal.actualIncomeYtd = 0;
  state.fiscal.actualRoutineExpenseYtd = 0;
  state.fiscal.emergencyExpenseYtd = 0;
  state.fiscal.reliefReserveRemaining = getBudgetTierCost(
    'reliefReserve',
    state.fiscal.budgetTiers.reliefReserve
  );
  state.fiscal.lastAnnualCollectionLoss = 0;
  state.fiscal.lastAnnualExpenseInflation = 0;

  // Trigger bankruptcy crisis tracking (Chain 3 minimal P0 hook)
  const c3 = state.crises.find((c) => c.id === 'chain_bankruptcy');
  if (c3) {
    if (bankruptcyGap > 0) {
      c3.stage = Math.min(3, c3.stage + 1);
      c3.lastEscalatedTurn = state.calendar.turnIndex;
      if (c3.startedTurn === null) c3.startedTurn = state.calendar.turnIndex;
      // Mild P0 austerity shock so treasury never stays negative
      for (const off of Object.values(state.officials)) {
        if (off.status === 'active') {
          off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty - 3, 5, 100);
          off.hiddenStats.integrity = clamp(off.hiddenStats.integrity - 2, 5, 100);
        }
      }
      state.fiscal.pendingBankruptcyGap = 0;
    } else if (c3.stage > 0 && netBalance > 0) {
      c3.stage = Math.max(0, c3.stage - 1);
    }
  }

  return {
    settledYear,
    projectedIncome,
    projectedExpense,
    actualIncome,
    actualRoutineExpense,
    emergencyExpense,
    unexplainedShortfall,
    netBalance,
    reliefReturned,
    treasuryBefore,
    treasuryAfter,
    bankruptcyGap,
  };
}
