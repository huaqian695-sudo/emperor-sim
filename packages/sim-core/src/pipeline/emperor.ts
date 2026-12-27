import { SIM_CONSTANTS } from '@emperor-sim/content';
import type { GameState } from '../state/types.js';
import { chance, nextFloat } from '../rng/prng.js';
import { pushChronicle } from '../state/modifiers.js';
import { clamp } from '../economy/market.js';

/**
 * 帝王年龄段健康上限曲线（带种子微扰）
 */
export function computeBaseHealthCapForAge(ageYears: number): number {
  if (ageYears < 20) {
    return 76 + (ageYears - 10) * 1.4;
  }
  if (ageYears <= 30) {
    return 100;
  }
  if (ageYears <= 50) {
    return 100 - ((ageYears - 30) / 20) * 48; // 100 -> 52
  }
  if (ageYears <= 60) {
    return 52 - ((ageYears - 50) / 10) * 28; // 52 -> 24
  }
  if (ageYears <= 70) {
    return 24 - ((ageYears - 60) / 10) * 8; // 24 -> 16
  }
  return Math.max(8, 16 - ((ageYears - 70) / 10) * 6);
}

export function computeApCapFromHealthCap(healthCap: number): 8 | 4 | 1 {
  if (healthCap >= SIM_CONSTANTS.EMPEROR.healthCapMidThreshold) return SIM_CONSTANTS.EMPEROR.apHigh;
  if (healthCap >= SIM_CONSTANTS.EMPEROR.healthCapLowThreshold) return SIM_CONSTANTS.EMPEROR.apMid;
  return SIM_CONSTANTS.EMPEROR.apLow;
}

export function spendEmperorAp(
  state: GameState,
  cost: number
): { ok: true; overdraftUsed: number } | { ok: false; reason: string } {
  const newAp = state.emperor.ap - cost;
  if (newAp >= 0) {
    state.emperor.ap = newAp;
    return { ok: true, overdraftUsed: 0 };
  }
  const extraOverdraft = Math.abs(newAp);
  if (state.emperor.apOverdraftThisXun + extraOverdraft > SIM_CONSTANTS.EMPEROR.maxApOverdraft) {
    return {
      ok: false,
      reason: `精力已透支至极限（单旬最多透支 ${SIM_CONSTANTS.EMPEROR.maxApOverdraft} 点）`,
    };
  }
  state.emperor.ap = 0;
  state.emperor.apOverdraftThisXun += extraOverdraft;
  state.stats.overdraftApTotal += extraOverdraft;
  const penalty = extraOverdraft * SIM_CONSTANTS.EMPEROR.overdraftHealthCostPerAp;
  state.emperor.health = Math.round((state.emperor.health - penalty) * 10) / 10;
  pushChronicle(
    state,
    'emperor',
    `陛下透支精力 ${extraOverdraft} 点操劳国事，龙体损耗 ${penalty.toFixed(1)}。`
  );
  return { ok: true, overdraftUsed: extraOverdraft };
}

export function settleEmperorEndOfXun(state: GameState): void {
  // 未用完精力自动转为修养（不超过当前年龄健康上限）
  if (state.emperor.ap > 0 && state.emperor.health < state.emperor.healthCap) {
    const recovery = state.emperor.ap * SIM_CONSTANTS.EMPEROR.restRecoveryPerAp;
    state.emperor.health = Math.min(
      state.emperor.healthCap,
      Math.round((state.emperor.health + recovery) * 10) / 10
    );
  }
  state.emperor.ap = 0;
  state.emperor.apOverdraftThisXun = 0;

  if (state.emperor.health <= 0) {
    handleEmperorDeathAndSuccession(state);
  }
}

