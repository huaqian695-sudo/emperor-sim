import { SIM_CONSTANTS, renderMemorialFallback } from '@emperor-sim/content';
import type { GameState } from '../state/types.js';
import { nextId, pushChronicle } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { computeCabinetDraft } from '../politics/cabinet.js';

function getRecentUsurpationTriggerIds(state: Readonly<GameState>): string[] {
  return state.decisionLog
    .filter(
      (d) =>
        d.turnIndex >= state.calendar.turnIndex - 108 &&
        (d.kind === 'absent_court_slack' ||
          d.kind === 'cabinet_auto_resolve' ||
          d.kind === 'agenda_adopt')
    )
    .slice(-3)
    .map((d) => d.id);
}

export function getUsurpationStage(state: Readonly<GameState>): number {
  const c4 = state.crises.find((c) => c.id === 'chain_cabinet_usurpation');
  return c4 ? c4.stage : 0;
}

export function hasChiefBlackmailIntel(
  state: Readonly<GameState>,
  chiefId: string | null
): boolean {
  if (!chiefId) return false;
  const intel = state.knowledge.intelByOfficialId[chiefId];
  if (!intel) return false;
  return intel.integrity < 60 || intel.loyalty < 60;
}

export function getReplaceChiefIpCost(
  state: Readonly<GameState>,
  newChiefId: string
): number {
  const curChiefId = state.cabinet.chiefGrandSecretaryId;
  if (!curChiefId || curChiefId === newChiefId) return 0;
  const stage = getUsurpationStage(state);
  if (stage < 2) return 0;
  const base =
    stage >= 3
      ? SIM_CONSTANTS.CRISIS_CHAIN_4.stage3ChiefReplaceIp
      : SIM_CONSTANTS.CRISIS_CHAIN_4.stage2ChiefReplaceIp;
  return hasChiefBlackmailIntel(state, curChiefId) ? Math.ceil(base / 2) : base;
}

function stageFromEntrenchment(val: number): number {
  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_4;
  if (val >= cfg.stage3Threshold) return 3;
  if (val >= cfg.stage2Threshold) return 2;
  if (val >= cfg.stage1Threshold) return 1;
  return 0;
}

export function reduceUsurpationEntrenchment(state: GameState, amount: number): void {
  if (amount <= 0) return;
  state.cabinet.entrenchment = clamp(
    Math.round((state.cabinet.entrenchment - amount) * 100) / 100,
    0,
    100
  );
  const c4 = state.crises.find((c) => c.id === 'chain_cabinet_usurpation');
  if (c4) {
    c4.stage = stageFromEntrenchment(state.cabinet.entrenchment);
    if (c4.stage === 0) {
      c4.targetId = null;
    }
  }
}

/**
 * 危机链四：长期休朝 / 橡皮图章 + 吏治崩坏 → 实质架空 → 权臣篡位（目标 ~10 年）
 */
