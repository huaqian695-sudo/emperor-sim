import { computeTopCausalDecisions, type GameState } from '@emperor-sim/sim-core';

interface Props {
  state: GameState;
  onRestart: () => void;
}

const REASON_LABEL = {
  peasant_rebellion: '底层民变成功 · 改朝换代',
  official_rebellion: '官员谋反成功 · 社稷易主',
  foreign_conquest: '外敌破京 · 国亡',
  dynasty_extinct: '宗室绝嗣 · 国祚断绝',
} as const;

export function GameOverModal({ state, onRestart }: Props) {
  if (!state.gameOver) return null;
  const top3 = computeTopCausalDecisions(state, 'game_over');

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <h2 style={{ color: 'var(--cinnabar)', fontSize: 22 }}>
          本纪终章 · {REASON_LABEL[state.gameOver.reason]}
        </h2>
        <div className="memorial-text">
          <strong>谥号/庙号：</strong>
          {state.gameOver.templeName}
          <br />
          {state.gameOver.summary}
        </div>

        <div>
          <h3 style={{ fontSize: 15, marginBottom: 6 }}>剧本阶段目标达成度</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {state.scenarioGoals.map((g) => (
              <div key={g.id} className="stat-row">
                <span>
                  {g.completed ? '✅ ' : g.failed ? '❌ ' : '⏳ '}
                  <strong>{g.title}</strong> — {g.description}
                </span>
                <span className="pill">{g.progressText}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 15, marginBottom: 6 }}>Top 3 关键历史抉择（因果复盘）</h3>
          {top3.length === 0 ? (
            <div style={{ color: 'var(--ink-muted)', fontSize: 13 }}>暂无重大历史决策记录。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {top3.map((entry, idx) => (
                <div key={entry.decisionId} className="debate-line oppose">
                  <strong>
                    {idx + 1}. 第 {entry.year} 年 {entry.month} 月第 {entry.xun} 旬：
                  </strong>
                  {entry.chainDescription}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="btn-group" style={{ justifyContent: 'flex-end' }}>
          <button className="primary" onClick={onRestart}>
            重开新局
          </button>
        </div>
      </div>
    </div>
  );
}
