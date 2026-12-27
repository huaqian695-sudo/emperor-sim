import { describe, expect, it } from 'vitest';
import { INSPECTION_EVENTS, InspectionEventSchema } from '@emperor-sim/content';
import {
  createInitialState,
  getEligibleInspectionEvents,
  runIncognitoInspection,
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

describe('Incognito Inspection Event Library (40 Events)', () => {
  it('validates all 40 events with Zod and normalized probabilities summing to 1', () => {
    expect(INSPECTION_EVENTS.length).toBe(40);
    const ids = new Set(INSPECTION_EVENTS.map((e) => e.id));
    expect(ids.size).toBe(40);

    const categories = new Set(INSPECTION_EVENTS.map((e) => e.category));
    expect(categories.has('reward')).toBe(true);
    expect(categories.has('penalty')).toBe(true);
    expect(categories.has('mixed')).toBe(true);
    expect(categories.has('unlock')).toBe(true);

    for (const ev of INSPECTION_EVENTS) {
      expect(InspectionEventSchema.safeParse(ev).success).toBe(true);
    }

    const s = completeYear1(createInitialState('peaceful_succession', { seed: 42 }));
    const eligible = getEligibleInspectionEvents(s);
    const probSum = eligible.reduce((sum, e) => sum + e.probability, 0);
    expect(probSum).toBeCloseTo(1, 6);
  });

  it('filters seasonal and festival events accurately by calendar month', () => {
    const s = completeYear1(createInitialState('peaceful_succession', { seed: 42 }));

    s.calendar.month = 1;
    const janIds = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(janIds).toContain('lantern_festival_walk');
    expect(janIds).toContain('winter_snow_relief');
    expect(janIds).toContain('winter_frostbite');
    expect(janIds).not.toContain('mid_autumn_poetry_gathering');

    s.calendar.month = 5;
    const mayIds = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(mayIds).toContain('dragon_boat_river_check');
    expect(mayIds).not.toContain('winter_snow_relief');

    s.calendar.month = 8;
    const augIds = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(augIds).toContain('mid_autumn_poetry_gathering');
    expect(augIds).toContain('autumn_harvest_talk');

    s.calendar.month = 9;
    const sepIds = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(sepIds).toContain('double_ninth_hunting_trial');
    expect(sepIds).not.toContain('spring_plowing_visit');
  });

  it('filters state conditions (minYear, usurpationStage, active rebellion)', () => {
    const s = completeYear1(createInitialState('peaceful_succession', { seed: 18 }));
    s.calendar.year = 1;
    let ids = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(ids).not.toContain('salt_merchant_advisor');
    expect(ids).not.toContain('usurper_retainer_caught');
    expect(ids).not.toContain('usurper_spy_spotted');
    expect(ids).not.toContain('rebel_rumor_panic');

    s.calendar.year = 2;
    s.crises.find((c) => c.id === 'chain_cabinet_usurpation')!.stage = 1;
    s.provinces['henan']!.rebellionLevel = 20;
    ids = getEligibleInspectionEvents(s).map((e) => e.event.id);
    expect(ids).toContain('salt_merchant_advisor');
    expect(ids).toContain('usurper_retainer_caught');
    expect(ids).toContain('usurper_spy_spotted');
    expect(ids).toContain('rebel_rumor_panic');
  });

  it('is deterministic per seed and hits wide event variety across 120 seeds', () => {
    const a = step(completeYear1(createInitialState('peaceful_succession', { seed: 777 })), {
      type: 'EMPEROR_ACTIVITY',
      activity: 'suburb_inspection',
    });
    const b = step(completeYear1(createInitialState('peaceful_succession', { seed: 777 })), {
      type: 'EMPEROR_ACTIVITY',
      activity: 'suburb_inspection',
    });
    expect(a.nextState).toEqual(b.nextState);
    expect(a.domainEvents[0]?.type).toBe('INCOGNITO_INSPECTION');

    const seenCategories = new Set<string>();
    const seenIds = new Set<string>();
    for (let seed = 1; seed <= 120; seed += 1) {
      const s = completeYear1(createInitialState('peaceful_succession', { seed }));
      s.calendar.month = 9;
      s.market.nationalPriceIndex.grain = 1.1;
      const res = step(s, { type: 'EMPEROR_ACTIVITY', activity: 'suburb_inspection' });
      const evData = res.domainEvents[0]?.data;
      if (evData) {
        seenCategories.add(String(evData.category));
        seenIds.add(String(evData.eventId));
      }
    }
    expect(seenCategories.has('reward')).toBe(true);
    expect(seenCategories.has('penalty')).toBe(true);
    expect(seenCategories.has('mixed')).toBe(true);
    expect(seenCategories.has('unlock')).toBe(true);
    expect(seenIds.size).toBeGreaterThanOrEqual(18);
  });

  it('applies new mechanics (workshop upgrade, talent recruitment, entrenchment cut, wisdom scaling)', () => {
    const s = completeYear1(createInitialState('peaceful_succession', { seed: 10 }));

    // 1. Master artisan upgrades Zhili workshop & recruits worker talent with no ambition
    const wsBefore = s.provinces['zhili']!.facilities.workshop.level;
    const offBefore = Object.keys(s.officials).length;
    runIncognitoInspection(s, 'master_artisan_recruited');
    expect(s.provinces['zhili']!.facilities.workshop.level).toBe(wsBefore + 1);
    expect(Object.keys(s.officials).length).toBe(offBefore + 1);
    for (const off of Object.values(s.officials)) {
      expect('ambition' in off).toBe(false);
    }

    // 2. Usurper retainer reduces entrenchment
    s.cabinet.entrenchment = 40;
    s.crises.find((c) => c.id === 'chain_cabinet_usurpation')!.stage = 1;
    runIncognitoInspection(s, 'usurper_retainer_caught');
    expect(s.cabinet.entrenchment).toBe(32);

    // 3. Guild tax evasion scales with high wisdom
    const sLow = completeYear1(createInitialState('peaceful_succession', { seed: 11 }));
    sLow.emperor.wisdom = 40;
    const tLow = sLow.treasury;
    runIncognitoInspection(sLow, 'guild_tax_evasion_bust');
    expect(sLow.treasury - tLow).toBe(18);

    const sHigh = completeYear1(createInitialState('peaceful_succession', { seed: 11 }));
    sHigh.emperor.wisdom = 70;
    const tHigh = sHigh.treasury;
    const outHigh = runIncognitoInspection(sHigh, 'guild_tax_evasion_bust');
    expect(outHigh.mitigated).toBe(true);
    expect(sHigh.treasury - tHigh).toBe(30);
  });
});
