import { SIM_CONSTANTS } from '@emperor-sim/content';
import { ERROR_CODES } from '@emperor-sim/shared';
import type {
  GameState,
  IntentToken,
  Official,
  OfficialPunishmentSeverity,
} from '../state/types.js';
import { nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import {
  computeCabinetDraft,
  computeProposalOppositionIp,
  consumeImperialPower,
  getCabinetOfficials,
} from './cabinet.js';
import { resolveIntentToken } from './knowledge.js';
import { evaluateTodos, retireAndReplaceOfficial } from './memorials.js';
import {
  getUsurpationStage,
  reduceUsurpationEntrenchment,
} from '../crises/chain-usurpation.js';
import { isGovernorDefiant } from '../crises/chain-governor.js';
import { syncFactions } from './factions.js';

function distributeGraySilver(
  state: GameState,
  candidates: Official[],
  totalSilver: number
): void {
  if (totalSilver <= 0 || candidates.length === 0) return;
  const corrupt = candidates.filter((o) => o.wealth !== null);
  if (corrupt.length === 0) return;
  const weights = corrupt.map((o) => Math.max(5, 100 - o.hiddenStats.integrity));
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW <= 0) return;

  for (let i = 0; i < corrupt.length; i += 1) {
    const off = corrupt[i]!;
    const share = (totalSilver * weights[i]!) / sumW;
    if (off.wealth && share > 0) {
      off.wealth.realBalance = Math.round((off.wealth.realBalance + share) * 100) / 100;
      off.wealth.grayIncomeTotal = Math.round((off.wealth.grayIncomeTotal + share) * 100) / 100;
    }
  }
}

/**
 * 旬末热层官员家产账本结算：发放正常俸禄与开销；将收支两端清廉损耗按比例归入贪官家产。
 */
export function accrueXunOfficialWealth(
  state: GameState,
  collectionLossSilver: number,
  expenseInflationSilver: number
): void {
  const share = SIM_CONSTANTS.WEALTH_AND_JUSTICE.corruptionToWealthShare;

  for (const off of Object.values(state.officials)) {
    if (off.status !== 'active' || off.tier !== 'hot' || !off.wealth) continue;
    const netXun = (off.wealth.salary + off.wealth.stipend - off.wealth.upkeep) / 36;
    off.wealth.realBalance = Math.max(0, Math.round((off.wealth.realBalance + netXun) * 100) / 100);
    if (off.wealth.realBalance < 5 && off.wealth.salary + off.wealth.stipend < off.wealth.upkeep) {
      off.hiddenStats.integrity = clamp(off.hiddenStats.integrity - 0.2, 5, 100);
    }
  }

  const revAndGov = Object.values(state.officials).filter(
    (o) =>
      o.status === 'active' &&
      ((o.post.kind === 'ministry' && o.post.ministry === 'revenue') || o.post.kind === 'governor')
  );
  distributeGraySilver(state, revAndGov, collectionLossSilver * share);

  const expOffs = Object.values(state.officials).filter(
    (o) =>
      o.status === 'active' &&
      (o.id === state.cabinet.chiefGrandSecretaryId ||
        state.cabinet.grandSecretaryIds.includes(o.id) ||
        (o.post.kind === 'ministry' &&
          (o.post.ministry === 'revenue' ||
            o.post.ministry === 'war' ||
            o.post.ministry === 'works')))
  );
  distributeGraySilver(state, expOffs, expenseInflationSilver * share);
}

/**
 * 年中突发支出（赈灾/平叛）虚报膨胀分肥。
 */
export function distributeEmergencyInflationToWealth(
  state: GameState,
  inflationSilver: number
): void {
  const share = SIM_CONSTANTS.WEALTH_AND_JUSTICE.corruptionToWealthShare;
  const expOffs = Object.values(state.officials).filter(
    (o) =>
      o.status === 'active' &&
      o.post.kind === 'ministry' &&
      (o.post.ministry === 'revenue' ||
        o.post.ministry === 'war' ||
        o.post.ministry === 'works')
  );
  distributeGraySilver(state, expOffs, inflationSilver * share);
}

/**
 * 抄家防“养猪流”规则：高频抄家引发全朝与同党「兔死狐悲」递增惩罚，私抄惩罚显著重于合法公抄。
 */
