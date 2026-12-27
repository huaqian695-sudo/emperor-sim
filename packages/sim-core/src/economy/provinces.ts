import { FACILITY_LABELS, SIM_CONSTANTS, renderMemorialFallback } from '@emperor-sim/content';
import { FACILITIES, type FacilityId, type GameState } from '../state/types.js';
import { nextId, pushChronicle } from '../state/modifiers.js';
import { computeMinistryBonus } from '../politics/cabinet.js';
import { getProvinceTotalPopulation } from './market.js';

function chooseFacilityToUpgrade(state: GameState, provinceId: string): FacilityId | null {
  const prov = state.provinces[provinceId];
  if (!prov) return null;

  const governor = prov.governorId ? state.officials[prov.governorId] : undefined;
  const traits = governor?.traitTags ?? [];
  const candidates = FACILITIES.filter(
    (fid) => prov.facilities[fid].level < prov.facilities[fid].cap
  );
  if (candidates.length === 0) return null;

  let best: FacilityId = candidates[0]!;
  let bestScore = -1;

  for (const fid of candidates) {
    const fac = prov.facilities[fid];
    let score = (fac.cap - fac.level) * 10;

    if (fid === 'irrigation') score += prov.droughtRisk > 0.3 ? 16 : 8;
    if (fid === 'market' && (traits.includes('通商') || governor?.socialClass === 'capitalist')) {
      score += 18;
    }
    if (fid === 'workshop' && (prov.endowments.iron > 1.1 || prov.endowments.coal > 1.1)) {
      score += 16;
    }
    if (fid === 'barracks' && (traits.includes('好功') || traits.includes('刚毅'))) {
      score += 18;
    }
    if (fid === 'yamen' && traits.includes('守旧')) {
      score += 12;
    }
    if (fid === 'arsenal' && prov.endowments.military > 1.2) {
      score += 15;
    }
    if (fid === 'irrigation' && (traits.includes('务实') || traits.includes('清廉'))) {
      score += 12;
    }
    // Slight preference to lower-level facilities for balanced growth
    score -= fac.level * 2;
    if (score > bestScore) {
      bestScore = score;
      best = fid;
    }
  }

  return best;
}

/**
 * 行省自主运转：存留财力积累、自建升级设施（免职赴任真空期暂停）、工坊/商埠带动阶层转化。
 */
