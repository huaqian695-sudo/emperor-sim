import {
  AGENDA_TEMPLATES,
  PROPOSAL_TEMPLATES,
  SIM_CONSTANTS,
  renderDebateLineFallback,
} from '@emperor-sim/content';
import { ERROR_CODES } from '@emperor-sim/shared';
import {
  type AgendaItem,
  type DebateLine,
  type GameState,
  type IntentToken,
  type Official,
} from '../state/types.js';
import { addModifier, nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { chance } from '../rng/prng.js';
import { clamp } from '../economy/market.js';
import { spendEmergencySilver } from '../economy/fiscal.js';
import {
  computeMinistryBonus,
  computeProposalOppositionIp,
  computeResolutionIpCost,
  consumeImperialPower,
  getCabinetOfficials,
} from './cabinet.js';
import { resolveIntentToken } from './knowledge.js';
import { evaluateTodos, retireAndReplaceOfficial } from './memorials.js';
import {
  getUsurpationStage,
  reduceUsurpationEntrenchment,
} from '../crises/chain-usurpation.js';
import { executeSuppressGovernorRebellion } from '../crises/chain-governor.js';
import { resolveSecretPoliceTrial } from './wealth-justice.js';
import { propagateRemittanceGrievanceToFaction } from './factions.js';

export function buildTemplateDebateLines(
  state: Readonly<GameState>,
  agenda: AgendaItem
): DebateLine[] {
  const tpl = AGENDA_TEMPLATES[agenda.templateId];
  const title = tpl?.title ?? agenda.templateId;
  const { chief, secretaries } = getCabinetOfficials(state);

  const speakers: Official[] = [];
  if (chief) speakers.push(chief);
  if (secretaries[0]) speakers.push(secretaries[0]);

  // Add censor or relevant ministry rep
  const extra = Object.values(state.officials).find(
    (o) =>
      o.status === 'active' &&
      o.post.kind === 'ministry' &&
      o.post.ministry === (tpl?.defaultMinistry ?? 'censorate') &&
      !speakers.some((s) => s.id === o.id)
  );
  if (extra) speakers.push(extra);

  return speakers.slice(0, 3).map((off, idx) => {
    const stance: DebateLine['stance'] =
      idx === 0
        ? 'support'
        : off.hiddenStats.loyalty < 65 || off.socialClass !== 'landlord'
          ? 'oppose'
          : 'neutral';
    const ministry = off.post.kind === 'ministry' ? off.post.ministry : undefined;
    const isChief = state.cabinet.chiefGrandSecretaryId === off.id;
    return {
      speakerId: off.id,
      speakerName: off.name,
      speakerTitle: isChief ? '首辅' : ministry ?? '重臣',
      stance,
      text: renderDebateLineFallback(
        {
          officialId: off.id,
          name: off.name,
          ...(ministry ? { ministry } : {}),
          socialClass: off.socialClass,
          traitTags: off.traitTags,
          admin: off.publicStats.admin,
          loyalty: off.hiddenStats.loyalty,
          isChief,
        },
        title,
        stance
      ),
    };
  });
}

export function executeAgendaEffect(
  state: GameState,
  agenda: AgendaItem,
  chosenLevel: number,
  sourceDecisionId: string
): string {
  const provId = String(agenda.params.provinceId ?? 'henan');
  const prov = state.provinces[provId];

  switch (agenda.templateId) {
    case 'provincial_waterworks_subsidy': {
      const silver = chosenLevel >= 3 ? 60 : chosenLevel === 2 ? 40 : 25;
      spendEmergencySilver(state, silver, false);
      if (prov) {
        if (prov.facilities.irrigation.level < prov.facilities.irrigation.cap) {
          prov.facilities.irrigation.level += 1;
          state.stats.facilityUpgradesTotal += 1;
        }
        prov.priceShockMultiplier.grain = clamp(prov.priceShockMultiplier.grain - 0.12, 0.7, 2.2);
        addModifier(state, {
          target: { kind: 'living_standard', provinceId: prov.id, socialClass: 'tenant' },
          delta: 2.5 * chosenLevel,
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '水利补贴',
          expiresTurn: state.calendar.turnIndex + 36,
        });
      }
      evaluateTodos(state, { event: 'agenda_passed', templateId: agenda.templateId, targetId: provId });
      return `已拨银 ${silver} 万两兴修${prov?.name ?? '地方'}水利。`;
    }

    case 'merchants_salt_quota': {
      if (chosenLevel === 1) {
        addModifier(state, {
          target: { kind: 'fiscal_income' },
          delta: 24,
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '收紧盐引',
          expiresTurn: state.calendar.turnIndex + 36,
        });
        for (const p of Object.values(state.provinces)) {
          addModifier(state, {
            target: { kind: 'living_standard', provinceId: p.id, socialClass: 'capitalist' },
            delta: -3,
            sourceType: 'decision',
            sourceId: sourceDecisionId,
            label: '盐引收紧',
            expiresTurn: state.calendar.turnIndex + 24,
          });
        }
        return '收紧盐引以增官税，大商略受挤压。';
      }
      if (chosenLevel >= 3) {
        for (const p of Object.values(state.provinces)) {
          addModifier(state, {
            target: { kind: 'living_standard', provinceId: p.id, socialClass: 'capitalist' },
            delta: 4,
            sourceType: 'decision',
            sourceId: sourceDecisionId,
            label: '放宽盐引',
            expiresTurn: state.calendar.turnIndex + 24,
          });
          p.priceShockMultiplier.salt = clamp(p.priceShockMultiplier.salt - 0.08, 0.7, 2.0);
        }
        return '放宽盐引活络商市，食盐略降。';
      }
      return '盐引维持旧例平准。';
    }

    case 'granary_inspection': {
      const bonusGrain = chosenLevel >= 2 ? 25 : 10;
      state.strategicReserves.grain = clamp(state.strategicReserves.grain + bonusGrain, 0, 600);
      if (chosenLevel >= 2) spendEmergencySilver(state, 18, false);
      return `常平仓核查完毕，太仓补入 ${bonusGrain} 粮。`;
    }

    case 'local_yamen_rectification': {
      if (chosenLevel >= 2) {
        spendEmergencySilver(state, 30, false);
        if (prov) prov.garrison += 6;
        evaluateTodos(state, { event: 'agenda_passed', templateId: agenda.templateId, targetId: provId });
        return `已增拨 30 万两充实${prov?.name ?? '地方'}防务。`;
      }
      evaluateTodos(state, { event: 'agenda_passed', templateId: agenda.templateId, targetId: provId });
      return '州县吏治照旧维持。';
    }

    case 'official_commendation': {
      if (chosenLevel === 1) {
        spendEmergencySilver(state, 15, false);
        for (const off of Object.values(state.officials)) {
          if (off.status === 'active') {
            off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty + 1.5, 5, 100);
          }
        }
        return '已嘉奖勤廉大臣，全朝忠诚略升。';
      }
      return '考课叙功留待年终再议。';
    }

    case 'emergency_disaster_relief': {
      const silver = chosenLevel >= 3 ? 75 : chosenLevel === 2 ? 45 : 25;
      const grain = chosenLevel >= 3 ? 55 : chosenLevel === 2 ? 35 : 20;
      spendEmergencySilver(state, silver, true);
      const grainUsed = Math.min(state.strategicReserves.grain, grain);
      state.strategicReserves.grain = Math.max(0, state.strategicReserves.grain - grainUsed);
      const reliefPower = (grainUsed / Math.max(1, grain)) * 0.65 + 0.35;

      if (prov) {
        prov.priceShockMultiplier.grain = clamp(
          prov.priceShockMultiplier.grain - 0.24 * reliefPower * (chosenLevel / 2),
          0.8,
          2.2
        );
        prov.rebellionLevel = clamp(prov.rebellionLevel - 16 * reliefPower * (chosenLevel / 2), 0, 100);
        addModifier(state, {
          target: { kind: 'province_morale', provinceId: prov.id },
          delta: Math.round(7 * reliefPower * (chosenLevel / 2)),
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '开仓赈灾',
          expiresTurn: state.calendar.turnIndex + 18,
        });
      }
      evaluateTodos(state, { event: 'reserve_dispatched', provinceId: provId });
      evaluateTodos(state, { event: 'agenda_passed', templateId: agenda.templateId, targetId: provId });
      return `已急赈${prov?.name ?? '灾省'}（银 ${silver} 万两、粮 ${Math.round(grainUsed)}）。`;
    }

    case 'provincial_tax_exemption': {
      const duration = chosenLevel >= 2 ? SIM_CONSTANTS.CRISIS_CHAIN_1.taxExemptionDurationXuns : 9;
      if (prov) {
        prov.taxExemptionUntilTurn = state.calendar.turnIndex + duration;
        prov.rebellionLevel = clamp(prov.rebellionLevel - 10, 0, 100);
        addModifier(state, {
          target: { kind: 'province_morale', provinceId: prov.id },
          delta: 8,
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '特旨蠲免',
          expiresTurn: state.calendar.turnIndex + duration,
        });
      }
      evaluateTodos(state, { event: 'tax_exemption_granted', provinceId: provId });
      return `特旨蠲免${prov?.name ?? '灾省'}正赋 ${duration} 旬。`;
    }

    case 'rebellion_suppression': {
      const isImperial = chosenLevel >= 2;
      const silver = isImperial ? SIM_CONSTANTS.CRISIS_CHAIN_1.suppressionSilverCost : 28;
      const mil = isImperial ? SIM_CONSTANTS.CRISIS_CHAIN_1.suppressionMilitaryCost : 12;
      spendEmergencySilver(state, silver, false);
      const milUsed = Math.min(state.strategicReserves.military, mil);
      state.strategicReserves.military = Math.max(0, state.strategicReserves.military - milUsed);

      const warOfficials = Object.values(state.officials).filter(
        (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'war'
      );
      const warIntegrity =
        warOfficials.length > 0
          ? warOfficials.reduce((a, o) => a + o.hiddenStats.integrity, 0) / warOfficials.length
          : 60;
      const effectivePower =
        (isImperial ? 34 : 18) *
        (0.65 + (warIntegrity / 100) * 0.45) *
        (0.5 + 0.5 * (milUsed / mil)) *
        (1 + computeMinistryBonus(state, 'war'));

      if (prov) {
        prov.rebellionLevel = clamp(prov.rebellionLevel - effectivePower, 0, 100);
        addModifier(state, {
          target: { kind: 'province_morale', provinceId: prov.id },
          delta: -2,
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '兵锋震慑',
          expiresTurn: state.calendar.turnIndex + 12,
        });
      }
      return `发兵进剿${prov?.name ?? '叛省'}，民变声势大幅受挫。`;
    }

    case 'rebellion_appeasement': {
      const silver = chosenLevel >= 2 ? 80 : SIM_CONSTANTS.CRISIS_CHAIN_1.appeasementSilverCost;
      spendEmergencySilver(state, silver, true);
      if (prov) {
        prov.rebellionLevel = clamp(prov.rebellionLevel - (chosenLevel >= 2 ? 32 : 20), 0, 100);
        addModifier(state, {
          target: { kind: 'province_morale', provinceId: prov.id },
          delta: chosenLevel >= 2 ? 10 : 6,
          sourceType: 'decision',
          sourceId: sourceDecisionId,
          label: '招安复耕',
          expiresTurn: state.calendar.turnIndex + 18,
        });
      }
      return `招安${prov?.name ?? '流民'}并拨银 ${silver} 万两安抚复耕。`;
    }

    case 'rectify_corruption_audit': {
      const boost = chosenLevel >= 2 ? 7 : 3;
      const loyDrop = chosenLevel >= 2 ? 3.5 : 1.5;
      for (const off of Object.values(state.officials)) {
        if (off.status === 'active') {
          if (off.hiddenStats.integrity < 75) {
            off.hiddenStats.integrity = clamp(off.hiddenStats.integrity + boost, 5, 100);
            off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty - loyDrop, 5, 100);
          }
        }
      }
      reduceUsurpationEntrenchment(state, chosenLevel >= 2 ? 16 : 2);
      if (chosenLevel >= 2) {
        state.stats.activeGovernanceActionsThisYear += 1;
      }
      return chosenLevel >= 2
        ? '严查贪腐账目，朝堂清廉明显回升，部分官僚心生芥蒂。'
        : '申饬各署慎守法度，清廉略有好转。';
    }

    case 'dismiss_senior_official': {
      const targetId = String(agenda.params.targetId ?? '');
      const target = state.officials[targetId];
      if (target && target.status === 'active') {
        if (chosenLevel < 2) {
          target.publicStats.prestige = clamp(target.publicStats.prestige - 5, 5, 100);
          target.hiddenStats.loyalty = clamp(target.hiddenStats.loyalty - 4, 5, 100);
          reduceUsurpationEntrenchment(state, 3);
          return `已降职申饬${target.name}，仍留原任。`;
        }
        const wasCabinet =
          state.cabinet.chiefGrandSecretaryId === target.id ||
          state.cabinet.grandSecretaryIds.includes(target.id);
        retireAndReplaceOfficial(state, target);
        if (wasCabinet) {
          reduceUsurpationEntrenchment(state, 28);
          state.stats.activeGovernanceActionsThisYear += 2;
        } else {
          state.stats.activeGovernanceActionsThisYear += 1;
        }
        return `已罢黜${target.name}并补任新人。`;
      }
      return '目标官员已不在任。';
    }

    case 'review_secret_police_trial': {
      const trialId = String(agenda.params.trialId ?? '');
      return resolveSecretPoliceTrial(state, trialId, chosenLevel >= 2);
    }

    case 'suppress_governor_rebellion': {
      return executeSuppressGovernorRebellion(state, provId, chosenLevel, sourceDecisionId);
    }

    default:
      return '议案已按旨意执行。';
  }
}

