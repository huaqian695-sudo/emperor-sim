import {
  FACILITY_LABELS,
  INSPECTION_EVENTS,
  INSPECTION_EVENTS_BY_ID,
  SIM_CONSTANTS,
  renderMemorialFallback,
  type InspectionEffects,
  type InspectionEvent,
} from '@emperor-sim/content';
import type { GameState, Official } from '../state/types.js';
import { pickOne, pickWeighted } from '../rng/prng.js';
import { addModifier, nextId, pushChronicle } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { recalculateLivingStandardsAndMorale } from '../economy/living-standard.js';
import { recordImpression } from './knowledge.js';
import {
  getUsurpationStage,
  reduceUsurpationEntrenchment,
} from '../crises/chain-usurpation.js';

export interface EligibleInspectionEvent {
  event: InspectionEvent;
  probability: number;
}

export interface InspectionOutcome {
  event: InspectionEvent;
  mitigated: boolean;
  summary: string;
  hintKind: 'success' | 'info' | 'warning' | 'danger';
}

function getCorruptActiveOfficials(state: Readonly<GameState>): Official[] {
  return Object.values(state.officials).filter(
    (o) =>
      o.status === 'active' &&
      (o.post.kind === 'ministry' || o.post.kind === 'governor') &&
      o.hiddenStats.integrity < 60
  );
}

/**
 * 依据当前月份、是否已触发唯一事件及经济/朝堂条件筛选可用事件，并附归一化概率。
 */
export function getEligibleInspectionEvents(
  state: Readonly<GameState>
): EligibleInspectionEvent[] {
  const triggered = new Set(state.triggeredInspectionEventIds ?? []);
  const hasCorrupt = getCorruptActiveOfficials(state).length > 0;
  const usurpStage = getUsurpationStage(state);
  const hasRebellion = Object.values(state.provinces).some((p) => p.rebellionLevel >= 12);
  const month = state.calendar.month;

  const eligible = INSPECTION_EVENTS.filter((ev) => {
    if (ev.uniqueOnce && triggered.has(ev.id)) return false;
    if (ev.months && !ev.months.includes(month)) return false;
    const cond = ev.conditions;
    if (cond) {
      if (
        cond.requireMissingReformId &&
        state.unlockedReformIds.includes(cond.requireMissingReformId)
      ) {
        return false;
      }
      if (
        cond.minGrainPriceIndex !== undefined &&
        state.market.nationalPriceIndex.grain < cond.minGrainPriceIndex
      ) {
        return false;
      }
      if (cond.minTreasury !== undefined && state.treasury < cond.minTreasury) {
        return false;
      }
      if (cond.maxTreasury !== undefined && state.treasury > cond.maxTreasury) {
        return false;
      }
      if (cond.requireCorruptOfficial && !hasCorrupt) {
        return false;
      }
      if (cond.minYear !== undefined && state.calendar.year < cond.minYear) {
        return false;
      }
      if (cond.minUsurpationStage !== undefined && usurpStage < cond.minUsurpationStage) {
        return false;
      }
      if (cond.requireActiveRebellion && !hasRebellion) {
        return false;
      }
    }
    return true;
  });

  if (eligible.length === 0) {
    const fallback = INSPECTION_EVENTS_BY_ID['academy_debate'];
    return fallback ? [{ event: fallback, probability: 1 }] : [];
  }

  const totalWeight = eligible.reduce((sum, ev) => sum + ev.weight, 0);
  return eligible.map((ev) => ({
    event: ev,
    probability: ev.weight / Math.max(1e-9, totalWeight),
  }));
}

