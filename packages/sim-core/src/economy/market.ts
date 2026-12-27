import { COMMODITY_LABELS, SIM_CONSTANTS } from '@emperor-sim/content';
import {
  COMMODITIES,
  SOCIAL_CLASSES,
  type CommodityId,
  type GameState,
  type ProvinceState,
} from '../state/types.js';
import { sumModifiersForTarget } from '../state/modifiers.js';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function getProvinceTotalPopulation(province: Readonly<ProvinceState>): number {
  let sum = 0;
  for (const cls of SOCIAL_CLASSES) {
    sum += Math.max(0, province.populationByClass[cls] ?? 0);
  }
  return sum;
}

export function getNationalPopulation(state: Readonly<GameState>): number {
  let sum = 0;
  for (const prov of Object.values(state.provinces)) {
    sum += getProvinceTotalPopulation(prov);
  }
  return sum;
}

export function getLocalPrice(
  state: Readonly<GameState>,
  provinceId: string,
  commodity: CommodityId
): number {
  const prov = state.provinces[provinceId];
  const base = state.market.nationalPriceIndex[commodity] ?? 1.0;
  const shock = prov ? (prov.priceShockMultiplier[commodity] ?? 1.0) : 1.0;
  const mod = sumModifiersForTarget(state, { kind: 'commodity_shock', provinceId, commodity });
  return clamp(base * shock + mod, 0.2, 3.0);
}

export function getNationalAverageGrainPrice(state: Readonly<GameState>): number {
  let weighted = 0;
  let totalPop = 0;
  for (const prov of Object.values(state.provinces)) {
    const pop = getProvinceTotalPopulation(prov);
    weighted += getLocalPrice(state, prov.id, 'grain') * pop;
    totalPop += pop;
  }
  if (totalPop <= 0) return state.market.nationalPriceIndex.grain;
  return weighted / totalPop;
}

export function getNationalGarrison(state: Readonly<GameState>): number {
  let total = 0;
  for (const prov of Object.values(state.provinces)) {
    total += Math.max(0, prov.garrison);
  }
  return total;
}

export interface MarketAlert {
  id: string;
  severity: 'danger' | 'warning' | 'good';
  label: string;
  provinceId?: string;
  commodity?: CommodityId;
}

export function getMarketAlerts(state: Readonly<GameState>): MarketAlert[] {
  const alerts: MarketAlert[] = [];

  for (const commodity of COMMODITIES) {
    const price = state.market.nationalPriceIndex[commodity];
    if (price >= 1.3) {
      alerts.push({
        id: `nat_price_${commodity}`,
        severity: price >= 1.45 ? 'danger' : 'warning',
        label: `${COMMODITY_LABELS[commodity]} ↑${Math.round((price - 1) * 100)}%`,
        commodity,
      });
    } else if (price <= 0.72) {
      alerts.push({
        id: `nat_price_low_${commodity}`,
        severity: 'good',
        label: `${COMMODITY_LABELS[commodity]} ↓${Math.round((1 - price) * 100)}%`,
        commodity,
      });
    }
  }

  for (const prov of Object.values(state.provinces)) {
    const localGrain = getLocalPrice(state, prov.id, 'grain');
    if (localGrain >= 1.38) {
      alerts.push({
        id: `prov_grain_${prov.id}`,
        severity: localGrain >= 1.55 ? 'danger' : 'warning',
        label: `${prov.name}粮价 ↑${Math.round((localGrain - 1) * 100)}%`,
        provinceId: prov.id,
        commodity: 'grain',
      });
    }
    if (prov.morale < 40) {
      alerts.push({
        id: `prov_morale_${prov.id}`,
        severity: prov.morale < 32 ? 'danger' : 'warning',
        label: `${prov.name}民心告急 (${prov.morale.toFixed(0)})`,
        provinceId: prov.id,
      });
    }
    if (prov.rebellionLevel >= 15) {
      alerts.push({
        id: `prov_rebel_${prov.id}`,
        severity: prov.rebellionLevel >= 45 ? 'danger' : 'warning',
        label: `${prov.name}民变 (${prov.rebellionLevel.toFixed(0)})`,
        provinceId: prov.id,
      });
    }
  }

  if (state.fiscal.projectedAnnualExpense > state.fiscal.projectedAnnualIncome) {
    alerts.push({
      id: 'fiscal_deficit',
      severity: 'danger',
      label: '预算赤字预警',
    });
  } else if (state.treasury < 60) {
    alerts.push({
      id: 'treasury_low',
      severity: state.treasury < 25 ? 'danger' : 'warning',
      label: `国库吃紧 (${state.treasury.toFixed(0)}万两)`,
    });
  }

  if (state.cabinet.approval < 50) {
    alerts.push({
      id: 'cabinet_low',
      severity: state.cabinet.approval < 35 ? 'danger' : 'warning',
      label: `内阁拥戴低迷 (${state.cabinet.approval.toFixed(0)})`,
    });
  }

  const c4 = state.crises.find((c) => c.id === 'chain_cabinet_usurpation');
  if (c4 && c4.stage >= 1) {
    alerts.push({
      id: 'usurpation_alert',
      severity: c4.stage >= 2 ? 'danger' : 'warning',
      label:
        c4.stage >= 3
          ? '权臣逼宫（政令受阻）'
          : c4.stage === 2
            ? '实权旁落（内阁架空）'
            : '内阁专擅预警',
    });
  }

  if (state.fiscal.pendingBankruptcyGap > 0) {
    alerts.push({
      id: 'bankruptcy_gap',
      severity: 'danger',
      label: `国库告罄（待平 ${state.fiscal.pendingBankruptcyGap.toFixed(0)}万）`,
    });
  }

  const c2 = state.crises.find((c) => c.id === 'chain_governor_rebellion');
  if (c2 && c2.stage >= 1) {
    alerts.push({
      id: 'governor_rebellion_alert',
      severity: c2.stage >= 2 ? 'danger' : 'warning',
      label:
        c2.stage >= 3
          ? '藩镇起兵清君侧'
          : c2.stage === 2
            ? '督抚截税抗旨'
            : '边镇拥兵异动',
    });
  }

  return alerts;
}