export function resolveAgendaCommand(
  state: GameState,
  agendaId: string,
  resolution: 'adopt' | 'shelve' | 'modify' | 'veto',
  modifiedLevel?: number,
  intentToken?: IntentToken
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  const idx = state.agendaQueue.findIndex((a) => a.id === agendaId);
  if (idx === -1) {
    return { ok: false, code: 'INVALID_AGENDA', reason: '未找到该议题' };
  }
  const agenda = state.agendaQueue[idx]!;
  const tpl = AGENDA_TEMPLATES[agenda.templateId];

  const ipCost = computeResolutionIpCost(state, agenda, resolution, modifiedLevel);
  if (ipCost > 0) {
    const ok = consumeImperialPower(state, ipCost, resolution === 'veto');
    if (!ok) {
      return {
        ok: false,
        code: 'INSUFFICIENT_IMPERIAL_POWER',
        reason: `皇权点数不足（需 ${ipCost}，现有 ${state.imperialPower.current.toFixed(0)}）`,
      };
    }
  }

  if (resolution === 'shelve' && agenda.templateId === 'review_secret_police_trial') {
    return {
      ok: false,
      code: ERROR_CODES.TRIAL_PENDING,
      reason: '厂卫议罪案不可搁置，须裁定办案正当与否',
    };
  }

  // Remove from queue
  state.agendaQueue.splice(idx, 1);
  state.monthlyCourt.agendaIds = state.monthlyCourt.agendaIds.filter((id) => id !== agendaId);

  if (resolution === 'shelve') {
    pushChronicle(state, 'court', `朝会暂搁「${tpl?.title ?? agenda.templateId}」。`);
    return { ok: true, summary: '已暂时搁置该议题。' };
  }

  const chosenLevel =
    resolution === 'adopt'
      ? agenda.cabinetDraft.numericLevel
      : resolution === 'modify'
        ? (modifiedLevel ?? agenda.cabinetDraft.numericLevel)
        : Math.max(
            1,
            (tpl?.options[tpl.options.length - 1]?.numericLevel ?? 2) === agenda.cabinetDraft.numericLevel
              ? (tpl?.options[0]?.numericLevel ?? 1)
              : (tpl?.options[tpl.options.length - 1]?.numericLevel ?? 2)
          );

  if (resolution === 'veto') {
    state.stats.forcedDecreesTotal += 1;
    state.stats.activeGovernanceActionsThisYear += 1;
  } else if (resolution === 'modify') {
    state.stats.activeGovernanceActionsThisYear += 1;
  }

  const decId = recordDecision(state, {
    kind: `agenda_${resolution}`,
    summary: `「${tpl?.title ?? agenda.templateId}」${resolution === 'adopt' ? '采纳票拟' : resolution === 'modify' ? '修改票拟' : '否决票拟强行定案'}`,
    ...(intentToken ? { intentToken } : {}),
    affectedIds: agenda.params.provinceId ? [String(agenda.params.provinceId)] : [],
    causeDecisionIds: [],
    impactScore: resolution === 'veto' ? 14 : resolution === 'modify' ? 8 : 5,
  });

  const effectText = executeAgendaEffect(state, agenda, chosenLevel, decId);

  // Apply mild cabinet intent reaction if provided
  if (intentToken) {
    const { chief } = getCabinetOfficials(state);
    if (chief) resolveIntentToken(state, chief, intentToken, 0.4);
  }

  pushChronicle(state, 'court', `朝会裁决「${tpl?.title ?? agenda.templateId}」：${effectText}`);
  return { ok: true, summary: effectText };
}

