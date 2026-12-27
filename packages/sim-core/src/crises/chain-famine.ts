import { SIM_CONSTANTS, renderMemorialFallback } from '@emperor-sim/content';
import type { GameState } from '../state/types.js';
import { chance, pickOne } from '../rng/prng.js';
import { nextId, pushChronicle, recordDecision } from '../state/modifiers.js';
import { clamp, getLocalPrice } from '../economy/market.js';
import { computeCabinetDraft } from './../politics/cabinet.js';

function getRecentFiscalTriggerDecisionIds(state: Readonly<GameState>): string[] {
  return state.decisionLog
    .filter(
      (d) =>
        d.turnIndex >= state.calendar.turnIndex - 72 &&
        (d.kind === 'new_year_tax_raise' || d.kind === 'agenda_veto' || d.kind === 'reject_memorial')
    )
    .slice(-3)
    .map((d) => d.id);
}

/**
 * 危机链一：天灾 / 加赋 → 粮价涨 → 民变（可邻省传染 → 底层民变断代）
 */
export function advanceCrisisChainFamine(state: GameState): void {
  const c1 = state.crises.find((c) => c.id === 'chain_famine_revolt');
  if (!c1) return;

  const cfg = SIM_CONSTANTS.CRISIS_CHAIN_1;
  let worstProvince = Object.values(state.provinces)[0];
  let worstScore = -Infinity;

  for (const prov of Object.values(state.provinces)) {
    const localGrain = getLocalPrice(state, prov.id, 'grain');
    const score =
      prov.rebellionLevel * 1.6 +
      Math.max(0, cfg.triggerMorale - prov.morale) * 2.2 +
      Math.max(0, localGrain - 1.15) * 38;
    if (score > worstScore) {
      worstScore = score;
      worstProvince = prov;
    }

    const grainHigh = localGrain >= cfg.triggerGrainPrice;
    const moraleLow = prov.morale < cfg.triggerMorale;
    const severe = prov.morale < cfg.severeMorale || localGrain >= 1.48;

    if (severe && (grainHigh || moraleLow)) {
      const gain =
        prov.rebellionLevel >= 40
          ? cfg.rebellionGainStage3
          : prov.rebellionLevel >= 18
            ? cfg.rebellionGainStage2
            : cfg.rebellionGainStage1;
      prov.rebellionLevel = clamp(prov.rebellionLevel + gain, 0, 100);
    } else if (grainHigh && moraleLow) {
      prov.rebellionLevel = clamp(prov.rebellionLevel + cfg.rebellionGainStage1, 0, 100);
    } else if (prov.morale >= 48 && localGrain < 1.25 && prov.rebellionLevel > 0) {
      prov.rebellionLevel = clamp(prov.rebellionLevel - cfg.rebellionDecaySafe, 0, 100);
    }

    if (prov.rebellionLevel > state.stats.maxRebellionLevel) {
      state.stats.maxRebellionLevel = Math.round(prov.rebellionLevel * 10) / 10;
    }

    // 邻省传染
    if (prov.rebellionLevel >= cfg.neighborSpreadThreshold) {
      for (const nId of prov.neighborProvinceIds) {
        const neighbor = state.provinces[nId];
        if (neighbor && neighbor.morale < 52) {
          neighbor.rebellionLevel = clamp(neighbor.rebellionLevel + 2.5, 0, 100);
        }
      }
    }

    // 民变成功断代！
    if (prov.rebellionLevel >= cfg.gameOverRebellionLevel) {
      state.gameOver = {
        reason: 'peasant_rebellion',
        turnIndex: state.calendar.turnIndex,
        year: state.calendar.year,
        templeName: '厉帝',
        summary: `${prov.name}饥民啸聚，声势燎原，终陷京师。${state.dynastyName}${state.eraName}${state.calendar.year}年，社稷倾覆，改朝换代。`,
      };
      pushChronicle(state, 'crisis', state.gameOver.summary);
      return;
    }
  }

  if (!worstProvince) return;
  const maxRebel = worstProvince.rebellionLevel;
  const worstGrain = getLocalPrice(state, worstProvince.id, 'grain');

  const prevStage = c1.stage;
  if (maxRebel >= 50) {
    c1.stage = 3;
  } else if (maxRebel >= 18) {
    c1.stage = 2;
  } else if (worstGrain >= cfg.triggerGrainPrice || worstProvince.morale < cfg.triggerMorale) {
    c1.stage = 1;
  } else {
    c1.stage = 0;
    c1.targetId = null;
  }

  if (c1.stage > 0) {
    c1.targetId = worstProvince.id;
    if (c1.startedTurn === null) c1.startedTurn = state.calendar.turnIndex;
    if (c1.triggerDecisionIds.length === 0) {
      c1.triggerDecisionIds = getRecentFiscalTriggerDecisionIds(state);
    }
  }

  // Emit warnings and actionable agendas on escalation
  if (
    c1.stage > prevStage &&
    (c1.lastEscalatedTurn === null ||
      state.calendar.turnIndex - c1.lastEscalatedTurn >= cfg.escalationCooldownXuns)
  ) {
    c1.lastEscalatedTurn = state.calendar.turnIndex;
    const censor = Object.values(state.officials).find(
      (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'censorate'
    );
    const gov = worstProvince.governorId ? state.officials[worstProvince.governorId] : undefined;

    if (c1.stage === 1) {
      const params = {
        provinceId: worstProvince.id,
        provinceName: worstProvince.name,
        grainPct: Math.round(worstGrain * 100),
      };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'censor_grain_warning',
        category: 'info',
        senderId: censor?.id ?? gov?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'censor_grain_warning',
          senderName: censor?.name ?? '御史',
          senderTitle: '都察院',
          params,
        }),
      });
      pushChronicle(
        state,
        'crisis',
        `【民变预警】${worstProvince.name}粮价达 ${Math.round(worstGrain * 100)}%、民心 ${worstProvince.morale.toFixed(0)}，言官急陈米珠薪桂。`
      );
    } else if (c1.stage === 2) {
      const params = {
        provinceId: worstProvince.id,
        provinceName: worstProvince.name,
        morale: Math.round(worstProvince.morale),
        rebellionLevel: Math.round(worstProvince.rebellionLevel),
      };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'request_relief_grain',
        category: 'request',
        senderId: gov?.id ?? censor?.id ?? 'off_censor_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'request_relief_grain',
          senderName: gov?.name ?? '督抚',
          senderTitle: `${worstProvince.name}督抚`,
          params,
        }),
      });
      if (!state.agendaQueue.some((a) => a.templateId === 'emergency_disaster_relief')) {
        const draftItem = { templateId: 'emergency_disaster_relief', params };
        state.agendaQueue.push({
          id: nextId(state, 'agd'),
          templateId: 'emergency_disaster_relief',
          scope: 'major_state',
          origin: 'crisis',
          proposerId: gov?.id ?? null,
          params,
          cabinetDraft: computeCabinetDraft(state, draftItem),
          createdTurn: state.calendar.turnIndex,
        });
      }
      pushChronicle(
        state,
        'crisis',
        `【民变升级】${worstProvince.name}流民聚集（声势 ${Math.round(worstProvince.rebellionLevel)}），急待赈灾或蠲免。`
      );
    } else if (c1.stage === 3) {
      const params = {
        provinceId: worstProvince.id,
        provinceName: worstProvince.name,
        rebellionLevel: Math.round(worstProvince.rebellionLevel),
      };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'rebellion_alert',
        category: 'info',
        senderId: gov?.id ?? 'off_war_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'rebellion_alert',
          senderName: gov?.name ?? '兵部',
          senderTitle: '急递塘报',
          params,
        }),
      });
      if (!state.agendaQueue.some((a) => a.templateId === 'rebellion_suppression')) {
        const draftItem = { templateId: 'rebellion_suppression', params };
        state.agendaQueue.push({
          id: nextId(state, 'agd'),
          templateId: 'rebellion_suppression',
          scope: 'major_state',
          origin: 'crisis',
          proposerId: null,
          params,
          cabinetDraft: computeCabinetDraft(state, draftItem),
          createdTurn: state.calendar.turnIndex,
        });
      }
      pushChronicle(
        state,
        'crisis',
        `【民变告急】${worstProvince.name}揭竿啸聚（声势 ${Math.round(worstProvince.rebellionLevel)}），有蔓延邻省之虞！`
      );
    }
  }
}

