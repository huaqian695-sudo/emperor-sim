import { SIM_CONSTANTS } from '@emperor-sim/content';
import type { BankruptcyPoisonId, GameCommand, GameState } from '@emperor-sim/sim-core';

interface Props {
  state: GameState;
  dispatch: (cmd: GameCommand) => void;
}

const POISON_OPTIONS: Array<{
  id: BankruptcyPoisonId;
  title: string;
  desc: string;
  silver: number;
}> = [
  {
    id: 'merchant_loan',
    title: '向大商帮举债',
    desc: `未来 ${SIM_CONSTANTS.BANKRUPTCY_POISONS.merchantLoanYears} 年每年背负本息 ${SIM_CONSTANTS.BANKRUPTCY_POISONS.merchantLoanAnnualService} 万，资本家话语权上升（连借易逼开商籍科考）`,
    silver: SIM_CONSTANTS.BANKRUPTCY_POISONS.merchantLoanSilver,
  },
  {
    id: 'sell_offices',
    title: '开例捐纳（卖官鬻爵）',
    desc: '储备库塞入 2 名低能贪墨官，全朝清廉与声望下滑',
    silver: SIM_CONSTANTS.BANKRUPTCY_POISONS.sellOfficesSilver,
  },
  {
    id: 'extra_levy',
    title: '临时加派（三饷）',
    desc: '佃农与小市民生活水平暴跌、全国粮价上涨，极易引爆民变',
    silver: SIM_CONSTANTS.BANKRUPTCY_POISONS.extraLevySilver,
  },
  {
    id: 'arrears_pay',
    title: '欠发官俸军饷',
    desc: '抵账不生余银；全朝忠诚清廉暴跌，各地兵员缩减且低民心省民变抬头',
    silver: SIM_CONSTANTS.BANKRUPTCY_POISONS.arrearsPaySilver,
  },
  {
    id: 'sell_palace_assets',
    title: '变卖内帑裁减宫用',
    desc: `不激怒外朝与民间，但耗皇权 ${SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsIpCost}、损龙体 ${SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsHealthCost}（每年限 ${SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsMaxPerYear} 次）`,
    silver: SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsSilver,
  },
];

export function BankruptcyModalCard({ state, dispatch }: Props) {
  const soldCount = state.fiscal.palaceAssetsSoldThisYear;
  const maxPalace = SIM_CONSTANTS.BANKRUPTCY_POISONS.palaceAssetsMaxPerYear;

  return (
    <div className="card urgent" style={{ borderWidth: 2 }}>
      <div className="card-header">
        <span className="card-title">国库告罄 · 强制平账五毒药</span>
        <span className="pill danger">
          待平亏空：{state.fiscal.pendingBankruptcyGap.toFixed(1)} 万两
        </span>
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
        须择一或连选平账手段直至亏空清零，期间暂停推进与日常朝政。
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {POISON_OPTIONS.map((opt) => {
          const disabled = opt.id === 'sell_palace_assets' && soldCount >= maxPalace;
          return (
            <div
              key={opt.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                padding: '6px 8px',
                border: '1px solid var(--border)',
                borderRadius: 6,
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {opt.title}（+{opt.silver} 万）
                  {opt.id === 'sell_palace_assets' ? ` [${soldCount}/${maxPalace}]` : ''}
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{opt.desc}</div>
              </div>
              <button
                className="primary"
                disabled={disabled}
                onClick={() => dispatch({ type: 'RESOLVE_BANKRUPTCY', poison: opt.id })}
              >
                饮此毒药
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
