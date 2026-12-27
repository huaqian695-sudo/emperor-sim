import { MINISTRY_LABELS } from '@emperor-sim/content';
import type { GameState, IntentToken, NarrativeContext, Official } from '../state/types.js';
import { computeNationalMorale } from '../economy/living-standard.js';

function describeOfficialPost(off: Official, state: Readonly<GameState>): string {
  if (state.cabinet.chiefGrandSecretaryId === off.id) return '内阁首辅';
  if (off.post.kind === 'ministry') {
    const m = MINISTRY_LABELS[off.post.ministry];
    return off.post.rank === 'minister' ? `${m}尚书` : `${m}侍郎`;
  }
  if (off.post.kind === 'governor') {
    const prov = state.provinces[off.post.provinceId];
    return `${prov?.name ?? '地方'}督抚`;
  }
  return '候补';
}

/**
 * 将隐藏数值转写为定性「表演指令」——严禁在返回结构中出现数字或 hiddenStats/wealth 键名。
 */
function buildPerformanceDirective(off: Official): string {
  const loyPart =
    off.hiddenStats.loyalty >= 78
      ? '你对皇帝发自内心地敬重忠恳，愿为社稷建言。'
      : off.hiddenStats.loyalty >= 55
        ? '你循规蹈矩，言辞谨守臣礼，但未必肯冒死力争。'
        : '你对皇帝暗怀不满，表面恭顺，若涉及自身权限则倾向推诿。';

  const intPart =
    off.hiddenStats.integrity >= 78
      ? '你操守清正，谈及钱粮损耗与贪腐时颇为忧愤。'
      : off.hiddenStats.integrity >= 55
        ? '你处事圆融，对旧例火耗多采默许态度。'
        : '你对清查账目与缩减预算极为忌惮，发言倾向转移视线或拖延。';

  return `${loyPart}${intPart}`;
}

/**
 * 脱敏 Prompt 上下文构造器（硬防线：过滤死/贬/致仕人物，绝不泄漏 hiddenStats / wealth）。
 */
export function buildNarrativeContext(
  state: Readonly<GameState>,
  scene: string,
  participantIds: readonly string[],
  intentToken?: IntentToken,
  playerNote?: string
): NarrativeContext {
  const participants: NarrativeContext['participants'] = [];

  for (const id of participantIds) {
    const off = state.officials[id];
    if (!off) continue;
    // 严格剔除不可登场人物
    if (off.status === 'dead' || off.status === 'exiled' || off.status === 'retired') {
      continue;
    }

    participants.push({
      officialId: off.id,
      name: off.name,
      socialClass: off.socialClass,
      postLabel: describeOfficialPost(off, state),
      factionId: off.factionId,
      publicStats: {
        admin: off.publicStats.admin,
        military: off.publicStats.military,
        intrigue: off.publicStats.intrigue,
        prestige: off.publicStats.prestige,
      },
      traitTags: [...off.traitTags],
      performanceDirective: buildPerformanceDirective(off),
    });
  }

  return {
    scene,
    calendarLabel: `${state.eraName}${state.calendar.year}年${state.calendar.month}月第${state.calendar.xun}旬`,
    dynastyLabel: state.dynastyName,
    macroSnapshot: {
      treasury: Math.round(state.treasury),
      nationalMorale: Math.round(computeNationalMorale(state)),
      cabinetApproval: Math.round(state.cabinet.approval),
      grainPriceIndex: Math.round(state.market.nationalPriceIndex.grain * 100) / 100,
      activeCrisisStages: state.crises
        .filter((c) => c.stage > 0)
        .map((c) => ({ id: c.id, stage: c.stage, targetId: c.targetId })),
    },
    recentChronicle: state.chronicle.slice(-6).map((c) => c.text),
    participants,
    ...(intentToken ? { intentToken } : {}),
    ...(playerNote ? { playerNote } : {}),
  };
}
