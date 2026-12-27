import {
  SCENARIO_PEACEFUL_SUCCESSION,
  SCENARIOS,
  SIM_CONSTANTS,
  renderMemorialFallback,
} from '@emperor-sim/content';
import { CURRENT_SCHEMA_VERSION } from '@emperor-sim/shared';
import {
  type Faction,
  type GameState,
  type Official,
  type ProvinceState,
} from './types.js';
import { normalizeSeed } from '../rng/prng.js';
import { nextId, pushChronicle } from './modifiers.js';
import { recalculateLivingStandardsAndMorale } from '../economy/living-standard.js';
import { updateCommodityMarket } from '../economy/market.js';
import { computeProjectedFiscal } from '../economy/fiscal.js';
import {
  computeCabinetApproval,
  computeImperialPowerYieldAndCap,
  generateCabinetBudgetDraft,
} from '../politics/cabinet.js';
import { computeApCapFromHealthCap, computeBaseHealthCapForAge } from '../pipeline/emperor.js';

export interface CreateInitialStateOptions {
  seed?: number;
  dynastyName?: string;
  eraName?: string;
  royalSurname?: string;
  emperorName?: string;
}

export function createInitialState(
  scenarioId = 'peaceful_succession',
  options: CreateInitialStateOptions = {}
): GameState {
  const scenario = SCENARIOS[scenarioId] ?? SCENARIO_PEACEFUL_SUCCESSION;
  const rngState = normalizeSeed(options.seed ?? 20261227);

  const provinces: Record<string, ProvinceState> = {};
  for (const p of scenario.provinces) {
    provinces[p.id] = {
      id: p.id,
      name: p.name,
      travelXuns: p.travelXuns,
      governorId: null,
      governorVacuumUntilTurn: null,
      populationByClass: { ...p.populationByClass },
      livingStandardByClass: {
        tenant: 52,
        landlord: 66,
        townsman: 56,
        worker: 55,
        capitalist: 64,
      },
      morale: 54,
      garrison: p.garrison,
      localTreasury: p.localTreasury,
      remittanceRate: p.remittanceRate,
      taxExemptionUntilTurn: null,
      facilities: {
        irrigation: { ...p.facilities.irrigation },
        yamen: { ...p.facilities.yamen },
        barracks: { ...p.facilities.barracks },
        workshop: { ...p.facilities.workshop },
        market: { ...p.facilities.market },
        arsenal: { ...p.facilities.arsenal },
      },
      endowments: { ...p.endowments },
      droughtRisk: p.droughtRisk,
      priceShockMultiplier: {
        grain: 1,
        military: 1,
        salt: 1,
        iron: 1,
        coal: 1,
        cloth: 1,
        silk: 1,
      },
      neighborProvinceIds: [...p.neighborProvinceIds],
      rebellionLevel: 0,
      governorDefianceProgress: 0,
      buildProgress: 0,
    };
  }

  // Build unified official pool — HARD CONSTRAINT: NO `ambition` property!
  const officials: Record<string, Official> = {};
  for (const o of scenario.officials) {
    const post =
      o.post.kind === 'ministry'
        ? ({ kind: 'ministry', ministry: o.post.ministry, rank: o.post.rank } as const)
        : o.post.kind === 'governor'
          ? ({ kind: 'governor', provinceId: o.post.provinceId } as const)
          : ({ kind: 'none' } as const);
    const isVice = post.kind === 'ministry' && post.rank === 'vice_minister';
    const baseSalary = isVice ? 5 : 8;
    const stipend = o.publicStats.prestige >= 75 ? 2 : 1;
    const wealth =
      o.tier === 'hot'
        ? {
            realBalance: Math.round(18 + (100 - o.hiddenStats.integrity) * 1.4),
            salary: baseSalary,
            stipend,
            upkeep: baseSalary,
            grayIncomeTotal: 0,
          }
        : null;

    const off: Official = {
      id: o.id,
      name: o.name,
      originProvinceId: o.originProvinceId,
      ageYears: o.ageYears,
      socialClass: o.socialClass,
      status: o.status,
      post,
      transit: null,
      factionId: o.factionId,
      tier: o.tier,
      publicStats: { ...o.publicStats },
      hiddenStats: { ...o.hiddenStats },
      traitTags: [...o.traitTags],
      wealth,
    };
    officials[o.id] = off;
    if (off.post.kind === 'governor' && provinces[off.post.provinceId]) {
      provinces[off.post.provinceId]!.governorId = off.id;
    }
  }

  const factions: Record<string, Faction> = {};
  for (const f of scenario.factions ?? []) {
    factions[f.id] = {
      id: f.id,
      name: f.name,
      leaderId: f.leaderId,
      memberIds: [...f.memberIds],
    };
  }

  const startHealthCap = Math.round(computeBaseHealthCapForAge(scenario.emperorStartAge));
  const startApCap = computeApCapFromHealthCap(startHealthCap);
  const openingTreasuryAfterDeficit = Math.max(
    0,
    scenario.openingTreasury - scenario.openingDeficit
  );

  const state: GameState = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    rngState,
    scenarioId: scenario.id,
    difficulty: scenario.difficulty,
    dynastyName: options.dynastyName?.trim() || scenario.defaultDynastyName,
    eraName: options.eraName?.trim() || scenario.defaultEraName,
    royalSurname: options.royalSurname?.trim() || scenario.defaultRoyalSurname,
    generation: 1,

    calendar: {
      year: 1,
      month: 1,
      xun: 1,
      turnIndex: 0,
    },

    emperor: {
      name: options.emperorName?.trim() || scenario.defaultEmperorName,
      ageYears: scenario.emperorStartAge,
      ageXunRemainder: 0,
      health: startHealthCap,
      healthCap: startHealthCap,
      ap: startApCap,
      apCap: startApCap,
      apOverdraftThisXun: 0,
      wisdom: scenario.emperorStartWisdom,
      martial: scenario.emperorStartMartial,
    },
    regency: null,
    successors: scenario.successors.map((s) => ({
      ...s,
      alive: true,
    })),
    scenarioGoals: scenario.goals.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      completed: false,
      failed: false,
      progressText: '尚未开始',
    })),

    imperialPower: {
      current: 60,
      cap: 110,
      lastYield: 10,
      wuweiScore: 0,
    },

    treasury: openingTreasuryAfterDeficit,
    strategicReserves: {
      grain: scenario.openingGrainReserve,
      military: scenario.openingMilitaryReserve,
    },
    fiscal: {
      taxRate: SIM_CONSTANTS.TAX_RATE.default,
      fixedExpensesAnnual: { ...SIM_CONSTANTS.FIXED_EXPENSES_ANNUAL },
      budgetTiers: { ...SIM_CONSTANTS.DEFAULT_BUDGET_TIERS },
      projectedAnnualIncome: 0,
      projectedAnnualExpense: 0,
      actualIncomeYtd: 0,
      actualRoutineExpenseYtd: 0,
      emergencyExpenseYtd: 0,
      reliefReserveRemaining:
        SIM_CONSTANTS.BUDGET_TIER_COSTS.reliefReserve[SIM_CONSTANTS.DEFAULT_BUDGET_TIERS.reliefReserve],
      unexplainedShortfallLastYear: scenario.openingUnexplainedShortfall,
      pendingBankruptcyGap: 0,
      debtAnnualService: 0,
      debtYearsRemaining: 0,
      palaceAssetsSoldThisYear: 0,
      merchantLoansCount: 0,
      lastAnnualCollectionLoss: 0,
      lastAnnualExpenseInflation: 0,
    },
    market: {
      nationalPriceIndex: {
        grain: 1.0,
        military: 1.0,
        salt: 1.0,
        iron: 1.0,
        coal: 1.0,
        cloth: 1.0,
        silk: 1.0,
      },
      lastSupply: { grain: 0, military: 0, salt: 0, iron: 0, coal: 0, cloth: 0, silk: 0 },
      lastDemand: { grain: 0, military: 0, salt: 0, iron: 0, coal: 0, cloth: 0, silk: 0 },
    },

    provinces,
    officials,
    cabinet: {
      chiefGrandSecretaryId: scenario.initialCabinet.chiefId,
      grandSecretaryIds: [...scenario.initialCabinet.secretaryIds],
      approval: 72,
      lastReshuffledYear: 0,
      chiefTenureYears: 1,
      entrenchment: 0,
    },
    factions,
    secretPolice: {
      level: 1,
      activeTargetIds: [],
      pendingTrials: [],
      rewardCooldownUntilTurn: {},
      recentConfiscationTurns: [],
    },
    knowledge: {
      intelByOfficialId: {},
      impressionByOfficialId: {},
    },
    memorials: [],
    todos: [],
    agendaQueue: [],
    absentCourtStreak: 0,
    absentCourtAutoResolutions: 0,
    directorIdleXuns: 0,
    monthlyCourtHeldThisMonth: false,
    newYearCourt: {
      pendingStep: 'fiscal_settlement',
      settlementReport: null,
      cabinetBudgetDraft: null,
    },
    monthlyCourt: {
      active: false,
      kind: null,
      agendaIds: [],
      debatedAgendaIds: [],
      debateTranscripts: {},
    },
    stats: {
      consecutiveSurplusYears: 0,
      consecutiveNoAbsentYears: 0,
      absentMonthsThisYear: 0,
      facilityUpgradesTotal: 0,
      peakGrainPrice: 1.0,
      minNationalMorale: 100,
      maxRebellionLevel: 0,
      forcedDecreesTotal: 0,
      overdraftApTotal: 0,
      monthlyCourtsHeld: 0,
      activeGovernanceActionsThisYear: 0,
      maxUsurpationStage: 0,
      bankruptcyResolutionsTotal: 0,
      confiscationsTotal: 0,
      governorRebellionsTotal: 0,
      nextIdCounter: 1,
    },
    modifiers: [],
    decisionLog: [],
    policies: [],
    crises: [
      {
        id: 'chain_famine_revolt',
        stage: 0,
        targetId: null,
        startedTurn: null,
        lastEscalatedTurn: null,
        triggerDecisionIds: [],
      },
      {
        id: 'chain_governor_rebellion',
        stage: 0,
        targetId: null,
        startedTurn: null,
        lastEscalatedTurn: null,
        triggerDecisionIds: [],
      },
      {
        id: 'chain_bankruptcy',
        stage: 0,
        targetId: null,
        startedTurn: null,
        lastEscalatedTurn: null,
        triggerDecisionIds: [],
      },
      {
        id: 'chain_cabinet_usurpation',
        stage: 0,
        targetId: null,
        startedTurn: null,
        lastEscalatedTurn: null,
        triggerDecisionIds: [],
      },
    ],
    unlockedReformIds: [],
    triggeredInspectionEventIds: [],
    chronicle: [],
    gameOver: null,
  };

  // Initial derived calculations
  state.cabinet.approval = computeCabinetApproval(state);
  updateCommodityMarket(state);
  recalculateLivingStandardsAndMorale(state, false);
  const { cap, yieldPerXun } = computeImperialPowerYieldAndCap(state);
  state.imperialPower.cap = cap;
  state.imperialPower.lastYield = yieldPerXun;
  state.imperialPower.current = Math.round(cap * 0.62);

  const proj = computeProjectedFiscal(state, state.fiscal.taxRate, state.fiscal.budgetTiers);
  state.fiscal.projectedAnnualIncome = proj.projectedIncome;
  state.fiscal.projectedAnnualExpense = proj.projectedExpense;

  // Opening Year-0 deficit settlement report for New Year Grand Court Step 1
  state.newYearCourt.settlementReport = {
    settledYear: 0,
    projectedIncome: proj.projectedIncome,
    projectedExpense: proj.projectedIncome - 13,
    actualIncome: proj.projectedIncome - 28,
    actualRoutineExpense: proj.projectedIncome - 3,
    emergencyExpense: 0,
    unexplainedShortfall: scenario.openingUnexplainedShortfall,
    netBalance: -scenario.openingDeficit,
    reliefReturned: 0,
    treasuryBefore: scenario.openingTreasury,
    treasuryAfter: openingTreasuryAfterDeficit,
    bankruptcyGap: 0,
  };
  state.newYearCourt.cabinetBudgetDraft = generateCabinetBudgetDraft(state);

  // Opening welcome memorial (censor hinting about unexplained shortfall)
  const censor = state.officials['off_censor_1'];
  if (censor) {
    const params = { targetId: 'off_revenue_1', targetName: '户部与工部' };
    state.memorials.push({
      id: nextId(state, 'mem'),
      templateId: 'censor_corruption_hint',
      category: 'info',
      senderId: censor.id,
      createdTurn: 0,
      params,
      status: 'unread',
      renderedText: renderMemorialFallback({
        templateId: 'censor_corruption_hint',
        senderName: censor.name,
        senderTitle: '都察院左都御史',
        params,
      }),
    });
  }

  pushChronicle(
    state,
    'court',
    `${state.eraName}元年正月上旬，新君${state.emperor.name}践阼，亟开新年大朝会：先审先朝决算，次定内阁四臣，再敲定岁入岁出。`
  );

  return state;
}
