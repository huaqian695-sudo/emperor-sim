import { AGENDA_TEMPLATES, PROPOSAL_TEMPLATES, SIM_CONSTANTS } from '@emperor-sim/content';
import {
  BUDGET_LINE_KEYS,
  SOCIAL_CLASSES,
  type AgendaItem,
  type BudgetLineKey,
  type BudgetTier,
  type CabinetBudgetDraft,
  type GameState,
  type MinistryId,
  type Official,
  type SocialClass,
} from '../state/types.js';
import { sumModifiersForTarget } from '../state/modifiers.js';
import {
  getUsurpationStage,
  hasChiefBlackmailIntel,
} from '../crises/chain-usurpation.js';
import { clamp } from '../economy/market.js';
import { computeNationalClassLivingStandard } from '../economy/living-standard.js';
import { computeProjectedFiscal, validateAnnualBudget } from '../economy/fiscal.js';

export function getActiveOfficials(state: Readonly<GameState>): Official[] {
  return Object.values(state.officials).filter(
    (o) => o.status === 'active' || o.status === 'in_transit'
  );
}

export function getActiveClassRatios(state: Readonly<GameState>): Record<SocialClass, number> {
  const counts: Record<SocialClass, number> = {
    tenant: 0,
    landlord: 0,
    townsman: 0,
    worker: 0,
    capitalist: 0,
  };
  const active = getActiveOfficials(state);
  for (const off of active) {
    counts[off.socialClass] += 1;
  }
  const total = Math.max(1, active.length);
  const ratios: Record<SocialClass, number> = {
    tenant: counts.tenant / total,
    landlord: counts.landlord / total,
    townsman: counts.townsman / total,
    worker: counts.worker / total,
    capitalist: counts.capitalist / total,
  };
  return ratios;
}

export function getCabinetOfficials(state: Readonly<GameState>): {
  chief: Official | null;
  secretaries: Official[];
} {
  const chief = state.cabinet.chiefGrandSecretaryId
    ? (state.officials[state.cabinet.chiefGrandSecretaryId] ?? null)
    : null;
  const secretaries: Official[] = [];
  for (const id of state.cabinet.grandSecretaryIds) {
    const off = state.officials[id];
    if (off) secretaries.push(off);
  }
  return { chief, secretaries };
}

/**
 * 部门入阁加成：首辅 +20%，其余 3 位大学士各 +10%。
 */
export function computeMinistryBonus(state: Readonly<GameState>, ministry: MinistryId): number {
  const { chief, secretaries } = getCabinetOfficials(state);
  if (chief && chief.post.kind === 'ministry' && chief.post.ministry === ministry) {
    return 0.2;
  }
  for (const sec of secretaries) {
    if (sec.post.kind === 'ministry' && sec.post.ministry === ministry) {
      return 0.1;
    }
  }
  return 0;
}

/**
 * P0/P1a 简化口径：内阁拥戴度暂仅按在朝官员阶层比例（+ 声望与修正栈）计算。
 */
export function computeCabinetApproval(
  state: Readonly<GameState>,
  chiefId?: string | null,
  secretaryIds?: readonly string[]
): number {
  const ratios = getActiveClassRatios(state);
  const cId = chiefId === undefined ? state.cabinet.chiefGrandSecretaryId : chiefId;
  const sIds = secretaryIds === undefined ? state.cabinet.grandSecretaryIds : secretaryIds;

  const chief = cId ? state.officials[cId] : undefined;
  const secs = sIds
    .map((id) => state.officials[id])
    .filter((o): o is Official => o !== undefined);

  const hasFactions = Object.keys(state.factions).length > 0;
  const activeAll = getActiveOfficials(state);

  const memberScore = (off: Official): number => {
    const classAlignment = ratios[off.socialClass]; // e.g., 0.75 for landlord
    let factionBonus = 0;
    if (hasFactions && off.factionId && activeAll.length > 0) {
      const sameFacCount = activeAll.filter((o) => o.factionId === off.factionId).length;
      factionBonus = (sameFacCount / activeAll.length - 0.15) * 18;
    }
    return 35 + classAlignment * 52 + off.publicStats.prestige * 0.22 + factionBonus;
  };

  let raw = 55;
  if (chief && secs.length > 0) {
    const chiefScore = memberScore(chief);
    const secAvg = secs.reduce((acc, s) => acc + memberScore(s), 0) / secs.length;
    raw = chiefScore * 0.5 + secAvg * 0.5;
  } else if (chief) {
    raw = memberScore(chief);
  }

  const mod = sumModifiersForTarget(state, { kind: 'cabinet_approval' });
  return Math.round(clamp(raw + mod, 15, 100) * 10) / 10;
}