export function applyRabbitFoxPenalty(
  state: GameState,
  target: Official,
  isPrivateSecretPolice: boolean
): void {
  const cfg = SIM_CONSTANTS.WEALTH_AND_JUSTICE;
  state.secretPolice.recentConfiscationTurns = state.secretPolice.recentConfiscationTurns.filter(
    (t) => state.calendar.turnIndex - t <= cfg.rabbitFoxWindowXuns
  );
  const recentCount = state.secretPolice.recentConfiscationTurns.length;
  state.secretPolice.recentConfiscationTurns.push(state.calendar.turnIndex);

  const mult = 1 + recentCount * 0.65;
  const baseDrop = isPrivateSecretPolice
    ? cfg.rabbitFoxPrivateBaseDrop
    : cfg.rabbitFoxLegalBaseDrop;
  const allyDrop = (isPrivateSecretPolice ? 12 : 7) * mult;
  const courtDrop = baseDrop * mult;

  for (const off of Object.values(state.officials)) {
    if (off.id === target.id || (off.status !== 'active' && off.status !== 'in_transit')) continue;
    const isAlly = target.factionId !== null && off.factionId === target.factionId;
    const drop = isAlly ? allyDrop : courtDrop;
    off.hiddenStats.loyalty = clamp(
      Math.round((off.hiddenStats.loyalty - drop) * 10) / 10,
      5,
      100
    );
  }
}

export function getPurgeCandidates(
  state: Readonly<GameState>,
  rootOfficialId: string
): Official[] {
  const root = state.officials[rootOfficialId];
  if (!root) return [];

  return Object.values(state.officials)
    .filter((o) => {
      if (o.id === root.id) return false;
      if (o.status !== 'active' && o.status !== 'in_transit') {
        return false;
      }
      const sameFaction = root.factionId !== null && o.factionId === root.factionId;
      const sameClanOrigin =
        o.originProvinceId === root.originProvinceId && o.socialClass === root.socialClass;
      return sameFaction || sameClanOrigin;
    })
    .slice(0, 6);
}

function confiscateFromOfficial(state: GameState, off: Official): number {
  const bal = off.wealth?.realBalance ?? 0;
  const ratio = SIM_CONSTANTS.WEALTH_AND_JUSTICE.confiscationRecoveryRatio;
  const seized = Math.round(bal * ratio * 10) / 10;
  if (off.wealth) {
    off.wealth.realBalance = Math.max(0, Math.round((bal - seized) * 10) / 10);
  }
  return seized;
}

/**
 * 厂卫私赏（耗国库 + 小额皇权 + 单人冷却，显著提升忠诚）。
 */
export function executeSecretPoliceReward(
  state: GameState,
  officialId: string
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  const off = state.officials[officialId];
  if (!off || (off.status !== 'active' && off.status !== 'in_transit')) {
    return { ok: false, code: ERROR_CODES.INVALID_OFFICIAL, reason: '目标官员当前不可私赏' };
  }
  const cd = state.secretPolice.rewardCooldownUntilTurn[off.id] ?? 0;
  if (cd > state.calendar.turnIndex) {
    return {
      ok: false,
      code: ERROR_CODES.COOLDOWN_ACTIVE,
      reason: `该臣尚在天子私恩冷却中（余 ${cd - state.calendar.turnIndex} 旬）`,
    };
  }
  const cfg = SIM_CONSTANTS.WEALTH_AND_JUSTICE;
  if (state.treasury < cfg.secretPoliceRewardSilver) {
    return {
      ok: false,
      code: ERROR_CODES.INSUFFICIENT_RESOURCES,
      reason: `国库不足 ${cfg.secretPoliceRewardSilver} 万两`,
    };
  }
  if (!consumeImperialPower(state, cfg.secretPoliceRewardIp, false)) {
    return {
      ok: false,
      code: ERROR_CODES.INSUFFICIENT_IMPERIAL_POWER,
      reason: `厂卫私赏需皇权 ${cfg.secretPoliceRewardIp} 点`,
    };
  }
  state.treasury = Math.round((state.treasury - cfg.secretPoliceRewardSilver) * 10) / 10;
  off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty + cfg.secretPoliceRewardLoyalty, 5, 100);
  if (off.wealth) {
    off.wealth.realBalance = Math.round((off.wealth.realBalance + cfg.secretPoliceRewardSilver) * 10) / 10;
  }
  state.secretPolice.rewardCooldownUntilTurn[off.id] =
    state.calendar.turnIndex + cfg.secretPoliceRewardCooldownXuns;
  state.stats.activeGovernanceActionsThisYear += 1;

  const summary = `天子遣锦衣卫密赐${off.name}银 ${cfg.secretPoliceRewardSilver} 万两（忠诚大增）。`;
  pushChronicle(state, 'spy', summary);
  return { ok: true, summary };
}