export function advanceCrisisChainUsurpation(state: GameState): void {
  const c4 = state.crises.find((c) => c.id === 'chain_cabinet_usurpation');
  if (!c4) return;

  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_4;
  const activeMinisters = Object.values(state.officials).filter(
    (o) => o.status === 'active' && o.post.kind === 'ministry'
  );
  const avgMinInt =
    activeMinisters.length > 0
      ? activeMinisters.reduce((a, o) => a + o.hiddenStats.integrity, 0) / activeMinisters.length
      : 65;

  let delta = 0;

  // 1. 橡皮图章 + 阁臣久任/吏治下滑
  if (
    state.stats.activeGovernanceActionsThisYear === 0 &&
    (state.cabinet.chiefTenureYears >= 2 || avgMinInt < 65)
  ) {
    delta += cfg.idleBaseGainPerXun;
    if (state.cabinet.chiefTenureYears >= 4) {
      delta += (state.cabinet.chiefTenureYears - 3) * cfg.tenureBonusPerYear;
    }
    if (avgMinInt < cfg.lowIntegrityThreshold) {
      delta += (cfg.lowIntegrityThreshold - avgMinInt) * cfg.lowIntegrityGainScale;
    }
  }

  // 2. 长期休朝加速架空
  if (state.absentCourtStreak >= 2) {
    delta += Math.min(
      cfg.absentCourtBonusCap,
      state.absentCourtStreak * cfg.absentCourtBonusPerMonth
    );
  }

  // 3. 哪怕偶有动作，若全朝清廉彻底溃烂也会缓慢坐大
  if (delta === 0 && avgMinInt < 42) {
    delta += 0.08;
  }

  // 4. 保护正统「垂拱之治」：无休朝、有主动执政且吏治清明时自然回落
  if (
    state.absentCourtStreak === 0 &&
    state.stats.activeGovernanceActionsThisYear >= 2 &&
    avgMinInt >= 62
  ) {
    delta = -cfg.activeGovernanceDecayPerXun;
  } else if (
    state.absentCourtStreak === 0 &&
    state.stats.activeGovernanceActionsThisYear >= 1 &&
    avgMinInt >= 70
  ) {
    delta = -0.15;
  }

  state.cabinet.entrenchment = clamp(
    Math.round((state.cabinet.entrenchment + delta) * 100) / 100,
    0,
    100
  );

  const prevStage = c4.stage;
  const nextStage = stageFromEntrenchment(state.cabinet.entrenchment);
  c4.stage = nextStage;

  if (nextStage > state.stats.maxUsurpationStage) {
    state.stats.maxUsurpationStage = nextStage;
  }

  const chief = state.cabinet.chiefGrandSecretaryId
    ? state.officials[state.cabinet.chiefGrandSecretaryId]
    : undefined;
  const chiefName = chief?.name ?? '首辅';

  if (nextStage > 0) {
    c4.targetId = state.cabinet.chiefGrandSecretaryId;
    if (c4.startedTurn === null) c4.startedTurn = state.calendar.turnIndex;
    if (c4.triggerDecisionIds.length === 0) {
      c4.triggerDecisionIds = getRecentUsurpationTriggerIds(state);
    }
  } else {
    c4.targetId = null;
  }

  // 彻底失控：权臣篡位断代！
  if (state.cabinet.entrenchment >= cfg.gameOverThreshold) {
    state.gameOver = {
      reason: 'official_rebellion',
      turnIndex: state.calendar.turnIndex,
      year: state.calendar.year,
      templeName: '哀帝',
      summary: `${chiefName}结党把持中枢数载，朝野唯其马首是瞻，终废帝自立。${state.dynastyName}${state.eraName}${state.calendar.year}年，社稷易主！`,
    };
    pushChronicle(state, 'crisis', state.gameOver.summary);
    return;
  }

  if (
    nextStage > prevStage &&
    (c4.lastEscalatedTurn === null ||
      state.calendar.turnIndex - c4.lastEscalatedTurn >= cfg.escalationCooldownXuns)
  ) {
    c4.lastEscalatedTurn = state.calendar.turnIndex;
    const censor = Object.values(state.officials).find(
      (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'censorate'
    );
    const params = { chiefName };

    if (nextStage === 1) {
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'censor_usurpation_warning',
        category: 'info',
        senderId: censor?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'censor_usurpation_warning',
          senderName: censor?.name ?? '御史',
          senderTitle: '都察院',
          params,
        }),
      });
      pushChronicle(state, 'crisis', `【架空预警】言官密奏${chiefName}久任专擅，乞陛下亲政察访。`);
    } else if (nextStage === 2) {
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'usurpation_escalation',
        category: 'info',
        senderId: censor?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'usurpation_escalation',
          senderName: censor?.name ?? '御史',
          senderTitle: '都察院',
          params,
        }),
      });
      if (!state.agendaQueue.some((a) => a.templateId === 'rectify_corruption_audit')) {
        const item = { templateId: 'rectify_corruption_audit', params: {} };
        state.agendaQueue.push({
          id: nextId(state, 'agd'),
          templateId: 'rectify_corruption_audit',
          scope: 'major_state',
          origin: 'crisis',
          proposerId: censor?.id ?? null,
          params: {},
          cabinetDraft: computeCabinetDraft(state, item),
          createdTurn: state.calendar.turnIndex,
        });
      }
      pushChronicle(
        state,
        'crisis',
        `【实权旁落】${chiefName}羽翼渐丰，言官噤声、皇权产出锐减，票拟明显偏私！`
      );
    } else if (nextStage === 3) {
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'usurpation_critical',
        category: 'info',
        senderId: censor?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'usurpation_critical',
          senderName: censor?.name ?? '御史',
          senderTitle: '都察院',
          params,
        }),
      });
      const cabGoal = state.scenarioGoals.find((g) => g.id === 'stable_cabinet');
      if (cabGoal) cabGoal.failed = true;
      if (
        chief &&
        !state.agendaQueue.some(
          (a) => a.templateId === 'dismiss_senior_official' && a.params.targetId === chief.id
        )
      ) {
        const dParams = { targetId: chief.id, targetName: chief.name };
        const item = { templateId: 'dismiss_senior_official', params: dParams };
        state.agendaQueue.push({
          id: nextId(state, 'agd'),
          templateId: 'dismiss_senior_official',
          scope: 'major_state',
          origin: 'crisis',
          proposerId: censor?.id ?? null,
          params: dParams,
          cabinetDraft: computeCabinetDraft(state, item),
          createdTurn: state.calendar.turnIndex,
        });
      }
      pushChronicle(
        state,
        'crisis',
        `【权臣逼宫】${chiefName}结党把持朝局，政令几不出紫禁城！若不速除权臣，社稷危矣！`
      );
    }
  }
}
