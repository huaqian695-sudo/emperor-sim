export type SocialClass = 'tenant' | 'landlord' | 'townsman' | 'worker' | 'capitalist';
export type CommodityId = 'grain' | 'military' | 'salt' | 'iron' | 'coal' | 'cloth' | 'silk';
export type FacilityId = 'irrigation' | 'yamen' | 'barracks' | 'workshop' | 'market' | 'arsenal';
export type MinistryId =
  | 'personnel'
  | 'revenue'
  | 'rites'
  | 'war'
  | 'justice'
  | 'works'
  | 'censorate';
export type DifficultyId = 'mild' | 'standard' | 'hardcore';
export type IntentToken = 'appease' | 'pressure' | 'promise' | 'probe' | 'reason';
export type BudgetTier = 0 | 1 | 2 | 3 | 4;
export type BankruptcyPoisonId =
  | 'merchant_loan'
  | 'sell_offices'
  | 'extra_levy'
  | 'arrears_pay'
  | 'sell_palace_assets';
export type OfficialPunishmentSeverity =
  | 'demote'
  | 'dismiss'
  | 'exile'
  | 'confiscate'
  | 'execute'
  | 'purge_nine_clans';
export type BudgetLineKey =
  | 'militaryPay'
  | 'publicWorks'
  | 'reliefReserve'
  | 'secretPolice'
  | 'palaceUpkeep';

export const SOCIAL_CLASSES: readonly SocialClass[] = [
  'tenant',
  'landlord',
  'townsman',
  'worker',
  'capitalist',
];

export const COMMODITIES: readonly CommodityId[] = [
  'grain',
  'military',
  'salt',
  'iron',
  'coal',
  'cloth',
  'silk',
];

export const FACILITIES: readonly FacilityId[] = [
  'irrigation',
  'yamen',
  'barracks',
  'workshop',
  'market',
  'arsenal',
];

export const MINISTRIES: readonly MinistryId[] = [
  'personnel',
  'revenue',
  'rites',
  'war',
  'justice',
  'works',
  'censorate',
];

export const BUDGET_LINE_KEYS: readonly BudgetLineKey[] = [
  'militaryPay',
  'publicWorks',
  'reliefReserve',
  'secretPolice',
  'palaceUpkeep',
];

export interface GameState {
  schemaVersion: number;
  rngState: number;
  scenarioId: string;
  difficulty: DifficultyId;
  dynastyName: string;
  eraName: string;
  royalSurname: string;
  generation: number;

  calendar: {
    year: number;
    month: number; // 1..12
    xun: 1 | 2 | 3;
    turnIndex: number;
  };

  emperor: EmperorState;
  regency: RegencyState | null;
  successors: SuccessorSummary[];
  scenarioGoals: ScenarioGoalProgress[];

  imperialPower: {
    current: number;
    cap: number;
    lastYield: number;
    wuweiScore: number;
  };

  treasury: number; // 单位：万两
  strategicReserves: {
    grain: number; // 太仓战略粮储备
    military: number; // 武库军用物资储备
  };
  fiscal: FiscalState;
  market: CommodityMarket;

  provinces: Record<string, ProvinceState>;
  officials: Record<string, Official>; // 统一官员池（严禁含 ambition 字段）
  cabinet: CabinetState;
  factions: Record<string, Faction>;
  secretPolice: {
    level: number;
    activeTargetIds: string[];
    pendingTrials: PendingTrial[];
    rewardCooldownUntilTurn: Record<string, number>;
    recentConfiscationTurns: number[];
  };

  knowledge: {
    intelByOfficialId: Record<string, IntelRecord>;
    impressionByOfficialId: Record<string, ImpressionRecord>;
  };

  memorials: Memorial[];
  todos: TodoItem[];
  agendaQueue: AgendaItem[];
  absentCourtStreak: number;
  absentCourtAutoResolutions: number;
  directorIdleXuns: number;
  monthlyCourtHeldThisMonth: boolean;
  newYearCourt: NewYearCourtState;
  monthlyCourt: MonthlyCourtState;