/**
 * 厂卫私罚抄家：仅封存 65% 家产入 pendingTrials，目标置为 awaiting_trial，触发更重兔死狐悲与下次朝会复核。
 */
export function executeSecretPoliceConfiscate(
  state: GameState,
  officialId: string
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  const off = state.officials[officialId];
  if (!off || (off.status !== 'active' && off.status !== 'in_transit')) {
    return { ok: false, code: ERROR_CODES.INVALID_OFFICIAL, reason: '目标官员当前不可私抄' };
  }
  if (state.secretPolice.pendingTrials.some((t) => t.officialId === off.id)) {
    return { ok: false, code: ERROR_CODES.TRIAL_PENDING, reason: '该臣已在等待议罪中' };
  }
  if (off.post.kind === 'governor') {
    const prov = state.provinces[off.post.provinceId];
    if (prov && (prov.governorDefianceProgress ?? 0) >= 45) {
      return {
        ok: false,
        code: ERROR_CODES.GOVERNOR_DEFIANT,
        reason: `${prov.name}督抚${off.name}已拥兵反叛，厂卫无力密拿，须于朝会决断招抚或发兵征讨`,
      };
    }
  }

  const cfg = SIM_CONSTANTS.WEALTH_AND_JUSTICE;
  if (!consumeImperialPower(state, cfg.secretPoliceConfiscateIp, true)) {
    return {
      ok: false,
      code: ERROR_CODES.INSUFFICIENT_IMPERIAL_POWER,
      reason: `厂卫私罚抄家需皇权 ${cfg.secretPoliceConfiscateIp} 点`,
    };
  }

  const previousPost = off.post;
  const seizedSilver = confiscateFromOfficial(state, off);
  off.status = 'awaiting_trial';
  off.transit = null;

  // 若为内阁或督抚则暂离职位
  if (state.cabinet.chiefGrandSecretaryId === off.id) {
    state.cabinet.chiefGrandSecretaryId = null;
  }
  state.cabinet.grandSecretaryIds = state.cabinet.grandSecretaryIds.filter((id) => id !== off.id);
  if (previousPost.kind === 'governor') {
    const prov = state.provinces[previousPost.provinceId];
    if (prov && prov.governorId === off.id) {
      prov.governorId = null;
      prov.governorVacuumUntilTurn = state.calendar.turnIndex + prov.travelXuns;
      prov.governorDefianceProgress = Math.max(0, (prov.governorDefianceProgress ?? 0) - 35);
    }
  }

  const trialId = nextId(state, 'trial');
  state.secretPolice.pendingTrials.push({
    id: trialId,
    officialId: off.id,
    seizedSilver,
    refundIp: cfg.secretPoliceConfiscateIp,
    previousPost,
    createdTurn: state.calendar.turnIndex,
  });

  applyRabbitFoxPenalty(state, off, true);
  state.stats.confiscationsTotal += 1;
  state.stats.activeGovernanceActionsThisYear += 1;

  const params = {
    trialId,
    targetId: off.id,
    targetName: off.name,
    seizedSilver,
  };
  state.agendaQueue.push({
    id: nextId(state, 'agd'),
    templateId: 'review_secret_police_trial',
    scope: 'major_state',
    origin: 'trial_review',
    proposerId: null,
    params,
    cabinetDraft: computeCabinetDraft(state, {
      templateId: 'review_secret_police_trial',
      params,
    }),
    createdTurn: state.calendar.turnIndex,
  });

  recordDecision(state, {
    kind: 'secret_police_confiscate',
    summary: `厂卫私抄${off.name}（封存 ${seizedSilver} 万两，等待朝会议罪）`,
    affectedIds: [off.id],
    causeDecisionIds: [],
    impactScore: 14,
  });

  const summary = `锦衣卫密抄${off.name}家产，封存 ${seizedSilver} 万两（暂未入库）；已生成「议厂卫办案正当案」待下次朝会复核。`;
  pushChronicle(state, 'spy', summary);
  return { ok: true, summary };
}

/**
 * 朝会复核厂卫私抄正当性。
 */
