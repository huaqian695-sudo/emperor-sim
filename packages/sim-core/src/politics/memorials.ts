import { MEMORIAL_TEMPLATES, SIM_CONSTANTS, renderMemorialFallback } from '@emperor-sim/content';
import {
  type CompletionPredicate,
  type GameState,
  type IntentToken,
  type Memorial,
  type Official,
} from '../state/types.js';
import { nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { computeCabinetDraft } from './cabinet.js';
import { resolveIntentToken } from './knowledge.js';
import { isGovernorDefiant } from '../crises/chain-governor.js';

export function resolveMemorialAction(
  state: GameState,
  memorial: Memorial,
  action: 'file' | 'vermilion_note' | 'reject' | 'approve' | 'summon',
  intentToken?: IntentToken
): { ok: true; summary: string } | { ok: false; reason: string } {
  if (memorial.status !== 'unread') {
    return { ok: false, reason: '该奏折已然处置完毕' };
  }

  const sender = state.officials[memorial.senderId];
  const tpl = MEMORIAL_TEMPLATES[memorial.templateId];

  if (action === 'file') {
    memorial.status = 'filed';
    // 信息折留中无惩罚；公事要求折留中触发轻微寒心
    if (memorial.category === 'request' && sender && sender.status === 'active') {
      sender.hiddenStats.loyalty = clamp(sender.hiddenStats.loyalty - 1.5, 5, 100);
      pushChronicle(state, 'memorial', `留中不发${sender.name}之「${tpl?.title ?? memorial.templateId}」。`);
      return { ok: true, summary: `已留中，${sender.name}略有寒心。` };
    }
    return { ok: true, summary: '已阅讫归档。' };
  }

  if (action === 'vermilion_note') {
    memorial.status = 'filed';
    const token: IntentToken = intentToken ?? 'appease';
    if (sender && sender.status === 'active') {
      resolveIntentToken(state, sender, token, 0.5);
    }
    pushChronicle(state, 'memorial', `朱批回复${sender?.name ?? '臣工'}之折（${token}）。`);
    return { ok: true, summary: '已落朱批回复。' };
  }

  if (action === 'summon') {
    if (!sender || sender.status !== 'active' || sender.post.kind !== 'governor') {
      return { ok: false, reason: '仅在任地方督抚可下旨召京述职' };
    }
    const prov = state.provinces[sender.post.provinceId];
    // 危机链二：低忠诚且拥兵/财力雄厚之督抚可能托病抗旨不来
    if (isGovernorDefiant(state, sender.id)) {
      if (prov) {
        prov.governorDefianceProgress = clamp((prov.governorDefianceProgress ?? 0) + 12, 0, 100);
      }
      memorial.status = 'rejected';
      const params = { provinceId: prov?.id ?? '', provinceName: prov?.name ?? '地方' };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'governor_defiance_excuse',
        category: 'info',
        senderId: sender.id,
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'governor_defiance_excuse',
          senderName: sender.name,
          senderTitle: `${prov?.name ?? '地方'}督抚`,
          params,
        }),
      });
      pushChronicle(
        state,
        'crisis',
        `【抗旨】${prov?.name ?? '地方'}督抚${sender.name}托病推辞不入京述职！`
      );
      return { ok: true, summary: `${sender.name}托病抗旨不来，局势愈发紧张！` };
    }
    const travelXuns = prov ? prov.travelXuns : 2;
    sender.status = 'in_transit';
    sender.transit = {
      purpose: 'summon',
      targetId: 'capital',
      arriveTurn: state.calendar.turnIndex + travelXuns,
    };
    memorial.status = 'approved';
    pushChronicle(
      state,
      'memorial',
      `下旨召${prov?.name ?? '地方'}督抚${sender.name}入京述职（约 ${travelXuns} 旬抵京，期间地方自建照常）。`
    );
    return { ok: true, summary: `已召${sender.name}入京述职（${travelXuns} 旬后抵京）。` };
  }

  if (action === 'reject') {
    memorial.status = 'rejected';
    if (sender && sender.status === 'active') {
      sender.hiddenStats.loyalty = clamp(sender.hiddenStats.loyalty - 3.5, 5, 100);
      recordDecision(state, {
        kind: 'reject_memorial',
        summary: `驳回${sender.name}「${tpl?.title ?? memorial.templateId}」`,
        affectedIds: [sender.id],
        causeDecisionIds: [],
        impactScore: 5,
      });
    }
    pushChronicle(state, 'memorial', `驳回${sender?.name ?? '臣工'}「${tpl?.title ?? memorial.templateId}」。`);
    return { ok: true, summary: '已驳回该折。' };
  }

  // approve
  if (memorial.category !== 'request') {
    // Allow gracefully handling retirement info memorial
    if (memorial.templateId === 'official_retirement_request' && sender && sender.status === 'active') {
      memorial.status = 'approved';
      retireAndReplaceOfficial(state, sender);
      pushChronicle(state, 'memorial', `恩准老臣${sender.name}乞骸骨致仕，已自储备库补缺。`);
      return { ok: true, summary: `已准${sender.name}体面致仕。` };
    }
    memorial.status = 'filed';
    return { ok: true, summary: '信息折已阅讫。' };
  }

  memorial.status = 'approved';
  const linkedAgendaId = tpl?.linkedAgendaTemplateId ?? 'local_yamen_rectification';
  const predicate = buildCompletionPredicate(memorial, linkedAgendaId);

  const todoId = nextId(state, 'todo');
  state.todos.push({
    id: todoId,
    sourceMemorialId: memorial.id,
    requesterId: memorial.senderId,
    templateId: memorial.templateId,
    params: { ...memorial.params },
    createdTurn: state.calendar.turnIndex,
    dueTurn: state.calendar.turnIndex + SIM_CONSTANTS.TODO_DUE_XUNS,
    completionPredicate: predicate,
    status: 'active',
  });

  // Push matching agenda immediately into agendaQueue
  const scope =
    linkedAgendaId === 'emergency_disaster_relief' ||
    linkedAgendaId === 'provincial_tax_exemption' ||
    linkedAgendaId === 'rectify_corruption_audit'
      ? 'major_state'
      : 'routine';

  const agendaDraftItem = {
    templateId: linkedAgendaId,
    params: { ...memorial.params },
  };
  state.agendaQueue.push({
    id: nextId(state, 'agd'),
    templateId: linkedAgendaId,
    scope,
    origin: 'memorial',
    proposerId: memorial.senderId,
    params: { ...memorial.params },
    cabinetDraft: computeCabinetDraft(state, agendaDraftItem),
    createdTurn: state.calendar.turnIndex,
  });

  // If predicate is agenda_created, complete immediately with a positive loyalty nudge
  evaluateTodos(state, { event: 'agenda_created', templateId: linkedAgendaId, targetId: String(memorial.params.provinceId ?? memorial.params.targetId ?? '') });

  pushChronicle(
    state,
    'memorial',
    `准奏${sender?.name ?? '臣工'}「${tpl?.title ?? memorial.templateId}」，列为御前待办并入朝会议题池。`
  );
  return { ok: true, summary: `已准奏并生成议题与 9 旬待办。` };
}