function formatEffectsSummary(fx: InspectionEffects, extras: string[]): string {
  const parts: string[] = [];
  if (fx.wisdomDelta) parts.push(`智慧 ${fx.wisdomDelta > 0 ? '+' : ''}${fx.wisdomDelta}`);
  if (fx.martialDelta) parts.push(`武力 ${fx.martialDelta > 0 ? '+' : ''}${fx.martialDelta}`);
  if (fx.healthDelta) parts.push(`健康 ${fx.healthDelta > 0 ? '+' : ''}${fx.healthDelta}`);
  if (fx.treasuryDelta) parts.push(`国库 ${fx.treasuryDelta > 0 ? '+' : ''}${fx.treasuryDelta}万`);
  if (fx.imperialPowerDelta) {
    parts.push(`皇权 ${fx.imperialPowerDelta > 0 ? '+' : ''}${fx.imperialPowerDelta}`);
  }
  if (fx.grainReserveDelta) {
    parts.push(`太仓粮 ${fx.grainReserveDelta > 0 ? '+' : ''}${fx.grainReserveDelta}`);
  }
  if (fx.militaryReserveDelta) {
    parts.push(`武库军备 ${fx.militaryReserveDelta > 0 ? '+' : ''}${fx.militaryReserveDelta}`);
  }
  if (fx.zhiliMoraleDelta) {
    parts.push(`直隶民心 ${fx.zhiliMoraleDelta > 0 ? '+' : ''}${fx.zhiliMoraleDelta}`);
  }
  if (fx.zhiliGarrisonDelta) {
    parts.push(`京畿驻军 ${fx.zhiliGarrisonDelta > 0 ? '+' : ''}${fx.zhiliGarrisonDelta}`);
  }
  if (fx.zhiliGrainShockDelta) {
    parts.push(`直隶粮价冲击 ${fx.zhiliGrainShockDelta > 0 ? '+' : ''}${Math.round(fx.zhiliGrainShockDelta * 100)}%`);
  }
  if (fx.randomProvinceMoraleDelta) {
    parts.push(`外省民心 ${fx.randomProvinceMoraleDelta > 0 ? '+' : ''}${fx.randomProvinceMoraleDelta}`);
  }
  if (fx.wuweiScoreDelta) {
    parts.push(`垂拱 ${fx.wuweiScoreDelta > 0 ? '+' : ''}${fx.wuweiScoreDelta}`);
  }
  if (fx.entrenchmentDelta) {
    parts.push(`权臣架空 ${fx.entrenchmentDelta > 0 ? '+' : ''}${fx.entrenchmentDelta}`);
  }
  if (fx.randomOfficialLoyaltyDelta) {
    parts.push(`朝臣忠诚 ${fx.randomOfficialLoyaltyDelta > 0 ? '+' : ''}${fx.randomOfficialLoyaltyDelta}`);
  }
  if (fx.cabinetApprovalDelta) {
    parts.push(`内阁拥戴 ${fx.cabinetApprovalDelta > 0 ? '+' : ''}${fx.cabinetApprovalDelta}`);
  }
  parts.push(...extras);
  return parts.length > 0 ? `（${parts.join('，')}）` : '';
}

