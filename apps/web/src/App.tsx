import { useEffect, useReducer, useRef, useState } from 'react';
import { CLASS_LABELS, COMMODITY_LABELS } from '@emperor-sim/content';
import {
  createSaveEnvelope,
  deserializeAndMigrateSave,
  serializeSaveEnvelope,
} from '@emperor-sim/shared';
import {
  COMMODITIES,
  SOCIAL_CLASSES,
  computeNationalClassLivingStandard,
  createInitialState,
  step,
  type GameCommand,
  type GameState,
} from '@emperor-sim/sim-core';
import { LeftSidebar } from './components/LeftSidebar.js';
import { CenterStage } from './components/CenterStage.js';
import { RightSidebar } from './components/RightSidebar.js';
import { GameOverModal } from './components/GameOverModal.js';

const STORAGE_KEY = 'emperor_sim_p0_autosave_v1';

interface UiState {
  game: GameState;
  toast: { kind: 'info' | 'danger'; text: string } | null;
}

type UiAction =
  | { type: 'COMMAND'; command: GameCommand }
  | { type: 'RESET'; game: GameState; message: string }
  | { type: 'CLEAR_TOAST' };

function reducer(state: UiState, action: UiAction): UiState {
  if (action.type === 'RESET') {
    return { game: action.game, toast: { kind: 'info', text: action.message } };
  }
  if (action.type === 'CLEAR_TOAST') {
    return { ...state, toast: null };
  }

  const res = step(state.game, action.command);
  const firstHint = res.uiHints[0];
  return {
    game: res.nextState,
    toast: res.ok
      ? firstHint
        ? { kind: firstHint.kind === 'danger' ? 'danger' : 'info', text: firstHint.message }
        : null
      : { kind: 'danger', text: res.errorMessage ?? '操作无效' },
  };
}

function loadInitialGame(): GameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const env = deserializeAndMigrateSave<GameState>(raw);
      return env.state;
    }
  } catch {
    // Fallback cleanly to fresh scenario
  }
  return createInitialState('peaceful_succession');
}

