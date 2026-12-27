import { useEffect, useMemo, useState } from 'react';
import {
  BUDGET_LINE_LABELS,
  CLASS_LABELS,
  MINISTRY_LABELS,
  SIM_CONSTANTS,
} from '@emperor-sim/content';
import {
  BUDGET_LINE_KEYS,
  computeCabinetApproval,
  computeProjectedFiscal,
  getBudgetTierCost,
  getReplaceChiefIpCost,
  previewDecision,
  validateAnnualBudget,
  type BudgetLineKey,
  type BudgetTier,
  type GameCommand,
  type GameState,
} from '@emperor-sim/sim-core';
import { PreviewBadge } from './PreviewBadge.js';
import { BankruptcyModalCard } from './BankruptcyModalCard.js';

interface Props {
  state: GameState;
  dispatch: (cmd: GameCommand) => void;
}

export function NewYearCourt({ state, dispatch }: Props) {
  const stepName = state.newYearCourt.pendingStep;
  const ministryOfficials = useMemo(
    () =>
      Object.values(state.officials).filter(
        (o) => o.status === 'active' && o.post.kind === 'ministry'
      ),
    [state.officials]
  );

  const [chiefId, setChiefId] = useState<string>(
    state.cabinet.chiefGrandSecretaryId &&
      ministryOfficials.some((o) => o.id === state.cabinet.chiefGrandSecretaryId)
      ? state.cabinet.chiefGrandSecretaryId
      : (ministryOfficials[0]?.id ?? 'off_personnel_1')
  );
  const [secIds, setSecIds] = useState<[string, string, string]>(() => {
    const usedMinistries = new Set<string>();
    const chiefObj = ministryOfficials.find((o) => o.id === chiefId);
    if (chiefObj && chiefObj.post.kind === 'ministry') {
      usedMinistries.add(chiefObj.post.ministry);
    }
    const picked: string[] = [];
    for (const id of state.cabinet.grandSecretaryIds) {
      const o = ministryOfficials.find((m) => m.id === id);
      if (o && o.post.kind === 'ministry' && !usedMinistries.has(o.post.ministry) && picked.length < 3) {
        picked.push(o.id);
        usedMinistries.add(o.post.ministry);
      }
    }
    for (const o of ministryOfficials) {
      if (picked.length >= 3) break;
      if (o.post.kind === 'ministry' && !usedMinistries.has(o.post.ministry)) {
        picked.push(o.id);
        usedMinistries.add(o.post.ministry);
      }
    }
    return [
      picked[0] ?? 'off_revenue_1',
      picked[1] ?? 'off_rites_1',
      picked[2] ?? 'off_war_1',
    ];
  });

  const draft = state.newYearCourt.cabinetBudgetDraft;
  const [tiers, setTiers] = useState<Record<BudgetLineKey, BudgetTier>>(
    () => (draft ? { ...draft.budgetTiers } : { ...state.fiscal.budgetTiers })
  );
  const [taxRate, setTaxRate] = useState<number>(
    () => draft?.taxRate ?? state.fiscal.taxRate
  );

  // Sync cabinet selections cleanly when entering cabinet_formation in a new year
  useEffect(() => {
    if (stepName !== 'cabinet_formation') return;
    const nextChief =
      state.cabinet.chiefGrandSecretaryId &&
      ministryOfficials.some((o) => o.id === state.cabinet.chiefGrandSecretaryId)
        ? state.cabinet.chiefGrandSecretaryId
        : (ministryOfficials[0]?.id ?? 'off_personnel_1');
    const usedMinistries = new Set<string>();
    const chiefObj = ministryOfficials.find((o) => o.id === nextChief);
    if (chiefObj && chiefObj.post.kind === 'ministry') {
      usedMinistries.add(chiefObj.post.ministry);
    }
    const picked: string[] = [];
    for (const id of state.cabinet.grandSecretaryIds) {
      const o = ministryOfficials.find((m) => m.id === id);
      if (o && o.post.kind === 'ministry' && !usedMinistries.has(o.post.ministry) && picked.length < 3) {
        picked.push(o.id);
        usedMinistries.add(o.post.ministry);
      }
    }
    for (const o of ministryOfficials) {
      if (picked.length >= 3) break;
      if (o.post.kind === 'ministry' && !usedMinistries.has(o.post.ministry)) {
        picked.push(o.id);
        usedMinistries.add(o.post.ministry);
      }
    }
    setChiefId(nextChief);
    setSecIds([
      picked[0] ?? 'off_revenue_1',
      picked[1] ?? 'off_rites_1',
      picked[2] ?? 'off_war_1',
    ]);
  }, [stepName, state.calendar.year, state.cabinet.chiefGrandSecretaryId, state.cabinet.grandSecretaryIds, ministryOfficials]);

  // Sync budget draft cleanly when a new draft or new year arrives
  useEffect(() => {
    if (draft) {
      setTiers({ ...draft.budgetTiers });
      setTaxRate(draft.taxRate);
    } else {
      setTiers({ ...state.fiscal.budgetTiers });
      setTaxRate(state.fiscal.taxRate);
    }
  }, [draft, state.calendar.year]);

  if (state.fiscal.pendingBankruptcyGap > 0) {
    return <BankruptcyModalCard state={state} dispatch={dispatch} />;
  }

  if (stepName === 'fiscal_settlement') {
    const rep = state.newYearCourt.settlementReport;
    return (
      <div className="card urgent">
        <div className="card-header">
          <span className="card-title">新年大朝会 · 第一步：上年财政决算</span>
          <span className="pill warning">必修</span>
        </div>
        {rep ? (
          <>
            <div className="grid-2">
              <div className="stat-row">
                <span className="stat-label">账面预计收入 / 支出</span>
                <span className="stat-value">
                  {rep.projectedIncome.toFixed(0)} / {rep.projectedExpense.toFixed(0)} 万两
                </span>
              </div>
              <div className="stat-row">
                <span className="stat-label">实收常规收入</span>
                <span className="stat-value">{rep.actualIncome.toFixed(0)} 万两</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">实支常规支出</span>
                <span className="stat-value">{rep.actualRoutineExpense.toFixed(0)} 万两</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">单列突发支出（赈灾/平叛）</span>
                <span className="stat-value">{rep.emergencyExpense.toFixed(0)} 万两</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">不明亏空（清廉损耗差额）</span>
                <span className="stat-value" style={{ color: 'var(--cinnabar)' }}>
                  {rep.unexplainedShortfall.toFixed(0)} 万两
                </span>
              </div>
              <div className="stat-row">
                <span className="stat-label">实际结余（国库变化）</span>
                <span
                  className="stat-value"
                  style={{ color: rep.netBalance >= 0 ? 'var(--jade)' : 'var(--cinnabar)' }}
                >
                  {rep.netBalance >= 0 ? '+' : ''}
                  {rep.netBalance.toFixed(0)} 万两
                </span>
              </div>
            </div>
            <div className="memorial-text">
              国库变动：{rep.treasuryBefore.toFixed(0)} → <strong>{rep.treasuryAfter.toFixed(0)}</strong> 万两
              {rep.reliefReturned > 0 ? `（含未用尽赈灾预备金退库 ${rep.reliefReturned.toFixed(0)} 万两）` : ''}
              {rep.bankruptcyGap > 0 ? `；缺口 ${rep.bankruptcyGap.toFixed(0)} 万两须以五毒药强制平账。` : '。'}
            </div>
          </>
        ) : null}
        <div className="btn-group">
          <button
            className="primary"
            onClick={() => dispatch({ type: 'NEW_YEAR_ACK_SETTLEMENT' })}
          >
            阅讫决算，进入第二步（组阁）
          </button>
        </div>
      </div>
    );
  }

  if (stepName === 'cabinet_formation') {
    const selectedAll = [chiefId, ...secIds];
    const selectedMinistries = selectedAll.map((id) => {
      const off = state.officials[id];
      return off && off.post.kind === 'ministry' ? off.post.ministry : '';
    });
    const isValid =
      new Set(selectedAll).size === 4 && new Set(selectedMinistries).size === 4;
    const estApproval = isValid ? computeCabinetApproval(state, chiefId, secIds) : 0;
    const replaceChiefIpCost = isValid ? getReplaceChiefIpCost(state, chiefId) : 0;

    return (
      <div className="card urgent">
        <div className="card-header">
          <span className="card-title">新年大朝会 · 第二步：组阁 4 人兼任</span>
          <div className="badge-row">
            <span className="pill">{isValid ? `预计拥戴度：${estApproval.toFixed(0)}` : '须选不同部门 4 人'}</span>
            {replaceChiefIpCost > 0 && (
              <span className="pill danger">撤换权臣首辅耗 {replaceChiefIpCost} 皇权</span>
            )}
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
          全部从 14 名直管京官兼任，每部最多 1 人；首辅所在部门效率 +20%，其余大学士各 +10%。
        </div>

        <div className="grid-2">
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>内阁首辅（权重 50%）</span>
            <select value={chiefId} onChange={(e) => setChiefId(e.target.value)}>
              {ministryOfficials.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {o.post.kind === 'ministry' ? MINISTRY_LABELS[o.post.ministry] : ''} ·{' '}
                  {CLASS_LABELS[o.socialClass]}（政{o.publicStats.admin}/望{o.publicStats.prestige}）
                </option>
              ))}
            </select>
          </label>
          {[0, 1, 2].map((i) => (
            <label key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>大学士 {i + 1}</span>
              <select
                value={secIds[i]}
                onChange={(e) => {
                  const next: [string, string, string] = [...secIds] as [string, string, string];
                  next[i] = e.target.value;
                  setSecIds(next);
                }}
              >
                {ministryOfficials.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.post.kind === 'ministry' ? MINISTRY_LABELS[o.post.ministry] : ''} ·{' '}
                    {CLASS_LABELS[o.socialClass]}（政{o.publicStats.admin}/望{o.publicStats.prestige}）
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <div className="btn-group">
          <button
            className="primary"
            disabled={!isValid}
            onClick={() =>
              dispatch({
                type: 'NEW_YEAR_FORM_CABINET',
                chiefId,
                secretaryIds: secIds,
              })
            }
          >
            确定内阁，进入第三步（预算调税）
          </button>
        </div>
      </div>
    );
  }

  // budget_and_tax
  const proj = computeProjectedFiscal(state, taxRate, tiers);
  const budgetOk = validateAnnualBudget(proj.projectedIncome, proj.projectedExpense);
  const isMinAusterity = BUDGET_LINE_KEYS.every((k) => tiers[k] === 0);
  const canSubmit = budgetOk || isMinAusterity;
  const matchesDraft =
    draft !== null &&
    Math.abs(taxRate - draft.taxRate) < 0.001 &&
    BUDGET_LINE_KEYS.every((k) => tiers[k] === draft.budgetTiers[k]);

  const decision = matchesDraft ? 'adopt' : 'modify';
  const cmd: GameCommand = {
    type: 'NEW_YEAR_SET_BUDGET_AND_TAX',
    decision,
    budgetTiers: tiers,
    taxRate,
  };
  const preview = previewDecision(state, cmd);

  return (
    <div className="card urgent">
      <div className="card-header">
        <span className="card-title">新年大朝会 · 第三步：年度预算与统一调税</span>
        {draft && <span className="pill">内阁票拟：{Math.round(draft.taxRate * 100)}% 税率</span>}
      </div>

      <div className="grid-2">
        <div className="stat-row">
          <span className="stat-label">账面预计常规收入</span>
          <span className="stat-value">{proj.projectedIncome.toFixed(0)} 万两</span>
        </div>
        <div className="stat-row">
          <span className="stat-label">
            账面常规预算支出（含固定{' '}
            {state.fiscal.fixedExpensesAnnual.salaries + state.fiscal.fixedExpensesAnnual.nobleStipends}
            {state.fiscal.debtYearsRemaining > 0 && state.fiscal.debtAnnualService > 0
              ? ` + 商债还息 ${state.fiscal.debtAnnualService}`
              : ''}
            ）
          </span>
          <span
            className="stat-value"
            style={{ color: budgetOk ? 'var(--jade)' : 'var(--cinnabar)' }}
          >
            {proj.projectedExpense.toFixed(0)} 万两
          </span>
        </div>
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 600, minWidth: 110 }}>
          全国统一税率：{Math.round(taxRate * 100)}%
        </span>
        <input
          type="range"
          min={SIM_CONSTANTS.TAX_RATE.min}
          max={SIM_CONSTANTS.TAX_RATE.max}
          step={SIM_CONSTANTS.TAX_RATE.step}
          value={taxRate}
          onChange={(e) => setTaxRate(Number(e.target.value))}
          style={{ flex: 1 }}
        />
      </label>

      <div className="grid-2">
        {BUDGET_LINE_KEYS.map((key) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, minWidth: 96 }}>
              {BUDGET_LINE_LABELS[key]}（{getBudgetTierCost(key, tiers[key])}万）
            </span>
            <input
              type="range"
              min={0}
              max={4}
              step={1}
              value={tiers[key]}
              onChange={(e) =>
                setTiers((prev) => ({
                  ...prev,
                  [key]: Number(e.target.value) as BudgetTier,
                }))
              }
              style={{ flex: 1 }}
            />
            <span style={{ fontSize: 12, width: 32 }}>档{tiers[key]}</span>
          </label>
        ))}
      </div>

      <PreviewBadge preview={preview} />

      {!budgetOk && !isMinAusterity && (
        <div className="toast danger">
          硬约束：账面常规支出不得超过账面预计常规收入，请调低档位或提高税率（五档全归零方可应急缩编过堂）。
        </div>
      )}
      {!budgetOk && isMinAusterity && (
        <div className="toast danger">
          岁入骤减不敷固定开销，提交最低缩编案后将计入破产缺口并强制进入「五毒药」平账。
        </div>
      )}

      <div className="btn-group">
        {draft && (
          <button
            onClick={() => {
              setTiers({ ...draft.budgetTiers });
              setTaxRate(draft.taxRate);
            }}
          >
            恢复内阁票拟
          </button>
        )}
        <button className="primary" disabled={!canSubmit} onClick={() => dispatch(cmd)}>
          {matchesDraft ? '采纳票拟并颁行预算' : isMinAusterity && !budgetOk ? '以最低缩编案应急过堂' : '修改票拟并颁行预算'}（耗 2 AP）
        </button>
      </div>
    </div>
  );
}
