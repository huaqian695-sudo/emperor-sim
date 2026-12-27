import { SIM_CONSTANTS } from '@emperor-sim/content';
import {
  type GameState,
  type ImpressionRecord,
  type IntentToken,
  type Official,
} from '../state/types.js';
import { chance, nextInt } from '../rng/prng.js';
import { nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';

export function getSecretPoliceMaxSlots(state: Readonly<GameState>): number {
  const tier = Math.max(
    0,
    Math.min(4, state.fiscal.budgetTiers.secretPolice)
  );
  return SIM_CONSTANTS.SECRET_POLICE.baseSlotsByTier[tier] ?? 1;
}

function getWisdomTier(wisdom: number): 'low' | 'mid' | 'high' {
  if (wisdom >= SIM_CONSTANTS.WISDOM_TIERS.highThreshold) return 'high';
  if (wisdom >= SIM_CONSTANTS.WISDOM_TIERS.midThreshold) return 'mid';
  return 'low';
}

const LOYALTY_LABELS_3 = ['心怀怨望', '恭顺寻常', '赤心忠耿'] as const;
const LOYALTY_LABELS_5 = ['怨望潜生', '颇多敷衍', '循规蹈矩', '恳切恭顺', '忠贞不二'] as const;
const LOYALTY_LABELS_7 = [
  '心生异志',
  '怨望潜生',
  '言辞敷衍',
  '循规蹈矩',
  '颇见诚意',
  '恳切恭顺',
  '赤胆忠心',
] as const;

const INTEGRITY_LABELS_5 = ['恐有大贪', '略有浮耗', '中规中矩', '尚算廉洁', '清白自持'] as const;
const INTEGRITY_LABELS_7 = [
  '贪墨成风',
  '账目虚浮',
  '略有沾染',
  '中规中矩',
  '颇守法度',
  '廉谨自持',
  '清风两袖',
] as const;

export function valueToBucket(value: number, buckets: number): number {
  const clamped = clamp(value, 0, 99.99);
  return Math.min(buckets - 1, Math.floor((clamped / 100) * buckets));
}

export function bucketToMidpoint(bucket: number, buckets: number): number {
  const width = 100 / buckets;
  return (bucket + 0.5) * width;
}

/**
 * 召见、阅折等互动后刷新「观感」档：精度与误判率由皇帝智慧决定。
 */
export function recordImpression(state: GameState, officialId: string): ImpressionRecord | null {
  const off = state.officials[officialId];
  if (!off) return null;

  const tier = getWisdomTier(state.emperor.wisdom);
  const cfg = SIM_CONSTANTS.WISDOM_TIERS[tier];

  let loyaltyBucket = valueToBucket(off.hiddenStats.loyalty, cfg.buckets);
  const [misreadLoy, rng1] = chance(state.rngState, cfg.misreadProb);
  state.rngState = rng1;
  if (misreadLoy) {
    const [dir, rng2] = nextInt(state.rngState, 0, 1);
    state.rngState = rng2;
    loyaltyBucket = clamp(loyaltyBucket + (dir === 0 ? -1 : 1), 0, cfg.buckets - 1);
  }

  const loyaltyLabels =
    tier === 'low' ? LOYALTY_LABELS_3 : tier === 'mid' ? LOYALTY_LABELS_5 : LOYALTY_LABELS_7;

  const rec: ImpressionRecord = {
    officialId,
    observedAtTurn: state.calendar.turnIndex,
    wisdomTierAtObservation: tier,
    loyaltyBucket,
    loyaltyLabel: loyaltyLabels[loyaltyBucket] ?? '循规蹈矩',
  };

  if (tier === 'mid' || tier === 'high') {
    let integrityBucket = valueToBucket(off.hiddenStats.integrity, cfg.buckets);
    const [misreadInt, rng3] = chance(state.rngState, cfg.misreadProb);
    state.rngState = rng3;
    if (misreadInt) {
      const [dir, rng4] = nextInt(state.rngState, 0, 1);
      state.rngState = rng4;
      integrityBucket = clamp(integrityBucket + (dir === 0 ? -1 : 1), 0, cfg.buckets - 1);
    }
    const intLabels = tier === 'mid' ? INTEGRITY_LABELS_5 : INTEGRITY_LABELS_7;
    rec.integrityBucket = integrityBucket;
    rec.integrityLabel = intLabels[integrityBucket] ?? '中规中矩';
  }

  if (tier === 'high') {
    rec.suspectedFactionId = off.factionId;
  }

  state.knowledge.impressionByOfficialId[officialId] = rec;
  return rec;
}

/**
 * 东厂暗查：始终 100% 准确；京官每 1 旬更新，地方官每 3 旬更新。
 */
export function updateSecretPoliceIntel(state: GameState): void {
  const maxSlots = getSecretPoliceMaxSlots(state);
  if (state.secretPolice.activeTargetIds.length > maxSlots) {
    state.secretPolice.activeTargetIds = state.secretPolice.activeTargetIds.slice(0, maxSlots);
  }

  for (const targetId of [...state.secretPolice.activeTargetIds]) {
    const off = state.officials[targetId];
    if (!off || off.status === 'dead' || off.status === 'retired' || off.status === 'exiled') {
      state.secretPolice.activeTargetIds = state.secretPolice.activeTargetIds.filter(
        (id) => id !== targetId
      );
      continue;
    }

    const isProvincial = off.post.kind === 'governor';
    const interval = isProvincial
      ? SIM_CONSTANTS.SECRET_POLICE.provinceReportIntervalXuns
      : SIM_CONSTANTS.SECRET_POLICE.centralReportIntervalXuns;

    const existing = state.knowledge.intelByOfficialId[targetId];
    const shouldReport =
      existing === undefined
        ? isProvincial
          ? state.calendar.turnIndex % interval === 0
          : true
        : state.calendar.turnIndex - existing.updatedAtTurn >= interval;

    if (!shouldReport) continue;

    const evidenceTags: string[] = [];
    if (off.hiddenStats.integrity < 55) evidenceTags.push('账目虚耗');
    if (off.hiddenStats.loyalty < 55) evidenceTags.push('心怀怨望');
    if (off.hiddenStats.integrity >= 80) evidenceTags.push('清廉可风');
    if (off.hiddenStats.loyalty >= 80) evidenceTags.push('忠心可鉴');

    state.knowledge.intelByOfficialId[targetId] = {
      officialId: targetId,
      updatedAtTurn: state.calendar.turnIndex,
      loyalty: Math.round(off.hiddenStats.loyalty),
      integrity: Math.round(off.hiddenStats.integrity),
      wealthBalance: off.wealth ? off.wealth.realBalance : null,
      priceInflationRatio:
        off.hiddenStats.integrity < 60
          ? Math.round((1 + (100 - off.hiddenStats.integrity) * 0.003) * 100) / 100
          : null,
      secretFactionId: off.factionId,
      evidenceTags,
    };

    if (!existing) {
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'dongchang_report',
        category: 'info',
        senderId: 'dongchang',
        createdTurn: state.calendar.turnIndex,
        params: {
          targetId: off.id,
          targetName: off.name,
          loyalty: Math.round(off.hiddenStats.loyalty),
          integrity: Math.round(off.hiddenStats.integrity),
        },
        status: 'unread',
        renderedText: `东厂密呈：暗查${off.name}已得实据——忠诚 ${Math.round(off.hiddenStats.loyalty)}、清廉 ${Math.round(off.hiddenStats.integrity)}${evidenceTags.length > 0 ? `（${evidenceTags.join('、')}）` : ''}。`,
      });
      pushChronicle(state, 'spy', `东厂回报${off.name}底细（已归入情报档）。`);
    }
  }
}

