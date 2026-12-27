import type { CausalChainEntry, GameState } from '../state/types.js';

/**
 * 反向回溯 DecisionRecord + 危机 triggerDecisionIds + Modifier 来源，输出 Top 3 关键历史抉择。
 */
export function computeTopCausalDecisions(
  state: Readonly<GameState>,
  _context: 'year_end' | 'game_over' | 'current' = 'current'
): CausalChainEntry[] {
  const triggerBoost = new Map<string, string>();
  for (const crisis of state.crises) {
    if (crisis.stage > 0 || state.gameOver !== null) {
      for (const decId of crisis.triggerDecisionIds) {
        triggerBoost.set(decId, crisis.id);
      }
    }
  }

  const scored = state.decisionLog.map((rec) => {
    const modifierCount = state.modifiers.filter((m) => m.sourceId === rec.id).length;
    const crisisId = triggerBoost.get(rec.id);
    const totalScore = rec.impactScore + modifierCount * 3 + (crisisId ? 18 : 0);
    const year = Math.floor(rec.turnIndex / 36) + 1;
    const rem = rec.turnIndex % 36;
    const month = Math.floor(rem / 3) + 1;
    const xun = ((rem % 3) + 1) as 1 | 2 | 3;

    let chainDescription = rec.summary;
    if (crisisId === 'chain_cabinet_usurpation') {
      chainDescription += ' → 纵容内阁坐大 → 升级为实质架空危机';
    } else if (crisisId === 'chain_governor_rebellion') {
      chainDescription += ' → 督抚怨望拥兵 → 升级为藩镇抗旨谋反危机';
    } else if (crisisId === 'chain_bankruptcy') {
      chainDescription += ' → 财政入不敷出 → 触发破产平账危机';
    } else if (crisisId === 'chain_famine_revolt') {
      chainDescription += ' → 诱发粮价/民心失衡 → 升级为民变危机';
    } else if (modifierCount > 0) {
      chainDescription += ` → 留下 ${modifierCount} 项持续修正`;
    }

    return {
      decisionId: rec.id,
      turnIndex: rec.turnIndex,
      year,
      month,
      xun,
      summary: rec.summary,
      impactScore: totalScore,
      chainDescription,
    };
  });

  scored.sort((a, b) => b.impactScore - a.impactScore || b.turnIndex - a.turnIndex);

  const unique: CausalChainEntry[] = [];
  const seenSummaries = new Set<string>();
  for (const item of scored) {
    if (seenSummaries.has(item.summary)) continue;
    seenSummaries.add(item.summary);
    unique.push(item);
    if (unique.length >= 3) break;
  }

  return unique;
}
