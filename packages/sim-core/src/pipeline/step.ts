import {
  MEMORIAL_TEMPLATES,
  SIM_CONSTANTS,
  renderAudienceReplyFallback,
  renderYearSummaryFallback,
} from '@emperor-sim/content';
import { ERROR_CODES } from '@emperor-sim/shared';
import {
  BUDGET_LINE_KEYS,
  type DomainEvent,
  type GameCommand,
  type GameState,
  type StepResult,
  type UiHint,
} from '../state/types.js';
import { pruneExpiredModifiers, pushChronicle, recordDecision } from '../state/modifiers.js';
import {
  getNationalAverageGrainPrice,
  updateCommodityMarket,
} from '../economy/market.js';
import {
  computeNationalMorale,
  recalculateLivingStandardsAndMorale,
} from '../economy/living-standard.js';
import { runProvincialAutonomy } from '../economy/provinces.js';
import {
  accrueXunFiscal,
  computeProjectedFiscal,
  getBudgetTierCost,
  runAnnualFiscalSettlement,
  validateAnnualBudget,
} from '../economy/fiscal.js';
import {
  computeCabinetApproval,
  computeCabinetDraft,
  computeImperialPowerYieldAndCap,
  consumeImperialPower,
  generateCabinetBudgetDraft,
  validateCabinetSelection,
  applyImperialPowerTick,
} from '../politics/cabinet.js';
import {
  getSecretPoliceMaxSlots,
  recordImpression,
  resolveIntentToken,
  updateSecretPoliceIntel,
} from '../politics/knowledge.js';
import {
  advanceOfficialTransits,
  evaluateTodos,
  resolveMemorialAction,
} from '../politics/memorials.js';
import {
  buildTemplateDebateLines,
  handleAbsentCourtIfMonthEnd,
  resolveAgendaCommand,
  resolveEmperorProposal,
} from '../politics/court.js';
import { runIncognitoInspection } from '../politics/inspections.js';
import {
  advanceCrisisChainFamine,
  runEventDirector,
  updateScenarioGoals,
} from '../crises/chain-famine.js';
import {
  advanceCrisisChainUsurpation,
  getReplaceChiefIpCost,
  reduceUsurpationEntrenchment,
} from '../crises/chain-usurpation.js';
import { advanceCrisisChainGovernor } from '../crises/chain-governor.js';
import {
  propagateRemittanceGrievanceToFaction,
  runFactionAgendaProxyTick,
  syncFactions,
} from '../politics/factions.js';
import {
  executeCourtPunishment,
  executeSecretPoliceConfiscate,
  executeSecretPoliceReward,
} from '../politics/wealth-justice.js';
import { resolveBankruptcyPoison } from '../crises/chain-bankruptcy.js';
import {
  beginEmperorNewXun,
  settleEmperorEndOfXun,
  spendEmperorAp,
} from './emperor.js';
import { clamp } from '../economy/market.js';

export function canFastForward(state: Readonly<GameState>): {
  allowed: boolean;
  reason?: string;
} {
  if (state.gameOver !== null) {
    return { allowed: false, reason: '本局已终结' };
  }
  if (state.fiscal.pendingBankruptcyGap > 0) {
    return { allowed: false, reason: '须先择定破产平账毒药' };
  }
  if (state.newYearCourt.pendingStep !== null) {
    return { allowed: false, reason: '须先完成新年大朝会' };
  }
  if (state.monthlyCourt.active) {
    return { allowed: false, reason: '正在朝会中' };
  }
  const hasUrgentMemorial = state.memorials.some(
    (m) => m.status === 'unread' && MEMORIAL_TEMPLATES[m.templateId]?.urgent === true
  );
  if (hasUrgentMemorial) {
    return { allowed: false, reason: '案头尚有紧急奏折' };
  }
  const hasDueTodo = state.todos.some(
    (t) => t.status === 'active' && t.dueTurn - state.calendar.turnIndex <= 2
  );
  if (hasDueTodo) {
    return { allowed: false, reason: '有御前待办即将逾期' };
  }
  if (state.calendar.month !== 1 && state.calendar.xun === 3 && state.agendaQueue.length > 0) {
    return { allowed: false, reason: '本月下旬尚有月度常朝待议' };
  }
  if (state.crises.some((c) => c.stage >= 2)) {
    return { allowed: false, reason: '有重大危机正在升级' };
  }
  return { allowed: true };
}