export function resolveSecretPoliceTrial(
  state: GameState,
  trialId: string,
  upheld: boolean
): string {
  const idx = state.secretPolice.pendingTrials.findIndex((t) => t.id === trialId);
  if (idx === -1) return '待议罪卷宗已结案。';
  const trial = state.secretPolice.pendingTrials[idx]!;
  state.secretPolice.pendingTrials.splice(idx, 1);

  const off = state.officials[trial.officialId];
  if (!off) return '涉案官员已不在册。';

  if (upheld) {
    state.treasury = Math.round((state.treasury + trial.seizedSilver) * 10) / 10;
    state.imperialPower.current = Math.min(
      state.imperialPower.cap,
      Math.round((state.imperialPower.current + trial.refundIp) * 10) / 10
    );
    off.post = trial.previousPost;
    retireAndReplaceOfficial(state, off);
    off.status = 'exiled';
    syncFactions(state);
    return `朝会判厂卫办案正当：封存银 ${trial.seizedSilver} 万两正式入库，返还皇权 ${trial.refundIp} 点，${off.name}流放。`;
  }

  // 判不正当：银两原封退回，官复原职，额外扣皇权
  if (off.wealth) {
    off.wealth.realBalance = Math.round((off.wealth.realBalance + trial.seizedSilver) * 10) / 10;
  }
  off.status = 'active';
  off.post = trial.previousPost;
  if (trial.previousPost.kind === 'governor') {
    const prov = state.provinces[trial.previousPost.provinceId];
    if (prov && prov.governorId === null) {
      prov.governorId = off.id;
      prov.governorVacuumUntilTurn = null;
    }
  }
  state.imperialPower.current = Math.max(
    0,
    Math.round(
      (state.imperialPower.current - SIM_CONSTANTS.WEALTH_AND_JUSTICE.secretPoliceTrialWrongPenaltyIp) *
        10
    ) / 10
  );
  return `朝会判厂卫办案不正当：封存银 ${trial.seizedSilver} 万两原封退回${off.name}，复其原职并再损皇权。`;
}

/**
 * 朝会合法惩处（降职 / 罢官 / 流放 / 抄家 / 抄斩 / 诛九族豁免勾选）。
 */
