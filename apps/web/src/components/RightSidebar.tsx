import { CLASS_LABELS, MINISTRY_LABELS } from '@emperor-sim/content';
import { getSecretPoliceMaxSlots, type GameCommand, type GameState } from '@emperor-sim/sim-core';

interface Props {
  state: GameState;
  dispatch: (cmd: GameCommand) => void;
}

export function RightSidebar({ state, dispatch }: Props) {
  const maxSlots = getSecretPoliceMaxSlots(state);
  const activeTodos = state.todos.filter((t) => t.status === 'active');
  const hotOfficials = Object.values(state.officials).filter(
    (o) => o.status === 'active' || o.status === 'in_transit'
  );
  const recentChronicle = [...state.chronicle].reverse().slice(0, 18);

  return (
    <aside className="panel">
      <div className="panel-section">
        <h3 style={{ fontSize: 14, marginBottom: 6 }}>《起居注》</h3>
        <div className="scroll-list" style={{ maxHeight: 210 }}>
          {recentChronicle.map((c) => (
            <div key={c.id} className={`chronicle-item ${c.kind}`}>
              <span style={{ color: 'var(--ink-muted)', marginRight: 4 }}>
                [{c.year}年{c.month}月{c.xun}旬]
              </span>
              {c.text}
            </div>
          ))}
        </div>
      </div>

      <div className="panel-section">
        <h3 style={{ fontSize: 14, marginBottom: 6 }}>
          御前待办（{activeTodos.length}）
        </h3>
        {activeTodos.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>当前无限期御前待办。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {activeTodos.map((t) => {
              const req = state.officials[t.requesterId];
              const rem = Math.max(0, t.dueTurn - state.calendar.turnIndex);
              return (
                <div key={t.id} className="card" style={{ padding: '6px 8px', gap: 2 }}>
                  <div className="stat-row">
                    <strong style={{ fontSize: 12 }}>{req?.name ?? '臣工'}所请</strong>
                    <span className={`pill ${rem <= 2 ? 'danger' : 'warning'}`}>
                      余 {rem} 旬
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {String(t.params.provinceName ?? '')} · {t.completionPredicate.type}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="panel-section">
        <h3 style={{ fontSize: 14, marginBottom: 6 }}>
          东厂监视（{state.secretPolice.activeTargetIds.length} / {maxSlots}）
        </h3>
        {state.secretPolice.activeTargetIds.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            尚未派出暗探（可在奏折或下方名单派发，0 AP）。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {state.secretPolice.activeTargetIds.map((id) => {
              const off = state.officials[id];
              const isProv = off?.post.kind === 'governor';
              return (
                <div key={id} className="stat-row">
                  <span style={{ fontSize: 12 }}>
                    {off?.name ?? id}（{isProv ? '3旬一报' : '次旬报'}）
                  </span>
                  <button
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={() => dispatch({ type: 'UNASSIGN_SPY', officialId: id })}
                  >
                    撤回
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="panel-section">
        <h3 style={{ fontSize: 14, marginBottom: 6 }}>重臣与情报（明暗分离）</h3>
        <div className="scroll-list" style={{ maxHeight: 280 }}>
          {hotOfficials.map((o) => {
            const intel = state.knowledge.intelByOfficialId[o.id];
            const imp = state.knowledge.impressionByOfficialId[o.id];
            const isSpied = state.secretPolice.activeTargetIds.includes(o.id);
            const factionName = o.factionId ? state.factions[o.factionId]?.name : undefined;
            const postLabel =
              state.cabinet.chiefGrandSecretaryId === o.id
                ? '首辅'
                : o.post.kind === 'ministry'
                  ? `${MINISTRY_LABELS[o.post.ministry]}${o.post.rank === 'minister' ? '尚书' : '侍郎'}`
                  : o.post.kind === 'governor'
                    ? `${state.provinces[o.post.provinceId]?.name ?? ''}督抚`
                    : '候补';

            return (
              <div key={o.id} className="card" style={{ padding: '6px 8px', gap: 3 }}>
                <div className="stat-row">
                  <span>
                    <strong style={{ fontSize: 12 }}>{o.name}</strong>{' '}
                    <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {postLabel} · {CLASS_LABELS[o.socialClass]}
                    </span>
                    {factionName && (
                      <span className="pill" style={{ fontSize: 10, marginLeft: 4 }}>
                        {factionName}
                      </span>
                    )}
                  </span>
                  {o.status === 'in_transit' && (
                    <span className="pill warning">
                      在途{o.transit ? Math.max(0, o.transit.arriveTurn - state.calendar.turnIndex) : 0}旬
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  政{o.publicStats.admin} 军{o.publicStats.military} 谋{o.publicStats.intrigue} 望{o.publicStats.prestige}
                </div>
                <div className="stat-row" style={{ fontSize: 11 }}>
                  {intel ? (
                    <span style={{ color: 'var(--jade)' }}>
                      东厂：忠{intel.loyalty} / 廉{intel.integrity}
                      {intel.wealthBalance !== null ? ` / 产${intel.wealthBalance.toFixed(0)}万` : ''}
                      {intel.priceInflationRatio !== null ? ` / 虚${intel.priceInflationRatio}x` : ''}
                    </span>
                  ) : imp ? (
                    <span style={{ color: 'var(--amber)' }}>
                      观感：{imp.loyaltyLabel}
                      {imp.integrityLabel ? `/${imp.integrityLabel}` : ''}（{state.calendar.turnIndex - imp.observedAtTurn}旬前）
                    </span>
                  ) : (
                    <span style={{ color: 'var(--ink-muted)' }}>未查明</span>
                  )}
                </div>
                <div className="btn-group" style={{ gap: 4 }}>
                  {!isSpied && state.secretPolice.activeTargetIds.length < maxSlots && (
                    <button
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() => dispatch({ type: 'ASSIGN_SPY', officialId: o.id })}
                    >
                      暗查
                    </button>
                  )}
                  <button
                    style={{ padding: '1px 6px', fontSize: 10 }}
                    onClick={() => dispatch({ type: 'SECRET_POLICE_REWARD', officialId: o.id })}
                  >
                    私赏
                  </button>
                  <button
                    style={{ padding: '1px 6px', fontSize: 10 }}
                    onClick={() => dispatch({ type: 'SECRET_POLICE_CONFISCATE', officialId: o.id })}
                  >
                    私抄
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {state.secretPolice.pendingTrials.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--cinnabar)', marginBottom: 4 }}>
              厂卫封存待议罪（{state.secretPolice.pendingTrials.length}）
            </div>
            {state.secretPolice.pendingTrials.map((tr) => {
              const target = state.officials[tr.officialId];
              return (
                <div key={tr.id} className="pill warning" style={{ marginBottom: 4, display: 'block' }}>
                  {target?.name ?? tr.officialId} · 封存 {tr.seizedSilver.toFixed(0)} 万两（待朝会复核）
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
