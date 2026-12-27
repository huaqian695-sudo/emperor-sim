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

  it('migrates v0 saves through v1 to v2 cleanly', () => {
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
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const st = migrated.state as Record<string, unknown>;
    expect(st.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect((st.imperialPower as Record<string, unknown>).wuweiScore).toBe(0);
    expect(st.directorIdleXuns).toBe(0);
    expect(st.regency).toBeNull();
  });

  it('migrates v1 saves to v2 with numeric defaults for Milestone 1.1 fields', () => {
    const v1 = {
      schemaVersion: 1,
      savedAt: '2026-12-27T05:00:00.000Z',
      revision: 3,
      meta: {
        slotId: 'p0_slot',
        dynastyName: '大昌',
        eraName: '永昌',
        emperorName: '沈昭',
        year: 2,
        month: 3,
        xun: 2,
        scenarioId: 'peaceful_succession',
      },
      state: {
        schemaVersion: 1,
        rngState: 12345,
        scenarioId: 'peaceful_succession',
        calendar: { year: 2, month: 3, xun: 2, turnIndex: 43 },
        imperialPower: { current: 55, cap: 120, lastYield: 7, wuweiScore: 10 },
        directorIdleXuns: 1,
        regency: null,
        officials: {},
        secretPolice: {
          level: 1,
          activeTargetIds: [],
          pendingTrials: [],
        },
        cabinet: {
          chiefGrandSecretaryId: 'off_personnel_1',
          grandSecretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
          approval: 75,
          lastReshuffledYear: 1,
        },
        fiscal: {
          taxRate: 0.1,
          fixedExpensesAnnual: { salaries: 90, nobleStipends: 50 },
          budgetTiers: {
            militaryPay: 2,
            publicWorks: 2,
            reliefReserve: 2,
            secretPolice: 1,
            palaceUpkeep: 2,
          },
          projectedAnnualIncome: 480,
          projectedAnnualExpense: 420,
          actualIncomeYtd: 0,
          actualRoutineExpenseYtd: 0,
          emergencyExpenseYtd: 0,
          reliefReserveRemaining: 60,
          unexplainedShortfallLastYear: 20,
          pendingBankruptcyGap: 0,
          lastAnnualCollectionLoss: 0,
          lastAnnualExpenseInflation: 0,
        },
        stats: {
          consecutiveSurplusYears: 1,
          consecutiveNoAbsentYears: 1,
          absentMonthsThisYear: 0,
          facilityUpgradesTotal: 3,
          peakGrainPrice: 1.1,
          minNationalMorale: 52,
          maxRebellionLevel: 0,
          forcedDecreesTotal: 0,
          overdraftApTotal: 0,
          monthlyCourtsHeld: 2,
          nextIdCounter: 10,
        },
      },
    };

    const migrated = deserializeAndMigrateSave<GameState>(JSON.stringify(v1));
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.state.schemaVersion).toBe(3);
    expect(migrated.state.cabinet.chiefTenureYears).toBe(1);
    expect(migrated.state.cabinet.entrenchment).toBe(0);
    expect(migrated.state.fiscal.debtAnnualService).toBe(0);
    expect(migrated.state.fiscal.debtYearsRemaining).toBe(0);
    expect(migrated.state.fiscal.palaceAssetsSoldThisYear).toBe(0);
    expect(migrated.state.fiscal.merchantLoansCount).toBe(0);
    expect(migrated.state.stats.activeGovernanceActionsThisYear).toBe(0);
    expect(migrated.state.stats.maxUsurpationStage).toBe(0);
    expect(migrated.state.stats.bankruptcyResolutionsTotal).toBe(0);
    expect(migrated.state.factions).toEqual({});
    expect(migrated.state.secretPolice.rewardCooldownUntilTurn).toEqual({});
    expect(migrated.state.secretPolice.recentConfiscationTurns).toEqual([]);
    expect(migrated.state.stats.confiscationsTotal).toBe(0);
    expect(migrated.state.stats.governorRebellionsTotal).toBe(0);
  });

  it('migrates v2 saves to v3 with faction/justice/wealth defaults', () => {
    const v2 = {
      schemaVersion: 2,
      savedAt: '2026-12-27T08:00:00.000Z',
      revision: 4,
      meta: {
        slotId: 'm1_1',
        dynastyName: '大昌',
        eraName: '永昌',
        emperorName: '沈昭',
        year: 3,
        month: 2,
        xun: 1,
        scenarioId: 'peaceful_succession',
      },
      state: {
        schemaVersion: 2,
        rngState: 555,
        scenarioId: 'peaceful_succession',
        calendar: { year: 3, month: 2, xun: 1, turnIndex: 75 },
        imperialPower: { current: 60, cap: 120, lastYield: 7, wuweiScore: 20 },
        directorIdleXuns: 0,
        regency: null,
        officials: {
          off_test: {
            id: 'off_test',
            tier: 'hot',
            post: { kind: 'ministry', ministry: 'revenue', rank: 'minister' },
            wealth: null,
          },
        },
        secretPolice: { level: 1, activeTargetIds: [], pendingTrials: [] },
        stats: { nextIdCounter: 5 },
      },
    };

    const migrated = deserializeAndMigrateSave<GameState>(JSON.stringify(v2));
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.state.factions).toEqual({});
    expect(migrated.state.secretPolice.rewardCooldownUntilTurn).toEqual({});
    expect(migrated.state.secretPolice.recentConfiscationTurns).toEqual([]);
    expect(migrated.state.stats.confiscationsTotal).toBe(0);
    expect(migrated.state.stats.governorRebellionsTotal).toBe(0);
    expect(migrated.state.officials['off_test']?.wealth?.realBalance).toBe(25);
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