function buildCompletionPredicate(memorial: Memorial, linkedAgendaId: string): CompletionPredicate {
  const tpl = MEMORIAL_TEMPLATES[memorial.templateId];
  const provinceId = String(memorial.params.provinceId ?? 'henan');
  const targetId = String(memorial.params.targetId ?? '');

  switch (tpl?.predicateType) {
    case 'agenda_created':
      return { type: 'agenda_created', templateId: linkedAgendaId, targetId: provinceId };
    case 'tax_exemption_granted':
      return { type: 'tax_exemption_granted', provinceId };
    case 'reserve_dispatched':
      return { type: 'reserve_dispatched', resource: 'grain', provinceId };
    case 'official_removed':
      return { type: 'official_removed', officialId: targetId };
    case 'agenda_passed':
    default:
      return { type: 'agenda_passed', templateId: linkedAgendaId, targetId: provinceId };
  }
}

export interface TodoEventSignal {
  event:
    | 'agenda_created'
    | 'agenda_passed'
    | 'official_removed'
    | 'tax_exemption_granted'
    | 'reserve_dispatched';
  templateId?: string;
  targetId?: string;
  provinceId?: string;
  officialId?: string;
}

export function evaluateTodos(state: GameState, signal?: TodoEventSignal): void {
  for (const todo of state.todos) {
    if (todo.status !== 'active') continue;

    const req = state.officials[todo.requesterId];
    // 中途失效：人物死亡/贬谪/致仕，自动结束且无惩罚
    if (
      req &&
      (req.status === 'dead' || req.status === 'retired' || req.status === 'exiled')
    ) {
      todo.status = 'cancelled';
      continue;
    }

    if (signal) {
      const pred = todo.completionPredicate;
      let matched = false;
      if (pred.type === 'agenda_created' && signal.event === 'agenda_created') {
        matched = pred.templateId === signal.templateId;
      } else if (pred.type === 'agenda_passed' && signal.event === 'agenda_passed') {
        matched = pred.templateId === signal.templateId;
      } else if (pred.type === 'tax_exemption_granted' && signal.event === 'tax_exemption_granted') {
        matched = pred.provinceId === signal.provinceId;
      } else if (pred.type === 'reserve_dispatched' && signal.event === 'reserve_dispatched') {
        matched = pred.provinceId === signal.provinceId;
      } else if (pred.type === 'official_removed' && signal.event === 'official_removed') {
        matched = pred.officialId === signal.officialId;
      }

      if (matched) {
        todo.status = 'completed';
        if (req && (req.status === 'active' || req.status === 'in_transit')) {
          req.hiddenStats.loyalty = clamp(req.hiddenStats.loyalty + 7, 5, 100);
          pushChronicle(state, 'memorial', `御前待办如期兑现，${req.name}感念圣恩。`);
        }
        continue;
      }
    }

    if (state.calendar.turnIndex >= todo.dueTurn) {
      todo.status = 'overdue';
      if (req && (req.status === 'active' || req.status === 'in_transit')) {
        req.hiddenStats.loyalty = clamp(req.hiddenStats.loyalty - 5, 5, 100);
        pushChronicle(state, 'memorial', `御前待办逾期未办，${req.name}略有怨望。`);
      }
    }
  }
}