export function resolveEmperorProposal(
  state: GameState,
  templateId: string,
  targetId: string | undefined,
  numericLevel: number | undefined,
  forceIfOpposed: boolean,
  intentToken?: IntentToken
): { ok: true; summary: string } | { ok: false; code: string; reason: string } {
  const tpl = PROPOSAL_TEMPLATES[templateId];
  if (!tpl) {
    return { ok: false, code: 'INVALID_PROPOSAL', reason: '未知提案模板' };
  }

  const oppCost = computeProposalOppositionIp(state, templateId, targetId);
  const { chief } = getCabinetOfficials(state);
  const cabinetAgrees = chief !== null && chief.hiddenStats.loyalty >= 78 && oppCost <= 14;

  if (!cabinetAgrees) {
    if (!forceIfOpposed) {
      pushChronicle(state, 'court', `御案「${tpl.title}」遭内阁反对，陛下暂缓收回。`);
      return { ok: true, summary: `内阁反对「${tpl.title}」，已暂缓收回。` };
    }
    // 架空三阶：政令不出紫禁城（反腐与罢免仍可作为拆弹入口）
    if (
      getUsurpationStage(state) >= 3 &&
      templateId !== 'propose_anti_corruption_drive' &&
      templateId !== 'propose_dismiss_official'
    ) {
      const [blocked, nextRng] = chance(state.rngState, 0.5);
      state.rngState = nextRng;
      if (blocked) {
        const blockCost = Math.max(6, Math.round(oppCost / 2));
        consumeImperialPower(state, Math.min(state.imperialPower.current, blockCost), true);
        pushChronicle(
          state,
          'crisis',
          `权臣结党联手封杀御案「${tpl.title}」，政令不出紫禁城！`
        );
        return {
          ok: true,
          summary: `内阁铁桶护短、联手封杀「${tpl.title}」，政令不出紫禁城！`,
        };
      }
    }
    if (!consumeImperialPower(state, oppCost, true)) {
      return {
        ok: false,
        code: 'INSUFFICIENT_IMPERIAL_POWER',
        reason: `强推「${tpl.title}」需皇权 ${oppCost} 点，现有不足`,
      };
    }
    state.stats.forcedDecreesTotal += 1;
  }
  state.stats.activeGovernanceActionsThisYear += 1;

  const decId = recordDecision(state, {
    kind: `proposal_${templateId}`,
    summary: `${cabinetAgrees ? '顺行' : '强推'}御案「${tpl.title}」${targetId ? `（对象：${targetId}）` : ''}`,
    ...(intentToken ? { intentToken } : {}),
    affectedIds: targetId ? [targetId] : [],
    causeDecisionIds: [],
    impactScore: cabinetAgrees ? 7 : 16,
  });

  if (intentToken && chief) {
    resolveIntentToken(state, chief, intentToken, 0.5);
  }

  const level = numericLevel ?? tpl.defaultLevel;
  let effectText = '';

  switch (templateId) {
    case 'propose_tax_exemption': {
      const prov = targetId ? state.provinces[targetId] : undefined;
      if (prov) {
        prov.taxExemptionUntilTurn = state.calendar.turnIndex + level;
        prov.rebellionLevel = clamp(prov.rebellionLevel - 12, 0, 100);
        addModifier(state, {
          target: { kind: 'province_morale', provinceId: prov.id },
          delta: 8,
          sourceType: 'decision',
          sourceId: decId,
          label: '御旨蠲免',
          expiresTurn: state.calendar.turnIndex + level,
        });
        evaluateTodos(state, { event: 'tax_exemption_granted', provinceId: prov.id });
        effectText = `特旨蠲免${prov.name}正赋 ${level} 旬。`;
      }
      break;
    }
    case 'propose_disaster_relief': {
      const fakeAgenda: AgendaItem = {
        id: nextId(state, 'tmp'),
        templateId: 'emergency_disaster_relief',
        scope: 'major_state',
        origin: 'emperor',
        proposerId: null,
        params: { provinceId: targetId ?? 'henan' },
        cabinetDraft: { optionId: 'relief_std', numericLevel: level, qualityTag: 'optimal' },
        createdTurn: state.calendar.turnIndex,
      };
      effectText = executeAgendaEffect(state, fakeAgenda, level, decId);
      break;
    }
    case 'propose_suppress_rebellion': {
      const fakeAgenda: AgendaItem = {
        id: nextId(state, 'tmp'),
        templateId: 'rebellion_suppression',
        scope: 'major_state',
        origin: 'emperor',
        proposerId: null,
        params: { provinceId: targetId ?? 'henan' },
        cabinetDraft: { optionId: 'imperial_army', numericLevel: level, qualityTag: 'optimal' },
        createdTurn: state.calendar.turnIndex,
      };
      effectText = executeAgendaEffect(state, fakeAgenda, level, decId);
      break;
    }
    case 'propose_appease_rebels': {
      const fakeAgenda: AgendaItem = {
        id: nextId(state, 'tmp'),
        templateId: 'rebellion_appeasement',
        scope: 'major_state',
        origin: 'emperor',
        proposerId: null,
        params: { provinceId: targetId ?? 'henan' },
        cabinetDraft: { optionId: 'standard_appease', numericLevel: level, qualityTag: 'optimal' },
        createdTurn: state.calendar.turnIndex,
      };
      effectText = executeAgendaEffect(state, fakeAgenda, level, decId);
      break;
    }
    case 'propose_adjust_remittance': {
      const prov = targetId ? state.provinces[targetId] : undefined;
      if (prov) {
        const nextRate = clamp(level / 100, SIM_CONSTANTS.REMITTANCE_RATE.min, SIM_CONSTANTS.REMITTANCE_RATE.max);
        const diff = nextRate - prov.remittanceRate;
        prov.remittanceRate = Math.round(nextRate * 100) / 100;
        const gov = prov.governorId ? state.officials[prov.governorId] : undefined;
        if (gov) {
          gov.hiddenStats.loyalty = clamp(gov.hiddenStats.loyalty - diff * 40, 5, 100);
          propagateRemittanceGrievanceToFaction(state, gov, diff);
        }
        effectText = `调整${prov.name}起运比例至 ${Math.round(prov.remittanceRate * 100)}%。`;
      }
      break;
    }
    case 'propose_suppress_governor': {
      effectText = executeSuppressGovernorRebellion(state, targetId ?? 'liaodong', level, decId);
      break;
    }
    case 'propose_anti_corruption_drive': {
      const fakeAgenda: AgendaItem = {
        id: nextId(state, 'tmp'),
        templateId: 'rectify_corruption_audit',
        scope: 'major_state',
        origin: 'emperor',
        proposerId: null,
        params: {},
        cabinetDraft: { optionId: 'audit', numericLevel: level, qualityTag: 'optimal' },
        createdTurn: state.calendar.turnIndex,
      };
      effectText = executeAgendaEffect(state, fakeAgenda, level, decId);
      break;
    }
    case 'propose_reward_official': {
      const off = targetId ? state.officials[targetId] : undefined;
      if (off && off.status === 'active') {
        spendEmergencySilver(state, 15, false);
        off.hiddenStats.loyalty = clamp(off.hiddenStats.loyalty + 6, 5, 100);
        effectText = `赏银 15 万两予${off.name}，忠诚明显提升。`;
      }
      break;
    }
    case 'propose_dismiss_official': {
      const off = targetId ? state.officials[targetId] : undefined;
      if (off && off.status === 'active') {
        const wasCabinet =
          state.cabinet.chiefGrandSecretaryId === off.id ||
          state.cabinet.grandSecretaryIds.includes(off.id);
        retireAndReplaceOfficial(state, off);
        if (wasCabinet) {
          reduceUsurpationEntrenchment(state, 28);
          state.stats.activeGovernanceActionsThisYear += 1;
        }
        for (const peer of Object.values(state.officials)) {
          if (peer.status === 'active' && peer.socialClass === off.socialClass) {
            peer.hiddenStats.loyalty = clamp(peer.hiddenStats.loyalty - 3, 5, 100);
          }
        }
        effectText = `已罢黜${off.name}，同阶层朝臣略有兔死狐悲之感。`;
      }
      break;
    }
  }

  pushChronicle(
    state,
    'court',
    `${cabinetAgrees ? '顺行' : '强推'}御案「${tpl.title}」：${effectText}`
  );
  return { ok: true, summary: effectText || `已执行「${tpl.title}」。` };
}