  /** 年度连续盈余/无休朝统计（供剧本阶段目标判定） */
  stats: {
    consecutiveSurplusYears: number;
    consecutiveNoAbsentYears: number;
    absentMonthsThisYear: number;
    facilityUpgradesTotal: number;
    peakGrainPrice: number;
    minNationalMorale: number;
    maxRebellionLevel: number;
    forcedDecreesTotal: number;
    overdraftApTotal: number;
    monthlyCourtsHeld: number;
    activeGovernanceActionsThisYear: number;
    maxUsurpationStage: number;
    bankruptcyResolutionsTotal: number;
    confiscationsTotal: number;
    governorRebellionsTotal: number;
    nextIdCounter: number;
  };

  modifiers: Modifier[];
  decisionLog: DecisionRecord[];
  policies: ActivePolicy[];
  crises: CrisisState[];
  unlockedReformIds: string[];
  triggeredInspectionEventIds?: string[];
  chronicle: ChronicleEntry[];
  gameOver: GameOverState | null;
}

export interface EmperorState {
  name: string;
  ageYears: number;
  ageXunRemainder: number; // 0..35
  health: number;
  healthCap: number;
  ap: number;
  apCap: number; // 8 / 4 / 1
  apOverdraftThisXun: number;
  wisdom: number;
  martial: number;
}

export interface RegencyState {
  regentType: 'empress_dowager' | 'grand_minister';
  regentOfficialId: string | null;
  startedTurn: number;
  endAgeYears: number;
  powerTransferCrisisTriggered: boolean;
}

export interface SuccessorSummary {
  id: string;
  name: string;
  relation: 'heir_legitimate' | 'son' | 'brother';
  ageYears: number;
  alive: boolean;
  wisdom: number;
  martial: number;
}

export interface ScenarioGoalProgress {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  failed: boolean;
  progressText: string;
}

export interface ProvinceState {
  id: string;
  name: string;
  travelXuns: number; // 1..4 旬入京耗时
  governorId: string | null;
  governorVacuumUntilTurn: number | null;
  populationByClass: Record<SocialClass, number>; // 单位：万人
  livingStandardByClass: Record<SocialClass, number>;
  morale: number;
  garrison: number; // 单位：千人
  localTreasury: number; // 万两
  remittanceRate: number; // 中央起运比例 0.35..0.85
  taxExemptionUntilTurn: number | null;
  facilities: Record<FacilityId, { level: number; cap: number }>;
  endowments: Record<CommodityId, number>; // 资源禀赋产出倍率
  droughtRisk: number; // 0..1 旱涝倾向
  priceShockMultiplier: Record<CommodityId, number>;
  neighborProvinceIds: string[];
  rebellionLevel: number; // 0..100
  governorDefianceProgress?: number; // 0..100 督抚抗旨/谋反进度
  buildProgress: number; // 地方自建进度积攒
}

export type OfficialPost =
  | { kind: 'ministry'; ministry: MinistryId; rank: 'minister' | 'vice_minister' }
  | { kind: 'governor'; provinceId: string }
  | { kind: 'none' };

/**
 * 统一官员模型（京官、督抚、储备库、致仕共用）。
 * 硬约束：严禁存在 `ambition`（野心）字段！
 */
export interface Official {
  id: string;
  name: string;
  originProvinceId: string;
  ageYears: number;
  socialClass: SocialClass;
  status: 'active' | 'reserve' | 'awaiting_trial' | 'in_transit' | 'retired' | 'exiled' | 'dead';
  post: OfficialPost;
  transit: { purpose: 'summon' | 'dispatch'; targetId: string; arriveTurn: number } | null;
  factionId: string | null;
  tier: 'hot' | 'cold';
  publicStats: { admin: number; military: number; intrigue: number; prestige: number };
  hiddenStats: { loyalty: number; integrity: number }; // 严禁直接注入 Prompt
  traitTags: string[];
  /** 热层官员个人家产账本（冷层储备库置 null） */
  wealth: {
    realBalance: number;
    salary: number;
    stipend: number;
    upkeep: number;
    grayIncomeTotal: number;
  } | null;
}

