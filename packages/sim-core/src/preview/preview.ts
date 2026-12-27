import { SIM_CONSTANTS } from '@emperor-sim/content';
import {
  type Confidence,
  type DecisionPreview,
  type GameCommand,
  type GameState,
  type ImpactArrow,
} from '../state/types.js';
import { forkRng } from '../rng/prng.js';
import { bucketToMidpoint } from '../politics/knowledge.js';
import { computeNationalMorale, computeNationalClassLivingStandard } from '../economy/living-standard.js';
import { computeProjectedFiscal } from '../economy/fiscal.js';
import {
  computeProposalOppositionIp,
  computeResolutionIpCost,
} from '../politics/cabinet.js';
import { step } from '../pipeline/step.js';

function deltaToArrow(delta: number, thresholdSmall: number, thresholdBig: number): ImpactArrow {
  if (delta >= thresholdBig) return 'up2';
  if (delta >= thresholdSmall) return 'up';
  if (delta <= -thresholdBig) return 'down2';
  if (delta <= -thresholdSmall) return 'down';
  return 'flat';
}

function getRelevantOfficialIds(state: Readonly<GameState>, command: GameCommand): string[] {
  const ids = new Set<string>();
  if (state.cabinet.chiefGrandSecretaryId) ids.add(state.cabinet.chiefGrandSecretaryId);
  for (const s of state.cabinet.grandSecretaryIds) ids.add(s);

  if (command.type === 'RESOLVE_AGENDA') {
    const ag = state.agendaQueue.find((a) => a.id === command.agendaId);
    if (ag?.proposerId) ids.add(ag.proposerId);
  } else if (command.type === 'PROPOSE_EDICT' && command.targetId) {
    if (state.officials[command.targetId]) ids.add(command.targetId);
    const prov = state.provinces[command.targetId];
    if (prov?.governorId) ids.add(prov.governorId);
  } else if (command.type === 'PRIVATE_AUDIENCE') {
    ids.add(command.officialId);
  } else if (command.type === 'NEW_YEAR_FORM_CABINET') {
    ids.add(command.chiefId);
    for (const s of command.secretaryIds) ids.add(s);
  }

  return [...ids];
}

/**
 * 玩家已知信息口径的零副作用前向模拟（裁决前后果预示）。
 * 绝不修改传入的 state 或其主 rngState！
 */