export function executeCourtPunishment(
  state: GameState,
  officialId: string,
  severity: OfficialPunishmentSeverity,
  exemptedIds: readonly string[] = [],
  forceIfOpposed = true,
  intentToken?: IntentToken
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  const off = state.officials[officialId];
  if (!off) {
    return { ok: false, code: ERROR_CODES.INVALID_OFFICIAL, reason: '目标官员不可惩处' };
  }
  if (off.status === 'awaiting_trial') {
    return {
      ok: false,
      code: ERROR_CODES.TRIAL_PENDING,
      reason: '该臣正在等待议罪，请先于朝会审结「议厂卫办案正当案」',
    };
  }
  if (off.status !== 'active' && off.status !== 'in_transit') {
    return { ok: false, code: ERROR_CODES.INVALID_OFFICIAL, reason: '目标官员不可惩处' };
  }

  if (severity === 'purge_nine_clans') {
    const intel = state.knowledge.intelByOfficialId[off.id];
    const isRebelGov = isGovernorDefiant(state, off.id);
    const isStage3Chief =
      getUsurpationStage(state) >= 3 && state.cabinet.chiefGrandSecretaryId === off.id;
    const isSevereCorrupt = intel !== undefined && intel.integrity < 35;
    if (!isRebelGov && !isStage3Chief && !isSevereCorrupt) {
      return {
        ok: false,
        code: ERROR_CODES.PURGE_REQUIREMENTS_NOT_MET,
        reason: '诛九族门槛极高：仅限抗旨督抚、三阶权臣或东厂查实极贪（清廉<35）之臣',
      };
    }
  }

  const oppCost =
    severity === 'demote'
      ? 0
      : severity === 'dismiss'
        ? computeProposalOppositionIp(state, 'propose_dismiss_official', off.id)
        : severity === 'exile'
          ? 14
          : severity === 'confiscate'
            ? 16
            : severity === 'execute'
              ? 22
              : 32;

  const { chief } = getCabinetOfficials(state);
  const cabinetAgrees = chief !== null && chief.hiddenStats.loyalty >= 78 && oppCost <= 14;
  if (!cabinetAgrees && oppCost > 0) {
    if (!forceIfOpposed) {
      return { ok: true, summary: `内阁反对惩处${off.name}，已暂缓收回。` };
    }
    if (!consumeImperialPower(state, oppCost, true)) {
      return {
        ok: false,
        code: ERROR_CODES.INSUFFICIENT_IMPERIAL_POWER,
        reason: `强行惩处${off.name}需皇权 ${oppCost} 点`,
      };
    }
    state.stats.forcedDecreesTotal += 1;
  }

  if (intentToken && chief) {
    resolveIntentToken(state, chief, intentToken, 0.4);
  }

  const wasCabinet =
    state.cabinet.chiefGrandSecretaryId === off.id ||
    state.cabinet.grandSecretaryIds.includes(off.id);

  let summary = '';
  switch (severity) {
    case 'demote': {
      off.publicStats.prestige = clamp(off.publicStats.prestige - 6, 5, 100);
      off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty - 5, 5, 100);
      summary = `降职申饬${off.name}，威望与忠诚略降。`;
      break;
    }
    case 'dismiss': {
      retireAndReplaceOfficial(state, off);
      if (wasCabinet) reduceUsurpationEntrenchment(state, 28);
      summary = `朝会罢黜${off.name}，已从储备库补缺。`;
      break;
    }
    case 'exile': {
      retireAndReplaceOfficial(state, off);
      off.status = 'exiled';
      if (wasCabinet) reduceUsurpationEntrenchment(state, 28);
      applyRabbitFoxPenalty(state, off, false);
      summary = `朝会流放${off.name}，同党略有震动。`;
      break;
    }
    case 'confiscate': {
      const seized = confiscateFromOfficial(state, off);
      state.treasury = Math.round((state.treasury + seized) * 10) / 10;
      retireAndReplaceOfficial(state, off);
      off.status = 'exiled';
      if (wasCabinet) reduceUsurpationEntrenchment(state, 28);
      applyRabbitFoxPenalty(state, off, false);
      state.stats.confiscationsTotal += 1;
      summary = `朝会合法抄家${off.name}，追回 ${seized} 万两入国库并流放（兔死狐悲触发）。`;
      break;
    }
    case 'execute': {
      const seized = confiscateFromOfficial(state, off);
      state.treasury = Math.round((state.treasury + seized) * 10) / 10;
      retireAndReplaceOfficial(state, off);
      off.status = 'dead';
      if (wasCabinet) reduceUsurpationEntrenchment(state, 32);
      applyRabbitFoxPenalty(state, off, true);
      state.stats.confiscationsTotal += 1;
      summary = `朝会抄斩${off.name}，追回 ${seized} 万两入国库！`;
      break;
    }
    case 'purge_nine_clans': {
      const candidates = getPurgeCandidates(state, off.id);
      const exemptSet = new Set(exemptedIds);
      let totalSeized = confiscateFromOfficial(state, off);
      let executedCount = 1;
      let exemptedCount = 0;

      retireAndReplaceOfficial(state, off);
      off.status = 'dead';
      if (wasCabinet) reduceUsurpationEntrenchment(state, 40);

      for (const rel of candidates) {
        if (exemptSet.has(rel.id)) {
          exemptedCount += 1;
          rel.hiddenStats.loyalty = clamp(
            rel.hiddenStats.loyalty - SIM_CONSTANTS.WEALTH_AND_JUSTICE.purgeExemptLoyaltyDrop,
            5,
            100
          );
        } else {
          executedCount += 1;
          totalSeized += confiscateFromOfficial(state, rel);
          const relCab =
            state.cabinet.chiefGrandSecretaryId === rel.id ||
            state.cabinet.grandSecretaryIds.includes(rel.id);
          retireAndReplaceOfficial(state, rel);
          rel.status = 'dead';
          if (relCab) reduceUsurpationEntrenchment(state, 20);
        }
      }

      state.treasury = Math.round((state.treasury + totalSeized) * 10) / 10;
      for (const other of Object.values(state.officials)) {
        if (other.status === 'active') {
          other.hiddenStats.loyalty = clamp(
            other.hiddenStats.loyalty - SIM_CONSTANTS.WEALTH_AND_JUSTICE.purgeAllCourtLoyaltyDrop,
            5,
            100
          );
        }
      }
      state.stats.confiscationsTotal += executedCount;
      summary = `诛九族大狱：处斩 ${executedCount} 人、勾免 ${exemptedCount} 人（仅掉忠不杀贬），追回 ${totalSeized.toFixed(1)} 万两入国库！`;
      break;
    }
  }

  evaluateTodos(state, { event: 'official_removed', officialId: off.id });
  syncFactions(state);
  state.stats.activeGovernanceActionsThisYear += 1;
  recordDecision(state, {
    kind: `court_punish_${severity}`,
    summary: `朝会惩处${off.name}（${severity}）`,
    affectedIds: [off.id],
    causeDecisionIds: [],
    impactScore: severity === 'purge_nine_clans' ? 24 : 12,
  });
  pushChronicle(state, 'court', summary);
  return { ok: true, summary };
}