function findActiveCensor(state: Readonly<GameState>): Official | undefined {
  return Object.values(state.officials).find(
    (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'censorate'
  );
}

/**
 * 执行一次确定性加权的「微服私访 / 京郊体察」事件抽取与结算。
 */
export function runIncognitoInspection(
  state: GameState,
  forcedEventId?: string
): InspectionOutcome {
  let picked: InspectionEvent;
  if (forcedEventId && INSPECTION_EVENTS_BY_ID[forcedEventId]) {
    picked = INSPECTION_EVENTS_BY_ID[forcedEventId]!;
  } else {
    const eligible = getEligibleInspectionEvents(state);
    const [chosen, nextRng] = pickWeighted(
      state.rngState,
      eligible.map((e) => ({ item: e.event, weight: e.event.weight }))
    );
    state.rngState = nextRng;
    picked = chosen;
  }

  // 属性检定（高智慧 / 高武力可化解惩罚或额外获奖）
  let mitigated = false;
  let narrative = picked.narrative;
  let fx: InspectionEffects = picked.effects;
  if (picked.highStatCheck) {
    const currentStat =
      picked.highStatCheck.stat === 'wisdom' ? state.emperor.wisdom : state.emperor.martial;
    if (currentStat >= picked.highStatCheck.threshold) {
      mitigated = true;
      narrative = picked.highStatCheck.altNarrative;
      fx = picked.highStatCheck.altEffects;
    }
  }

  const extras: string[] = [];

  if (fx.wisdomDelta !== undefined) {
    state.emperor.wisdom = clamp(
      Math.round((state.emperor.wisdom + fx.wisdomDelta) * 10) / 10,
      0,
      100
    );
  }
  if (fx.martialDelta !== undefined) {
    state.emperor.martial = clamp(
      Math.round((state.emperor.martial + fx.martialDelta) * 10) / 10,
      0,
      100
    );
  }
  if (fx.healthDelta !== undefined) {
    // 常规微服私访最低保留 1 点健康，不直接一击暴毙
    state.emperor.health = clamp(
      Math.round((state.emperor.health + fx.healthDelta) * 10) / 10,
      1,
      state.emperor.healthCap
    );
  }
  if (fx.treasuryDelta !== undefined) {
    state.treasury = Math.max(0, Math.round((state.treasury + fx.treasuryDelta) * 10) / 10);
  }
  if (fx.imperialPowerDelta !== undefined) {
    state.imperialPower.current = clamp(
      Math.round((state.imperialPower.current + fx.imperialPowerDelta) * 10) / 10,
      0,
      state.imperialPower.cap
    );
  }
  if (fx.grainReserveDelta !== undefined) {
    state.strategicReserves.grain = clamp(
      Math.round((state.strategicReserves.grain + fx.grainReserveDelta) * 10) / 10,
      0,
      600
    );
  }
  if (fx.militaryReserveDelta !== undefined) {
    state.strategicReserves.military = clamp(
      Math.round((state.strategicReserves.military + fx.militaryReserveDelta) * 10) / 10,
      0,
      450
    );
  }
  if (fx.wuweiScoreDelta !== undefined) {
    state.imperialPower.wuweiScore = clamp(
      Math.round((state.imperialPower.wuweiScore + fx.wuweiScoreDelta) * 10) / 10,
      0,
      SIM_CONSTANTS.IMPERIAL_POWER.wuweiMaxScore
    );
  }
  if (fx.entrenchmentDelta !== undefined) {
    if (fx.entrenchmentDelta < 0) {
      reduceUsurpationEntrenchment(state, -fx.entrenchmentDelta);
    } else {
      // 私访遭遇暗探不会直接一击篡位，最高卡在 99
      state.cabinet.entrenchment = clamp(
        Math.round((state.cabinet.entrenchment + fx.entrenchmentDelta) * 100) / 100,
        0,
        99
      );
    }
  }

  const zhili = state.provinces.zhili;
  if (zhili) {
    if (fx.zhiliGrainShockDelta !== undefined) {
      zhili.priceShockMultiplier.grain = clamp(
        zhili.priceShockMultiplier.grain + fx.zhiliGrainShockDelta,
        0.5,
        2.2
      );
    }
    if (fx.zhiliGarrisonDelta !== undefined) {
      zhili.garrison = Math.max(5, Math.round(zhili.garrison + fx.zhiliGarrisonDelta));
    }
    if (fx.zhiliFacilityUpgrade !== undefined) {
      const fac = zhili.facilities[fx.zhiliFacilityUpgrade];
      if (fac.level < fac.cap) {
        fac.level += 1;
        state.stats.facilityUpgradesTotal += 1;
        extras.push(`直隶${FACILITY_LABELS[fx.zhiliFacilityUpgrade]}升至 ${fac.level} 级`);
      }
    }
    if (fx.zhiliMoraleDelta !== undefined) {
      addModifier(state, {
        target: { kind: 'province_morale', provinceId: zhili.id },
        delta: fx.zhiliMoraleDelta,
        sourceType: 'event',
        sourceId: picked.id,
        label: picked.title,
        expiresTurn: state.calendar.turnIndex + 12,
      });
    }
  }

  if (fx.randomProvinceMoraleDelta !== undefined) {
    const outerProvs = Object.values(state.provinces).filter((p) => p.id !== 'zhili');
    if (outerProvs.length > 0) {
      const [prov, nextRng] = pickOne(state.rngState, outerProvs);
      state.rngState = nextRng;
      addModifier(state, {
        target: { kind: 'province_morale', provinceId: prov.id },
        delta: fx.randomProvinceMoraleDelta,
        sourceType: 'event',
        sourceId: picked.id,
        label: picked.title,
        expiresTurn: state.calendar.turnIndex + 12,
      });
      extras.push(`${prov.name}民心波动`);
    }
  }

  if (fx.randomOfficialLoyaltyDelta !== undefined) {
    const activeOffs = Object.values(state.officials).filter((o) => o.status === 'active');
    if (activeOffs.length > 0) {
      const [off, nextRng] = pickOne(state.rngState, activeOffs);
      state.rngState = nextRng;
      off.hiddenStats.loyalty = clamp(
        Math.round((off.hiddenStats.loyalty + fx.randomOfficialLoyaltyDelta) * 10) / 10,
        5,
        100
      );
      extras.push(`恩及${off.name}`);
    }
  }

  if (fx.cabinetApprovalDelta !== undefined) {
    addModifier(state, {
      target: { kind: 'cabinet_approval' },
      delta: fx.cabinetApprovalDelta,
      sourceType: 'event',
      sourceId: picked.id,
      label: picked.title,
      expiresTurn: state.calendar.turnIndex + 12,
    });
  }

  if (fx.unlockReformId && !state.unlockedReformIds.includes(fx.unlockReformId)) {
    state.unlockedReformIds.push(fx.unlockReformId);
    extras.push('解锁改革伏笔「开放商籍科考」');
  }

  if (fx.recruitReserveTalent) {
    const spec =
      typeof fx.recruitReserveTalent === 'object'
        ? fx.recruitReserveTalent
        : {
            name: '沈明远',
            originProvinceId: 'zhili',
            ageYears: 28,
            socialClass: 'townsman' as const,
            admin: 79,
            military: 32,
            intrigue: 58,
            prestige: 40,
            loyalty: 84,
            integrity: 86,
            traitTags: ['清廉', '务实', '直言'],
          };
    const id = nextId(state, 'talent');
    const newTalent: Official = {
      id,
      name: spec.name,
      originProvinceId: spec.originProvinceId,
      ageYears: spec.ageYears,
      socialClass: spec.socialClass,
      status: 'reserve',
      post: { kind: 'none' },
      transit: null,
      factionId: null,
      tier: 'cold',
      publicStats: {
        admin: spec.admin,
        military: spec.military,
        intrigue: spec.intrigue,
        prestige: spec.prestige,
      },
      hiddenStats: {
        loyalty: spec.loyalty,
        integrity: spec.integrity,
      },
      traitTags: [...spec.traitTags],
      wealth: null,
    };
    state.officials[id] = newTalent;
    extras.push(`拔擢「${newTalent.name}」入才人储备库`);
  }

  if (fx.refreshRandomImpression) {
    const ministers = Object.values(state.officials).filter(
      (o) => o.status === 'active' && o.post.kind === 'ministry'
    );
    if (ministers.length > 0) {
      const [target, nextRng] = pickOne(state.rngState, ministers);
      state.rngState = nextRng;
      recordImpression(state, target.id);
      extras.push(`刷新「${target.name}」观感档`);
    }
  }

  if (fx.exposeCorruptOfficial) {
    const corrupt = getCorruptActiveOfficials(state);
    if (corrupt.length > 0) {
      const [target, nextRng] = pickOne(state.rngState, corrupt);
      state.rngState = nextRng;
      recordImpression(state, target.id);
      const censor = findActiveCensor(state);
      const params = { targetId: target.id, targetName: target.name };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'censor_corruption_hint',
        category: 'info',
        senderId: censor?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'censor_corruption_hint',
          senderName: censor?.name ?? '御史',
          senderTitle: '都察院',
          params,
        }),
      });
      extras.push(`获「${target.name}」风闻密折`);
    }
  }

  if (fx.emitRemonstranceMemorial) {
    const censor = findActiveCensor(state);
    state.memorials.push({
      id: nextId(state, 'mem'),
      templateId: 'censor_incognito_remonstrance',
      category: 'info',
      senderId: censor?.id ?? 'off_censor_1',
      createdTurn: state.calendar.turnIndex,
      params: {},
      status: 'unread',
      renderedText: renderMemorialFallback({
        templateId: 'censor_incognito_remonstrance',
        senderName: censor?.name ?? '御史',
        senderTitle: '都察院',
        params: {},
      }),
    });
    extras.push('言官上折死谏');
  }

  if (picked.uniqueOnce) {
    state.triggeredInspectionEventIds = [
      ...(state.triggeredInspectionEventIds ?? []),
      picked.id,
    ];
  }

  recalculateLivingStandardsAndMorale(state, false);

  const summary = `【微服私访·${picked.title}】${narrative}${formatEffectsSummary(fx, extras)}`;
  pushChronicle(state, 'emperor', summary);

  const hintKind: InspectionOutcome['hintKind'] =
    picked.category === 'penalty'
      ? mitigated
        ? 'info'
        : 'danger'
      : picked.category === 'reward' || picked.category === 'unlock'
        ? 'success'
        : 'info';

  return { event: picked, mitigated, summary, hintKind };
}