export interface CabinetState {
  chiefGrandSecretaryId: string | null;
  grandSecretaryIds: string[];
  approval: number;
  lastReshuffledYear: number;
  chiefTenureYears: number;
  /** 内部架空累积度（0..100），不直接作为进度条暴露给玩家 */
  entrenchment: number;
}

export interface Faction {
  id: string;
  name: string;
  leaderId: string | null;
  memberIds: string[];
}

export interface PendingTrial {
  id: string;
  officialId: string;
  seizedSilver: number;
  refundIp: number;
  previousPost: OfficialPost;
  createdTurn: number;
}

export interface FiscalSettlementReport {
  settledYear: number;
  projectedIncome: number;
  projectedExpense: number;
  actualIncome: number;
  actualRoutineExpense: number;
  emergencyExpense: number;
  unexplainedShortfall: number;
  netBalance: number;
  reliefReturned: number;
  treasuryBefore: number;
  treasuryAfter: number;
  bankruptcyGap: number;
}

export interface CabinetBudgetDraft {
  budgetTiers: Record<BudgetLineKey, BudgetTier>;
  taxRate: number;
  qualityTag: 'optimal' | 'conservative' | 'biased' | 'sloppy';
}

export interface NewYearCourtState {
  pendingStep: null | 'fiscal_settlement' | 'cabinet_formation' | 'budget_and_tax';
  settlementReport: FiscalSettlementReport | null;
  cabinetBudgetDraft: CabinetBudgetDraft | null;
}

export interface DebateLine {
  speakerId: string;
  speakerName: string;
  speakerTitle: string;
  stance: 'support' | 'oppose' | 'neutral';
  text: string;
}

export interface MonthlyCourtState {
  active: boolean;
  kind: 'monthly' | 'routine_empty' | 'special' | null;
  agendaIds: string[];
  debatedAgendaIds: string[];
  debateTranscripts: Record<string, DebateLine[]>;
}

export interface FiscalState {
  taxRate: number;
  fixedExpensesAnnual: { salaries: number; nobleStipends: number };
  budgetTiers: Record<BudgetLineKey, BudgetTier>;
  projectedAnnualIncome: number;
  projectedAnnualExpense: number;
  actualIncomeYtd: number;
  actualRoutineExpenseYtd: number;
  emergencyExpenseYtd: number;
  reliefReserveRemaining: number;
  unexplainedShortfallLastYear: number;
  pendingBankruptcyGap: number;
  debtAnnualService: number;
  debtYearsRemaining: number;
  palaceAssetsSoldThisYear: number;
  merchantLoansCount: number;
  /** 仅用于年末决算拆分，不直接展示在预算界面 */
  lastAnnualCollectionLoss: number;
  lastAnnualExpenseInflation: number;
}

export interface CommodityMarket {
  nationalPriceIndex: Record<CommodityId, number>;
  lastSupply: Record<CommodityId, number>;
  lastDemand: Record<CommodityId, number>;
}

export interface IntelRecord {
  officialId: string;
  updatedAtTurn: number;
  loyalty: number;
  integrity: number;
  wealthBalance: number | null;
  priceInflationRatio: number | null;
  secretFactionId: string | null;
  evidenceTags: string[];
}

export interface ImpressionRecord {
  officialId: string;
  observedAtTurn: number;
  wisdomTierAtObservation: 'low' | 'mid' | 'high';
  loyaltyBucket: number;
  loyaltyLabel: string;
  integrityBucket?: number;
  integrityLabel?: string;
  suspectedFactionId?: string | null;
}