export function advanceOfficialTransits(state: GameState): void {
  for (const off of Object.values(state.officials)) {
    if (off.status === 'in_transit' && off.transit && state.calendar.turnIndex >= off.transit.arriveTurn) {
      const purpose = off.transit.purpose;
      const targetId = off.transit.targetId;
      off.transit = null;
      off.status = 'active';
      if (purpose === 'dispatch') {
        const prov = state.provinces[targetId];
        if (prov) {
          prov.governorId = off.id;
          prov.governorVacuumUntilTurn = null;
          off.post = { kind: 'governor', provinceId: targetId };
          pushChronicle(state, 'province', `新任${prov.name}督抚${off.name}抵任视事，地方真空期结束。`);
        }
      } else if (purpose === 'summon') {
        pushChronicle(state, 'memorial', `${off.name}已奉旨抵京待召。`);
      }
    }
  }
}

export function retireAndReplaceOfficial(state: GameState, target: Official): void {
  const oldPost = target.post;
  target.status = 'retired';
  target.post = { kind: 'none' };

  // Remove from cabinet if present
  if (state.cabinet.chiefGrandSecretaryId === target.id) {
    state.cabinet.chiefGrandSecretaryId = null;
  }
  state.cabinet.grandSecretaryIds = state.cabinet.grandSecretaryIds.filter((id) => id !== target.id);

  // Pick a reserve replacement
  const reserve = Object.values(state.officials).find((o) => o.status === 'reserve');
  if (reserve && oldPost.kind !== 'none') {
    reserve.tier = 'hot';
    if (reserve.wealth === null) {
      const isVice = oldPost.kind === 'ministry' && oldPost.rank === 'vice_minister';
      const baseSalary = isVice ? 5 : 8;
      const stipend = reserve.publicStats.prestige >= 75 ? 2 : 1;
      reserve.wealth = {
        realBalance: Math.round(18 + (100 - reserve.hiddenStats.integrity) * 0.8),
        salary: baseSalary,
        stipend,
        upkeep: baseSalary,
        grayIncomeTotal: 0,
      };
    }
    if (oldPost.kind === 'governor') {
      const prov = state.provinces[oldPost.provinceId];
      if (prov) {
        prov.governorId = null;
        // 免职赴任真空期：暂停地方自建
        prov.governorVacuumUntilTurn = state.calendar.turnIndex + prov.travelXuns;
        reserve.status = 'in_transit';
        reserve.post = { kind: 'governor', provinceId: prov.id };
        reserve.transit = {
          purpose: 'dispatch',
          targetId: prov.id,
          arriveTurn: state.calendar.turnIndex + prov.travelXuns,
        };
      }
    } else {
      reserve.status = 'active';
      reserve.post = oldPost;
    }
  } else if (oldPost.kind === 'governor') {
    const prov = state.provinces[oldPost.provinceId];
    if (prov) {
      prov.governorId = null;
      prov.governorVacuumUntilTurn = state.calendar.turnIndex + prov.travelXuns;
    }
  }

  evaluateTodos(state, { event: 'official_removed', officialId: target.id });
}