/**
 * 意图令牌有上限结算：程序依据 intentToken × traitTags × hiddenStats.loyalty 计算。
 */
export function resolveIntentToken(
  state: GameState,
  official: Official,
  token: IntentToken,
  scale = 1.0
): { loyaltyDelta: number; probeSuccess: boolean } {
  const traits = official.traitTags;
  let baseDelta = 0;
  let probeSuccess = false;

  switch (token) {
    case 'appease':
      baseDelta = traits.includes('直言') || traits.includes('清廉') ? 2.5 : 3.5;
      if (official.hiddenStats.loyalty < 55) baseDelta += 1.0;
      break;
    case 'pressure':
      if (traits.includes('谨慎') || traits.includes('圆滑')) {
        baseDelta = -1.0;
      } else if (traits.includes('刚毅') || traits.includes('直言')) {
        baseDelta = -4.0;
      } else {
        baseDelta = -2.5;
      }
      break;
    case 'promise':
      baseDelta = traits.includes('精明') || traits.includes('好功') ? 4.5 : 3.0;
      break;
    case 'probe': {
      baseDelta = traits.includes('精明') ? -1.5 : -0.5;
      const prob = clamp(0.45 + state.emperor.wisdom * 0.005 - official.publicStats.intrigue * 0.003, 0.25, 0.9);
      const [ok, nextRng] = chance(state.rngState, prob);
      state.rngState = nextRng;
      probeSuccess = ok;
      if (ok) {
        recordImpression(state, official.id);
      }
      break;
    }
    case 'reason':
      baseDelta = traits.includes('务实') || traits.includes('清廉') || traits.includes('稳健') ? 3.0 : 1.5;
      break;
  }

  const loyaltyDelta = Math.round(clamp(baseDelta * scale, -5, 5) * 10) / 10;
  official.hiddenStats.loyalty = clamp(official.hiddenStats.loyalty + loyaltyDelta, 5, 100);

  recordDecision(state, {
    kind: `intent_${token}`,
    summary: `以「${token}」待${official.name}（忠诚变化定性：${loyaltyDelta > 0 ? '升' : loyaltyDelta < 0 ? '降' : '平'}）`,
    intentToken: token,
    affectedIds: [official.id],
    causeDecisionIds: [],
    impactScore: Math.abs(loyaltyDelta) * 2,
  });

  return { loyaltyDelta, probeSuccess };
}
