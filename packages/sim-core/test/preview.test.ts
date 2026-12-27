import { describe, expect, it } from 'vitest';
import { createInitialState, previewDecision, step } from '../src/index.js';

describe('Decision Preview Zero Side Effects (Invariant 2)', () => {
  it('never mutates input state or rngState', () => {
    let state = createInitialState('peaceful_succession', { seed: 12345 });
    state = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
    state = step(state, {
      type: 'NEW_YEAR_FORM_CABINET',
      chiefId: 'off_personnel_1',
      secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
    }).nextState;

    const snapshot = structuredClone(state);
    const preview = previewDecision(state, {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
      decision: 'modify',
      budgetTiers: {
        militaryPay: 2,
        publicWorks: 1,
        reliefReserve: 2,
        secretPolice: 1,
        palaceUpkeep: 2,
      },
      taxRate: 0.14,
    });

    expect(state).toEqual(snapshot);
    expect(preview.indicators.length).toBeGreaterThanOrEqual(3);
    expect(preview.confidence).toBe('low');

    // Finish New Year court with a valid balanced budget and 2 spy slots
    state = step(state, {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
      decision: 'modify',
      budgetTiers: {
        militaryPay: 1,
        publicWorks: 0,
        reliefReserve: 1,
        secretPolice: 2, // 2 spy slots
        palaceUpkeep: 1,
      },
      taxRate: 0.1,
    }).nextState;
    expect(state.newYearCourt.pendingStep).toBeNull();

    state = step(state, { type: 'ASSIGN_SPY', officialId: 'off_personnel_1' }).nextState;
    state = step(state, { type: 'ASSIGN_SPY', officialId: 'off_revenue_1' }).nextState;
    state = step(state, { type: 'END_XUN' }).nextState;

    const snap2 = structuredClone(state);
    const preview2 = previewDecision(state, {
      type: 'PROPOSE_EDICT',
      templateId: 'propose_anti_corruption_drive',
      numericLevel: 2,
      forceIfOpposed: true,
    });

    expect(state).toEqual(snap2);
    expect(preview2.confidence).toBe('high');
    expect(preview2.imperialPowerCost).toBeGreaterThan(0);
  });
});
