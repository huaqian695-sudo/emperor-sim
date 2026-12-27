export const SIM_CONSTANTS = {
  /** 货币单位：万两 */
  FIXED_EXPENSES_ANNUAL: {
    salaries: 90,
    nobleStipends: 50,
  },

  BUDGET_TIER_COSTS: {
    militaryPay: [60, 100, 150, 210, 280] as readonly [number, number, number, number, number],
    publicWorks: [0, 40, 80, 130, 190] as readonly [number, number, number, number, number],
    reliefReserve: [0, 30, 60, 100, 150] as readonly [number, number, number, number, number],
    secretPolice: [15, 30, 50, 75, 105] as readonly [number, number, number, number, number],
    palaceUpkeep: [25, 45, 70, 100, 135] as readonly [number, number, number, number, number],
  },

  DEFAULT_BUDGET_TIERS: {
    militaryPay: 2 as const,
    publicWorks: 2 as const,
    reliefReserve: 2 as const,
    secretPolice: 1 as const,
    palaceUpkeep: 2 as const,
  },

  TAX_RATE: {
    min: 0.06,
    max: 0.24,
    default: 0.1,
    step: 0.02,
  },

  REMITTANCE_RATE: {
    min: 0.35,
    max: 0.85,
  },

  /** 五阶层基础生活水平 */
  CLASS_BASE_LIVING_STANDARD: {
    tenant: 54,
    worker: 56,
    townsman: 58,
    landlord: 68,
    capitalist: 66,
  },

  /** 税负敏感度（相对基准税率 0.10 的差值乘数；地主因优免受损最小） */
  CLASS_TAX_SENSITIVITY: {
    tenant: 145,
    townsman: 118,
    worker: 110,
    capitalist: 90,
    landlord: 40,
  },

  /** 税率相对基准 0.10 以上额外压低生活水平 */
  TAX_BASE_PENALTY_WEIGHT: {
    tenant: 105,
    townsman: 82,
    worker: 68,
    capitalist: 58,
    landlord: 22,
  },

  /** 各阶层对 7 大物资的消费权重与物价惩罚系数 */
  CLASS_COMMODITY_WEIGHTS: {
    tenant: { grain: 0.65, salt: 0.15, cloth: 0.15, coal: 0.05, iron: 0, military: 0, silk: 0 },
    worker: { grain: 0.45, salt: 0.12, cloth: 0.15, coal: 0.2, iron: 0.08, military: 0, silk: 0 },
    townsman: { grain: 0.4, salt: 0.15, cloth: 0.2, coal: 0.15, iron: 0.05, military: 0, silk: 0.05 },
    landlord: { grain: 0.25, salt: 0.1, cloth: 0.15, coal: 0.1, iron: 0.05, military: 0, silk: 0.35 },
    capitalist: { grain: 0.2, salt: 0.1, cloth: 0.15, coal: 0.15, iron: 0.1, military: 0, silk: 0.3 },
  },

  PRICE_PENALTY_SCALE: {
    tenant: 28,
    worker: 22,
    townsman: 20,
    landlord: 10,
    capitalist: 12,
  },

  PRICE_BOUNDS: {
    min: 0.25,
    max: 1.75,
  },

  SHOCK_DECAY: 0.86,
  SHOCK_BOUNDS: {
    min: 0.5,
    max: 2.2,
  },

  /** 农业税率转银两产出系数（按人口 × 设施估算） */
  REVENUE: {
    perCapitaTenantSilver: 0.17,
    perCapitaOtherSilver: 0.105,
    workshopCommerceFactor: 3.1,
    marketCommerceFactor: 3.5,
  },

  /** 清廉度双端损耗（P0 暂记财政黑洞） */
  CORRUPTION: {
    maxCollectionLossRate: 0.12,
    maxExpenseInflationRate: 0.13,
    baseCollectionLoss: 0.01,
    baseExpenseInflation: 0.01,
  },

  /** 地方自主建设 */
  PROVINCE_BUILD: {
    baseUpgradeCost: 48,
    costPerLevel: 26,
    retainedSharePerXun: 0.015,
    wuweiSpeedBonusPerPoint: 0.0025,
    maxWuweiSpeedBonus: 0.45,
  },

  /** 高民心纯民间正反馈 */
  HIGH_MORALE: {
    threshold: 62,
    maxGrowthRatePerXun: 0.0012,
    lowMoraleFlightRatePerXun: 0.0015,
    lowMoraleThreshold: 38,
    outputBonusMax: 0.14,
  },

  /** 帝王精力与健康曲线 */
  EMPEROR: {
    apHigh: 8,
    apMid: 4,
    apLow: 1,
    healthCapMidThreshold: 50,
    healthCapLowThreshold: 20,
    restRecoveryPerAp: 0.35,
    overdraftHealthCostPerAp: 2.2,
    maxApOverdraft: 4,
    illnessBaseProb: 0.012,
    illnessLowHealthBoost: 0.05,
    ageJitterMax: 0.45,
  },

  /** 皇权点数与垂拱之治 */
  IMPERIAL_POWER: {
    baseCap: 45,
    approvalCapMultiplier: 1.05,
    minCap: 35,
    maxCap: 150,
    baseYield: 1.6,
    satisfactionYieldScale: 0.065,
    regencyYieldMultiplier: 0.4,
    wuweiMaxScore: 200,
    wuweiLoyaltyGainThreshold: 20,
    wuweiMoraleBonusMax: 2.5,
    wuweiDrainOnForceRatio: 0.9,
  },

  /** 智慧等级与观感精度 */
  WISDOM_TIERS: {
    midThreshold: 40,
    highThreshold: 70,
    low: { buckets: 3, misreadProb: 0.3 },
    mid: { buckets: 5, misreadProb: 0.15 },
    high: { buckets: 7, misreadProb: 0.05 },
  },

  /** 厂卫基础等级与监视槽位 */
  SECRET_POLICE: {
    baseSlotsByTier: [1, 2, 2, 3, 4] as readonly [number, number, number, number, number],
    centralReportIntervalXuns: 1,
    provinceReportIntervalXuns: 3,
  },

  /** 危机链一：天灾 / 加赋 → 粮价涨 → 民变 */
  CRISIS_CHAIN_1: {
    triggerGrainPrice: 1.24,
    triggerMorale: 45,
    severeMorale: 36,
    escalationCooldownXuns: 5,
    rebellionGainStage1: 0.7,
    rebellionGainStage2: 1.35,
    rebellionGainStage3: 2.2,
    rebellionDecaySafe: 4.5,
    neighborSpreadThreshold: 55,
    gameOverRebellionLevel: 95,
    droughtShockAmount: 0.44,
    reliefSilverCostStandard: 40,
    reliefGrainCostStandard: 35,
    suppressionSilverCost: 60,
    suppressionMilitaryCost: 26,
    appeasementSilverCost: 45,
    taxExemptionDurationXuns: 18,
  },

  /** 危机链四：长期休朝 / 橡皮图章 + 吏治崩坏 → 实质架空 → 权臣篡位（目标 ~10 年） */
  CRISIS_CHAIN_4: {
    stage1Threshold: 25,
    stage2Threshold: 55,
    stage3Threshold: 80,
    gameOverThreshold: 100,
    idleBaseGainPerXun: 0.24,
    tenureBonusPerYear: 0.04,
    lowIntegrityThreshold: 62,
    lowIntegrityGainScale: 0.015,
    absentCourtBonusPerMonth: 0.012,
    absentCourtBonusCap: 0.1,
    activeGovernanceDecayPerXun: 0.25,
    stage2IpYieldMult: 0.65,
    stage3IpYieldMult: 0.4,
    stage2ForceCostMult: 1.35,
    stage3ForceCostMult: 1.65,
    stage2ChiefReplaceIp: 20,
    stage3ChiefReplaceIp: 35,
    escalationCooldownXuns: 6,
  },

  /** 危机链二：督抚低忠拥兵 → 截税 → 抗旨不入京 → 谋反 */
  CRISIS_CHAIN_2: {
    stage1Loyalty: 52,
    stage2Loyalty: 42,
    stage3Loyalty: 30,
    minGarrisonThreat: 38,
    minBarracksThreat: 4,
    minLocalTreasuryThreat: 90,
    taxWithholdingRatio: 0.35,
    rebellionEscalationPerXun: 4.5,
    gameOverProgress: 100,
    suppressSilverCost: 85,
    suppressMilitaryCost: 35,
  },

  /** 热层官员家产账本与双轨奖惩 */
  WEALTH_AND_JUSTICE: {
    confiscationRecoveryRatio: 0.65,
    corruptionToWealthShare: 0.75,
    secretPoliceRewardSilver: 15,
    secretPoliceRewardIp: 8,
    secretPoliceRewardLoyalty: 10,
    secretPoliceRewardCooldownXuns: 18,
    secretPoliceConfiscateIp: 18,
    secretPoliceTrialOverrideIp: 34,
    secretPoliceTrialWrongPenaltyIp: 10,
    rabbitFoxWindowXuns: 36,
    rabbitFoxLegalBaseDrop: 2.0,
    rabbitFoxPrivateBaseDrop: 4.5,
    purgeExemptLoyaltyDrop: 18,
    purgeAllCourtLoyaltyDrop: 8,
  },

  /** 危机链三：国库告罄·强制平账五毒药 */
  BANKRUPTCY_POISONS: {
    merchantLoanSilver: 120,
    merchantLoanAnnualService: 32,
    merchantLoanYears: 5,
    sellOfficesSilver: 95,
    sellOfficesIntegrityPenalty: 5,
    sellOfficesPrestigePenalty: 4,
    extraLevySilver: 130,
    extraLevyTenantPenalty: -10,
    extraLevyTownsmanPenalty: -7,
    extraLevyGrainShock: 0.16,
    extraLevyDurationXuns: 24,
    arrearsPaySilver: 110,
    arrearsLoyaltyPenalty: 9,
    arrearsIntegrityPenalty: 7,
    arrearsGarrisonLossRatio: 0.12,
    palaceAssetsSilver: 55,
    palaceAssetsIpCost: 12,
    palaceAssetsHealthCost: 5,
    palaceAssetsMaxPerYear: 2,
  },

  /** 事件导演节奏器 */
  DIRECTOR: {
    idleXunTrigger: 3,
    retirementAgeThreshold: 65,
    birthNewsChancePerXun: 0.008,
  },

  /** 9 旬御前待办 */
  TODO_DUE_XUNS: 9,

  /** 朝会精力消耗 */
  AP_COSTS: {
    newYearCourt: 2,
    monthlyCourt: 2,
    routineEmptyCourt: 1,
    specialCourtBase: 1,
    privateAudience: 1,
    study: 2,
    martialDrill: 2,
    inspectTroops: 1,
    suburbInspection: 2,
  },
} as const;

