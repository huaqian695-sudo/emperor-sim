import {
  canFastForward,
  computeNationalMorale,
  getMarketAlerts,
  getNationalGarrison,
  type GameCommand,
  type GameState,
} from '@emperor-sim/sim-core';

interface Props {
  state: GameState;
  dispatch: (cmd: GameCommand) => void;
  onOpenMarketModal: () => void;
}

export function LeftSidebar({ state, dispatch, onOpenMarketModal }: Props) {
  const morale = computeNationalMorale(state);
  const garrison = getNationalGarrison(state);
  const alerts = getMarketAlerts(state);
  const ffCheck = canFastForward(state);
  const xunLabel = state.calendar.xun === 1 ? '上旬' : state.calendar.xun === 2 ? '中旬' : '下旬';
  const expectedBalance =
    state.fiscal.projectedAnnualIncome - state.fiscal.projectedAnnualExpense;

  return (
    <aside className="panel">
      <div className="panel-section">
        <div className="serif" style={{ fontSize: 17, fontWeight: 700, color: 'var(--cinnabar)' }}>
          {state.eraName} {state.calendar.year} 年 {state.calendar.month} 月 {xunLabel}
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
          {state.dynastyName} · 第 {state.generation} 代 · 帝：{state.emperor.name}（{state.emperor.ageYears}岁）
        </div>
        {state.regency && (
          <div className="pill warning" style={{ marginTop: 6 }}>
            摄政期（年满 {state.regency.endAgeYears} 岁亲政）
          </div>
        )}
      </div>

      <div className="panel-section">
        <div className="stat-row">
          <span className="stat-label">龙体健康</span>
          <span className="stat-value">
            {state.emperor.health.toFixed(0)} / {state.emperor.healthCap.toFixed(0)}
          </span>
        </div>
        <div className="progress-bar" style={{ marginBottom: 6 }}>
          <div
            className="progress-fill"
            style={{
              width: `${Math.min(100, (state.emperor.health / Math.max(1, state.emperor.healthCap)) * 100)}%`,
            }}
          />
        </div>

        <div className="stat-row">
          <span className="stat-label">本旬精力 (AP)</span>
          <span className="stat-value">
            {state.emperor.ap} / {state.emperor.apCap}
          </span>
        </div>
        <div className="stat-row">
          <span className="stat-label">智慧 / 武力</span>
          <span className="stat-value">
            {state.emperor.wisdom.toFixed(0)} / {state.emperor.martial.toFixed(0)}
          </span>
        </div>
      </div>

      <div className="panel-section">
        <div className="stat-row">
          <span className="stat-label">国库现银</span>
          <span className="stat-value">{state.treasury.toFixed(0)} 万两</span>
        </div>
        <div className="stat-row">
          <span className="stat-label">本年预计结余</span>
          <span
            className="stat-value"
            style={{ color: expectedBalance >= 0 ? 'var(--jade)' : 'var(--cinnabar)' }}
          >
            {expectedBalance >= 0 ? '+' : ''}
            {expectedBalance.toFixed(0)} 万两
          </span>
        </div>
        <div className="stat-row">
          <span className="stat-label">赈灾预备金</span>
          <span className="stat-value">{state.fiscal.reliefReserveRemaining.toFixed(0)} 万两</span>
        </div>
        <div className="stat-row">
          <span className="stat-label">太仓粮 / 武库军备</span>
          <span className="stat-value">
            {state.strategicReserves.grain.toFixed(0)} / {state.strategicReserves.military.toFixed(0)}
          </span>
        </div>
        <div className="stat-row">
          <span className="stat-label">天下民心</span>
          <span className="stat-value">{morale.toFixed(1)}</span>
        </div>
        <div className="progress-bar" style={{ marginBottom: 6 }}>
          <div
            className="progress-fill jade"
            style={{ width: `${Math.min(100, morale)}%` }}
          />
        </div>
        <div className="stat-row">
          <span className="stat-label">常备军力</span>
          <span className="stat-value">{garrison.toFixed(0)} 千人</span>
        </div>
        <div className="stat-row">
          <span className="stat-label">皇权点数</span>
          <span className="stat-value">
            {state.imperialPower.current.toFixed(0)} / {state.imperialPower.cap}
          </span>
        </div>
        <div className="stat-row">
          <span className="stat-label">内阁拥戴度</span>
          <span className="stat-value">{state.cabinet.approval.toFixed(0)}</span>
        </div>
        {state.imperialPower.wuweiScore > 0 && (
          <div className="stat-row">
            <span className="stat-label">垂拱之治</span>
            <span className="pill good">{state.imperialPower.wuweiScore.toFixed(0)}</span>
          </div>
        )}
      </div>

      <div className="panel-section">
        <div className="stat-row" style={{ marginBottom: 4 }}>
          <span className="stat-label">异常预警（点击展开详表）</span>
          <button style={{ padding: '2px 8px', fontSize: 11 }} onClick={onOpenMarketModal}>
            物价/阶层
          </button>
        </div>
        {alerts.length === 0 ? (
          <div className="pill good">四海平稳，暂无警讯</div>
        ) : (
          <div className="badge-row">
            {alerts.map((a) => (
              <button
                key={a.id}
                className={`pill ${a.severity}`}
                style={{ cursor: 'pointer' }}
                onClick={onOpenMarketModal}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="panel-section">
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: 'var(--ink-muted)' }}>
          阶段目标
        </div>
        {state.scenarioGoals.map((g) => (
          <div key={g.id} style={{ fontSize: 12, marginBottom: 5 }}>
            <div>
              {g.completed ? '✅ ' : g.failed ? '❌ ' : '○ '}
              <strong>{g.title}</strong>
            </div>
            <div style={{ color: 'var(--ink-muted)', paddingLeft: 14 }}>{g.progressText}</div>
          </div>
        ))}
      </div>

      <div className="panel-section" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button
          className="primary"
          disabled={state.newYearCourt.pendingStep !== null || state.gameOver !== null}
          onClick={() => dispatch({ type: 'END_XUN' })}
        >
          推进至下一旬
        </button>
        <button
          disabled={!ffCheck.allowed}
          title={ffCheck.reason ?? '自动快进至下一要事'}
          onClick={() => dispatch({ type: 'FAST_FORWARD', maxXuns: 12 })}
        >
          一键快进{ffCheck.allowed ? '' : `（${ffCheck.reason}）`}
        </button>
        {state.absentCourtStreak > 0 && (
          <div style={{ fontSize: 11, color: 'var(--amber)' }}>
            已连续休朝 {state.absentCourtStreak} 月（代批 {state.absentCourtAutoResolutions} 件）
          </div>
        )}
      </div>
    </aside>
  );
}
