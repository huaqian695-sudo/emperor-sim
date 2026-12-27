import type { GameState, Modifier, ModifierTarget } from './types.js';

export function nextId(state: GameState, prefix: string): string {
  const id = `${prefix}_${state.stats.nextIdCounter}`;
  state.stats.nextIdCounter += 1;
  return id;
}

export function addModifier(
  state: GameState,
  params: Omit<Modifier, 'id' | 'createdTurn'>
): Modifier {
  const mod: Modifier = {
    id: nextId(state, 'mod'),
    createdTurn: state.calendar.turnIndex,
    ...params,
  };
  state.modifiers.push(mod);
  return mod;
}

export function pruneExpiredModifiers(state: GameState): void {
  const turn = state.calendar.turnIndex;
  state.modifiers = state.modifiers.filter((m) => m.expiresTurn === null || m.expiresTurn > turn);
}

export function matchesModifierTarget(a: ModifierTarget, b: ModifierTarget): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'living_standard':
      return (
        b.kind === 'living_standard' &&
        a.provinceId === b.provinceId &&
        a.socialClass === b.socialClass
      );
    case 'province_morale':
      return b.kind === 'province_morale' && a.provinceId === b.provinceId;
    case 'commodity_shock':
      return (
        b.kind === 'commodity_shock' &&
        a.provinceId === b.provinceId &&
        a.commodity === b.commodity
      );
    case 'fiscal_income':
      return b.kind === 'fiscal_income';
    case 'cabinet_approval':
      return b.kind === 'cabinet_approval';
  }
}

export function sumModifiersForTarget(
  state: Readonly<GameState>,
  target: ModifierTarget
): number {
  let total = 0;
  for (const mod of state.modifiers) {
    if (mod.expiresTurn !== null && mod.expiresTurn <= state.calendar.turnIndex) continue;
    if (matchesModifierTarget(mod.target, target)) {
      total += mod.delta;
    }
  }
  return total;
}

export function pushChronicle(
  state: GameState,
  kind: GameState['chronicle'][number]['kind'],
  text: string
): void {
  state.chronicle.push({
    id: nextId(state, 'chr'),
    turnIndex: state.calendar.turnIndex,
    year: state.calendar.year,
    month: state.calendar.month,
    xun: state.calendar.xun,
    kind,
    text,
  });
  // Keep chronicle bounded so memory & saves remain nimble over 20+ years
  if (state.chronicle.length > 260) {
    state.chronicle = state.chronicle.slice(-220);
  }
}

export function recordDecision(
  state: GameState,
  params: Omit<GameState['decisionLog'][number], 'id' | 'turnIndex'>
): string {
  const id = nextId(state, 'dec');
  state.decisionLog.push({
    id,
    turnIndex: state.calendar.turnIndex,
    ...params,
  });
  if (state.decisionLog.length > 400) {
    state.decisionLog = state.decisionLog.slice(-320);
  }
  return id;
}
