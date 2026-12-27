import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  createSaveEnvelope,
  deserializeAndMigrateSave,
  serializeSaveEnvelope,
} from '@emperor-sim/shared';
import { createInitialState, type GameState } from '../src/index.js';

describe('Save Envelope & Schema Migration (Invariant 7)', () => {
  it('round-trips a GameState cleanly without credentials', () => {
    const state = createInitialState('peaceful_succession', { seed: 303 });
    const env = createSaveEnvelope(
      state,
      {
        slotId: 'slot_1',
        dynastyName: state.dynastyName,
        eraName: state.eraName,
        emperorName: state.emperor.name,
        year: state.calendar.year,
        month: state.calendar.month,
        xun: state.calendar.xun,
        scenarioId: state.scenarioId,
      },
      2,
      '2026-12-27T08:00:00.000Z'
    );

    const json = serializeSaveEnvelope(env);
    const loaded = deserializeAndMigrateSave<GameState>(json);

    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.revision).toBe(2);
    expect(loaded.state).toEqual(state);
  });

  it('migrates v0 saves to v1 cleanly', () => {
    const v0 = {
      schemaVersion: 0,
      savedAt: '2026-12-27T00:00:00.000Z',
      revision: 1,
      meta: {
        slotId: 'legacy',
        dynastyName: '大昌',
        eraName: '永昌',
        emperorName: '沈昭',
        year: 1,
        month: 1,
        xun: 1,
        scenarioId: 'peaceful_succession',
      },
      state: {
        schemaVersion: 1,
        rngState: 99,
        scenarioId: 'peaceful_succession',
        calendar: { year: 1, month: 1, xun: 1, turnIndex: 0 },
        imperialPower: { current: 40, cap: 90, lastYield: 8 },
        officials: {},
      },
    };

    const migrated = deserializeAndMigrateSave(JSON.stringify(v0));
    expect(migrated.schemaVersion).toBe(1);
    const st = migrated.state as Record<string, unknown>;
    expect((st.imperialPower as Record<string, unknown>).wuweiScore).toBe(0);
    expect(st.directorIdleXuns).toBe(0);
    expect(st.regency).toBeNull();
  });

  it('rejects newer schemaVersion and forbidden credential keys', () => {
    const state = createInitialState('peaceful_succession', { seed: 9 });
    const tooNew = {
      schemaVersion: 999,
      savedAt: '2026-12-27T08:00:00.000Z',
      revision: 1,
      meta: {
        slotId: 's',
        dynastyName: '大昌',
        eraName: '永昌',
        emperorName: '沈昭',
        year: 1,
        month: 1,
        xun: 1,
        scenarioId: 'peaceful_succession',
      },
      state,
    };
    expect(() => deserializeAndMigrateSave(JSON.stringify(tooNew))).toThrow(/999|高于/);

    const withKey = { ...tooNew, schemaVersion: 1, apiKey: 'sk-secret' };
    expect(() => deserializeAndMigrateSave(JSON.stringify(withKey))).toThrow(/apiKey/);
  });
});
