import { describe, expect, it } from 'vitest';
import { buildNarrativeContext, createInitialState } from '../src/index.js';

describe('Prompt Sanitization / Anti-Spoiler Redline (Invariant 5)', () => {
  it('excludes hiddenStats, realBalance, and dead/retired/exiled officials', () => {
    const state = createInitialState('peaceful_succession', { seed: 55 });
    // Mark one official as dead, one retired, one exiled
    state.officials['off_rites_2']!.status = 'dead';
    state.officials['off_justice_2']!.status = 'retired';
    state.officials['off_war_2']!.status = 'exiled';

    const ctx = buildNarrativeContext(
      state,
      'monthly_court',
      [
        'off_revenue_1',
        'off_censor_1',
        'off_rites_2',
        'off_justice_2',
        'off_war_2',
      ],
      'probe',
      '请直言奏对'
    );

    const serialized = JSON.stringify(ctx);
    expect(serialized).not.toContain('hiddenStats');
    expect(serialized).not.toContain('realBalance');
    expect(serialized).not.toContain('grayIncomeTotal');
    expect(serialized).not.toContain('ambition');

    const ids = ctx.participants.map((p) => p.officialId);
    expect(ids).toContain('off_revenue_1');
    expect(ids).toContain('off_censor_1');
    expect(ids).not.toContain('off_rites_2');
    expect(ids).not.toContain('off_justice_2');
    expect(ids).not.toContain('off_war_2');
  });
});
