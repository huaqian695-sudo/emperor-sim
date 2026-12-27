import { useState } from 'react';
import {
  AGENDA_TEMPLATES,
  CLASS_LABELS,
  FACILITY_LABELS,
  INSPECTION_EVENTS,
  INTENT_TOKEN_LABELS,
  MEMORIAL_TEMPLATES,
  PROPOSAL_TEMPLATES,
} from '@emperor-sim/content';
import {
  FACILITIES,
  SOCIAL_CLASSES,
  getEligibleInspectionEvents,
  getLocalPrice,
  getPurgeCandidates,
  previewDecision,
  type GameCommand,
  type GameState,
  type IntentToken,
  type OfficialPunishmentSeverity,
} from '@emperor-sim/sim-core';
import { NewYearCourt } from './NewYearCourt.js';
import { PreviewBadge } from './PreviewBadge.js';
import { BankruptcyModalCard } from './BankruptcyModalCard.js';

interface Props {
  state: GameState;
  dispatch: (cmd: GameCommand) => void;
}

type StageTab = 'memorials' | 'court' | 'audience' | 'provinces';

export function CenterStage({ state, dispatch }: Props) {
  const [tab, setTab] = useState<StageTab>(
    state.newYearCourt.pendingStep !== null ? 'court' : 'memorials'
  );
  const [memIntent, setMemIntent] = useState<IntentToken>('appease');

  // Court proposal state (Plan A)
  const [propId, setPropId] = useState<string>('propose_disaster_relief');
  const [propTarget, setPropTarget] = useState<string>('henan');
  const [propIntent, setPropIntent] = useState<IntentToken>('reason');
  const [propNote, setPropNote] = useState<string>('');

  // Court formal punishment / purge nine clans state
  const [punishTargetId, setPunishTargetId] = useState<string>('off_revenue_1');
  const [punishSeverity, setPunishSeverity] = useState<OfficialPunishmentSeverity>('demote');
  const [purgeExemptedIds, setPurgeExemptedIds] = useState<string[]>([]);

  // Private audience state
  const activeOfficials = Object.values(state.officials).filter(
    (o) => o.status === 'active' || o.status === 'in_transit'
  );
  const [audOfficialId, setAudOfficialId] = useState<string>(
    activeOfficials[0]?.id ?? 'off_personnel_1'
  );
  const [audIntent, setAudIntent] = useState<IntentToken>('probe');
  const [audNote, setAudNote] = useState<string>('');

  const effectivePunishId = activeOfficials.some((o) => o.id === punishTargetId)
    ? punishTargetId
    : (activeOfficials[0]?.id ?? '');
  const effectiveAudOfficialId = activeOfficials.some((o) => o.id === audOfficialId)
    ? audOfficialId
    : (activeOfficials[0]?.id ?? '');

  const unreadMemorials = state.memorials.filter((m) => m.status === 'unread');
  const forceCourtTab = state.newYearCourt.pendingStep !== null;
  const activeTab: StageTab = forceCourtTab ? 'court' : tab;

  const selectedProposal = PROPOSAL_TEMPLATES[propId];
  const proposalCmd: GameCommand = {
    type: 'PROPOSE_EDICT',
    templateId: propId,
    ...(selectedProposal?.requiresTarget !== 'none' ? { targetId: propTarget } : {}),
    forceIfOpposed: true,
    intentToken: propIntent,
    ...(propNote.trim() ? { edictNote: propNote.trim() } : {}),
  };

  return (
    <main className="panel">
      {state.fiscal.pendingBankruptcyGap > 0 && state.newYearCourt.pendingStep === null && (
        <div style={{ marginBottom: 12 }}>
          <BankruptcyModalCard state={state} dispatch={dispatch} />
        </div>
      )}
      <div className="stage-tabs">
        <button
          className={`stage-tab ${activeTab === 'memorials' ? 'active' : ''}`}
          disabled={forceCourtTab}
          onClick={() => setTab('memorials')}
        >
          奏折案（{unreadMemorials.length}）
        </button>
        <button
          className={`stage-tab ${activeTab === 'court' ? 'active' : ''}`}
          onClick={() => setTab('court')}
        >
          金銮殿朝会{state.agendaQueue.length > 0 ? `（${state.agendaQueue.length}）` : ''}
        </button>
        <button
          className={`stage-tab ${activeTab === 'audience' ? 'active' : ''}`}
          disabled={forceCourtTab}
          onClick={() => setTab('audience')}
        >
          召见与起居
        </button>
        <button
          className={`stage-tab ${activeTab === 'provinces' ? 'active' : ''}`}
          disabled={forceCourtTab}
          onClick={() => setTab('provinces')}
        >
          行省舆情
        </button>
      </div>

      {activeTab === 'memorials' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="stat-row">
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              批阅奏折与派发东厂暗查均不消耗精力（0 AP）。
            </span>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              朱批语气：
              <select
                value={memIntent}
                onChange={(e) => setMemIntent(e.target.value as IntentToken)}
              >
                {(Object.keys(INTENT_TOKEN_LABELS) as IntentToken[]).map((tok) => (
                  <option key={tok} value={tok}>
                    {INTENT_TOKEN_LABELS[tok]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {unreadMemorials.length === 0 ? (
            <div className="memorial-text" style={{ color: 'var(--ink-muted)' }}>
              案头暂无待阅新折，可前往朝会、召见或推进至下一旬。
            </div>
          ) : (
            unreadMemorials.map((m) => {
              const tpl = MEMORIAL_TEMPLATES[m.templateId];
              const sender = state.officials[m.senderId];
              const canSummon = sender?.post.kind === 'governor' && sender.status === 'active';
              return (
                <div key={m.id} className={`card ${tpl?.urgent ? 'urgent' : ''}`}>
                  <div className="card-header">
                    <span className="card-title">{tpl?.title ?? m.templateId}</span>
                    <div className="badge-row">
                      <span className={`pill ${m.category === 'request' ? 'warning' : ''}`}>
                        {m.category === 'request' ? '公事要求折' : '信息折'}
                      </span>
                      {tpl?.urgent && <span className="pill danger">急</span>}
                    </div>
                  </div>
                  <div className="memorial-text">
                    {m.renderedText ?? `${sender?.name ?? '臣工'}上呈奏章。`}
                  </div>
                  <div className="btn-group">
                    <button
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_MEMORIAL',
                          memorialId: m.id,
                          action: 'file',
                        })
                      }
                    >
                      {m.category === 'request' ? '留中不发' : '阅讫归档'}
                    </button>
                    <button
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_MEMORIAL',
                          memorialId: m.id,
                          action: 'vermilion_note',
                          intentToken: memIntent,
                        })
                      }
                    >
                      朱批（{INTENT_TOKEN_LABELS[memIntent]}）
                    </button>
                    {m.category === 'request' && (
                      <>
                        <button
                          className="primary"
                          onClick={() =>
                            dispatch({
                              type: 'RESOLVE_MEMORIAL',
                              memorialId: m.id,
                              action: 'approve',
                            })
                          }
                        >
                          准奏交廷议（9旬待办）
                        </button>
                        <button
                          onClick={() =>
                            dispatch({
                              type: 'RESOLVE_MEMORIAL',
                              memorialId: m.id,
                              action: 'reject',
                            })
                          }
                        >
                          驳回
                        </button>
                      </>
                    )}
                    {m.templateId === 'official_retirement_request' && (
                      <button
                        className="jade"
                        onClick={() =>
                          dispatch({
                            type: 'RESOLVE_MEMORIAL',
                            memorialId: m.id,
                            action: 'approve',
                          })
                        }
                      >
                        恩准致仕
                      </button>
                    )}
                    {canSummon && (
                      <button
                        onClick={() =>
                          dispatch({
                            type: 'RESOLVE_MEMORIAL',
                            memorialId: m.id,
                            action: 'summon',
                          })
                        }
                      >
                        召京述职
                      </button>
                    )}
                    {sender && (sender.status === 'active' || sender.status === 'in_transit') && (
                      <button
                        onClick={() => dispatch({ type: 'ASSIGN_SPY', officialId: sender.id })}
                      >
                        派东厂暗查
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'court' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {state.newYearCourt.pendingStep !== null ? (
            <NewYearCourt state={state} dispatch={dispatch} />
          ) : (
            <>
              <div className="card">
                <div className="card-header">
                  <span className="card-title">月度常朝 / 议题池（{state.agendaQueue.length}）</span>
                  <div className="btn-group">
                    {!state.monthlyCourt.active ? (
                      <>
                        <button
                          className="primary"
                          onClick={() =>
                            dispatch({
                              type: 'OPEN_MONTHLY_COURT',
                              mode: state.agendaQueue.length > 0 ? 'normal' : 'routine_empty',
                            })
                          }
                        >
                          {state.agendaQueue.length > 0
                            ? '召开月度常朝（2 AP）'
                            : '例行常朝（1 AP）'}
                        </button>
                      </>
                    ) : (
                      <button onClick={() => dispatch({ type: 'CLOSE_COURT' })}>退朝</button>
                    )}
                  </div>
                </div>

                {state.agendaQueue.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    当前议题池为空；不开朝不计入休朝，亦可在下方主动颁拟御案。
                  </div>
                ) : (
                  state.agendaQueue.map((ag) => {
                    const tpl = AGENDA_TEMPLATES[ag.templateId];
                    const lines = state.monthlyCourt.debateTranscripts[ag.id] ?? [];
                    const draftOpt = tpl?.options.find(
                      (o) => o.optionId === ag.cabinetDraft.optionId
                    );
                    const adoptPreview = previewDecision(state, {
                      type: 'RESOLVE_AGENDA',
                      agendaId: ag.id,
                      resolution: 'adopt',
                    });
                    const vetoPreview = previewDecision(state, {
                      type: 'RESOLVE_AGENDA',
                      agendaId: ag.id,
                      resolution: 'veto',
                    });

                    return (
                      <div key={ag.id} className={`card ${ag.scope === 'major_state' ? 'urgent' : ''}`}>
                        <div className="card-header">
                          <span className="card-title">{tpl?.title ?? ag.templateId}</span>
                          <div className="badge-row">
                            <span className={`pill ${ag.scope === 'major_state' ? 'danger' : ''}`}>
                              {ag.scope === 'major_state' ? '军国重事' : '普通议题'}
                            </span>
                            <span className="pill">
                              票拟：{draftOpt?.label ?? ag.cabinetDraft.optionId}
                            </span>
                          </div>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          {tpl?.description} {ag.params.provinceName ? `（相关省份：${ag.params.provinceName}）` : ''}
                        </div>

                        {lines.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {lines.map((l, idx) => (
                              <div key={idx} className={`debate-line ${l.stance}`}>
                                {l.text}
                              </div>
                            ))}
                          </div>
                        )}

                        <PreviewBadge preview={adoptPreview} />
                        <div className="btn-group">
                          <button
                            className="jade"
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_AGENDA',
                                agendaId: ag.id,
                                resolution: 'adopt',
                              })
                            }
                          >
                            采纳票拟（0 皇权）
                          </button>
                          <button
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_AGENDA',
                                agendaId: ag.id,
                                resolution: 'modify',
                                modifiedLevel: Math.min(3, ag.cabinetDraft.numericLevel + 1),
                              })
                            }
                          >
                            修改加码
                          </button>
                          <button
                            className="primary"
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_AGENDA',
                                agendaId: ag.id,
                                resolution: 'veto',
                              })
                            }
                          >
                            否决票拟（耗 {vetoPreview.imperialPowerCost} 皇权）
                          </button>
                          <button
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_AGENDA',
                                agendaId: ag.id,
                                resolution: 'shelve',
                              })
                            }
                          >
                            暂时搁置
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="card">
                <div className="card-header">
                  <span className="card-title">主动御案提案单（方案 A）</span>
                  <span className="pill">程序算冲突 + 意图令牌</span>
                </div>
                <div className="grid-2">
                  <select value={propId} onChange={(e) => setPropId(e.target.value)}>
                    {Object.values(PROPOSAL_TEMPLATES).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                  {selectedProposal?.requiresTarget === 'province' ? (
                    <select value={propTarget} onChange={(e) => setPropTarget(e.target.value)}>
                      {Object.values(state.provinces).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  ) : selectedProposal?.requiresTarget === 'official' ? (
                    <select value={propTarget} onChange={(e) => setPropTarget(e.target.value)}>
                      {activeOfficials.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="pill" style={{ alignSelf: 'center' }}>面向全朝</span>
                  )}
                </div>
                <div className="grid-2">
                  <select
                    value={propIntent}
                    onChange={(e) => setPropIntent(e.target.value as IntentToken)}
                  >
                    {(Object.keys(INTENT_TOKEN_LABELS) as IntentToken[]).map((tok) => (
                      <option key={tok} value={tok}>
                        圣谕意图：{INTENT_TOKEN_LABELS[tok]}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="可选：圣谕附言（P0 仅用于模板演绎）"
                    value={propNote}
                    onChange={(e) => setPropNote(e.target.value)}
                  />
                </div>
                <PreviewBadge preview={previewDecision(state, proposalCmd)} />
                <div className="btn-group">
                  <button className="primary" onClick={() => dispatch(proposalCmd)}>
                    下旨议决（遇反对则强推）
                  </button>
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <span className="card-title">朝会公议惩处 / 诛九族（勾选豁免）</span>
                  <span className="pill">合法程序 · 防兔死狐悲</span>
                </div>
                <div className="grid-2">
                  <select
                    value={effectivePunishId}
                    onChange={(e) => {
                      setPunishTargetId(e.target.value);
                      setPurgeExemptedIds([]);
                    }}
                  >
                    {activeOfficials.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.factionId && state.factions[o.factionId]
                          ? `（${state.factions[o.factionId]!.name}）`
                          : ''}
                      </option>
                    ))}
                  </select>
                  <select
                    value={punishSeverity}
                    onChange={(e) =>
                      setPunishSeverity(e.target.value as OfficialPunishmentSeverity)
                    }
                  >
                    <option value="demote">降职申饬</option>
                    <option value="dismiss">罢官</option>
                    <option value="exile">流放</option>
                    <option value="confiscate">抄家（追回 65% + 兔死狐悲）</option>
                    <option value="execute">抄斩（追回 65% + 重惩）</option>
                    <option value="purge_nine_clans">诛九族（高门槛 · 可勾选豁免）</option>
                  </select>
                </div>
                {punishSeverity === 'purge_nine_clans' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      勾选豁免者不杀不贬，仅掉忠诚；未勾者一律处斩并抄没 65% 家产：
                    </div>
                    <div className="badge-row">
                      {getPurgeCandidates(state, effectivePunishId).map((cand) => {
                        const checked = purgeExemptedIds.includes(cand.id);
                        return (
                          <label
                            key={cand.id}
                            className="pill"
                            style={{ cursor: 'pointer', display: 'inline-flex', gap: 4, alignItems: 'center' }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setPurgeExemptedIds((prev) => [...prev, cand.id]);
                                } else {
                                  setPurgeExemptedIds((prev) => prev.filter((id) => id !== cand.id));
                                }
                              }}
                            />
                            豁免：{cand.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="btn-group">
                  <button
                    className="primary"
                    onClick={() =>
                      dispatch({
                        type: 'COURT_PUNISH_OFFICIAL',
                        officialId: effectivePunishId,
                        severity: punishSeverity,
                        ...(punishSeverity === 'purge_nine_clans'
                          ? { exemptedIds: purgeExemptedIds }
                          : {}),
                        forceIfOpposed: true,
                      })
                    }
                  >
                    降旨惩处
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'audience' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card">
            <div className="card-header">
              <span className="card-title">单独召见 / 密谈（1 AP）</span>
              <span className="pill">刷新观感档 · 意图结算</span>
            </div>
            <div className="grid-2">
              <select
                value={effectiveAudOfficialId}
                onChange={(e) => setAudOfficialId(e.target.value)}
              >
                {activeOfficials.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {CLASS_LABELS[o.socialClass]}
                  </option>
                ))}
              </select>
              <select
                value={audIntent}
                onChange={(e) => setAudIntent(e.target.value as IntentToken)}
              >
                {(Object.keys(INTENT_TOKEN_LABELS) as IntentToken[]).map((tok) => (
                  <option key={tok} value={tok}>
                    意图：{INTENT_TOKEN_LABELS[tok]}
                  </option>
                ))}
              </select>
            </div>
            <input
              placeholder="可选：御前问话（P0 纯模板演绎）"
              value={audNote}
              onChange={(e) => setAudNote(e.target.value)}
            />
            <div className="btn-group">
              <button
                className="primary"
                onClick={() =>
                  dispatch({
                    type: 'PRIVATE_AUDIENCE',
                    officialId: effectiveAudOfficialId,
                    intentToken: audIntent,
                    ...(audNote.trim() ? { messageText: audNote.trim() } : {}),
                  })
                }
              >
                传召对答
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">帝王日常起居</span>
              <div className="badge-row">
                <span className="pill">
                  事件库 {INSPECTION_EVENTS.length} 项 · 当月可遇 {getEligibleInspectionEvents(state).length} 项
                </span>
                <span className="pill">未用完 AP 旬末自动修养回血</span>
              </div>
            </div>
            <div className="btn-group">
              <button onClick={() => dispatch({ type: 'EMPEROR_ACTIVITY', activity: 'study' })}>
                读书增智（2 AP）
              </button>
              <button
                onClick={() => dispatch({ type: 'EMPEROR_ACTIVITY', activity: 'martial_drill' })}
              >
                习武强身（2 AP）
              </button>
              <button
                onClick={() => dispatch({ type: 'EMPEROR_ACTIVITY', activity: 'inspect_troops' })}
              >
                巡视京营（1 AP）
              </button>
              <button
                onClick={() =>
                  dispatch({ type: 'EMPEROR_ACTIVITY', activity: 'suburb_inspection' })
                }
              >
                微服私访 / 京郊体察（2 AP）
              </button>
            </div>
            {(() => {
              const lastInspection = [...state.chronicle]
                .reverse()
                .find((c) => c.text.startsWith('【微服私访·'));
              return lastInspection ? (
                <div className="memorial-text" style={{ fontSize: 12 }}>
                  <strong>最近一次出访：</strong>
                  {lastInspection.text}
                </div>
              ) : null;
            })()}
            {state.unlockedReformIds.length > 0 && (
              <div className="pill good">已解锁改革伏笔：{state.unlockedReformIds.join('、')}</div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'provinces' && (
        <div className="grid-2">
          {Object.values(state.provinces).map((p) => {
            const gov = p.governorId ? state.officials[p.governorId] : undefined;
            const localGrain = getLocalPrice(state, p.id, 'grain');
            const inVacuum =
              p.governorId === null ||
              (p.governorVacuumUntilTurn !== null &&
                p.governorVacuumUntilTurn > state.calendar.turnIndex);
            return (
              <div key={p.id} className={`card ${p.rebellionLevel >= 18 ? 'urgent' : ''}`}>
                <div className="card-header">
                  <span className="card-title">{p.name}</span>
                  <div className="badge-row">
                    <span className={`pill ${p.morale < 40 ? 'danger' : p.morale >= 62 ? 'good' : ''}`}>
                      民心 {p.morale.toFixed(1)}
                    </span>
                    {localGrain >= 1.25 && (
                      <span className="pill warning">粮价 {Math.round(localGrain * 100)}%</span>
                    )}
                    {p.rebellionLevel > 0 && (
                      <span className="pill danger">民变 {p.rebellionLevel.toFixed(0)}</span>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  督抚：{gov?.name ?? '空缺'}
                  {inVacuum ? '（真空期暂停自建）' : ''} · 起运 {Math.round(p.remittanceRate * 100)}% ·
                  存留 {p.localTreasury.toFixed(0)}万 · 驻军 {p.garrison}千
                </div>
                <div className="badge-row">
                  {FACILITIES.map((fid) => (
                    <span key={fid} className="pill" style={{ fontSize: 11 }}>
                      {FACILITY_LABELS[fid]} {p.facilities[fid].level}/{p.facilities[fid].cap}
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {SOCIAL_CLASSES.map(
                    (c) =>
                      `${CLASS_LABELS[c]}:${p.livingStandardByClass[c].toFixed(0)}`
                  ).join(' · ')}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