function fail(
  state: GameState,
  errorCode: string,
  errorMessage: string
): StepResult {
  return {
    ok: false,
    errorCode,
    errorMessage,
    nextState: state,
    domainEvents: [],
    uiHints: [{ kind: 'danger', message: errorMessage }],
  };
}

function executeEndXunAndBeginNext(
  state: GameState,
  domainEvents: DomainEvent[],
  uiHints: UiHint[]
): void {
  // 1. 旬末结算：未用完精力自动修养
  settleEmperorEndOfXun(state);
  if (state.gameOver !== null) return;

  // 2. 休朝判定（仅议题池非空且未开常朝）
  handleAbsentCourtIfMonthEnd(state);

  // 3. 皇权点数与「垂拱之治」
  applyImperialPowerTick(state);

  // 4. 行省自主运转
  runProvincialAutonomy(state);

  // 5. 七大物资市场与价格
  updateCommodityMarket(state);

  // 6. 生活水平与民心汇总（含高民心人口正反馈）
  recalculateLivingStandardsAndMorale(state, true);

  // 7. 财政滚动累计（双端清廉损耗）
  accrueXunFiscal(state);

  // 8. 人员在途、东厂报告、待办逾期检查
  advanceOfficialTransits(state);
  updateSecretPoliceIntel(state);
  evaluateTodos(state);

  // 9. 事件导演节奏器 & 朋党代提 & 危机链一 / 四 / 二
  runEventDirector(state);
  runFactionAgendaProxyTick(state);
  advanceCrisisChainFamine(state);
  if (state.gameOver !== null) return;
  advanceCrisisChainUsurpation(state);
  if (state.gameOver !== null) return;
  advanceCrisisChainGovernor(state);
  if (state.gameOver !== null) return;
  syncFactions(state);

  pruneExpiredModifiers(state);
  updateScenarioGoals(state);

  // 10. 推进日历至下一旬
  state.calendar.turnIndex += 1;
  if (state.calendar.xun < 3) {
    state.calendar.xun = (state.calendar.xun + 1) as 1 | 2 | 3;
  } else {
    state.calendar.xun = 1;
    state.monthlyCourtHeldThisMonth = false;
    if (state.calendar.month < 12) {
      state.calendar.month += 1;
    } else {
      state.calendar.month = 1;
      state.calendar.year += 1;
    }
  }

  // 11. 旬初阶段：帝王健康上限/疾病/精力刷新
  beginEmperorNewXun(state);
  if (state.gameOver !== null) return;

  // 12. 每年 1 月上旬触发新年大朝会三步合一
  if (state.calendar.month === 1 && state.calendar.xun === 1) {
    const report = runAnnualFiscalSettlement(state);
    state.newYearCourt.pendingStep = 'fiscal_settlement';
    state.newYearCourt.settlementReport = report;
    state.newYearCourt.cabinetBudgetDraft = generateCabinetBudgetDraft(state);

    const summary = renderYearSummaryFallback({
      year: report.settledYear,
      eraName: state.eraName,
      netBalance: report.netBalance,
      unexplainedShortfall: report.unexplainedShortfall,
      nationalMorale: computeNationalMorale(state),
      grainPricePct: getNationalAverageGrainPrice(state) * 100,
      cabinetApproval: state.cabinet.approval,
    });
    pushChronicle(state, 'year_summary', summary);
    domainEvents.push({ type: 'NEW_YEAR_SETTLEMENT', summary });
    uiHints.push({ kind: 'warning', message: '新年大朝会开启：请依次完成决算、组阁与年度预算。' });

    // Re-evaluate scenario goals right after annual settlement
    updateScenarioGoals(state);
  } else if (state.calendar.xun === 3 && state.agendaQueue.length > 0) {
    uiHints.push({
      kind: 'info',
      message: `本月下旬议题池有 ${state.agendaQueue.length} 件待议，请决定是否召开月度常朝。`,
    });
  }

  // Close leftover monthly court if player ended xun while court open
  if (state.monthlyCourt.active) {
    state.monthlyCourt.active = false;
    state.monthlyCourt.kind = null;
    state.monthlyCourt.agendaIds = [];
  }

  // Refresh cabinet drafts for queued agendas
  for (const ag of state.agendaQueue) {
    ag.cabinetDraft = computeCabinetDraft(state, ag);
  }
}

