import fs from 'node:fs';
import {
  computeNationalMorale,
  computeProjectedFiscal,
  createInitialState,
  getNationalAverageGrainPrice,
  step,
  validateAnnualBudget,
  type BudgetLineKey,
  type BudgetTier,
  type GameCommand,
  type GameState,
} from '../packages/sim-core/src/index.js';
import { SIM_CONSTANTS } from '../packages/content/src/index.js';

export type StrategyName =
  | 'AlwaysAcceptCabinet'
  | 'HeavyTaxer'
  | 'WuWeiPassive'
  | 'AggressiveReformer';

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
  yearlySamples: YearlySample[];
  finalState: GameState;
}

function dispatch(state: GameState, cmd: GameCommand): GameState {
  const res = step(state, cmd);
  return res.nextState;
}

function handleNewYearCourt(state: GameState, strategy: StrategyName): GameState {
  let cur = state;

  if (cur.newYearCourt.pendingStep === 'fiscal_settlement') {
    cur = dispatch(cur, { type: 'NEW_YEAR_ACK_SETTLEMENT' });
  }

  if (cur.newYearCourt.pendingStep === 'cabinet_formation') {
    if (strategy === 'AggressiveReformer') {
      // Push non-landlord reformers into cabinet to test approval/IP tension
      cur = dispatch(cur, {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: 'off_censor_2', // townsman
        secretaryIds: ['off_revenue_2', 'off_works_2', 'off_rites_1'], // capitalist, worker, landlord
      });
    } else {
      cur = dispatch(cur, {
        type: 'NEW_YEAR_FORM_CABINET',
        chiefId: cur.cabinet.chiefGrandSecretaryId ?? 'off_personnel_1',
        secretaryIds:
          cur.cabinet.grandSecretaryIds.length === 3
            ? (cur.cabinet.grandSecretaryIds as [string, string, string])
            : ['off_revenue_1', 'off_rites_1', 'off_war_1'],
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

  for (let x = 0; x < maxXuns && state.gameOver === null; x += 1) {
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

    // AggressiveReformer pushes anti-corruption edicts & overdraws AP periodically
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
      while (state.emperor.ap >= 2 && state.gameOver === null) {
        state = dispatch(state, { type: 'EMPEROR_ACTIVITY', activity: 'study' });
      }
      if (
        state.calendar.month % 3 === 0 &&
        state.calendar.xun === 2 &&
        state.emperor.apOverdraftThisXun < 2
      ) {
        const od = step(state, { type: 'EMPEROR_ACTIVITY', activity: 'martial_drill' });
        if (od.ok) state = od.nextState;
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
  }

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
  ];
  const seeds = [1001, 2002, 3003];

  const allSummaries: RunSummary[] = [];
  for (const strategy of strategies) {
    for (const seed of seeds) {
      allSummaries.push(runStrategySimulation(strategy, seed, 20));
    }
  }

  console.log('\n=== 《御极录》P0 无头数值试跑汇总（承平继位 × 3 种子 × 20 年） ===\n');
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