export interface Memorial {
  id: string;
  templateId: string;
  category: 'info' | 'request';
  senderId: string;
  createdTurn: number;
  params: Record<string, string | number>;
  status: 'unread' | 'filed' | 'rejected' | 'approved' | 'expired';
  renderedText?: string;
}

export type CompletionPredicate =
  | { type: 'agenda_created'; templateId: string; targetId?: string }
  | { type: 'agenda_passed'; templateId: string; targetId?: string }
  | { type: 'official_removed'; officialId: string }
  | { type: 'tax_exemption_granted'; provinceId: string }
  | { type: 'reserve_dispatched'; resource: 'grain' | 'silver'; provinceId: string };

export interface TodoItem {
  id: string;
  sourceMemorialId: string;
  requesterId: string;
  templateId: string;
  params: Record<string, string | number>;
  createdTurn: number;
  dueTurn: number;
  completionPredicate: CompletionPredicate;
  status: 'active' | 'completed' | 'overdue' | 'cancelled';
}

export interface AgendaItem {
  id: string;
  templateId: string;
  scope: 'routine' | 'major_state';
  origin: 'memorial' | 'official' | 'faction' | 'crisis' | 'emperor' | 'trial_review';
  proposerId: string | null;
  params: Record<string, string | number>;
  cabinetDraft: {
    optionId: string;
    numericLevel: number;
    qualityTag: 'optimal' | 'conservative' | 'biased' | 'sloppy';
  };
  createdTurn: number;
}

export type ModifierTarget =
  | { kind: 'living_standard'; provinceId: string; socialClass: SocialClass }
  | { kind: 'province_morale'; provinceId: string }
  | { kind: 'commodity_shock'; provinceId: string; commodity: CommodityId }
  | { kind: 'fiscal_income' }
  | { kind: 'cabinet_approval' };

export interface Modifier {
  id: string;
  target: ModifierTarget;
  delta: number;
  sourceType: 'tax' | 'price' | 'facility' | 'policy' | 'decision' | 'event' | 'intent' | 'wuwei';
  sourceId: string;
  label: string;
  createdTurn: number;
  expiresTurn: number | null;
}

export interface DecisionRecord {
  id: string;
  turnIndex: number;
  kind: string;
  summary: string;
  intentToken?: IntentToken;
  affectedIds: string[];
  causeDecisionIds: string[];
  impactScore: number;
}

export interface ActivePolicy {
  id: string;
  templateId: string;
  name: string;
  startedTurn: number;
  expiresTurn: number | null;
}

export interface CrisisState {
  id:
    | 'chain_famine_revolt'
    | 'chain_governor_rebellion'
    | 'chain_bankruptcy'
    | 'chain_cabinet_usurpation'
    | 'border_threat';
  stage: number;
  targetId: string | null;
  startedTurn: number | null;
  lastEscalatedTurn: number | null;
  triggerDecisionIds: string[];
}

export interface ChronicleEntry {
  id: string;
  turnIndex: number;
  year: number;
  month: number;
  xun: 1 | 2 | 3;
  kind: 'court' | 'memorial' | 'crisis' | 'fiscal' | 'spy' | 'emperor' | 'province' | 'year_summary';
  text: string;
}

export interface GameOverState {
  reason: 'peasant_rebellion' | 'official_rebellion' | 'foreign_conquest' | 'dynasty_extinct';
  turnIndex: number;
  year: number;
  summary: string;
  templeName: string;
}