/**
 * 事件导演节奏器：连续 2～4 旬平淡则注入 1 则暗流/灾情/两难折子，避免空转。
 */
export function runEventDirector(state: GameState): void {
  const hasUnread = state.memorials.some((m) => m.status === 'unread');
  if (!hasUnread) {
    state.directorIdleXuns += 1;
  } else {
    state.directorIdleXuns = 0;
  }

  // Seasonal birth chance (P1 placeholder for succession safety)
  const [hasBirth, rngB] = chance(state.rngState, SIM_CONSTANTS.DIRECTOR.birthNewsChancePerXun);
  state.rngState = rngB;
  if (hasBirth && state.successors.length < 5) {
    const succId = nextId(state, 'succ');
    state.successors.push({
      id: succId,
      name: `${state.royalSurname}祐${state.successors.length}`,
      relation: 'son',
      ageYears: 0,
      alive: true,
      wisdom: 42,
      martial: 36,
    });
    state.memorials.push({
      id: nextId(state, 'mem'),
      templateId: 'dynasty_birth_news',
      category: 'info',
      senderId: 'silijian',
      createdTurn: state.calendar.turnIndex,
      params: {},
      status: 'unread',
      renderedText: renderMemorialFallback({
        templateId: 'dynasty_birth_news',
        senderName: '司礼监',
        senderTitle: '司礼监',
        params: {},
      }),
    });
  }

  // Retirement request for aged officials (>= 65)
  for (const off of Object.values(state.officials)) {
    if (off.status === 'active' && off.ageYears >= SIM_CONSTANTS.DIRECTOR.retirementAgeThreshold) {
      const [wantsRetire, nextRng] = chance(state.rngState, 0.08);
      state.rngState = nextRng;
      if (
        wantsRetire &&
        !state.memorials.some(
          (m) => m.templateId === 'official_retirement_request' && m.senderId === off.id
        )
      ) {
        const params = { age: off.ageYears };
        state.memorials.push({
          id: nextId(state, 'mem'),
          templateId: 'official_retirement_request',
          category: 'info',
          senderId: off.id,
          createdTurn: state.calendar.turnIndex,
          params,
          status: 'unread',
          renderedText: renderMemorialFallback({
            templateId: 'official_retirement_request',
            senderName: off.name,
            senderTitle: off.post.kind === 'governor' ? '督抚' : '大臣',
            params,
          }),
        });
      }
    }
  }

  // Periodically inject a ministry/faction routine agenda so monthly courts stay meaningful
  if (
    state.calendar.month !== 1 &&
    state.calendar.xun === 2 &&
    state.agendaQueue.length < 3
  ) {
    const [injectAg, rngA] = chance(state.rngState, 0.35);
    state.rngState = rngA;
    if (injectAg) {
      const [tplId, rngT] = pickOne(state.rngState, [
        'merchants_salt_quota',
        'granary_inspection',
        'official_commendation',
        'cabinet_fiscal_review',
      ] as const);
      state.rngState = rngT;
      const item = { templateId: tplId, params: {} };
      state.agendaQueue.push({
        id: nextId(state, 'agd'),
        templateId: tplId,
        scope: 'routine',
        origin: 'official',
        proposerId: state.cabinet.chiefGrandSecretaryId,
        params: {},
        cabinetDraft: computeCabinetDraft(state, item),
        createdTurn: state.calendar.turnIndex,
      });
    }
  }

  if (state.directorIdleXuns < SIM_CONSTANTS.DIRECTOR.idleXunTrigger) return;
  state.directorIdleXuns = 0;

  const [roll, rngRoll] = chance(state.rngState, 0.45);
  state.rngState = rngRoll;

  const provinces = Object.values(state.provinces);
  if (provinces.length === 0) return;

  if (roll) {
    // Drought / flood shock in a province weighted by droughtRisk (Henan most prone)
    const droughtPool = provinces.filter((p) => p.droughtRisk >= 0.3);
    const [prov, rngP] = pickOne(state.rngState, droughtPool.length > 0 ? droughtPool : provinces);
    state.rngState = rngP;
    prov.priceShockMultiplier.grain = clamp(
      prov.priceShockMultiplier.grain + SIM_CONSTANTS.CRISIS_CHAIN_1.droughtShockAmount * 0.6,
      0.8,
      2.2
    );
    const gov = prov.governorId ? state.officials[prov.governorId] : undefined;
    const params = {
      provinceId: prov.id,
      provinceName: prov.name,
      disasterType: prov.droughtRisk > 0.4 ? '旱蝗' : '水涝',
    };
    state.memorials.push({
      id: nextId(state, 'mem'),
      templateId: 'drought_report',
      category: 'info',
      senderId: gov?.id ?? 'off_censor_1',
      createdTurn: state.calendar.turnIndex,
      params,
      status: 'unread',
      renderedText: renderMemorialFallback({
        templateId: 'drought_report',
        senderName: gov?.name ?? '地方督抚',
        senderTitle: `${prov.name}巡抚`,
        params,
      }),
    });
    recordDecision(state, {
      kind: 'event_drought',
      summary: `${prov.name}突遭${params.disasterType}，粮价震荡`,
      affectedIds: [prov.id],
      causeDecisionIds: [],
      impactScore: 6,
    });
    pushChronicle(state, 'crisis', `${prov.name}突报${params.disasterType}，地方粮价承压。`);
  } else {
    // Request memorial / censor corruption hint to keep monthly courts lively
    const [prov, rngP] = pickOne(state.rngState, provinces);
    state.rngState = rngP;
    const gov = prov.governorId ? state.officials[prov.governorId] : undefined;
    const corrupt = Object.values(state.officials).find(
      (o) => o.status === 'active' && o.hiddenStats.integrity < 60
    );
    const [useCorrupt, rngC] = chance(state.rngState, corrupt ? 0.35 : 0);
    state.rngState = rngC;

    if (useCorrupt && corrupt) {
      const censor = Object.values(state.officials).find(
        (o) => o.status === 'active' && o.post.kind === 'ministry' && o.post.ministry === 'censorate'
      );
      const params = { targetId: corrupt.id, targetName: corrupt.name };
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
    } else {
      const params = {
        provinceId: prov.id,
        provinceName: prov.name,
        facility: 'irrigation',
      };
      state.memorials.push({
        id: nextId(state, 'mem'),
        templateId: 'request_waterworks_grant',
        category: 'request',
        senderId: gov?.id ?? 'off_works_1',
        createdTurn: state.calendar.turnIndex,
        params,
        status: 'unread',
        renderedText: renderMemorialFallback({
          templateId: 'request_waterworks_grant',
          senderName: gov?.name ?? '地方督抚',
          senderTitle: `${prov.name}巡抚`,
          params,
        }),
      });
    }
  }
}