/**
 * 皇权点数上限由内阁拥戴度决定；每旬产量由在朝官员的阶层满意度决定。
 */
export function computeImperialPowerYieldAndCap(state: Readonly<GameState>): {
  cap: number;
  yieldPerXun: number;
} {
  const cap = Math.round(
    clamp(
      SIM_CONSTANTS.IMPERIAL_POWER.baseCap +
        state.cabinet.approval * SIM_CONSTANTS.IMPERIAL_POWER.approvalCapMultiplier,
      SIM_CONSTANTS.IMPERIAL_POWER.minCap,
      SIM_CONSTANTS.IMPERIAL_POWER.maxCap
    )
  );

  const ratios = getActiveClassRatios(state);
  const classLs = computeNationalClassLivingStandard(state);
  let weightedSatisfaction = 0;
  for (const cls of SOCIAL_CLASSES) {
    weightedSatisfaction += ratios[cls] * classLs[cls];
  }

  let yieldPerXun =
    SIM_CONSTANTS.IMPERIAL_POWER.baseYield +
    weightedSatisfaction * SIM_CONSTANTS.IMPERIAL_POWER.satisfactionYieldScale;

  if (state.regency !== null) {
    yieldPerXun *= SIM_CONSTANTS.IMPERIAL_POWER.regencyYieldMultiplier;
  }

  const usurpStage = getUsurpationStage(state);
  if (usurpStage >= 3) {
    yieldPerXun *= SIM_CONSTANTS.CRISIS_CHAIN_4.stage3IpYieldMult;
  } else if (usurpStage === 2) {
    yieldPerXun *= SIM_CONSTANTS.CRISIS_CHAIN_4.stage2IpYieldMult;
  }

  return {
    cap,
    yieldPerXun: Math.round(yieldPerXun * 10) / 10,
  };
}

export function applyImperialPowerTick(state: GameState): void {
  state.cabinet.approval = computeCabinetApproval(state);
  const { cap, yieldPerXun } = computeImperialPowerYieldAndCap(state);
  state.imperialPower.cap = cap;
  state.imperialPower.lastYield = yieldPerXun;

  const usurpStage = getUsurpationStage(state);
  const total = state.imperialPower.current + yieldPerXun;
  if (total > cap) {
    const overflow = total - cap;
    state.imperialPower.current = cap;
    // 架空危机期间（stage >= 1），溢出不再转入垂拱之治
    if (usurpStage === 0) {
      state.imperialPower.wuweiScore = Math.min(
        SIM_CONSTANTS.IMPERIAL_POWER.wuweiMaxScore,
        Math.round((state.imperialPower.wuweiScore + overflow) * 10) / 10
      );
    }
  } else {
    state.imperialPower.current = Math.round(total * 10) / 10;
  }

  // 「垂拱之治」被动增益：全朝忠诚缓升（上限 86，避免顶死 100）
  if (state.imperialPower.wuweiScore >= SIM_CONSTANTS.IMPERIAL_POWER.wuweiLoyaltyGainThreshold) {
    const ratio = state.imperialPower.wuweiScore / SIM_CONSTANTS.IMPERIAL_POWER.wuweiMaxScore;
    const gain = 0.02 + ratio * 0.04;
    for (const off of Object.values(state.officials)) {
      if (off.status === 'active' && off.hiddenStats.loyalty < 86) {
        off.hiddenStats.loyalty = Math.min(
          86,
          Math.round((off.hiddenStats.loyalty + gain) * 100) / 100
        );
      }
    }
  }
}

export function consumeImperialPower(state: GameState, cost: number, isForceful: boolean): boolean {
  if (cost <= 0) return true;
  if (state.imperialPower.current < cost) return false;
  state.imperialPower.current = Math.round((state.imperialPower.current - cost) * 10) / 10;

  if (isForceful && state.imperialPower.wuweiScore > 0) {
    const drain = cost * SIM_CONSTANTS.IMPERIAL_POWER.wuweiDrainOnForceRatio;
    state.imperialPower.wuweiScore = Math.max(
      0,
      Math.round((state.imperialPower.wuweiScore - drain) * 10) / 10
    );
  }
  return true;
}

