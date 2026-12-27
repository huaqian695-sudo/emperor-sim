import { describe, expect, it } from 'vitest';
import {
  computeTopCausalDecisions,
  createInitialState,
  step,
  type GameState,
} from '../src/index.js';

function completeYear1Court(state: GameState): GameState {
  let s = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
  s = step(s, {
    type: 'NEW_YEAR_FORM_CABINET',
    chiefId: 'off_personnel_1',
    secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
  }).nextState;
  const res = step(s, {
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
  });
  expect(res.ok).toBe(true);
  return res.nextState;
}

describe('Core Gameplay Loops', () => {
  it('completes New Year 3-step court and enforces cabinet uniqueness per ministry', () => {
    let s = createInitialState('peaceful_succession', { seed: 101 });
    expect(s.newYearCourt.pendingStep).toBe('fiscal_settlement');
    expect(step(s, { type: 'END_XUN' }).ok).toBe(false);

    s = step(s, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
    expect(s.newYearCourt.pendingStep).toBe('cabinet_formation');

    // Two officials from personnel ministry must be rejected
    const badCab = step(s, {
      type: 'NEW_YEAR_FORM_CABINET',
      chiefId: 'off_personnel_1',
      secretaryIds: ['off_personnel_2', 'off_revenue_1', 'off_war_1'],
    });
    expect(badCab.ok).toBe(false);
    expect(badCab.errorCode).toBe('INVALID_CABINET');

    s = completeYear1Court(createInitialState('peaceful_succession', { seed: 101 }));
    expect(s.newYearCourt.pendingStep).toBeNull();
    expect(step(s, { type: 'END_XUN' }).ok).toBe(true);
  });

  it('reports Dongchang intel in 1 xun for central officials and 3 xuns for governors', () => {
    let s = completeYear1Court(createInitialState('peaceful_succession', { seed: 202 }));
    s = step(s, { type: 'ASSIGN_SPY', officialId: 'off_revenue_1' }).nextState;
    s = step(s, { type: 'ASSIGN_SPY', officialId: 'gov_henan' }).nextState;

    // After 1 xun: central official reported, governor not yet (turnIndex 0 -> 1)
    s = step(s, { type: 'END_XUN' }).nextState;
    expect(s.knowledge.intelByOfficialId['off_revenue_1']).toBeDefined();
    expect(s.knowledge.intelByOfficialId['off_revenue_1']?.integrity).toBe(46);

    // Advance 2 more xuns to confirm governor intel arrives by turnIndex 3
    s = step(s, { type: 'END_XUN' }).nextState;
    s = step(s, { type: 'END_XUN' }).nextState;
    expect(s.knowledge.intelByOfficialId['gov_henan']).toBeDefined();
    expect(s.knowledge.intelByOfficialId['gov_henan']?.loyalty).toBe(66);
  });

  it('tracks governor summon without vacuum, and generates Top 3 causal decisions', () => {
    let s = completeYear1Court(createInitialState('peaceful_succession', { seed: 303 }));
    // Push a request memorial for Henan governor
    s.memorials.push({
      id: 'mem_test_req',
      templateId: 'request_tax_exemption',
      category: 'request',
      senderId: 'gov_henan',
      createdTurn: s.calendar.turnIndex,
      params: { provinceId: 'henan', provinceName: '河南', morale: 34 },
      status: 'unread',
    });

    s = step(s, {
      type: 'RESOLVE_MEMORIAL',
      memorialId: 'mem_test_req',
      action: 'summon',
    }).nextState;
    expect(s.officials['gov_henan']?.status).toBe('in_transit');
    expect(s.provinces['henan']?.governorVacuumUntilTurn).toBeNull();

    // Propose anti-corruption & tax exemption to populate decisionLog
    s = step(s, {
      type: 'PROPOSE_EDICT',
      templateId: 'propose_tax_exemption',
      targetId: 'henan',
      numericLevel: 18,
      forceIfOpposed: true,
    }).nextState;
    expect(s.provinces['henan']?.taxExemptionUntilTurn).toBeGreaterThan(0);

    const top3 = computeTopCausalDecisions(s, 'current');
    expect(top3.length).toBeGreaterThanOrEqual(1);
    expect(top3.length).toBeLessThanOrEqual(3);
  });
});