export function updateScenarioGoals(state: GameState): void {
  for (const goal of state.scenarioGoals) {
    if (goal.id === 'fiscal_turnaround') {
      const ok = state.stats.consecutiveSurplusYears >= 2;
      if (ok) goal.completed = true;
      goal.progressText = `已连续盈余 ${state.stats.consecutiveSurplusYears} / 2 年`;
    } else if (goal.id === 'stable_cabinet') {
      const ok =
        state.cabinet.approval >= 70 && state.stats.consecutiveNoAbsentYears >= 3;
      if (ok) goal.completed = true;
      goal.progressText = `拥戴度 ${state.cabinet.approval.toFixed(0)}（目标≥70）· 无休朝 ${state.stats.consecutiveNoAbsentYears} / 3 年`;
    } else if (goal.id === 'peaceful_livelihood') {
      const failed = state.stats.maxRebellionLevel >= 65 || state.gameOver?.reason === 'peasant_rebellion';
      if (failed) goal.failed = true;
      const ok =
        !failed &&
        state.calendar.year >= 5 &&
        state.stats.peakGrainPrice <= 1.35 &&
        state.stats.minNationalMorale >= 45;
      if (ok) goal.completed = true;
      goal.progressText = `峰值粮价 ${Math.round(state.stats.peakGrainPrice * 100)}%（≤135%）· 最低民心 ${state.stats.minNationalMorale.toFixed(0)}（≥45）`;
    }
  }
}