export function getCabinetWeightedStats(state: Readonly<GameState>): {
  admin: number;
  loyalty: number;
  integrity: number;
} {
  const { chief, secretaries } = getCabinetOfficials(state);
  if (!chief) return { admin: 65, loyalty: 65, integrity: 65 };
  if (secretaries.length === 0) {
    return {
      admin: chief.publicStats.admin,
      loyalty: chief.hiddenStats.loyalty,
      integrity: chief.hiddenStats.integrity,
    };
  }
  const secAdmin = secretaries.reduce((a, s) => a + s.publicStats.admin, 0) / secretaries.length;
  const secLoy = secretaries.reduce((a, s) => a + s.hiddenStats.loyalty, 0) / secretaries.length;
  const secInt = secretaries.reduce((a, s) => a + s.hiddenStats.integrity, 0) / secretaries.length;

  return {
    admin: chief.publicStats.admin * 0.5 + secAdmin * 0.5,
    loyalty: chief.hiddenStats.loyalty * 0.5 + secLoy * 0.5,
    integrity: chief.hiddenStats.integrity * 0.5 + secInt * 0.5,
  };
}

export function computeCabinetDraft(
  state: Readonly<GameState>,
  agenda: Pick<AgendaItem, 'templateId' | 'params'>
): AgendaItem['cabinetDraft'] {
  const tpl = AGENDA_TEMPLATES[agenda.templateId];
  const stats = getCabinetWeightedStats(state);
  const highAdmin = stats.admin >= 72;
  const highLoyalty = stats.loyalty >= 68;

  const qualityTag: AgendaItem['cabinetDraft']['qualityTag'] =
    getUsurpationStage(state) >= 2
      ? 'biased'
      : highAdmin
        ? highLoyalty
          ? 'optimal'
          : 'biased'
        : highLoyalty
          ? 'conservative'
          : 'sloppy';

  const options = tpl?.options ?? [{ optionId: 'default', label: '照议推行', numericLevel: 1 }];
  let picked = options[0]!;
  if (options.length >= 2) {
    if (qualityTag === 'optimal') {
      picked = options[Math.min(1, options.length - 1)]!;
    } else if (qualityTag === 'biased') {
      picked =
        agenda.templateId === 'rectify_corruption_audit' ||
        agenda.templateId === 'provincial_tax_exemption' ||
        agenda.templateId === 'dismiss_senior_official'
          ? options[0]!
          : options[options.length - 1]!;
    } else if (qualityTag === 'conservative') {
      picked = options[0]!;
    } else {
      picked = options[0]!;
    }
  }

  if (agenda.templateId === 'review_secret_police_trial') {
    const targetId = String(agenda.params.targetId ?? '');
    const target = state.officials[targetId];
    const intel = target ? state.knowledge.intelByOfficialId[target.id] : undefined;
    const { chief, secretaries } = getCabinetOfficials(state);
    const cabFactions = new Set(
      [chief, ...secretaries].filter((o): o is Official => o !== null).map((o) => o.factionId)
    );
    const sameFacAsCabinet =
      target?.factionId !== null &&
      target?.factionId !== undefined &&
      cabFactions.has(target.factionId);
    const clearlyCorrupt = (intel?.integrity ?? 100) < 55 || (target?.hiddenStats.integrity ?? 100) < 55;
    const pickedOpt =
      clearlyCorrupt && !sameFacAsCabinet && options.length >= 2 ? options[1]! : options[0]!;
    return {
      optionId: pickedOpt.optionId,
      numericLevel: pickedOpt.numericLevel,
      qualityTag: sameFacAsCabinet ? 'biased' : qualityTag,
    };
  }

  return {
    optionId: picked.optionId,
    numericLevel: picked.numericLevel,
    qualityTag,
  };
}