/**
 * 休朝判定：仅「议题池非空却未开朝」才计入休朝，内阁仅自决最多 2 条 routine 普通议题。
 */
export function handleAbsentCourtIfMonthEnd(state: GameState): void {
  if (state.calendar.month === 1 || state.calendar.xun !== 3) return;
  if (state.monthlyCourtHeldThisMonth) return;
  if (state.agendaQueue.length === 0) return; // 空朝不开不计入休朝

  state.absentCourtStreak += 1;
  state.stats.absentMonthsThisYear += 1;

  let resolvedCount = 0;
  const remaining: AgendaItem[] = [];
  for (const agenda of state.agendaQueue) {
    if (agenda.scope === 'routine' && resolvedCount < 2) {
      resolvedCount += 1;
      state.absentCourtAutoResolutions += 1;
      const decId = recordDecision(state, {
        kind: 'cabinet_auto_resolve',
        summary: `休朝期间内阁代批普通议题「${AGENDA_TEMPLATES[agenda.templateId]?.title ?? agenda.templateId}」`,
        affectedIds: [],
        causeDecisionIds: [],
        impactScore: 4,
      });
      executeAgendaEffect(state, agenda, agenda.cabinetDraft.numericLevel, decId);
    } else {
      remaining.push(agenda);
    }
  }
  state.agendaQueue = remaining;

  // 休朝政弛：长期缺席常朝侵蚀京官清廉、消耗国库浮费，并逐步触发内阁专擅危机
  for (const off of Object.values(state.officials)) {
    if (off.status === 'active' && off.post.kind === 'ministry') {
      off.hiddenStats.integrity = Math.max(
        25,
        Math.round((off.hiddenStats.integrity - 0.65) * 10) / 10
      );
    }
  }
  if (state.absentCourtStreak >= 3) {
    spendEmergencySilver(state, 10, false);
  }
  if (state.absentCourtStreak >= 4) {
    state.imperialPower.wuweiScore = Math.max(
      0,
      Math.round((state.imperialPower.wuweiScore - 6) * 10) / 10
    );
  }
  if (state.absentCourtStreak % 3 === 0) {
    const decId = recordDecision(state, {
      kind: 'absent_court_slack',
      summary: `连续休朝 ${state.absentCourtStreak} 月，政弛民困`,
      affectedIds: Object.keys(state.provinces),
      causeDecisionIds: [],
      impactScore: 7,
    });
    for (const prov of Object.values(state.provinces)) {
      addModifier(state, {
        target: { kind: 'living_standard', provinceId: prov.id, socialClass: 'tenant' },
        delta: -1.5,
        sourceType: 'decision',
        sourceId: decId,
        label: '休朝政弛',
        expiresTurn: state.calendar.turnIndex + 12,
      });
    }
  }
  pushChronicle(
    state,
    'court',
    `本月未开常朝（连续休朝 ${state.absentCourtStreak} 月），内阁代批普通议题 ${resolvedCount} 件，军国重事挂起待亲裁。`
  );
}