export function App() {
  const [ui, dispatchUi] = useReducer(reducer, undefined, () => ({
    game: loadInitialGame(),
    toast: null,
  }));
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [showMarketModal, setShowMarketModal] = useState(false);
  const [showNewGameModal, setShowNewGameModal] = useState(false);

  const [dynastyName, setDynastyName] = useState('大昌');
  const [eraName, setEraName] = useState('永昌');
  const [royalSurname, setRoyalSurname] = useState('沈');
  const [emperorName, setEmperorName] = useState('沈昭');
  const [seedInput, setSeedInput] = useState('20261227');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const state = ui.game;

  // Auto-save to localStorage via SaveEnvelope
  useEffect(() => {
    try {
      const env = createSaveEnvelope(state, {
        slotId: 'autosave',
        dynastyName: state.dynastyName,
        eraName: state.eraName,
        emperorName: state.emperor.name,
        year: state.calendar.year,
        month: state.calendar.month,
        xun: state.calendar.xun,
        scenarioId: state.scenarioId,
      });
      localStorage.setItem(STORAGE_KEY, serializeSaveEnvelope(env));
    } catch {
      // Ignore storage quota errors in minimalist preview
    }
  }, [state]);

  const dispatch = (command: GameCommand) => dispatchUi({ type: 'COMMAND', command });

  const handleExport = () => {
    const env = createSaveEnvelope(state, {
      slotId: 'export',
      dynastyName: state.dynastyName,
      eraName: state.eraName,
      emperorName: state.emperor.name,
      year: state.calendar.year,
      month: state.calendar.month,
      xun: state.calendar.xun,
      scenarioId: state.scenarioId,
    });
    const blob = new Blob([serializeSaveEnvelope(env)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `emperor-sim-${state.eraName}-${state.calendar.year}y${state.calendar.month}m.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const env = deserializeAndMigrateSave<GameState>(text);
      dispatchUi({ type: 'RESET', game: env.state, message: '已成功读取并校验存档。' });
    } catch (err) {
      dispatchUi({
        type: 'RESET',
        game: state,
        message: `读档失败：${(err as Error).message}`,
      });
    }
  };

  const handleStartNewGame = () => {
    const seed = Number.parseInt(seedInput, 10) || 20261227;
    const fresh = createInitialState('peaceful_succession', {
      seed,
      dynastyName,
      eraName,
      royalSurname,
      emperorName,
    });
    dispatchUi({ type: 'RESET', game: fresh, message: '新局已启，恭请陛下主持新年大朝会。' });
    setShowNewGameModal(false);
    setShowOnboarding(true);
  };

  const classLs = computeNationalClassLivingStandard(state);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-brand">
          <h1>御极录</h1>
          <span>P0 无 AI 纯模板版 · 承平继位</span>
        </div>
        <div className="top-actions">
          <button onClick={() => setShowMarketModal(true)}>七物资与五阶层详情</button>
          <button onClick={handleExport}>导出存档 JSON</button>
          <button onClick={() => fileInputRef.current?.click()}>导入存档</button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImport(f);
              e.target.value = '';
            }}
          />
          <button onClick={() => setShowNewGameModal(true)}>新开一局</button>
        </div>
      </header>

      {showOnboarding && (
        <div className="onboarding-banner">
          <span>
            <strong>司礼监引路：</strong>
            ① 先在「金銮殿朝会」走完新年三步（决算 → 组阁 → 预算调税）；② 在「奏折案」批阅并派东厂暗查；③ 旬末推进或一键快进，观察粮价与民心取舍。
          </span>
          <button style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => setShowOnboarding(false)}>
            已知晓
          </button>
        </div>
      )}

      {ui.toast && (
        <div style={{ maxWidth: 1520, width: '100%', margin: '10px auto 0', padding: '0 16px' }}>
          <div className={`toast ${ui.toast.kind === 'danger' ? 'danger' : ''}`}>
            {ui.toast.text}
          </div>
        </div>
      )}

      <div className="layout-grid">
        <LeftSidebar
          state={state}
          dispatch={dispatch}
          onOpenMarketModal={() => setShowMarketModal(true)}
        />
        <CenterStage state={state} dispatch={dispatch} />
        <RightSidebar state={state} dispatch={dispatch} />
      </div>

      {showMarketModal && (
        <div className="modal-backdrop" onClick={() => setShowMarketModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h2>七大物资与五阶层全国详表</h2>
              <button onClick={() => setShowMarketModal(false)}>关闭</button>
            </div>
            <h3 style={{ fontSize: 14 }}>全国物资流量基准价（25%～175%）</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>物资</th>
                  <th>基准价指数</th>
                  <th>总供给</th>
                  <th>总需求</th>
                </tr>
              </thead>
              <tbody>
                {COMMODITIES.map((c) => (
                  <tr key={c}>
                    <td>{COMMODITY_LABELS[c]}</td>
                    <td>{Math.round(state.market.nationalPriceIndex[c] * 100)}%</td>
                    <td>{state.market.lastSupply[c]}</td>
                    <td>{state.market.lastDemand[c]}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3 style={{ fontSize: 14 }}>五阶层全国生活水平（人口加权）</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>阶层</th>
                  <th>生活水平</th>
                </tr>
              </thead>
              <tbody>
                {SOCIAL_CLASSES.map((cls) => (
                  <tr key={cls}>
                    <td>{CLASS_LABELS[cls]}</td>
                    <td>{classLs[cls].toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showNewGameModal && (
        <div className="modal-backdrop" onClick={() => setShowNewGameModal(false)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h2>开创新朝 · 承平继位</h2>
              <button onClick={() => setShowNewGameModal(false)}>取消</button>
            </div>
            <div className="grid-2">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                国号
                <input value={dynastyName} onChange={(e) => setDynastyName(e.target.value)} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                年号
                <input value={eraName} onChange={(e) => setEraName(e.target.value)} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                皇姓
                <input value={royalSurname} onChange={(e) => setRoyalSurname(e.target.value)} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                帝名
                <input value={emperorName} onChange={(e) => setEmperorName(e.target.value)} />
              </label>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              随机种子（相同种子可确定性重放）
              <input value={seedInput} onChange={(e) => setSeedInput(e.target.value)} />
            </label>
            <div className="btn-group" style={{ justifyContent: 'flex-end' }}>
              <button className="primary" onClick={handleStartNewGame}>
                登基御极
              </button>
            </div>
          </div>
        </div>
      )}

      <GameOverModal state={state} onRestart={handleStartNewGame} />
    </div>
  );
}