export function generateCabinetBudgetDraft(state: Readonly<GameState>): CabinetBudgetDraft {
  const stats = getCabinetWeightedStats(state);
  const highAdmin = stats.admin >= 72;
  const highLoyalty = stats.loyalty >= 68;
  const qualityTag: CabinetBudgetDraft['qualityTag'] =
    getUsurpationStage(state) >= 2
      ? 'biased'
      : highAdmin
        ? highLoyalty
          ? 'optimal'
          : 'biased'
        : highLoyalty
          ? 'conservative'
          : 'sloppy';

  // Start from current taxRate & balanced tiers
  let taxRate = clamp(
    state.fiscal.taxRate,
    SIM_CONSTANTS.TAX_RATE.min,
    SIM_CONSTANTS.TAX_RATE.max
  );
  const budgetTiers: Record<BudgetLineKey, BudgetTier> = {
    militaryPay: 2,
    publicWorks: qualityTag === 'biased' ? 3 : 2,
    reliefReserve: qualityTag === 'optimal' ? 2 : 1,
    secretPolice: qualityTag === 'biased' ? 0 : 1,
    palaceUpkeep: 2,
  };

  // Ensure the cabinet draft obeys the hard budget constraint with a realistic ~18% safety buffer
  // so routine dual-end corruption does not immediately bankrupt a compliant emperor
  const trimOrder: BudgetLineKey[] = [
    'publicWorks',
    'palaceUpkeep',
    'reliefReserve',
    'militaryPay',
    'secretPolice',
  ];
  let safety = 0;
  while (safety < 25) {
    const { projectedIncome, projectedExpense } = computeProjectedFiscal(state, taxRate, budgetTiers);
    if (
      validateAnnualBudget(projectedIncome, projectedExpense) &&
      projectedIncome - projectedExpense >= Math.max(145, projectedIncome * 0.2)
    ) {
      break;
    }
    let trimmed = false;
    for (const k of trimOrder) {
      if (budgetTiers[k] > 0) {
        budgetTiers[k] = (budgetTiers[k] - 1) as BudgetTier;
        trimmed = true;
        break;
      }
    }
    if (!trimmed) break;
    safety += 1;
  }

  // 若五项皆归零仍不敷固定开销，内阁票拟尝试逐步上调税率以凑足合法预算
  while (taxRate < SIM_CONSTANTS.TAX_RATE.max) {
    const { projectedIncome, projectedExpense } = computeProjectedFiscal(state, taxRate, budgetTiers);
    if (validateAnnualBudget(projectedIncome, projectedExpense)) break;
    taxRate = Math.min(
      SIM_CONSTANTS.TAX_RATE.max,
      Math.round((taxRate + SIM_CONSTANTS.TAX_RATE.step) * 100) / 100
    );
  }

  // If still generous headroom and high-admin optimal cabinet, bump relief or works by 1
  if (qualityTag === 'optimal') {
    const candidate: Record<BudgetLineKey, BudgetTier> = {
      ...budgetTiers,
      reliefReserve: Math.min(4, budgetTiers.reliefReserve + 1) as BudgetTier,
    };
    const { projectedIncome, projectedExpense } = computeProjectedFiscal(state, taxRate, candidate);
    if (
      validateAnnualBudget(projectedIncome, projectedExpense) &&
      projectedIncome - projectedExpense >= Math.max(105, projectedIncome * 0.18)
    ) {
      budgetTiers.reliefReserve = candidate.reliefReserve;
    }
  }

  return {
    budgetTiers: Object.fromEntries(BUDGET_LINE_KEYS.map((k) => [k, budgetTiers[k]])) as Record<
      BudgetLineKey,
      BudgetTier
    >,
    taxRate: Math.round(taxRate * 100) / 100,
    qualityTag,
  };
}

