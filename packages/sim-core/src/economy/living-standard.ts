import { SIM_CONSTANTS } from '@emperor-sim/content';
import { COMMODITIES, SOCIAL_CLASSES, type GameState, type SocialClass } from '../state/types.js';
import { sumModifiersForTarget } from '../state/modifiers.js';
import { clamp, getLocalPrice, getProvinceTotalPopulation } from './market.js';

export function computeNationalClassLivingStandard(
  state: Readonly<GameState>
): Record<SocialClass, number> {
  const result: Record<SocialClass, number> = {
    tenant: 50,
    landlord: 65,
    townsman: 55,
    worker: 55,
    capitalist: 62,
  };

  for (const cls of SOCIAL_CLASSES) {
    let weighted = 0;
    let totalPop = 0;
    for (const prov of Object.values(state.provinces)) {
      const pop = prov.populationByClass[cls];
      weighted += prov.livingStandardByClass[cls] * pop;
      totalPop += pop;
    }
    if (totalPop > 0) {
      result[cls] = weighted / totalPop;
    }
  }
  return result;
}

export function computeNationalMorale(state: Readonly<GameState>): number {
  let weighted = 0;
  let totalPop = 0;
  for (const prov of Object.values(state.provinces)) {
    const pop = getProvinceTotalPopulation(prov);
    weighted += prov.morale * pop;
    totalPop += pop;
  }
  if (totalPop <= 0) return 50;
  return weighted / totalPop;
}

/**
 * 纯加减法计算「省 × 阶层」生活水平与省民心；同时执行高民心纯民间正反馈。
 */
export function recalculateLivingStandardsAndMorale(
  state: GameState,
  applyPopulationFeedback: boolean
): void {
  const wuweiMoraleBonus = Math.min(
    SIM_CONSTANTS.IMPERIAL_POWER.wuweiMoraleBonusMax,
    state.imperialPower.wuweiScore * 0.02
  );

  for (const prov of Object.values(state.provinces)) {
    const exempted =
      prov.taxExemptionUntilTurn !== null && prov.taxExemptionUntilTurn > state.calendar.turnIndex;
    const effectiveTax = exempted ? 0 : state.fiscal.taxRate;
    const taxDelta = effectiveTax - SIM_CONSTANTS.TAX_RATE.default;

    for (const cls of SOCIAL_CLASSES) {
      const base = SIM_CONSTANTS.CLASS_BASE_LIVING_STANDARD[cls];

      // 税负修正（基准 0.10 附近温和，大幅加赋重创佃农与小市民，地主受损最小）
      const taxPenalty =
        SIM_CONSTANTS.TAX_BASE_PENALTY_WEIGHT[cls] * effectiveTax +
        (taxDelta > 0 ? taxDelta * SIM_CONSTANTS.CLASS_TAX_SENSITIVITY[cls] : taxDelta * 90);

      // 物价修正（按该阶层对 7 大物资的消费权重 × 本省实时价差）
      const weights = SIM_CONSTANTS.CLASS_COMMODITY_WEIGHTS[cls];
      let weightedPriceDelta = 0;
      for (const c of COMMODITIES) {
        const w = weights[c];
        if (w > 0) {
          weightedPriceDelta += (getLocalPrice(state, prov.id, c) - 1.0) * w;
        }
      }
      const pricePenalty = weightedPriceDelta * SIM_CONSTANTS.PRICE_PENALTY_SCALE[cls];

      // 设施修正
      let facilityBonus = 0;
      if (cls === 'tenant') {
        facilityBonus = prov.facilities.irrigation.level * 1.45 + prov.facilities.market.level * 0.3;
      } else if (cls === 'worker') {
        facilityBonus = prov.facilities.workshop.level * 1.5 + prov.facilities.arsenal.level * 0.4;
      } else if (cls === 'townsman') {
        facilityBonus = prov.facilities.market.level * 1.55 + prov.facilities.yamen.level * 0.35;
      } else if (cls === 'landlord') {
        facilityBonus = prov.facilities.irrigation.level * 0.65 + prov.facilities.yamen.level * 0.8;
      } else if (cls === 'capitalist') {
        facilityBonus = prov.facilities.market.level * 1.35 + prov.facilities.workshop.level * 1.1;
      }

      // 带来源标记的修正值栈
      const stackDelta = sumModifiersForTarget(state, {
        kind: 'living_standard',
        provinceId: prov.id,
        socialClass: cls,
      });

      const ls = clamp(base - taxPenalty - pricePenalty + facilityBonus + stackDelta, 5, 100);
      prov.livingStandardByClass[cls] = Math.round(ls * 10) / 10;
    }

    // 省民心 = 严格按人口加权各阶层生活水平（佃农人口占大头）
    const totalPop = getProvinceTotalPopulation(prov);
    let weightedMorale = 0;
    for (const cls of SOCIAL_CLASSES) {
      weightedMorale += prov.livingStandardByClass[cls] * prov.populationByClass[cls];
    }
    const baseMorale = totalPop > 0 ? weightedMorale / totalPop : 50;
    const provMod = sumModifiersForTarget(state, { kind: 'province_morale', provinceId: prov.id });
    const rebellionPenalty = prov.rebellionLevel * 0.14;
    prov.morale = Math.round(
      clamp(baseMorale + provMod + wuweiMoraleBonus - rebellionPenalty, 0, 100) * 10
    ) / 10;

    // 高民心纯民间正反馈：人口自然增长 / 低民心逃户（不加皇权与内阁拥戴度）
    if (applyPopulationFeedback) {
      if (prov.morale >= SIM_CONSTANTS.HIGH_MORALE.threshold) {
        const ratio = (prov.morale - SIM_CONSTANTS.HIGH_MORALE.threshold) / 38;
        const rate = ratio * SIM_CONSTANTS.HIGH_MORALE.maxGrowthRatePerXun;
        for (const cls of SOCIAL_CLASSES) {
          prov.populationByClass[cls] = Math.max(
            1,
            Math.round(prov.populationByClass[cls] * (1 + rate) * 1000) / 1000
          );
        }
      } else if (prov.morale < SIM_CONSTANTS.HIGH_MORALE.lowMoraleThreshold) {
        const severity =
          (SIM_CONSTANTS.HIGH_MORALE.lowMoraleThreshold - prov.morale) /
          SIM_CONSTANTS.HIGH_MORALE.lowMoraleThreshold;
        const flightRate = severity * SIM_CONSTANTS.HIGH_MORALE.lowMoraleFlightRatePerXun;
        prov.populationByClass.tenant = Math.max(
          10,
          Math.round(prov.populationByClass.tenant * (1 - flightRate) * 1000) / 1000
        );
      }
    }
  }

  const natMorale = computeNationalMorale(state);
  if (natMorale < state.stats.minNationalMorale) {
    state.stats.minNationalMorale = natMorale;
  }
}
