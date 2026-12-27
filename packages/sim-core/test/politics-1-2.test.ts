import { describe, expect, it } from 'vitest';
import {
  advanceCrisisChainGovernor,
  buildNarrativeContext,
  computeProposalOppositionIp,
  createInitialState,
  getGovernorTaxWithholdingMultiplier,
  getPurgeCandidates,
  isGovernorDefiant,
  propagateRemittanceGrievanceToFaction,
  step,
  type GameState,
} from '../src/index.js';

function completeYear1(state: GameState): GameState {
  let s = step(state, { type: 'NEW_YEAR_ACK_SETTLEMENT' }).nextState;
  s = step(s, {
    type: 'NEW_YEAR_FORM_CABINET',
    chiefId: 'off_personnel_1',
    secretaryIds: ['off_revenue_1', 'off_rites_1', 'off_war_1'],
  }).nextState;
  s = step(s, {
    type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
    decision: 'adopt',
    budgetTiers: s.newYearCourt.cabinetBudgetDraft!.budgetTiers,
    taxRate: s.newYearCourt.cabinetBudgetDraft!.taxRate,
  }).nextState;
  return s;
}

describe('Milestone 1.2: Factions, Governor Rebellion (Chain 2), Wealth Ledger & Dual-Track Justice', () => {
  it('initializes explicit ancient factions (max 1 per official) and propagates remittance grievance to capital allies', () => {
    const s = completeYear1(createInitialState('peaceful_succession', { seed: 101 }));
    expect(Object.keys(s.factions)).toContain('faction_zhe');
    expect(s.factions['faction_zhe']!.name).toBe('浙党');

    // Every official belongs to at most 1 faction
    const seen = new Set<string>();
    for (const f of Object.values(s.factions)) {
      for (const mId of f.memberIds) {
        expect(seen.has(mId)).toBe(false);
        seen.add(mId);
      }
    }

    // Raising remittance on Jiangnan hurts Zhe faction capital allies
    const chiefBefore = s.officials['off_personnel_1']!.hiddenStats.loyalty;
    const gov = s.officials['gov_jiangnan']!;
    propagateRemittanceGrievanceToFaction(s, gov, 0.1);
    expect(s.officials['off_personnel_1']!.hiddenStats.loyalty).toBeLessThan(chiefBefore);

    // Faction shield raises proposal opposition IP when targeting cabinet ally
    const oppAlly = computeProposalOppositionIp(s, 'propose_dismiss_official', 'gov_jiangnan');
    const oppNeutral = computeProposalOppositionIp(s, 'propose_dismiss_official', 'gov_henan');
    expect(oppAlly).toBeGreaterThan(oppNeutral);
  });

  it('Chain 2: defiant governor withholds taxes, refuses summon, and escalates to official_rebellion without ambition field', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 202 }));
    const gov = s.officials['gov_liaodong']!;
    expect('ambition' in gov).toBe(false);
    gov.hiddenStats.loyalty = 26;

    expect(isGovernorDefiant(s, gov.id)).toBe(true);
    expect(getGovernorTaxWithholdingMultiplier(s, 'liaodong')).toBeCloseTo(0.65, 2);

    // Refuses summon with illness excuse
    s.memorials.push({
      id: 'mem_defy',
      templateId: 'request_garrison_funding',
      category: 'request',
      senderId: gov.id,
      createdTurn: s.calendar.turnIndex,
      params: { provinceId: 'liaodong', provinceName: '辽东' },
      status: 'unread',
    });
    const sumRes = step(s, { type: 'RESOLVE_MEMORIAL', memorialId: 'mem_defy', action: 'summon' });
    expect(sumRes.ok).toBe(true);
    expect(sumRes.nextState.officials[gov.id]!.status).toBe('active'); // refused!
    expect(sumRes.nextState.memorials.some((m) => m.templateId === 'governor_defiance_excuse')).toBe(true);

    // Escalate until official_rebellion triggers
    s = sumRes.nextState;
    for (let i = 0; i < 26 && s.gameOver === null; i += 1) {
      advanceCrisisChainGovernor(s);
    }
    expect(s.gameOver?.reason).toBe('official_rebellion');
  });

  it('Wealth ledger accrues corruption into private balance, revealed by East Depot but NEVER leaked to AI prompts', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 303 }));
    const corrupt = s.officials['off_revenue_1']!;
    const balStart = corrupt.wealth!.realBalance;

    s = step(s, { type: 'ASSIGN_SPY', officialId: corrupt.id }).nextState;
    s = step(s, { type: 'END_XUN' }).nextState;
    s = step(s, { type: 'END_XUN' }).nextState;

    expect(s.officials[corrupt.id]!.wealth!.realBalance).toBeGreaterThan(balStart);
    expect(s.knowledge.intelByOfficialId[corrupt.id]?.wealthBalance).toBeGreaterThan(0);

    const ctx = buildNarrativeContext(s, 'monthly_court', [corrupt.id]);
    const json = JSON.stringify(ctx);
    expect(json).not.toContain('realBalance');
    expect(json).not.toContain('grayIncomeTotal');
    expect(json).not.toContain('hiddenStats');
  });

  it('Dual-track justice: private reward cooldown, private confiscation escrow/trial uphold & overturn, and rabbit-fox escalation', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 404 }));
    s.imperialPower.current = 120;

    // 1. Private reward & cooldown
    const offId = 'off_rites_2';
    const loy0 = s.officials[offId]!.hiddenStats.loyalty;
    s = step(s, { type: 'SECRET_POLICE_REWARD', officialId: offId }).nextState;
    expect(s.officials[offId]!.hiddenStats.loyalty).toBeGreaterThan(loy0);
    const cdFail = step(s, { type: 'SECRET_POLICE_REWARD', officialId: offId });
    expect(cdFail.ok).toBe(false);
    expect(cdFail.errorCode).toBe('COOLDOWN_ACTIVE');

    // 2. Private confiscation escrows 65% into pendingTrials (NOT treasury yet)
    const target = s.officials['off_works_1']!;
    const balBefore = target.wealth!.realBalance;
    const treasBefore = s.treasury;
    const loyalOtherBefore = s.officials['off_justice_1']!.hiddenStats.loyalty;

    const confRes = step(s, { type: 'SECRET_POLICE_CONFISCATE', officialId: target.id });
    expect(confRes.ok).toBe(true);
    s = confRes.nextState;
    expect(s.treasury).toBe(treasBefore); // still escrowed!
    expect(s.officials[target.id]!.status).toBe('awaiting_trial');
    expect(s.secretPolice.pendingTrials.length).toBe(1);
    const trial = s.secretPolice.pendingTrials[0]!;
    expect(trial.seizedSilver).toBeCloseTo(balBefore * 0.65, 0);
    expect(s.officials['off_justice_1']!.hiddenStats.loyalty).toBeLessThan(loyalOtherBefore);

    // Overturn trial -> silver returned & post restored
    const trialAgenda = s.agendaQueue.find((a) => a.templateId === 'review_secret_police_trial')!;
    const overturnRes = step(s, {
      type: 'RESOLVE_AGENDA',
      agendaId: trialAgenda.id,
      resolution: trialAgenda.cabinetDraft.numericLevel === 1 ? 'adopt' : 'veto',
      modifiedLevel: 1,
    });
    expect(overturnRes.ok).toBe(true);
    const overturned = overturnRes.nextState;
    expect(overturned.officials[target.id]!.status).toBe('active');
    expect(overturned.officials[target.id]!.wealth!.realBalance).toBeCloseTo(balBefore, 0);
    expect(overturned.treasury).toBe(treasBefore);
  });

  it('Purge Nine Clans enforces threshold and honors exempted checkboxes (drop loyalty only)', () => {
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 505 }));
    s.imperialPower.current = 120;

    // Blocked when root official doesn't meet high threshold
    const blocked = step(s, {
      type: 'COURT_PUNISH_OFFICIAL',
      officialId: 'off_rites_1',
      severity: 'purge_nine_clans',
      forceIfOpposed: true,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe('PURGE_REQUIREMENTS_NOT_MET');

    // Grant East Depot intel proving severe corruption on off_revenue_1 (Zhe faction)
    s.knowledge.intelByOfficialId['off_revenue_1'] = {
      officialId: 'off_revenue_1',
      updatedAtTurn: s.calendar.turnIndex,
      loyalty: 40,
      integrity: 28,
      wealthBalance: 120,
      priceInflationRatio: 1.22,
      secretFactionId: 'faction_zhe',
      evidenceTags: ['贪墨实据'],
    };

    const candidates = getPurgeCandidates(s, 'off_revenue_1');
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    const exemptOne = candidates[0]!;
    const killOne = candidates[1]!;
    const exemptLoyBefore = exemptOne.hiddenStats.loyalty;

    const purgeRes = step(s, {
      type: 'COURT_PUNISH_OFFICIAL',
      officialId: 'off_revenue_1',
      severity: 'purge_nine_clans',
      exemptedIds: [exemptOne.id],
      forceIfOpposed: true,
    });
    expect(purgeRes.ok).toBe(true);
    const after = purgeRes.nextState;
    expect(after.officials['off_revenue_1']!.status).toBe('dead');
    expect(after.officials[killOne.id]!.status).toBe('dead');
    expect(after.officials[exemptOne.id]!.status).not.toBe('dead');
    expect(after.officials[exemptOne.id]!.hiddenStats.loyalty).toBeLessThan(exemptLoyBefore);
  });

  it('review regressions: blocks shelving trial / double-punishing awaiting_trial, replaces upheld exile & dead rebel governor with wealth-initialized reserve, blocks confiscating Stage-3 rebel', () => {
    // 1 & 2: trial cannot be shelved, awaiting_trial cannot be court-punished, upholding replaces from reserve with wealth
    let s = completeYear1(createInitialState('peaceful_succession', { seed: 606 }));
    s.imperialPower.current = 120;
    const target = s.officials['off_works_1']!;
    const treasBefore = s.treasury;

    const confRes = step(s, { type: 'SECRET_POLICE_CONFISCATE', officialId: target.id });
    expect(confRes.ok).toBe(true);
    s = confRes.nextState;
    const trial = s.secretPolice.pendingTrials[0]!;
    const trialAgenda = s.agendaQueue.find((a) => a.templateId === 'review_secret_police_trial')!;
    const ipBeforeUpheld = s.imperialPower.current;

    const shelveFail = step(s, {
      type: 'RESOLVE_AGENDA',
      agendaId: trialAgenda.id,
      resolution: 'shelve',
    });
    expect(shelveFail.ok).toBe(false);
    expect(shelveFail.errorCode).toBe('TRIAL_PENDING');

    const doublePunish = step(s, {
      type: 'COURT_PUNISH_OFFICIAL',
      officialId: target.id,
      severity: 'dismiss',
      forceIfOpposed: true,
    });
    expect(doublePunish.ok).toBe(false);
    expect(doublePunish.errorCode).toBe('TRIAL_PENDING');

    const upholdRes = step(s, {
      type: 'RESOLVE_AGENDA',
      agendaId: trialAgenda.id,
      resolution: trialAgenda.cabinetDraft.numericLevel === 2 ? 'adopt' : 'veto',
      modifiedLevel: 2,
    });
    expect(upholdRes.ok).toBe(true);
    const upheldState = upholdRes.nextState;
    expect(upheldState.officials[target.id]!.status).toBe('exiled');
    expect(upheldState.treasury).toBeCloseTo(treasBefore + trial.seizedSilver, 1);
    expect(upheldState.imperialPower.current).toBeGreaterThanOrEqual(
      ipBeforeUpheld - 34 + trial.refundIp - 1
    );
    const replacement = Object.values(upheldState.officials).find(
      (o) =>
        o.id !== target.id &&
        o.status === 'active' &&
        o.post.kind === 'ministry' &&
        o.post.ministry === 'works' &&
        o.post.rank === 'minister'
    );
    expect(replacement).toBeDefined();
    expect(replacement!.tier).toBe('hot');
    expect(replacement!.wealth).not.toBeNull();

    // 3 & 4: Stage-3 openly rebelling governor cannot be confiscated; suppressing to 0 kills rebel and dispatches reserve with wealth
    let s2 = completeYear1(createInitialState('peaceful_succession', { seed: 707 }));
    s2.imperialPower.current = 120;
    const prov = s2.provinces['liaodong']!;
    const gov = s2.officials[prov.governorId!]!;
    gov.hiddenStats.loyalty = 20;
    prov.governorDefianceProgress = 50;

    const confRebel = step(s2, { type: 'SECRET_POLICE_CONFISCATE', officialId: gov.id });
    expect(confRebel.ok).toBe(false);
    expect(confRebel.errorCode).toBe('GOVERNOR_DEFIANT');

    const supRes = step(s2, {
      type: 'PROPOSE_EDICT',
      templateId: 'propose_suppress_governor',
      targetId: 'liaodong',
      numericLevel: 2,
      forceIfOpposed: true,
    });
    expect(supRes.ok).toBe(true);
    const suppressed = supRes.nextState;
    expect(suppressed.officials[gov.id]!.status).toBe('dead');
    expect(suppressed.provinces['liaodong']!.governorId).toBeNull();
    expect(suppressed.provinces['liaodong']!.governorVacuumUntilTurn).toBeGreaterThan(
      suppressed.calendar.turnIndex
    );
    const dispatched = Object.values(suppressed.officials).find(
      (o) =>
        o.status === 'in_transit' &&
        o.transit?.purpose === 'dispatch' &&
        o.transit.targetId === 'liaodong'
    );
    expect(dispatched).toBeDefined();
    expect(dispatched!.tier).toBe('hot');
    expect(dispatched!.wealth).not.toBeNull();
  });
});