export function computeResolutionIpCost(
  state: Readonly<GameState>,
  agenda: AgendaItem,
  resolution: 'adopt' | 'shelve' | 'modify' | 'veto',
  modifiedLevel?: number
): number {
  if (resolution === 'adopt' || resolution === 'shelve') return 0;
  const tpl = AGENDA_TEMPLATES[agenda.templateId];
  const stats = getCabinetWeightedStats(state);
  const approvalRelief = (state.cabinet.approval - 60) * 0.1;

  const usurpStage = getUsurpationStage(state);
  const usurpMult =
    usurpStage >= 3
      ? SIM_CONSTANTS.CRISIS_CHAIN_4.stage3ForceCostMult
      : usurpStage === 2
        ? SIM_CONSTANTS.CRISIS_CHAIN_4.stage2ForceCostMult
        : 1;

  if (agenda.templateId === 'review_secret_police_trial') {
    const chosenLvl = modifiedLevel ?? (agenda.cabinetDraft.numericLevel === 1 ? 2 : 1);
    if (chosenLvl === agenda.cabinetDraft.numericLevel) return 0;
    return SIM_CONSTANTS.WEALTH_AND_JUSTICE.secretPoliceTrialOverrideIp;
  }

  if (resolution === 'modify') {
    const levelDiff = Math.abs((modifiedLevel ?? agenda.cabinetDraft.numericLevel) - agenda.cabinetDraft.numericLevel);
    const base = tpl?.baseIpCostOnModify ?? 8;
    return Math.max(3, Math.round((base + levelDiff * 4 - approvalRelief) * usurpMult));
  }

  // veto
  const base = tpl?.baseIpCostOnVeto ?? 18;
  const disloyaltyFriction = Math.max(0, (70 - stats.loyalty) * 0.25);
  return Math.max(6, Math.round((base + disloyaltyFriction - approvalRelief) * usurpMult));
}

export function computeProposalOppositionIp(
  state: Readonly<GameState>,
  templateId: string,
  targetId?: string
): number {
  const tpl = PROPOSAL_TEMPLATES[templateId];
  const base = tpl?.baseOppositionIp ?? 16;
  const stats = getCabinetWeightedStats(state);
  let extra = Math.max(0, (70 - stats.loyalty) * 0.2);

  if (templateId === 'propose_dismiss_official' && targetId) {
    const off = state.officials[targetId];
    if (off && off.socialClass === 'landlord') {
      extra += 8;
    }
  }
  if (templateId === 'propose_anti_corruption_drive' && stats.integrity < 60) {
    extra += 10;
  }

  // 朋党护短：若目标官员或目标省督抚与内阁成员同党，强推阻力 +8
  if (targetId) {
    const targetOff =
      state.officials[targetId] ??
      (state.provinces[targetId]?.governorId
        ? state.officials[state.provinces[targetId]!.governorId!]
        : undefined);
    if (targetOff?.factionId) {
      const { chief, secretaries } = getCabinetOfficials(state);
      const sharesFaction = [chief, ...secretaries].some(
        (m) => m !== null && m.factionId === targetOff.factionId
      );
      if (sharesFaction) extra += 8;
    }
  }

  const usurpStage = getUsurpationStage(state);
  const usurpMult =
    usurpStage >= 3
      ? SIM_CONSTANTS.CRISIS_CHAIN_4.stage3ForceCostMult
      : usurpStage === 2
        ? SIM_CONSTANTS.CRISIS_CHAIN_4.stage2ForceCostMult
        : 1;

  let total = (base + extra) * usurpMult;
  // 若已用东厂查得权臣首辅把柄，罢免权臣扣点减半
  if (
    templateId === 'propose_dismiss_official' &&
    targetId &&
    targetId === state.cabinet.chiefGrandSecretaryId &&
    hasChiefBlackmailIntel(state, targetId)
  ) {
    total = Math.ceil(total / 2);
  }

  return Math.max(4, Math.round(total));
}

export function validateCabinetSelection(
  state: Readonly<GameState>,
  chiefId: string,
  secretaryIds: readonly string[]
): { ok: true } | { ok: false; reason: string } {
  const all = [chiefId, ...secretaryIds];
  if (all.length !== 4) {
    return { ok: false, reason: '内阁须由 1 位首辅与 3 位大学士组成（共 4 人）' };
  }
  if (new Set(all).size !== 4) {
    return { ok: false, reason: '内阁 4 人不可重复' };
  }

  const seenMinistries = new Set<MinistryId>();
  for (const id of all) {
    const off = state.officials[id];
    if (!off || off.status !== 'active' || off.post.kind !== 'ministry') {
      return { ok: false, reason: `官员 ${id} 不是在任直管京官，不可入阁` };
    }
    if (seenMinistries.has(off.post.ministry)) {
      return { ok: false, reason: `每部最多 1 人入阁（${off.post.ministry} 重复）` };
    }
    seenMinistries.add(off.post.ministry);
  }
  return { ok: true };
}