/**
 * 更新七大物资流量基准价、省内冲击衰减以及太仓/武库战略储备。
 */
export function updateCommodityMarket(state: GameState): void {
  const supply: Record<CommodityId, number> = {
    grain: 0,
    military: 0,
    salt: 0,
    iron: 0,
    coal: 0,
    cloth: 0,
    silk: 0,
  };
  const demand: Record<CommodityId, number> = {
    grain: 0,
    military: 0,
    salt: 0,
    iron: 0,
    coal: 0,
    cloth: 0,
    silk: 0,
  };

  for (const prov of Object.values(state.provinces)) {
    const { irrigation, barracks, workshop, market, arsenal } = prov.facilities;
    const moraleFactor =
      prov.morale >= SIM_CONSTANTS.HIGH_MORALE.threshold
        ? 1 +
          Math.min(
            SIM_CONSTANTS.HIGH_MORALE.outputBonusMax,
            ((prov.morale - SIM_CONSTANTS.HIGH_MORALE.threshold) / 38) *
              SIM_CONSTANTS.HIGH_MORALE.outputBonusMax
          )
        : clamp(0.84 + (prov.morale / SIM_CONSTANTS.HIGH_MORALE.threshold) * 0.16, 0.65, 1.0);
    const rebellionDrag = clamp(1 - prov.rebellionLevel * 0.0045, 0.55, 1.0);
    const prodMult = moraleFactor * rebellionDrag;

    // Supply per province
    const tenantPop = prov.populationByClass.tenant;
    const workerPop = prov.populationByClass.worker;
    const townsmanPop = prov.populationByClass.townsman;
    const landlordPop = prov.populationByClass.landlord;
    const capitalistPop = prov.populationByClass.capitalist;

    // Drought shock also reduces local grain supply
    const grainShock = prov.priceShockMultiplier.grain;
    const grainShockDrag = grainShock > 1.05 ? clamp(1 - (grainShock - 1) * 0.35, 0.6, 1) : 1;

    supply.grain +=
      (tenantPop * 0.156 + irrigation.level * 15) * prov.endowments.grain * prodMult * grainShockDrag;
    supply.military +=
      (arsenal.level * 24 + barracks.level * 10 + 10) * prov.endowments.military * prodMult;
    supply.salt += (workshop.level * 16 + market.level * 12 + 12) * prov.endowments.salt * prodMult;
    supply.iron += (workshop.level * 18 + workerPop * 0.35 + 10) * prov.endowments.iron * prodMult;
    supply.coal += (workshop.level * 20 + workerPop * 0.4 + 12) * prov.endowments.coal * prodMult;
    supply.cloth += (market.level * 18 + townsmanPop * 0.38 + 14) * prov.endowments.cloth * prodMult;
    supply.silk +=
      (market.level * 10 + workshop.level * 8 + landlordPop * 0.16 + 6) *
      prov.endowments.silk *
      prodMult;

    // Demand per province by class
    demand.grain +=
      tenantPop * 0.25 +
      workerPop * 0.23 +
      townsmanPop * 0.22 +
      landlordPop * 0.26 +
      capitalistPop * 0.26 +
      prov.garrison * 0.3;
    demand.military += prov.garrison * 0.65 + (prov.rebellionLevel > 0 ? prov.rebellionLevel * 0.4 : 0);
    demand.salt +=
      tenantPop * 0.055 + workerPop * 0.06 + townsmanPop * 0.07 + landlordPop * 0.12 + capitalistPop * 0.12;
    demand.iron += workerPop * 0.18 + townsmanPop * 0.14 + arsenal.level * 6 + workshop.level * 5;
    demand.coal += workerPop * 0.25 + townsmanPop * 0.18 + workshop.level * 6;
    demand.cloth +=
      tenantPop * 0.05 + workerPop * 0.09 + townsmanPop * 0.12 + landlordPop * 0.18 + capitalistPop * 0.2;
    demand.silk += landlordPop * 0.72 + capitalistPop * 0.85 + townsmanPop * 0.08;

    // Decay province price shock gradually toward 1.0
    for (const c of COMMODITIES) {
      const shock = prov.priceShockMultiplier[c];
      const nextShock = 1 + (shock - 1) * SIM_CONSTANTS.SHOCK_DECAY;
      prov.priceShockMultiplier[c] = clamp(
        Math.abs(nextShock - 1) < 0.005 ? 1.0 : nextShock,
        SIM_CONSTANTS.SHOCK_BOUNDS.min,
        SIM_CONSTANTS.SHOCK_BOUNDS.max
      );
    }
  }

  // Court / budget-driven demand
  demand.military += 12 + state.fiscal.budgetTiers.militaryPay * 12;
  demand.iron += 6 + state.fiscal.budgetTiers.publicWorks * 11 + state.fiscal.budgetTiers.militaryPay * 5;
  demand.coal += 6 + state.fiscal.budgetTiers.publicWorks * 9 + state.fiscal.budgetTiers.palaceUpkeep * 3;
  demand.grain += state.fiscal.budgetTiers.publicWorks * 8;
  demand.silk += state.fiscal.budgetTiers.palaceUpkeep * 6;

    // Heavy tax pressure subtly tightens rural grain supply (abandonment / hoarding)
  const taxPenalty = Math.max(0, state.fiscal.taxRate - SIM_CONSTANTS.TAX_RATE.default);
  if (taxPenalty > 0) {
    supply.grain *= clamp(1 - taxPenalty * 2.5, 0.5, 1.0);
  }

  for (const c of COMMODITIES) {
    const s = Math.max(1, supply[c]);
    const d = Math.max(1, demand[c]);
    const ratio = d / s;
    const rawTarget = clamp(
      Math.pow(ratio, 0.85),
      SIM_CONSTANTS.PRICE_BOUNDS.min,
      SIM_CONSTANTS.PRICE_BOUNDS.max
    );
    const prev = state.market.nationalPriceIndex[c];
    // Smooth adjustment each xun to avoid spiky oscillations
    state.market.nationalPriceIndex[c] = clamp(
      prev * 0.72 + rawTarget * 0.28,
      SIM_CONSTANTS.PRICE_BOUNDS.min,
      SIM_CONSTANTS.PRICE_BOUNDS.max
    );
    state.market.lastSupply[c] = Math.round(s * 10) / 10;
    state.market.lastDemand[c] = Math.round(d * 10) / 10;
  }

  // Strategic reserves trickle in from tax grain / military budget
  const grainInflow = Math.max(0.5, (supply.grain - demand.grain * 0.7) * 0.008) + 1.2;
  const milInflow = 0.8 + state.fiscal.budgetTiers.militaryPay * 0.85;
  state.strategicReserves.grain = clamp(state.strategicReserves.grain + grainInflow, 0, 600);
  state.strategicReserves.military = clamp(state.strategicReserves.military + milInflow, 0, 450);

  // Track peak grain price for calibration & goals
  const avgGrain = getNationalAverageGrainPrice(state);
  if (avgGrain > state.stats.peakGrainPrice) {
    state.stats.peakGrainPrice = avgGrain;
  }
}