export function previewDecision(
  state: Readonly<GameState>,
  command: GameCommand
): DecisionPreview {
  const relevantIds = getRelevantOfficialIds(state, command);
  const simCopy = structuredClone(state) as GameState;
  simCopy.rngState = forkRng(state.rngState, state.calendar.turnIndex + 7919);

  let intelCount = 0;
  let freshImpressionCount = 0;
  let unknownCount = 0;

  // Replace hiddenStats with ONLY player-known values inside simCopy
  for (const [id, off] of Object.entries(simCopy.officials)) {
    const intel = state.knowledge.intelByOfficialId[id];
    const imp = state.knowledge.impressionByOfficialId[id];

    if (intel) {
      off.hiddenStats.loyalty = intel.loyalty;
      off.hiddenStats.integrity = intel.integrity;
      if (relevantIds.includes(id)) intelCount += 1;
    } else if (imp) {
      const cfg = SIM_CONSTANTS.WISDOM_TIERS[imp.wisdomTierAtObservation];
      off.hiddenStats.loyalty = bucketToMidpoint(imp.loyaltyBucket, cfg.buckets);
      if (imp.integrityBucket !== undefined) {
        off.hiddenStats.integrity = bucketToMidpoint(imp.integrityBucket, cfg.buckets);
      } else {
        off.hiddenStats.integrity = 55;
      }
      if (relevantIds.includes(id)) {
        const age = state.calendar.turnIndex - imp.observedAtTurn;
        if (age <= 12) freshImpressionCount += 1;
        else unknownCount += 1;
      }
    } else {
      // Neutral prior midpoint when never observed
      off.hiddenStats.loyalty = 58;
      off.hiddenStats.integrity = 58;
      if (relevantIds.includes(id)) unknownCount += 1;
    }
  }

  const totalRel = Math.max(1, relevantIds.length);
  const confidence: Confidence =
    intelCount / totalRel >= 0.5
      ? 'high'
      : (intelCount + freshImpressionCount) / totalRel >= 0.5
        ? 'medium'
        : 'low';

  const notes: string[] = [];
  if (unknownCount > 0) {
    notes.push(`含 ${unknownCount} 名未经东厂查明或观感陈旧的涉事官员，按中性先验估算`);
  } else if (intelCount < relevantIds.length) {
    notes.push(`部分涉事官员依当前观感档估算（智慧越高越准）`);
  }

  // Estimate IP cost deterministically from simCopy
  let imperialPowerCost = 0;
  if (command.type === 'RESOLVE_AGENDA') {
    const ag = simCopy.agendaQueue.find((a) => a.id === command.agendaId);
    if (ag) {
      imperialPowerCost = computeResolutionIpCost(
        simCopy,
        ag,
        command.resolution,
        command.modifiedLevel
      );
    }
  } else if (command.type === 'PROPOSE_EDICT' && command.forceIfOpposed) {
    imperialPowerCost = computeProposalOppositionIp(simCopy, command.templateId, command.targetId);
  } else if (command.type === 'NEW_YEAR_SET_BUDGET_AND_TAX') {
    const draft = simCopy.newYearCourt.cabinetBudgetDraft;
    if (draft && command.decision === 'modify') {
      imperialPowerCost = Math.round(6 + Math.abs(command.taxRate - draft.taxRate) * 200);
    } else if (draft && command.decision === 'veto') {
      imperialPowerCost = 16;
    }
  }

  // Special fast path for NEW_YEAR_SET_BUDGET_AND_TAX so arrows show fiscal/tenant/landlord impact
  if (command.type === 'NEW_YEAR_SET_BUDGET_AND_TAX') {
    const beforeProj = computeProjectedFiscal(
      simCopy,
      simCopy.fiscal.taxRate,
      simCopy.fiscal.budgetTiers
    );
    const afterProj = computeProjectedFiscal(
      simCopy,
      command.taxRate,
      command.budgetTiers,
      command.remittanceOverrides
    );
    const taxDelta = command.taxRate - simCopy.fiscal.taxRate;
    const balanceDelta =
      afterProj.projectedIncome -
      afterProj.projectedExpense -
      (beforeProj.projectedIncome - beforeProj.projectedExpense);

    return {
      imperialPowerCost,
      indicators: [
        { key: 'treasury', label: '预计年结余', arrow: deltaToArrow(balanceDelta, 15, 50) },
        { key: 'tenant', label: '佃农生计', arrow: deltaToArrow(-taxDelta * 260, 2, 6) },
        { key: 'landlord', label: '地主阻力', arrow: deltaToArrow(taxDelta * 55, 1.5, 4) },
      ],
      confidence,
      notes,
    };
  }

  const beforeTreasury = simCopy.treasury + simCopy.fiscal.reliefReserveRemaining;
  const beforeMorale = computeNationalMorale(simCopy);
  const beforeClasses = computeNationalClassLivingStandard(simCopy);
  const beforeApproval = simCopy.cabinet.approval;
  const beforeRebellion = Math.max(
    0,
    ...Object.values(simCopy.provinces).map((p) => p.rebellionLevel)
  );

  const res = step(simCopy, command);
  const after = res.nextState;

  const afterTreasury = after.treasury + after.fiscal.reliefReserveRemaining;
  const afterMorale = computeNationalMorale(after);
  const afterClasses = computeNationalClassLivingStandard(after);
  const afterApproval = after.cabinet.approval;
  const afterRebellion = Math.max(
    0,
    ...Object.values(after.provinces).map((p) => p.rebellionLevel)
  );

  const indicators: DecisionPreview['indicators'] = [
    {
      key: 'treasury',
      label: '国库与预备金',
      arrow: deltaToArrow(afterTreasury - beforeTreasury, 10, 40),
    },
    {
      key: 'morale',
      label: '天下民心',
      arrow: deltaToArrow(afterMorale - beforeMorale, 0.8, 3.0),
    },
    {
      key: 'tenant',
      label: '佃农生活',
      arrow: deltaToArrow(afterClasses.tenant - beforeClasses.tenant, 0.8, 3.0),
    },
    {
      key: 'approval',
      label: '内阁拥戴',
      arrow: deltaToArrow(afterApproval - beforeApproval, 1.0, 5.0),
    },
  ];

  if (beforeRebellion > 0 || afterRebellion > 0) {
    indicators.push({
      key: 'rebellion',
      label: '民变烈度',
      arrow: deltaToArrow(afterRebellion - beforeRebellion, 3, 12),
    });
  }

  return {
    imperialPowerCost,
    indicators,
    confidence,
    notes,
  };
}