export function runProvincialAutonomy(state: GameState): void {
  const wuweiSpeedMult =
    1 +
    Math.min(
      SIM_CONSTANTS.PROVINCE_BUILD.maxWuweiSpeedBonus,
      state.imperialPower.wuweiScore * SIM_CONSTANTS.PROVINCE_BUILD.wuweiSpeedBonusPerPoint
    );
  const approvalMult = 0.85 + (state.cabinet.approval / 100) * 0.3;
  const worksMult = 1 + computeMinistryBonus(state, 'works');

  for (const prov of Object.values(state.provinces)) {
    const pop = getProvinceTotalPopulation(prov);
    const retainedShare = 1 - prov.remittanceRate;

    // 高起运比例持续磨损督抚忠诚
    if (prov.remittanceRate > 0.68 && prov.governorId) {
      const gov = state.officials[prov.governorId];
      if (gov && gov.status === 'active') {
        const drain = (prov.remittanceRate - 0.68) * 1.6;
        gov.hiddenStats.loyalty = Math.max(
          5,
          Math.round((gov.hiddenStats.loyalty - drain) * 100) / 100
        );
      }
    }

    // Local retained income trickle (even in vacuum, taxes exist; only construction pauses)
    const grossAnnualEst =
      prov.populationByClass.tenant * SIM_CONSTANTS.REVENUE.perCapitaTenantSilver * (state.fiscal.taxRate / 0.1) +
      (pop - prov.populationByClass.tenant) * SIM_CONSTANTS.REVENUE.perCapitaOtherSilver +
      prov.facilities.workshop.level * SIM_CONSTANTS.REVENUE.workshopCommerceFactor +
      prov.facilities.market.level * SIM_CONSTANTS.REVENUE.marketCommerceFactor;
    const xunRetained = (grossAnnualEst / 36) * retainedShare * (prov.rebellionLevel > 30 ? 0.55 : 1);
    prov.localTreasury = Math.round((prov.localTreasury + xunRetained) * 100) / 100;

    // Skip autonomous construction during dismissal/appointment vacuum!
    const inVacuum =
      prov.governorId === null ||
      (prov.governorVacuumUntilTurn !== null && prov.governorVacuumUntilTurn > state.calendar.turnIndex);
    if (inVacuum) continue;

    // Build progress driven by local treasury, governor admin, cabinet approval, and wuwei
    const governor = prov.governorId ? state.officials[prov.governorId] : undefined;
    const govFactor = governor ? 0.75 + (governor.publicStats.admin / 100) * 0.5 : 0.7;
    prov.buildProgress += 1.6 * govFactor * approvalMult * wuweiSpeedMult * worksMult;

    const targetFacility = chooseFacilityToUpgrade(state, prov.id);
    if (targetFacility) {
      const fac = prov.facilities[targetFacility];
      const cost =
        SIM_CONSTANTS.PROVINCE_BUILD.baseUpgradeCost +
        fac.level * SIM_CONSTANTS.PROVINCE_BUILD.costPerLevel;
      if (prov.localTreasury >= cost && prov.buildProgress >= 22) {
        prov.localTreasury = Math.round((prov.localTreasury - cost) * 100) / 100;
        prov.buildProgress = 0;
        fac.level += 1;
        state.stats.facilityUpgradesTotal += 1;

        if (targetFacility === 'barracks') {
          prov.garrison += 5;
        }

        // 工坊/商埠升级推动佃农向工人/小市民/资本家转化
        if (targetFacility === 'workshop' && prov.populationByClass.tenant > 40) {
          const shift = Math.min(8, prov.populationByClass.tenant * 0.025);
          prov.populationByClass.tenant = Math.round((prov.populationByClass.tenant - shift) * 100) / 100;
          prov.populationByClass.worker = Math.round((prov.populationByClass.worker + shift * 0.85) * 100) / 100;
          prov.populationByClass.capitalist =
            Math.round((prov.populationByClass.capitalist + shift * 0.15) * 100) / 100;
        } else if (targetFacility === 'market' && prov.populationByClass.tenant > 40) {
          const shift = Math.min(7, prov.populationByClass.tenant * 0.022);
          prov.populationByClass.tenant = Math.round((prov.populationByClass.tenant - shift) * 100) / 100;
          prov.populationByClass.townsman = Math.round((prov.populationByClass.townsman + shift * 0.8) * 100) / 100;
          prov.populationByClass.capitalist =
            Math.round((prov.populationByClass.capitalist + shift * 0.2) * 100) / 100;
        }

        // Emit routine provincial report (limit backlog noise)
        if (state.memorials.filter((m) => m.status === 'unread').length < 8 && governor) {
          const params = {
            provinceId: prov.id,
            provinceName: prov.name,
            facility: targetFacility,
            newLevel: fac.level,
          };
          state.memorials.push({
            id: nextId(state, 'mem'),
            templateId: 'provincial_routine_build',
            category: 'info',
            senderId: governor.id,
            createdTurn: state.calendar.turnIndex,
            params,
            status: 'unread',
            renderedText: renderMemorialFallback({
              templateId: 'provincial_routine_build',
              senderName: governor.name,
              senderTitle: `${prov.name}巡抚`,
              params,
            }),
          });
        }

        pushChronicle(
          state,
          'province',
          `${prov.name}自建${FACILITY_LABELS[targetFacility]}升至 ${fac.level} 级。`
        );
      }
    }
  }
}