export function step(inputState: Readonly<GameState>, command: GameCommand): StepResult {
  const state = structuredClone(inputState) as GameState;
  const domainEvents: DomainEvent[] = [];
  const uiHints: UiHint[] = [];

  if (state.gameOver !== null) {
    return fail(state, ERROR_CODES.GAME_OVER, '本局已然终结，请开新局或读取存档。');
  }

  // Mandatory Bankruptcy Five Poisons gate
  if (
    state.fiscal.pendingBankruptcyGap > 0 &&
    command.type !== 'RESOLVE_BANKRUPTCY'
  ) {
    return fail(
      state,
      ERROR_CODES.BANKRUPTCY_RESOLUTION_REQUIRED,
      '国库告罄，须先择定平账毒药清零亏空。'
    );
  }

  // Block advancing xun or non-new-year actions when New Year Grand Court is pending
  if (
    state.newYearCourt.pendingStep !== null &&
    command.type !== 'NEW_YEAR_ACK_SETTLEMENT' &&
    command.type !== 'NEW_YEAR_FORM_CABINET' &&
    command.type !== 'NEW_YEAR_SET_BUDGET_AND_TAX' &&
    command.type !== 'RESOLVE_BANKRUPTCY'
  ) {
    return fail(
      state,
      ERROR_CODES.NEW_YEAR_COURT_REQUIRED,
      '须先完成新年大朝会（决算 → 组阁 → 预算调税）。'
    );
  }

  switch (command.type) {
    case 'NEW_YEAR_ACK_SETTLEMENT': {
      if (state.newYearCourt.pendingStep !== 'fiscal_settlement') {
        return fail(state, ERROR_CODES.INVALID_COMMAND, '当前不在财政决算步骤');
      }
      state.newYearCourt.pendingStep = 'cabinet_formation';
      domainEvents.push({ type: 'SETTLEMENT_ACK', summary: '已审阅上年财政决算。' });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'NEW_YEAR_FORM_CABINET': {
      if (state.newYearCourt.pendingStep !== 'cabinet_formation') {
        return fail(state, ERROR_CODES.INVALID_COMMAND, '当前不在新年组阁步骤');
      }
      const valid = validateCabinetSelection(state, command.chiefId, command.secretaryIds);
      if (!valid.ok) {
        return fail(state, ERROR_CODES.INVALID_CABINET, valid.reason);
      }

      const prevChiefId = state.cabinet.chiefGrandSecretaryId;
      const changingChief = prevChiefId !== command.chiefId;
      if (changingChief) {
        const replaceIpCost = getReplaceChiefIpCost(state, command.chiefId);
        if (replaceIpCost > 0 && !consumeImperialPower(state, replaceIpCost, true)) {
          return fail(
            state,
            ERROR_CODES.INSUFFICIENT_IMPERIAL_POWER,
            `权臣把持中枢，撤换首辅需皇权 ${replaceIpCost} 点（现有 ${state.imperialPower.current.toFixed(0)}）；可用东厂查明把柄使扣点减半。`
          );
        }
      }

      const oldMembers = new Set<string>();
      if (prevChiefId) oldMembers.add(prevChiefId);
      for (const sId of state.cabinet.grandSecretaryIds) oldMembers.add(sId);

      const newMembers = new Set<string>([command.chiefId, ...command.secretaryIds]);
      for (const oldId of oldMembers) {
        if (!newMembers.has(oldId)) {
          const oldOff = state.officials[oldId];
          if (oldOff && oldOff.status === 'active') {
            oldOff.hiddenStats.loyalty = clamp(oldOff.hiddenStats.loyalty - 3, 5, 100);
          }
        }
      }

      state.cabinet.chiefGrandSecretaryId = command.chiefId;
      state.cabinet.grandSecretaryIds = [...command.secretaryIds];
      if (changingChief) {
        state.cabinet.chiefTenureYears = 0;
        reduceUsurpationEntrenchment(state, 25);
        state.stats.activeGovernanceActionsThisYear += 2;
      } else {
        state.cabinet.chiefTenureYears += 1;
      }
      state.cabinet.approval = computeCabinetApproval(state);
      state.cabinet.lastReshuffledYear = state.calendar.year;

      // Refresh imperial power cap immediately without granting an extra yield tick
      const { cap, yieldPerXun } = computeImperialPowerYieldAndCap(state);
      state.imperialPower.cap = cap;
      state.imperialPower.lastYield = yieldPerXun;
      state.imperialPower.current = Math.min(state.imperialPower.cap, state.imperialPower.current);

      state.newYearCourt.cabinetBudgetDraft = generateCabinetBudgetDraft(state);
      state.newYearCourt.pendingStep = 'budget_and_tax';

      const chief = state.officials[command.chiefId];
      pushChronicle(
        state,
        'court',
        `${state.eraName}${state.calendar.year}年组阁定案：${chief?.name ?? '新首辅'}领衔内阁，拥戴度 ${state.cabinet.approval.toFixed(0)}。`
      );
      domainEvents.push({
        type: 'CABINET_FORMED',
        summary: `组阁完成，拥戴度 ${state.cabinet.approval.toFixed(0)}。`,
      });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'NEW_YEAR_SET_BUDGET_AND_TAX': {
      if (state.newYearCourt.pendingStep !== 'budget_and_tax') {
        return fail(state, ERROR_CODES.INVALID_COMMAND, '当前不在预算调税步骤');
      }

      const taxRate = clamp(
        Math.round(command.taxRate * 100) / 100,
        SIM_CONSTANTS.TAX_RATE.min,
        SIM_CONSTANTS.TAX_RATE.max
      );

      const { projectedIncome, projectedExpense } = computeProjectedFiscal(
        state,
        taxRate,
        command.budgetTiers,
        command.remittanceOverrides
      );

      const isMinAusterity = BUDGET_LINE_KEYS.every((k) => command.budgetTiers[k] === 0);
      if (!validateAnnualBudget(projectedIncome, projectedExpense)) {
        if (!isMinAusterity) {
          return fail(
            state,
            ERROR_CODES.BUDGET_EXCEEDS_INCOME,
            `账面常规支出 (${projectedExpense.toFixed(1)} 万两) 不得超过预计常规收入 (${projectedIncome.toFixed(1)} 万两)`
          );
        }
        const gap = Math.round((projectedExpense - projectedIncome) * 10) / 10;
        state.fiscal.pendingBankruptcyGap =
          Math.round((state.fiscal.pendingBankruptcyGap + gap) * 10) / 10;
        pushChronicle(
          state,
          'fiscal',
          `岁入骤减不敷固定开销，以最低缩编案应急过堂，缺口 ${gap} 万两记入破产预警。`
        );
      }

      const draft = state.newYearCourt.cabinetBudgetDraft;
      let ipCost = 0;
      if (draft && command.decision === 'modify') {
        const taxDiff = Math.abs(taxRate - draft.taxRate) * 100;
        ipCost = Math.round(6 + taxDiff * 2);
      } else if (draft && command.decision === 'veto') {
        ipCost = 16;
      }

      if (ipCost > 0 && !consumeImperialPower(state, ipCost, command.decision === 'veto')) {
        return fail(
          state,
          ERROR_CODES.INSUFFICIENT_IMPERIAL_POWER,
          `皇权点数不足（调整/否决票拟预算需 ${ipCost} 点，现有 ${state.imperialPower.current.toFixed(0)}）`
        );
      }

      const apRes = spendEmperorAp(state, SIM_CONSTANTS.AP_COSTS.newYearCourt);
      if (!apRes.ok) {
        return fail(state, ERROR_CODES.OVERDRAFT_LIMIT, apRes.reason);
      }

      const prevTax = state.fiscal.taxRate;
      state.fiscal.taxRate = taxRate;
      state.fiscal.budgetTiers = { ...command.budgetTiers };
      state.fiscal.projectedAnnualIncome = projectedIncome;
      state.fiscal.projectedAnnualExpense = projectedExpense;
      state.fiscal.reliefReserveRemaining = getBudgetTierCost(
        'reliefReserve',
        command.budgetTiers.reliefReserve
      );

      if (command.remittanceOverrides) {
        for (const [provId, rate] of Object.entries(command.remittanceOverrides)) {
          const prov = state.provinces[provId];
          if (!prov) continue;
          const nextRem = clamp(
            rate,
            SIM_CONSTANTS.REMITTANCE_RATE.min,
            SIM_CONSTANTS.REMITTANCE_RATE.max
          );
          const diff = nextRem - prov.remittanceRate;
          prov.remittanceRate = Math.round(nextRem * 100) / 100;
          if (Math.abs(diff) > 0.01 && prov.governorId) {
            const gov = state.officials[prov.governorId];
            if (gov) {
              gov.hiddenStats.loyalty = clamp(gov.hiddenStats.loyalty - diff * 55, 5, 100);
              propagateRemittanceGrievanceToFaction(state, gov, diff);
            }
          }
        }
      }

      if (command.decision !== 'adopt') {
        state.stats.activeGovernanceActionsThisYear += 1;
      }
      if (taxRate > prevTax + 0.005) {
        recordDecision(state, {
          kind: 'new_year_tax_raise',
          summary: `${state.eraName}${state.calendar.year}年正月加赋（${Math.round(prevTax * 100)}% → ${Math.round(taxRate * 100)}%）`,
          affectedIds: Object.keys(state.provinces),
          causeDecisionIds: [],
          impactScore: Math.round((taxRate - prevTax) * 600),
        });
      }

      recalculateLivingStandardsAndMorale(state, false);
      state.newYearCourt.pendingStep = null;

      pushChronicle(
        state,
        'fiscal',
        `新年预算敲定：税率 ${Math.round(taxRate * 100)}%，预计收入 ${projectedIncome.toFixed(0)} 万两 / 支出 ${projectedExpense.toFixed(0)} 万两。`
      );
      domainEvents.push({ type: 'BUDGET_SET', summary: '年度预算与税率已定案。' });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'RESOLVE_MEMORIAL': {
      const mem = state.memorials.find((m) => m.id === command.memorialId);
      if (!mem) {
        return fail(state, ERROR_CODES.INVALID_MEMORIAL, '未找到该奏折');
      }
      const res = resolveMemorialAction(state, mem, command.action, command.intentToken);
      if (!res.ok) {
        return fail(state, ERROR_CODES.INVALID_MEMORIAL, res.reason);
      }
      domainEvents.push({ type: 'MEMORIAL_RESOLVED', summary: res.summary });
      uiHints.push({ kind: 'success', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'ASSIGN_SPY': {
      const off = state.officials[command.officialId];
      if (!off || (off.status !== 'active' && off.status !== 'in_transit')) {
        return fail(state, ERROR_CODES.INVALID_OFFICIAL, '目标官员不可监视');
      }
      if (state.secretPolice.activeTargetIds.includes(off.id)) {
        return { ok: true, nextState: state, domainEvents, uiHints };
      }
      const maxSlots = getSecretPoliceMaxSlots(state);
      if (state.secretPolice.activeTargetIds.length >= maxSlots) {
        return fail(
          state,
          ERROR_CODES.SPY_SLOTS_FULL,
          `东厂监视槽位已满（上限 ${maxSlots} 人），请先撤回旧目标或提高厂卫经费档位。`
        );
      }
      state.secretPolice.activeTargetIds.push(off.id);
      state.stats.activeGovernanceActionsThisYear += 1;
      const isProv = off.post.kind === 'governor';
      const msg = `已派东厂暗查${off.name}（${isProv ? '地方官 3 旬一报' : '京官次旬回报'}）。`;
      pushChronicle(state, 'spy', msg);
      domainEvents.push({ type: 'SPY_ASSIGNED', summary: msg });
      uiHints.push({ kind: 'info', message: msg });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'UNASSIGN_SPY': {
      state.secretPolice.activeTargetIds = state.secretPolice.activeTargetIds.filter(
        (id) => id !== command.officialId
      );
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'OPEN_MONTHLY_COURT': {
      if (state.monthlyCourt.active) {
        return fail(state, ERROR_CODES.COURT_ALREADY_OPEN, '朝会已然开启');
      }
      const isEmpty = command.mode === 'routine_empty' || state.agendaQueue.length === 0;
      const apCost = isEmpty
        ? SIM_CONSTANTS.AP_COSTS.routineEmptyCourt
        : SIM_CONSTANTS.AP_COSTS.monthlyCourt;
      const apRes = spendEmperorAp(state, apCost);
      if (!apRes.ok) {
        return fail(state, ERROR_CODES.OVERDRAFT_LIMIT, apRes.reason);
      }

      state.monthlyCourtHeldThisMonth = true;
      state.absentCourtStreak = 0;
      state.stats.monthlyCourtsHeld += 1;

      if (isEmpty) {
        state.monthlyCourt.active = true;
        state.monthlyCourt.kind = 'routine_empty';
        state.monthlyCourt.agendaIds = [];
        state.monthlyCourt.debateTranscripts = {};
        pushChronicle(state, 'court', '议题池空，召开例行常朝，众臣请安而退。');
        domainEvents.push({ type: 'ROUTINE_COURT', summary: '例行常朝毕。' });
      } else {
        const picked = state.agendaQueue.slice(0, 3);
        state.monthlyCourt.active = true;
        state.monthlyCourt.kind = 'monthly';
        state.monthlyCourt.agendaIds = picked.map((a) => a.id);
        state.monthlyCourt.debateTranscripts = {};
        for (const ag of picked) {
          state.monthlyCourt.debateTranscripts[ag.id] = buildTemplateDebateLines(state, ag);
        }
        pushChronicle(state, 'court', `召开月度常朝，共提请议题 ${picked.length} 件。`);
        domainEvents.push({ type: 'MONTHLY_COURT_OPENED', summary: `开月度常朝（${picked.length} 题）。` });
      }
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'OPEN_SPECIAL_COURT': {
      const picked = state.agendaQueue.filter((a) => command.agendaIds.includes(a.id)).slice(0, 4);
      const apCost = SIM_CONSTANTS.AP_COSTS.specialCourtBase + picked.length;
      const apRes = spendEmperorAp(state, apCost);
      if (!apRes.ok) {
        return fail(state, ERROR_CODES.OVERDRAFT_LIMIT, apRes.reason);
      }
      state.monthlyCourt.active = true;
      state.monthlyCourt.kind = 'special';
      state.monthlyCourt.agendaIds = picked.map((a) => a.id);
      state.monthlyCourt.debateTranscripts = {};
      for (const ag of picked) {
        state.monthlyCourt.debateTranscripts[ag.id] = buildTemplateDebateLines(state, ag);
      }
      pushChronicle(state, 'court', `召集临时御前议政，议题 ${picked.length} 件。`);
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'CLOSE_COURT': {
      state.monthlyCourt.active = false;
      state.monthlyCourt.kind = null;
      state.monthlyCourt.agendaIds = [];
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'RESOLVE_AGENDA': {
      const res = resolveAgendaCommand(
        state,
        command.agendaId,
        command.resolution,
        command.modifiedLevel,
        command.intentToken
      );
      if (!res.ok) {
        return fail(state, res.code, res.reason);
      }
      recalculateLivingStandardsAndMorale(state, false);
      domainEvents.push({ type: 'AGENDA_RESOLVED', summary: res.summary });
      uiHints.push({ kind: 'success', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'PROPOSE_EDICT': {
      const res = resolveEmperorProposal(
        state,
        command.templateId,
        command.targetId,
        command.numericLevel,
        command.forceIfOpposed,
        command.intentToken
      );
      if (!res.ok) {
        return fail(state, res.code, res.reason);
      }
      recalculateLivingStandardsAndMorale(state, false);
      domainEvents.push({ type: 'EDICT_PROPOSED', summary: res.summary });
      uiHints.push({ kind: 'success', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'PRIVATE_AUDIENCE': {
      const off = state.officials[command.officialId];
      if (!off || (off.status !== 'active' && off.status !== 'in_transit')) {
        return fail(state, ERROR_CODES.INVALID_OFFICIAL, '该官员当前不可召见');
      }
      const apRes = spendEmperorAp(state, SIM_CONSTANTS.AP_COSTS.privateAudience);
      if (!apRes.ok) {
        return fail(state, ERROR_CODES.OVERDRAFT_LIMIT, apRes.reason);
      }
      const { loyaltyDelta, probeSuccess } = resolveIntentToken(
        state,
        off,
        command.intentToken,
        1.0
      );
      // Every audience updates an impression record if not probing (or probe succeeded)
      state.stats.activeGovernanceActionsThisYear += 1;
      if (command.intentToken !== 'probe') {
        recordImpression(state, off.id);
      }
      const reply = renderAudienceReplyFallback({
        officialName: off.name,
        intentToken: command.intentToken,
        traitTags: off.traitTags,
        loyaltyDelta,
        probeSuccess,
        ...(command.messageText !== undefined ? { messageText: command.messageText } : {}),
      });
      pushChronicle(state, 'emperor', `单独召见${off.name}（${command.intentToken}）。`);
      domainEvents.push({ type: 'PRIVATE_AUDIENCE', summary: reply });
      uiHints.push({ kind: 'info', message: reply });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'EMPEROR_ACTIVITY': {
      const act = command.activity;
      const cost =
        act === 'study'
          ? SIM_CONSTANTS.AP_COSTS.study
          : act === 'martial_drill'
            ? SIM_CONSTANTS.AP_COSTS.martialDrill
            : act === 'inspect_troops'
              ? SIM_CONSTANTS.AP_COSTS.inspectTroops
              : SIM_CONSTANTS.AP_COSTS.suburbInspection;

      const apRes = spendEmperorAp(state, cost);
      if (!apRes.ok) {
        return fail(state, ERROR_CODES.OVERDRAFT_LIMIT, apRes.reason);
      }

      if (act === 'study') {
        state.emperor.wisdom = clamp(state.emperor.wisdom + 2.5, 0, 100);
        const msg = `陛下披览经史，智慧增至 ${state.emperor.wisdom.toFixed(0)}。`;
        pushChronicle(state, 'emperor', msg);
        uiHints.push({ kind: 'success', message: msg });
      } else if (act === 'martial_drill') {
        state.emperor.martial = clamp(state.emperor.martial + 2.5, 0, 100);
        const msg = `陛下校场习武，武力增至 ${state.emperor.martial.toFixed(0)}。`;
        pushChronicle(state, 'emperor', msg);
        uiHints.push({ kind: 'success', message: msg });
      } else if (act === 'inspect_troops') {
        const zhili = state.provinces.zhili;
        if (zhili) zhili.garrison += 2;
        const msg = '陛下巡视京营，军备士气振作。';
        pushChronicle(state, 'emperor', msg);
        uiHints.push({ kind: 'success', message: msg });
      } else {
        const outcome = runIncognitoInspection(state);
        domainEvents.push({
          type: 'INCOGNITO_INSPECTION',
          summary: outcome.summary,
          data: { eventId: outcome.event.id, category: outcome.event.category, mitigated: outcome.mitigated },
        });
        uiHints.push({ kind: outcome.hintKind, message: outcome.summary });
      }
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'APPOINT_OFFICIAL': {
      const off = state.officials[command.officialId];
      if (!off || off.status === 'dead' || off.status === 'exiled' || off.status === 'retired') {
        return fail(state, ERROR_CODES.INVALID_OFFICIAL, '目标官员不可任免');
      }
      if (command.targetPost.kind !== 'none') {
        off.tier = 'hot';
        if (off.wealth === null) {
          const isVice =
            command.targetPost.kind === 'ministry' && command.targetPost.rank === 'vice_minister';
          const baseSalary = isVice ? 5 : 8;
          const stipend = off.publicStats.prestige >= 75 ? 2 : 1;
          off.wealth = {
            realBalance: Math.round(18 + (100 - off.hiddenStats.integrity) * 0.8),
            salary: baseSalary,
            stipend,
            upkeep: baseSalary,
            grayIncomeTotal: 0,
          };
        }
      }
      if (command.targetPost.kind === 'governor') {
        const prov = state.provinces[command.targetPost.provinceId];
        if (!prov) {
          return fail(state, ERROR_CODES.INVALID_OFFICIAL, '目标行省不存在');
        }
        // Old governor removed -> vacuum until new governor arrives
        if (prov.governorId && prov.governorId !== off.id) {
          const oldGov = state.officials[prov.governorId];
          if (oldGov) {
            oldGov.status = 'reserve';
            oldGov.post = { kind: 'none' };
          }
        }
        prov.governorId = null;
        prov.governorVacuumUntilTurn = state.calendar.turnIndex + prov.travelXuns;
        off.status = 'in_transit';
        off.post = { kind: 'governor', provinceId: prov.id };
        off.transit = {
          purpose: 'dispatch',
          targetId: prov.id,
          arriveTurn: state.calendar.turnIndex + prov.travelXuns,
        };
        pushChronicle(
          state,
          'province',
          `改任${off.name}为${prov.name}督抚，赴任途中（${prov.travelXuns} 旬）该省暂停自建。`
        );
      } else if (command.targetPost.kind === 'ministry') {
        off.status = 'active';
        off.transit = null;
        off.post = command.targetPost;
      }
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'RESOLVE_BANKRUPTCY': {
      const res = resolveBankruptcyPoison(state, command.poison);
      if (!res.ok) {
        return fail(state, res.code, res.reason);
      }
      domainEvents.push({ type: 'BANKRUPTCY_RESOLVED', summary: res.summary });
      uiHints.push({ kind: 'warning', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'SECRET_POLICE_REWARD': {
      const res = executeSecretPoliceReward(state, command.officialId);
      if (!res.ok) return fail(state, res.code, res.reason);
      domainEvents.push({ type: 'SECRET_POLICE_REWARD', summary: res.summary });
      uiHints.push({ kind: 'success', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'SECRET_POLICE_CONFISCATE': {
      const res = executeSecretPoliceConfiscate(state, command.officialId);
      if (!res.ok) return fail(state, res.code, res.reason);
      domainEvents.push({ type: 'SECRET_POLICE_CONFISCATE', summary: res.summary });
      uiHints.push({ kind: 'warning', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'COURT_PUNISH_OFFICIAL': {
      const res = executeCourtPunishment(
        state,
        command.officialId,
        command.severity,
        command.exemptedIds,
        command.forceIfOpposed,
        command.intentToken
      );
      if (!res.ok) return fail(state, res.code, res.reason);
      domainEvents.push({ type: 'COURT_PUNISH_OFFICIAL', summary: res.summary });
      uiHints.push({ kind: 'warning', message: res.summary });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'END_XUN': {
      executeEndXunAndBeginNext(state, domainEvents, uiHints);
      return { ok: true, nextState: state, domainEvents, uiHints };
    }

    case 'FAST_FORWARD': {
      const limit = Math.min(36, Math.max(1, command.maxXuns ?? 12));
      const initialCheck = canFastForward(state);
      if (!initialCheck.allowed) {
        return fail(
          state,
          ERROR_CODES.FAST_FORWARD_BLOCKED,
          initialCheck.reason ?? '当前不可快进'
        );
      }
      let steps = 0;
      while (steps < limit) {
        const chk = canFastForward(state);
        if (!chk.allowed) break;
        executeEndXunAndBeginNext(state, domainEvents, uiHints);
        steps += 1;
        if (state.gameOver !== null) break;
      }
      const msg = `已快进 ${steps} 旬至 ${state.eraName}${state.calendar.year}年${state.calendar.month}月第${state.calendar.xun}旬。`;
      uiHints.unshift({ kind: 'info', message: msg });
      domainEvents.push({ type: 'FAST_FORWARD_DONE', summary: msg });
      return { ok: true, nextState: state, domainEvents, uiHints };
    }
  }
}