export function beginEmperorNewXun(state: GameState): void {
  // Advance age
  state.emperor.ageXunRemainder += 1;
  if (state.emperor.ageXunRemainder >= 36) {
    state.emperor.ageXunRemainder = 0;
    state.emperor.ageYears += 1;
    for (const s of state.successors) {
      if (s.alive) s.ageYears += 1;
    }
    for (const off of Object.values(state.officials)) {
      if (off.status === 'active' || off.status === 'in_transit' || off.status === 'reserve') {
        off.ageYears += 1;
      }
    }
  }

  // Regency ends at age 16
  if (state.regency && state.emperor.ageYears >= state.regency.endAgeYears) {
    state.regency.powerTransferCrisisTriggered = true;
    pushChronicle(state, 'emperor', `新君年满 ${state.regency.endAgeYears} 岁，正式亲政！摄政期结束。`);
    state.regency = null;
  }

  const baseCap = computeBaseHealthCapForAge(state.emperor.ageYears);
  const [jitterU, nextRng] = nextFloat(state.rngState);
  state.rngState = nextRng;
  const jitter = (jitterU - 0.5) * 2 * SIM_CONSTANTS.EMPEROR.ageJitterMax;
  // Never let healthCap grow abnormally after age 30; keep gentle noise
  const targetCap = Math.round(clamp(baseCap + jitter, 8, 100) * 10) / 10;
  state.emperor.healthCap =
    state.emperor.ageYears > 30 ? Math.min(state.emperor.healthCap, targetCap) : targetCap;
  state.emperor.health = Math.min(state.emperor.health, state.emperor.healthCap);

  // Random illness check (more frequent & heavier at low health / high age)
  const healthRatio = state.emperor.health / Math.max(1, state.emperor.healthCap);
  const ageFactor = state.emperor.ageYears >= 50 ? 1.8 : state.emperor.ageYears >= 35 ? 1.2 : 0.8;
  const illProb =
    (SIM_CONSTANTS.EMPEROR.illnessBaseProb +
      (1 - healthRatio) * SIM_CONSTANTS.EMPEROR.illnessLowHealthBoost) *
    ageFactor;
  const [isIll, rngIll] = chance(state.rngState, illProb);
  state.rngState = rngIll;
  if (isIll) {
    const [uDmg, rngDmg] = nextFloat(state.rngState);
    state.rngState = rngDmg;
    const dmg = Math.round((1.5 + uDmg * 3.5) * ageFactor * 10) / 10;
    state.emperor.health = Math.round((state.emperor.health - dmg) * 10) / 10;
    pushChronicle(state, 'emperor', `陛下偶感风寒欠安，龙体折损 ${dmg.toFixed(1)}。`);
  }

  if (state.emperor.health <= 0) {
    handleEmperorDeathAndSuccession(state);
    return;
  }

  // Set AP cap for this xun
  state.emperor.apCap = computeApCapFromHealthCap(state.emperor.healthCap);
  state.emperor.ap = state.emperor.apCap;
  state.emperor.apOverdraftThisXun = 0;
}

export function handleEmperorDeathAndSuccession(state: GameState): void {
  const livingLegitimate = state.successors.find((s) => s.alive && s.relation === 'heir_legitimate');
  const livingSon = state.successors.find((s) => s.alive && s.relation === 'son');
  const livingBrother = state.successors.find((s) => s.alive && s.relation === 'brother');
  const heir = livingLegitimate ?? livingSon ?? livingBrother;

  if (!heir) {
    state.gameOver = {
      reason: 'dynasty_extinct',
      turnIndex: state.calendar.turnIndex,
      year: state.calendar.year,
      templeName: '哀帝',
      summary: `先帝${state.emperor.name}崩逝，膝下无嗣且无存活兄弟，宗室绝嗣，国祚断绝。`,
    };
    pushChronicle(state, 'emperor', state.gameOver.summary);
    return;
  }

  // Consume heir into the throne
  heir.alive = false;
  const oldName = state.emperor.name;
  state.generation += 1;
  state.emperor = {
    name: heir.name,
    ageYears: heir.ageYears,
    ageXunRemainder: 0,
    health: Math.round(computeBaseHealthCapForAge(heir.ageYears) * 0.92),
    healthCap: Math.round(computeBaseHealthCapForAge(heir.ageYears)),
    ap: computeApCapFromHealthCap(computeBaseHealthCapForAge(heir.ageYears)),
    apCap: computeApCapFromHealthCap(computeBaseHealthCapForAge(heir.ageYears)),
    apOverdraftThisXun: 0,
    wisdom: heir.wisdom,
    martial: heir.martial,
  };

  if (heir.ageYears < 16) {
    state.regency = {
      regentType: 'empress_dowager',
      regentOfficialId: state.cabinet.chiefGrandSecretaryId,
      startedTurn: state.calendar.turnIndex,
      endAgeYears: 16,
      powerTransferCrisisTriggered: false,
    };
  } else {
    state.regency = null;
  }

  pushChronicle(
    state,
    'emperor',
    `先帝${oldName}驾崩，${heir.name}（${heir.ageYears}岁）依制嗣位，为第 ${state.generation} 代帝王${state.regency ? '（幼主进入摄政期）' : ''}。`
  );
}
