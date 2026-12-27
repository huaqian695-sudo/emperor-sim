import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  getReplaceChiefIpCost,
  step,
  type GameState,
} from '../src/index.js';
import { runStrategySimulation } from '../../../scripts/headless-sim.js';

function completeYear1(state: GameState): GameState {
  let s = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
  s = step(s, {
    type: 'NEW_YEAR_FORM_CABINET',
    chiefId: 'off_personnel_1',
    secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
  }).nextState;
  s = step(s, {
    type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
    decision: 'adopt',
    budgetTiers: s.newYearCourt.cabinetBudgetDraft!.budgetTiers,
    taxRate: s.newYearCourt.cabinetBudgetDraft!.taxRate,
  }).nextState;
  return s;
}

describe('Milestone 1.1: Usurpation (Chain 4) & Bankruptcy Five Poisons (Chain 3)', () => {
  it('Chain 4: rubber-stamping and absenteeism escalate to official_rebellion (~10 yrs), while PrudentEmperor stays safe', () => {
    const passive = runStrategySimulation('AlwaysAcceptCabinet', 1001, 20);
    expect(passive.maxUsurpationStage).toBeGreaterThanOrEqual(2);
    expect(passive.gameOverReason).toBe('official_rebellion');
    expect(passive.yearsSurvived).toBeGreaterThanOrEqual(6);
    expect(passive.yearsSurvived).toBeLessThanOrEqual(16);

    const absent = runStrategySimulation('WuWeiPassive', 1001, 20);
    expect(absent.maxUsurpationStage).toBeGreaterThanOrEqual(2);
    expect(absent.gameOverReason).toBe('official_rebellion');
    expect(absent.yearsSurvived).toBeLessThanOrEqual(passive.yearsSurvived);

    const prudent = runStrategySimulation('PrudentEmperor', 1001, 20);
    expect(prudent.gameOverReason).toBeNull();
    expect(prudent.maxUsurpationStage).toBe(0);
    expect(prudent.goalsCompleted).toBe(3);
  });

  it('Chain 4: replacing entrenched chief costs IP, East Depot intel halves cost, and reduces entrenchment', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 55 }));
    s.cabinet.entrenchment = 60;
    const c4 = s.crises.find((c) => c.id === 'chain_cabinet_usurpation')!;
    c4.stage = 2;
    s.newYearCourt.pendingStep = 'cabinet_formation';
    s.imperialPower.current = 60;

    const costWithoutIntel = getReplaceChiefIpCost(s, 'off_censor_1');
    expect(costWithoutIntel).toBe(20);

    // Inject East Depot intel showing corrupt/disloyal chief
    s.knowledge.intelByOfficialId['off_personnel_1'] = {
      officialId: 'off_personnel_1',
      updatedAtTurn: s.calendar.turnIndex,
      loyalty: 50,
      integrity: 45,
      wealthBalance: null,
      priceInflationRatio: null,
      secretFactionId: null,
      evidenceTags: ['贪墨实据'],
    };
    const costWithIntel = getReplaceChiefIpCost(s, 'off_censor_1');
    expect(costWithIntel).toBe(10);

    const ipBefore = s.imperialPower.current;
    const res = step(s, {
      type: 'NEW_YEAR_FORM_CABINET',
      chiefId: 'off_censor_1',
      secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
    });
    expect(res.ok).toBe(true);
    expect(res.nextState.imperialPower.current).toBe(ipBefore - costWithIntel);
    expect(res.nextState.cabinet.entrenchment).toBeLessThan(60);
    expect(res.nextState.cabinet.chiefTenureYears).toBe(0);
  });

  it('Chain 3: pendingBankruptcyGap blocks progress until resolved via the five poisons', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 77 }));
    s.fiscal.pendingBankruptcyGap = 500;
    s.treasury = 0;

    // Blocked while gap > 0
    const blocked = step(s, { type: 'END_XUN' });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe('BANKRUPTCY_RESOLUTION_REQUIRED');

    // 1. merchant_loan adds annual debt service
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'merchant_loan' }).nextState;
    expect(s.fiscal.debtAnnualService).toBe(32);
    expect(s.fiscal.debtYearsRemaining).toBe(5);
    expect(s.fiscal.pendingBankruptcyGap).toBe(380);

    // 2. sell_offices injects 2 corrupt reserves
    const countBefore = Object.keys(s.officials).length;
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'sell_offices' }).nextState;
    expect(Object.keys(s.officials).length).toBe(countBefore + 2);
    expect(s.fiscal.pendingBankruptcyGap).toBe(285);

    // 3. extra_levy shocks grain price & tenant LS
    const grainBefore = s.provinces['henan']!.priceShockMultiplier.grain;
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'extra_levy' }).nextState;
    expect(s.provinces['henan']!.priceShockMultiplier.grain).toBeGreaterThan(grainBefore);
    expect(s.fiscal.pendingBankruptcyGap).toBe(155);

    // 4. arrears_pay reduces garrison and does not mint extra treasury cash
    const garrisonBefore = s.provinces['zhili']!.garrison;
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'arrears_pay' }).nextState;
    expect(s.provinces['zhili']!.garrison).toBeLessThan(garrisonBefore);
    expect(s.fiscal.pendingBankruptcyGap).toBe(45);
    expect(s.treasury).toBe(0);

    // 5. sell_palace_assets clears remaining gap and enforces annual limit of 2
    s.fiscal.pendingBankruptcyGap = 150;
    const hBefore = s.emperor.health;
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'sell_palace_assets' }).nextState;
    expect(s.emperor.health).toBeLessThan(hBefore);
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'sell_palace_assets' }).nextState;
    const capped = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'sell_palace_assets' });
    expect(capped.ok).toBe(false);
    expect(capped.errorCode).toBe('POISON_LIMIT_REACHED');

    // Finish gap via merchant_loan -> unlocks open_merchant_exam on 2nd loan!
    s = step(s, { type: 'RESOLVE_BANKRUPTCY', poison: 'merchant_loan' }).nextState;
    expect(s.fiscal.pendingBankruptcyGap).toBe(0);
    expect(s.unlockedReformIds).toContain('open_merchant_exam');
    expect(step(s, { type: 'END_XUN' }).ok).toBe(true);
  });
});
