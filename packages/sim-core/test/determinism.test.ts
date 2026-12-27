import { describe, expect, it } from 'vitest';
import { createInitialState, step, type GameCommand } from '../src/index.js';

function runScript(seed: number, commands: GameCommand[]) {
  let state = createInitialState('peaceful_succession', { seed });
  for (const cmd of commands) {
    const res = step(state, cmd);
    state = res.nextState;
  }
  return state;
}

describe('Determinism (Invariant 1)', () => {
  it('produces deeply identical GameState for same seed and command sequence', () => {
    const commands: GameCommand[] = [
      { type: 'NEW_YEAR_ACK_SETTLEMENT' },
      {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: 'off_personnel_1',
        secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
      },
      {
        type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
        decision: 'adopt',
        budgetTiers: {
          militaryPay: 2,
          publicWorks: 2,
          reliefReserve: 2,
          secretPolice: 1,
          palaceUpkeep: 2,
        },
        taxRate: 0.1,
      },
      { type: 'ASSIGN_SPY', officialId: 'off_revenue_1' },
      { type: 'PRIVATE_AUDIENCE', officialId: 'off_revenue_1', intentToken: 'probe' },
      { type: 'EMPEROR_ACTIVITY', activity: 'study' },
      { type: 'END_XUN' },
      { type: 'END_XUN' },
      { type: 'END_XUN' },
      { type: 'EMPEROR_ACTIVITY', activity: 'suburb_inspection' },
      { type: 'END_XUN' },
      { type: 'END_XUN' },
    ];

    const stateA = runScript(424242, commands);
    const stateB = runScript(424242, commands);
    expect(stateA).toEqual(stateB);

    const stateDiffSeed = runScript(999999, commands);
    expect(stateA.rngState).not.toBe(stateDiffSeed.rngState);
  });
});