export const CLASS_LABELS = {
  tenant: '佃农',
  landlord: '地主',
  townsman: '小市民',
  worker: '工人',
  capitalist: '大商/资本家',
} as const;

export const COMMODITY_LABELS = {
  grain: '粮食',
  military: '军用物资',
  salt: '食盐',
  iron: '铁锭',
  coal: '煤炭',
  cloth: '布匹',
  silk: '丝绸',
} as const;

export const FACILITY_LABELS = {
  irrigation: '农田水利',
  yamen: '地方衙门',
  barracks: '兵营',
  workshop: '矿冶工坊',
  market: '商埠市集',
  arsenal: '军械局',
} as const;

export const MINISTRY_LABELS = {
  personnel: '吏部',
  revenue: '户部',
  rites: '礼部',
  war: '兵部',
  justice: '刑部',
  works: '工部',
  censorate: '都察院',
} as const;

export const BUDGET_LINE_LABELS = {
  militaryPay: '军饷',
  publicWorks: '工程拨款',
  reliefReserve: '赈灾预备金',
  secretPolice: '厂卫经费',
  palaceUpkeep: '内帑宫廷',
} as const;

export const INTENT_TOKEN_LABELS = {
  appease: '安抚',
  pressure: '威压',
  promise: '许诺',
  probe: '试探',
  reason: '讲理',
} as const;
