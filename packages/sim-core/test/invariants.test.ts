import { describe, expect, it } from 'vitest';
import { OfficialSeedSchema, SCENARIO_PEACEFUL_SUCCESSION } from '@emperor-sim/content';
import {
  COMMODITIES,
  SOCIAL_CLASSES,
  computeProjectedFiscal,
  createInitialState,
  step,
  type BudgetTier,
} from '../src/index.js';
import { runStrategySimulation, type StrategyName } from '../../../scripts/headless-sim.js';

describe('Simulation Invariants (Invariants 3, 4, 6)', () => {
  it('Invariant 3: 20-year runs across all 8 strategies remain finite and bounded', () => {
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

    for (const strategy of strategies) {
      const summary = runStrategySimulation(strategy, 1001, 20);
      const st = summary.finalState;

      expect(Number.isFinite(st.treasury)).toBe(true);
      expect(st.treasury).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(st.emperor.health)).toBe(true);
      expect(Number.isFinite(st.emperor.healthCap)).toBe(true);
      expect(Number.isFinite(st.imperialPower.current)).toBe(true);
      expect(Number.isFinite(st.imperialPower.wuweiScore)).toBe(true);

      for (const c of COMMODITIES) {
        const p = st.market.nationalPriceIndex[c];
        expect(Number.isFinite(p)).toBe(true);
        expect(p).toBeGreaterThanOrEqual(0.25);
        expect(p).toBeLessThanOrEqual(1.75);
      }

      for (const prov of Object.values(st.provinces)) {
        expect(Number.isFinite(prov.morale)).toBe(true);
        expect(prov.morale).toBeGreaterThanOrEqual(0);
        expect(prov.morale).toBeLessThanOrEqual(100);
        expect(Number.isFinite(prov.localTreasury)).toBe(true);
        expect(prov.localTreasury).toBeGreaterThanOrEqual(0);
        for (const cls of SOCIAL_CLASSES) {
          const pop = prov.populationByClass[cls];
          expect(Number.isFinite(pop)).toBe(true);
          expect(pop).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('Invariant 4: rejects annual budget when projected expense exceeds projected income', () => {
    let state = createInitialState('peaceful_succession', { seed: 7 });
    state = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
    state = step(state, {
      type: 'NEW_YEAR_FORM_CABINET',
      chiefId: 'off_personnel_1',
      secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
    }).nextState;

    const maxedTiers = {
      militaryPay: 4 as BudgetTier,
      publicWorks: 4 as BudgetTier,
      reliefReserve: 4 as BudgetTier,
      secretPolice: 4 as BudgetTier,
      palaceUpkeep: 4 as BudgetTier,
    };
    const proj = computeProjectedFiscal(state, 0.06, maxedTiers);
    expect(proj.projectedExpense).toBeGreaterThan(proj.projectedIncome);

    const res = step(state, {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
      decision: 'modify',
      budgetTiers: maxedTiers,
      taxRate: 0.06,
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('BUDGET_EXCEEDS_INCOME');
  });

  it('allows emergency all-zero austerity budget when fixed expenses exceed income', () => {
    let state = createInitialState('peaceful_succession', { seed: 9 });
    state = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
    state = step(state, {
      type: 'NEW_YEAR_FORM_CABINET',
      chiefId: 'off_personnel_1',
      secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
    }).nextState;

    // Simulate severe fiscal shock where fixed expenses > projected income
    state.fiscal.fixedExpensesAnnual.salaries = 900;
    const zeroTiers = {
      militaryPay: 0 as BudgetTier,
      publicWorks: 0 as BudgetTier,
      reliefReserve: 0 as BudgetTier,
      secretPolice: 0 as BudgetTier,
      palaceUpkeep: 0 as BudgetTier,
    };

    // Non-zero tier still rejected
    const badRes = step(state, {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
      decision: 'modify',
      budgetTiers: { ...zeroTiers, palaceUpkeep: 1 as BudgetTier },
      taxRate: 0.1,
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.errorCode).toBe('BUDGET_EXCEEDS_INCOME');

    // All-zero austerity passes without soft-locking and records bankruptcy gap
    const okRes = step(state, {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
      decision: 'modify',
      budgetTiers: zeroTiers,
      taxRate: 0.1,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.nextState.newYearCourt.pendingStep).toBeNull();
    expect(okRes.nextState.fiscal.pendingBankruptcyGap).toBeGreaterThan(0);
  });

  it('Invariant 6: Official objects and Zod schema strictly forbid ambition field', () => {
    const state = createInitialState('peaceful_succession', { seed: 11 });
    for (const off of Object.values(state.officials)) {
      expect('ambition' in off).toBe(false);
    }

    const firstSeed = SCENARIO_PEACEFUL_SUCCESSION.officials[0]!;
    const bad = { ...firstSeed, ambition: 80 };
    expect(OfficialSeedSchema.safeParse(bad).success).toBe(false);
  });
});