export type GameCommand =
  | { type: 'END_XUN' }
  | { type: 'FAST_FORWARD'; maxXuns?: number }
  | { type: 'NEW_YEAR_ACK_SETTLEMENT' }
  | {
      type: 'NEW_YEAR_FORM_CABINET';
      chiefId: string;
      secretaryIds: [string, string, string];
    }
  | {
      type: 'NEW_YEAR_SET_BUDGET_AND_TAX';
      decision: 'adopt' | 'modify' | 'veto';
      budgetTiers: Record<BudgetLineKey, BudgetTier>;
      taxRate: number;
      remittanceOverrides?: Record<string, number>;
    }
  | {
      type: 'RESOLVE_MEMORIAL';
      memorialId: string;
      action: 'file' | 'vermilion_note' | 'reject' | 'approve' | 'summon';
      intentToken?: IntentToken;
      noteText?: string;
    }
  | { type: 'ASSIGN_SPY'; officialId: string }
  | { type: 'UNASSIGN_SPY'; officialId: string }
  | { type: 'OPEN_MONTHLY_COURT'; mode: 'normal' | 'routine_empty' }
  | { type: 'OPEN_SPECIAL_COURT'; agendaIds: string[] }
  | { type: 'CLOSE_COURT' }
  | {
      type: 'RESOLVE_AGENDA';
      agendaId: string;
      resolution: 'adopt' | 'shelve' | 'modify' | 'veto';
      modifiedLevel?: number;
      intentToken?: IntentToken;
      edictNote?: string;
    }
  | {
      type: 'PROPOSE_EDICT';
      templateId: string;
      targetId?: string;
      numericLevel?: number;
      forceIfOpposed: boolean;
      intentToken?: IntentToken;
      edictNote?: string;
    }
  | {
      type: 'PRIVATE_AUDIENCE';
      officialId: string;
      intentToken: IntentToken;
      messageText?: string;
    }
  | {
      type: 'EMPEROR_ACTIVITY';
      activity: 'study' | 'martial_drill' | 'inspect_troops' | 'suburb_inspection';
    }
  | {
      type: 'APPOINT_OFFICIAL';
      officialId: string;
      targetPost: OfficialPost;
    }
  | { type: 'RESOLVE_BANKRUPTCY'; poison: BankruptcyPoisonId }
  | { type: 'SECRET_POLICE_REWARD'; officialId: string }
  | { type: 'SECRET_POLICE_CONFISCATE'; officialId: string }
  | {
      type: 'COURT_PUNISH_OFFICIAL';
      officialId: string;
      severity: OfficialPunishmentSeverity;
      exemptedIds?: string[];
      forceIfOpposed: boolean;
      intentToken?: IntentToken;
    };

export interface DomainEvent {
  type: string;
  summary: string;
  data?: Record<string, unknown>;
}

export interface UiHint {
  kind: 'info' | 'warning' | 'danger' | 'success';
  message: string;
}

export interface StepResult {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  nextState: GameState;
  domainEvents: DomainEvent[];
  uiHints: UiHint[];
}

export type ImpactArrow = 'up2' | 'up' | 'flat' | 'down' | 'down2';
export type Confidence = 'high' | 'medium' | 'low';

export interface DecisionPreview {
  imperialPowerCost: number;
  indicators: Array<{ key: string; label: string; arrow: ImpactArrow }>;
  confidence: Confidence;
  notes: string[];
}

export interface NarrativeContext {
  scene: string;
  calendarLabel: string;
  dynastyLabel: string;
  macroSnapshot: {
    treasury: number;
    nationalMorale: number;
    cabinetApproval: number;
    grainPriceIndex: number;
    activeCrisisStages: Array<{ id: string; stage: number; targetId: string | null }>;
  };
  recentChronicle: string[];
  participants: Array<{
    officialId: string;
    name: string;
    socialClass: SocialClass;
    postLabel: string;
    factionId: string | null;
    publicStats: { admin: number; military: number; intrigue: number; prestige: number };
    traitTags: string[];
    performanceDirective: string;
  }>;
  intentToken?: IntentToken;
  playerNote?: string;
}

export interface CausalChainEntry {
  decisionId: string;
  turnIndex: number;
  year: number;
  month: number;
  xun: 1 | 2 | 3;
  summary: string;
  impactScore: number;
  chainDescription: string;
}
