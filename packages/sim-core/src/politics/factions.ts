import type { GameState, Official } from '../state/types.js';
import { chance, pickOne } from '../rng/prng.js';
import { nextId, pushChronicle } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';
import { computeCabinetDraft } from './cabinet.js';

export function getFactionMembers(
  state: Readonly<GameState>,
  factionId: string | null
): Official[] {
  if (!factionId) return [];
  const faction = state.factions[factionId];
  if (!faction) return [];
  return faction.memberIds
    .map((id) => state.officials[id])
    .filter(
      (o): o is Official =>
        o !== undefined && (o.status === 'active' || o.status === 'in_transit')
    );
}

/**
 * 同步显式朋党状态：剔除死/贬/致仕成员；党魁出缺自动推举最高声望成员；不足 2 人则瓦解。
 */
export function syncFactions(state: GameState): void {
  for (const [fId, faction] of Object.entries(state.factions)) {
    const aliveIds = faction.memberIds.filter((id) => {
      const off = state.officials[id];
      return (
        off !== undefined &&
        off.status !== 'dead' &&
        off.status !== 'exiled' &&
        off.status !== 'retired'
      );
    });

    if (aliveIds.length < 2) {
      for (const id of aliveIds) {
        const off = state.officials[id];
        if (off && off.factionId === fId) {
          off.factionId = null;
        }
      }
      pushChronicle(state, 'court', `「${faction.name}」人丁凋零，自然瓦解。`);
      delete state.factions[fId];
      continue;
    }

    faction.memberIds = aliveIds;
    if (!faction.leaderId || !aliveIds.includes(faction.leaderId)) {
      const sorted = aliveIds
        .map((id) => state.officials[id]!)
        .sort((a, b) => b.publicStats.prestige - a.publicStats.prestige);
      faction.leaderId = sorted[0]?.id ?? null;
    }
  }
}

/**
 * 调高中央起运比例时，督抚怨气经在京同党传导，压低在京同党忠诚。
 */
export function propagateRemittanceGrievanceToFaction(
  state: GameState,
  governor: Official,
  remittanceDiff: number
): void {
  if (remittanceDiff <= 0.01 || !governor.factionId) return;
  const faction = state.factions[governor.factionId];
  if (!faction) return;

  const allies = getFactionMembers(state, governor.factionId).filter(
    (o) => o.id !== governor.id && o.post.kind === 'ministry'
  );
  if (allies.length === 0) return;

  const drop = Math.round(remittanceDiff * 22 * 10) / 10;
  for (const ally of allies) {
    ally.hiddenStats.loyalty = clamp(ally.hiddenStats.loyalty - drop, 5, 100);
  }
  pushChronicle(
    state,
    'court',
    `${governor.name}遭削减地方存留，怨气经「${faction.name}」传导至在京同党（${allies.map((a) => a.name).join('、')}）。`
  );
}

/**
 * 地方督抚通过其在京同党在月度常朝代提议案（GDD §4.3 地方达成议案第三路径）。
 */
export function runFactionAgendaProxyTick(state: GameState): void {
  if (state.calendar.month === 1 || state.calendar.xun !== 2) return;
  if (state.agendaQueue.length >= 4) return;

  const [trigger, nextRng] = chance(state.rngState, 0.28);
  state.rngState = nextRng;
  if (!trigger) return;

  const eligibleProvs = Object.values(state.provinces).filter((p) => {
    if (!p.governorId) return false;
    const gov = state.officials[p.governorId];
    if (!gov || gov.status !== 'active' || !gov.factionId) return false;
    const capitalAllies = getFactionMembers(state, gov.factionId).filter(
      (o) => o.id !== gov.id && o.post.kind === 'ministry'
    );
    return (
      capitalAllies.length > 0 &&
      (p.localTreasury < 55 || p.facilities.irrigation.level < p.facilities.irrigation.cap)
    );
  });

  if (eligibleProvs.length === 0) return;
  const [prov, rngP] = pickOne(state.rngState, eligibleProvs);
  state.rngState = rngP;
  const gov = state.officials[prov.governorId!]!;
  const faction = state.factions[gov.factionId!];
  const capitalAllies = getFactionMembers(state, gov.factionId).filter(
    (o) => o.id !== gov.id && o.post.kind === 'ministry'
  );
  const proxy = capitalAllies[0];
  if (!proxy || !faction) return;

  const templateId =
    prov.facilities.irrigation.level < prov.facilities.irrigation.cap
      ? 'provincial_waterworks_subsidy'
      : 'local_yamen_rectification';
  const params = {
    provinceId: prov.id,
    provinceName: prov.name,
  };

  state.agendaQueue.push({
    id: nextId(state, 'agd'),
    templateId,
    scope: 'routine',
    origin: 'faction',
    proposerId: proxy.id,
    params,
    cabinetDraft: computeCabinetDraft(state, { templateId, params }),
    createdTurn: state.calendar.turnIndex,
  });

  pushChronicle(
    state,
    'court',
    `「${faction.name}」京官${proxy.name}受${prov.name}督抚${gov.name}之托，在朝代提「${templateId === 'provincial_waterworks_subsidy' ? '各省水利补贴案' : '州县吏治与军需核议'}」。`
  );
}
