# 《御极录》技术架构与数据模型规格（TECH）

> **状态**：`P0` 与阶段 `1.1～1.2` 已实现并验证（对应 [GDD.md](./GDD.md) `v0.9` / `schemaVersion: 3`，历次变更见 [CHANGELOG.md](./CHANGELOG.md)）  
> **更新日期**：2026-12-27  
> **目标**：为 `P0`（无 AI 纯模板版 + 无头数值试跑）至 `P1b` 提供可直接开工的工程边界、状态机管线、`GameState` 类型骨架与安全护栏。

---

## 一、架构总览与设计原则

四条不可违背的工程铁律：

1. **SSOT 职责隔离**：`packages/sim-core` 是游戏状态的唯一真相（Single Source of Truth）。**AI 绝不直接改写任何数值或状态**，只能读取脱敏上下文并返回文本 / 受 Schema 校验的有限结构。
2. **无 AI 可玩**：所有 AI 环节都有程序生成的半文半白模板兜底。`P0` 本身即为无 AI 纯模板版，断网、无 Key 或模型故障时游戏始终可完整推进。
3. **纯函数与确定性**：模拟内核严禁调用 `Math.random()`、`Date.now()` 或任何外部 I/O。所有随机性经由存储在 `GameState` 内的种子 PRNG 驱动，支持**字节级确定性重放**与**零副作用前向模拟**（裁决前后果预示）。
4. **玩家 API Key 零落盘**：玩家自填的 OpenAI 兼容 API Key **仅保存于浏览器本地**，每次请求随请求头经 Node 后端转发至目标模型服务；后端**不存库、不落盘、不写入任何日志**。

```mermaid
flowchart LR
  subgraph Browser["浏览器端 (apps/web)"]
    UI["React + TS 界面"]
    CORE["sim-core 纯 TS 内核"]
    CONTENT["content 封闭模板与规则数据"]
    NARR["narrative 叙事层<br/>(Prompt 脱敏 / 模板兜底)"]
    IDB["IndexedDB 本地缓存<br/>+ localStorage API Key"]
  end

  subgraph Server["Node 后端 (apps/server)"]
    AUTH["账号鉴权 (/api/auth/*)"]
    SYNC["云存档同步 (/api/saves/*)"]
    PROXY["AI 转发代理 (/api/ai/chat)<br/>Key 零落盘 + SSRF 防护"]
    DB["SQLite (开发) / PostgreSQL (线上)"]
  end

  LLM["外部 OpenAI 兼容模型服务<br/>(DeepSeek / 智谱 / OpenAI 等)"]
  LOCAL["玩家本机模型<br/>(Ollama / KoboldCpp)"]

  UI -->|"Command"| CORE
  CONTENT --> CORE
  CONTENT --> NARR
  CORE -->|"GameState / DomainEvents"| UI
  CORE -->|"NarrativeContext (脱敏)"| NARR
  NARR -->|"HTTPS + X-LLM-API-Key"| PROXY
  PROXY -->|"HTTPS"| LLM
  NARR -. "直连 localhost<br/>(不经公网代理)" .-> LOCAL
  CORE <--> IDB
  UI --> AUTH
  UI --> SYNC
  AUTH --> DB
  SYNC --> DB
```

---

## 二、技术栈与 Monorepo 目录规划

- **包管理与语言**：`pnpm` workspace（兼容 npm workspace），TypeScript `strict: true`（`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` 建议开启）。
- **校验与测试**：`zod`（内容数据、存档封包、AI 输出协议校验），`vitest`（纯函数单元测试与不变量测试）。
- **前端**：Vite + React + TypeScript；状态层轻量绑定 `sim-core` 不可变状态（`useReducer` / Zustand 均可，不把业务规则放进组件）。
- **后端**：Node 20+ + TypeScript（推荐 Fastify），Drizzle ORM + SQLite（本地开发）/ PostgreSQL（线上部署）。

```text
emperor-sim/
├── docs/
│   ├── GDD.md              # 需求设计文档（当前定案）
│   ├── TECH.md             # 本文件：技术架构与数据模型规格
│   └── CHANGELOG.md        # 历次修订记录
├── packages/
│   ├── sim-core/           # 纯 TS 确定性模拟内核（无 DOM / React / 网络依赖）
│   │   ├── src/
│   │   │   ├── state/      # GameState 类型定义、工厂初始化、修正值栈工具
│   │   │   ├── rng/        # 可序列化种子 PRNG
│   │   │   ├── pipeline/   # 旬初 / 交互 / 旬末 / 年初大朝会结算管线
│   │   │   ├── preview/    # 玩家已知信息口径的后果预示前向模拟
│   │   │   ├── causal/     # DecisionRecord -> Top 3 因果复盘归因
│   │   │   ├── economy/    # 省 × 阶层生活水平、7 物资价格、年度预算决算
│   │   │   ├── politics/   # 皇权点数、垂拱之治、拥戴度、观感档、意图令牌结算
│   │   │   └── crises/     # 四条核心危机链状态机与事件导演节奏器
│   │   └── test/           # Vitest 确定性与不变量测试
│   ├── content/            # 数据驱动内容包 + Zod Schema + 兜底模板文案
│   │   └── src/
│   │       ├── scenarios/  # 剧本（承平继位等）
│   │       ├── provinces/  # 行省禀赋上限与初始数据
│   │       ├── templates/  # 奏折 / 议题 / 提案单 / 微服私访事件库（inspections.ts）/ 待办谓词封闭模板
│   │       ├── crises/     # 危机链阶段定义
│   │       └── fallbacks/  # 半文半白程序模板文案
│   └── shared/             # 前后端共享 DTO、存档封包、AI 代理协议、错误码
├── apps/
│   ├── web/                # Vite + React + TS 前端（含 narrative 叙事层与 IndexedDB）
│   └── server/             # Fastify Node 后端（账号、云存档同步、AI 转发代理）
└── scripts/
    └── headless-sim.ts     # P0 无头数值试跑脚本（多策略 × 1～20 年曲线输出）
```

---

## 三、模拟内核（`packages/sim-core`）核心机制

### 3.1 纯函数状态机与种子随机数

所有状态推进均通过单一纯函数入口完成：

```ts
export interface StepResult {
  nextState: GameState;
  domainEvents: DomainEvent[];
  uiHints: UiHint[];
}

export function step(state: Readonly<GameState>, command: GameCommand): StepResult;
```

- **种子 PRNG**：在 `state.rngState` 中保存纯整数状态（如 `mulberry32` 单整数或 `xoshiro128**` 四元组）。每次随机抽取返回 `[value, nextRngState]`，禁止模块级全局 RNG 变量。
- **不可变性**：`step` 不原地修改传入的 `state`（可用结构化克隆或 Immer 保证纯函数语义），确保撤销检查、后果预示与测试隔离。

### 3.2 单旬结算管线（固定执行顺序）

1. **旬初阶段（`BEGIN_XUN`）**
   - 推进 `calendar`（`year` / `month` / `xun` ∈ `{1, 2, 3}`，`turnIndex += 1`）。
   - 计算帝王本旬**健康上限**（按年龄段曲线 + 种子扰动）：10～20 岁约 80，20～30 岁 100，30～50 岁线性降至约 50，50～60 岁降至 20 多，60～70 岁跌破 20，约 80 岁约 10。
   - 执行**随机疾病判定**与健康扣减（健康越低越易病，扣幅随年龄增大）；若 `health <= 0`，立即触发**驾崩与继位流程**：按「嫡皇子 → 其他存活皇子 → 兄弟」判定继位人（无则绝嗣断代）；若新君年龄 `< 16` 岁，激活 `regency` 摄政期。
   - 结算本旬**精力上限**：健康上限 `>= 50` 为 `8`，`< 50` 为 `4`，`< 20` 固定为 `1`。
   - 判定**朝会触发**：
     - 1 月上旬：强制挂起**新年大朝会**三步合一（`fiscal_settlement` → `cabinet_formation` → `budget_and_tax` + 地方大议案），耗 `2` AP。
     - 2～12 月下旬：检查议题池——若非空，提示召开**月度常朝**（取 1～3 条议题，耗 `2` AP）；若为空，仅提供**例行常朝**（不调 AI，耗 `1` AP）或**空朝跳过**（**不计入休朝**）。
2. **玩家交互阶段（`Command` 逐条执行）**
   - `0` AP：阅折 / 留中 / 朱批（含意图令牌）/ 驳回 / 准奏生成 9 旬待办 / 召京述职 / 派发或改派厂卫监视。
   - 消耗 AP：新年大朝会 / 月度常朝 / 临时御前议政（`1 + 议题数`）/ 单独召见（带意图令牌）/ 京郊体察 / 读书（增智慧）/ 习武（增武力）/ 巡营；允许透支 AP 但大幅扣减健康。
   - 一键快进前置校验：当旬无紧急折子、无临期御前待办、无非空朝会、无激活危机警报且未触发摄政收权事件时允许快进，快进自动逐旬执行 `END_XUN`。
3. **旬末结算阶段（`END_XUN`）**
   - **未用完精力自动转为修养**：按比例恢复 `emperor.health`，不超过 `emperor.healthCap`。
   - **休朝判定**：若本月下旬**议题池非空**且玩家未开常朝，记入休朝计数并由内阁自行决议 `routine` 类普通议题（偏向内阁所在阶层 / 朋党利益；`major_state` 军国重事必须挂起待亲裁）。
   - **皇权点数与「垂拱之治」**：按在朝官员的阶层比例 × 本阶层满意度产出皇权点数（摄政期大幅折减）；上限由内阁拥戴度决定；超出上限的溢出值转入 `wuweiScore`（垂拱之治），提供全朝忠诚缓升、地方自建加速、民心微幅加成。
   - **行省自主运转**：未处于**免职赴任真空期**的行省按存留财力与主官性格自主升级 5～6 项设施；高民心触发纯民间正反馈（人口自然增长、降低逃户与实征损耗、增强抗冲击缓冲）；工坊 / 商埠等级提升推动佃农向工人 / 小市民转化。
   - **七大物资与价格**：按全国总供给 / 总需求更新 7 物资全国基准价（硬限 `25%～175%`）；更新各省 `priceShockMultiplier` 并逐旬向 `1.0` 衰减；`省内价格 = 全国基准价 × 省内冲击系数`。
   - **生活水平与民心汇总**：按「省 × 阶层」重算纯加减法生活水平（基础值 − 税负修正 − 物价修正 + 设施修正 ± 修正值栈）→ 按本省人口加权算出省民心 → 按全国人口加权汇总全国民心与各阶层全国生活水平。
   - **财政滚动累计**：按收支两端清廉系数累计本年实收常规税、实支常规支出与突发支出（先扣 `reliefReserve`，不足走临时议题国库直拨），为次年决算与「不明亏空」展示留账。
   - **人员与信息系统推进**：在途述职 / 赴任倒计时；东厂监视报告周期到达即写入 **100% 准确**的 `IntelRecord`（京官每旬 / 地方官每 3 旬）；既有 `ImpressionRecord` 随时间标记陈旧；检查 9 旬御前待办到期食言 / 完成 / 中途失效；年迈官员（约 65 岁+）按概率投递「乞骸骨」信息折；推进「事件导演节奏器」（连续 2～4 旬平淡则按规则注入暗流事件折）。
   - **危机链与断代判定**：驱动四条危机链状态机推进（升级、民变邻省传染、抗旨、破产预警、架空），判定民变 / 谋反 / 外敌破京（P1b）败局。
   - 触发自动存档点（按旬或关键节点写入 IndexedDB，并按策略异步同步云端）。

### 3.3 裁决前后果预示（`previewDecision`）

```ts
export type ImpactArrow = 'up2' | 'up' | 'flat' | 'down' | 'down2';
export type Confidence = 'high' | 'medium' | 'low';

export interface DecisionPreview {
  imperialPowerCost: number;
  indicators: Array<{ key: string; label: string; arrow: ImpactArrow }>;
  confidence: Confidence;
  notes: string[]; // 如："含 2 名未经东厂查明的涉事官员，按当前观感估算"
}

export function previewDecision(
  state: Readonly<GameState>,
  command: GameCommand
): DecisionPreview;
```

- **口径（玩家已知信息）**：基于 `state` 构造模拟副本 `simCopy`：
  - 若涉事官员存在有效 `intelByOfficialId[id]`（东厂查明），填入真实 `loyalty` / `integrity`；
  - 否则若存在 `impressionByOfficialId[id]`（皇帝观感），填入所见档位对应的**中值**（精度随皇帝智慧间接提升）；
  - 否则填入中性先验中值。
- **零副作用与独立种子**：`simCopy` 使用分叉的独立 `rngState`，执行 `command` 及必要的一步轻量推进，计算关键指标差值映射为定性箭头，**绝不修改原始 `state` 或主 RNG**。
- **可信度评级**：按涉事关键官员中被东厂查明的占比、观感新鲜度（`turnIndex - observedAtTurn`）与皇帝智慧等级综合映射为 `high | medium | low`。

### 3.4 带来源标记的修正值栈与 Top 3 因果复盘

为兑现年终《起居注》与驾崩/断代《本纪》的 **Top 3 关键历史抉择**，禁止直接原地覆盖派生值，所有政策、事件、灾情、设施与意图令牌产生的影响均通过 `Modifier` 写入，并关联 `DecisionRecord`：

1. 玩家做出关键决策时写入 `DecisionRecord`（记录 `id`、`turnIndex`、`kind`、`summary`、`affectedIds`、`causeDecisionIds`）。
2. 由此产生的数值改动以 `Modifier` 入栈，`sourceId` 指向该 `DecisionRecord.id`（瞬时消耗亦在决策记录中记入 `deltas` 与 `linkedCrisisIds`）。
3. 复盘评分器 `computeTopCausalDecisions(state, context)` 从当前危机 / 断代结局或年末最大波动指标出发，沿 `sourceId` 与 `causeDecisionIds` 反向回溯贡献权重，按影响幅度排序并去重输出 Top 3 因果链（如：`第 3 年正月强推加赋 → 河南粮价 ↑160% → 第 5 年河南民变`）。

---

## 四、核心数据模型（`GameState` TypeScript 骨架）

> 以下为 `P0` 起步的核心接口基线。关键硬约束已在注释中标出：**`Official` 严禁存在 `ambition`（野心）字段**；**`ProvinceState` 是一等单位**；**京官与督抚共用统一 `Official` 池**；**`schemaVersion` 为必填顶层字段**。

```ts
export type SocialClass = 'tenant' | 'landlord' | 'townsman' | 'worker' | 'capitalist';
export type CommodityId = 'grain' | 'military' | 'salt' | 'iron' | 'coal' | 'cloth' | 'silk';
export type FacilityId = 'irrigation' | 'yamen' | 'barracks' | 'workshop' | 'market' | 'arsenal';
export type MinistryId = 'personnel' | 'revenue' | 'rites' | 'war' | 'justice' | 'works' | 'censorate';
export type DifficultyId = 'mild' | 'standard' | 'hardcore';
export type IntentToken = 'appease' | 'pressure' | 'promise' | 'probe' | 'reason';
export type BudgetTier = 0 | 1 | 2 | 3 | 4;
export type BankruptcyPoisonId =
  | 'merchant_loan'
  | 'sell_offices'
  | 'extra_levy'
  | 'arrears_pay'
  | 'sell_palace_assets';
export type OfficialPunishmentSeverity =
  | 'demote'
  | 'dismiss'
  | 'exile'
  | 'confiscate'
  | 'execute'
  | 'purge_nine_clans';
export type BudgetLineKey =
  | 'militaryPay'
  | 'publicWorks'
  | 'reliefReserve'
  | 'secretPolice'
  | 'palaceUpkeep';

export interface GameState {
  schemaVersion: number;
  rngState: number;
  scenarioId: string;
  difficulty: DifficultyId;
  dynastyName: string;
  eraName: string;
  royalSurname: string;
  generation: number;

  calendar: {
    year: number;
    month: number; // 1..12
    xun: 1 | 2 | 3;
    turnIndex: number; // 从 0 递增
  };

  emperor: EmperorState;
  regency: RegencyState | null; // 新君 < 16 岁时激活
  successors: SuccessorSummary[]; // P1 极简皇嗣与皇兄弟占位，P2 扩展
  scenarioGoals: ScenarioGoalProgress[];

  imperialPower: {
    current: number;
    cap: number; // 由内阁拥戴度决定
    lastYield: number; // 由在朝官员阶层满意度决定
    wuweiScore: number; // 「垂拱之治」累积值（溢出转入，有为行动消耗）
  };

  treasury: number;
  strategicReserves: {
    grain: number; // 太仓战略粮储备
    military: number; // 武库军用物资储备
  };
  fiscal: FiscalState;
  market: CommodityMarket;

  provinces: Record<string, ProvinceState>;
  officials: Record<string, Official>; // 统一官员池（京官 + 督抚 + 储备库/致仕）
  cabinet: CabinetState;
  factions: Record<string, Faction>; // 显式古代朋党（浙党/江南清流/关陇勋贵/晋商系等）
  secretPolice: {
    level: number;
    activeTargetIds: string[]; // 正在监视的官员 ID
    pendingTrials: PendingTrial[]; // 私罚抄家封存银两 + 等待议罪
    rewardCooldownUntilTurn: Record<string, number>; // 私赏单人冷却截止旬
    recentConfiscationTurns: number[]; // 近 36 旬抄家记录（兔死狐悲递增）
  };

  /** 玩家已知信息层（禁止与真实隐藏字段混存） */
  knowledge: {
    intelByOfficialId: Record<string, IntelRecord>; // 东厂：始终 100% 准确
    impressionByOfficialId: Record<string, ImpressionRecord>; // 观感档：带误差且会过时
  };

  memorials: Memorial[];
  todos: TodoItem[]; // 9 旬御前待办队列
  agendaQueue: AgendaItem[];
  absentCourtStreak: number; // 仅「议题池非空却不开朝」时递增
  directorIdleXuns: number; // 事件导演节奏器静默旬计数

  modifiers: Modifier[]; // 带来源标记的修正值栈
  decisionLog: DecisionRecord[]; // 因果复盘与《起居注》原料
  policies: ActivePolicy[];
  crises: CrisisState[];
  unlockedReformIds: string[]; // 打破地主垄断等事件解锁改革
  chronicle: ChronicleEntry[];
  gameOver: GameOverState | null;
}

export interface EmperorState {
  name: string;
  ageYears: number;
  ageXunRemainder: number; // 0..35
  health: number;
  healthCap: number; // 随年龄段曲线带随机下降
  ap: number;
  apCap: number; // 8 / 4 / 1
  wisdom: number; // 决定观感档位数、误判率与可见维度
  martial: number;
}

export interface RegencyState {
  regentType: 'empress_dowager' | 'grand_minister';
  regentOfficialId: string | null;
  startedTurn: number;
  endAgeYears: number; // 默认 16
  powerTransferCrisisTriggered: boolean;
}

export interface ProvinceState {
  id: string;
  name: string;
  governorId: string | null; // null 且在途新官时为免职真空期
  governorVacuumUntilTurn: number | null; // > turnIndex 时暂停地方自建
  populationByClass: Record<SocialClass, number>;
  livingStandardByClass: Record<SocialClass, number>; // 由纯加减法 + 修正值栈得出
  morale: number; // 本省人口加权民心
  garrison: number; // 本省驻军军力（含督抚掌握兵力）
  localTreasury: number; // 地方存留财力
  remittanceRate: number; // 中央起运比例（可按省单独设定）
  taxExemptionUntilTurn: number | null; // 特旨蠲免灾省（只减不加）
  facilities: Record<FacilityId, { level: number; cap: number }>;
  priceShockMultiplier: Record<CommodityId, number>; // 逐旬回归 1.0
  neighborProvinceIds: string[]; // 民变传染拓扑
  rebellionLevel: number; // 0 为平稳
  governorDefianceProgress?: number; // 0..100 督抚抗旨/谋反进度
}

/**
 * 统一官员模型（京官、督抚、才人储备库、致仕共用）。
 * 硬约束：严禁添加 `ambition`（野心）字段；抗旨与谋反由低忠诚 + 兵权/财力推导。
 */
export interface Official {
  id: string;
  name: string;
  originProvinceId: string;
  ageYears: number;
  socialClass: SocialClass;
  status: 'active' | 'reserve' | 'awaiting_trial' | 'in_transit' | 'retired' | 'exiled' | 'dead';
  post:
    | { kind: 'ministry'; ministry: MinistryId; rank: 'minister' | 'vice_minister' }
    | { kind: 'governor'; provinceId: string }
    | { kind: 'none' };
  transit: { purpose: 'summon' | 'dispatch'; targetId: string; arriveTurn: number } | null;
  factionId: string | null; // 显式朋党（每人最多 1 个）
  tier: 'hot' | 'cold';
  publicStats: { admin: number; military: number; intrigue: number; prestige: number };
  hiddenStats: { loyalty: number; integrity: number }; // 严禁直接注入 Prompt
  traitTags: string[]; // 性格标签（供意图令牌结算与表演指令转写）
  /** 热层官员个人家产账本（冷层储备库置 null；阶段 1.2 启用，双端损耗按 75% 归入私产） */
  wealth: {
    realBalance: number;
    salary: number;
    stipend: number;
    upkeep: number;
    grayIncomeTotal: number;
  } | null;
}

export interface CabinetState {
  chiefGrandSecretaryId: string | null; // 首辅（效率 +20%，票拟权重 50%）
  grandSecretaryIds: string[]; // 其余 3 位大学士（各 +10%，合占 50%，每部最多 1 人）
  approval: number; // 内阁拥戴度（决定皇权点数上限）
  lastReshuffledYear: number;
  chiefTenureYears: number; // 现任首辅连任年数
  entrenchment: number; // 内部架空累积度（0..100，驱动危机链四，不以原始进度条暴露）
}

export interface FiscalState {
  taxRate: number; // 全国统一常规税率（年初定）
  fixedExpensesAnnual: { salaries: number; nobleStipends: number };
  budgetTiers: Record<BudgetLineKey, BudgetTier>; // 五项档位，内阁票拟 + 皇帝裁决
  projectedAnnualIncome: number; // 账面预计（不剧透清廉度；年度口径按免税剩余旬折算）
  projectedAnnualExpense: number; // 含固定开销 + 商帮年付本息 + 五档预算
  actualIncomeYtd: number; // 已扣征收端火耗损耗
  actualRoutineExpenseYtd: number; // 已含支出端虚报膨胀
  emergencyExpenseYtd: number; // 本年突发支出单列
  reliefReserveRemaining: number; // 赈灾预备金余量（年末回入国库）
  unexplainedShortfallLastYear: number; // 上年决算「不明亏空」
  pendingBankruptcyGap: number; // > 0 时强制进入平账五毒药门禁（支持新年大朝会期间优先平账）
  debtAnnualService: number; // 商帮举债年度本息
  debtYearsRemaining: number; // 商帮举债剩余年限
  palaceAssetsSoldThisYear: number; // 本年变卖内帑次数（上限 2）
  merchantLoansCount: number; // 累计商帮举债次数（>=2 解锁商籍科考）
}

export interface CommodityMarket {
  nationalPriceIndex: Record<CommodityId, number>; // 基准 1.0，硬限 0.25..1.75
  lastSupply: Record<CommodityId, number>;
  lastDemand: Record<CommodityId, number>;
}

export interface IntelRecord {
  officialId: string;
  updatedAtTurn: number;
  loyalty: number; // 100% 准确
  integrity: number; // 100% 准确
  wealthBalance: number | null;
  priceInflationRatio: number | null;
  secretFactionId: string | null;
  evidenceTags: string[];
}

export interface ImpressionRecord {
  officialId: string;
  observedAtTurn: number;
  wisdomTierAtObservation: 'low' | 'mid' | 'high'; // 3 档 / 5 档 / 7 档
  loyaltyBucket: number;
  loyaltyLabel: string;
  integrityBucket?: number; // 中 / 高智慧可见
  integrityLabel?: string;
  suspectedFactionId?: string | null; // 高智慧可见
}

export interface Memorial {
  id: string;
  templateId: string; // 封闭模板 ID
  category: 'info' | 'request';
  senderId: string;
  createdTurn: number;
  params: Record<string, string | number>;
  status: 'unread' | 'filed' | 'rejected' | 'approved' | 'expired';
  renderedText?: string; // AI 润色或模板兜底文案
}

export interface TodoItem {
  id: string;
  sourceMemorialId: string;
  requesterId: string;
  templateId: string;
  params: Record<string, string | number>;
  createdTurn: number;
  dueTurn: number; // createdTurn + 9
  completionPredicate: CompletionPredicate;
  status: 'active' | 'completed' | 'overdue' | 'cancelled';
}

export type CompletionPredicate =
  | { type: 'agenda_created'; templateId: string; targetId?: string }
  | { type: 'agenda_passed'; templateId: string; targetId?: string }
  | { type: 'official_removed'; officialId: string }
  | { type: 'tax_exemption_granted'; provinceId: string }
  | { type: 'reserve_dispatched'; resource: 'grain' | 'silver'; provinceId: string };

export interface AgendaItem {
  id: string;
  templateId: string;
  scope: 'routine' | 'major_state'; // 区分休朝 / 摄政期自决边界
  origin: 'memorial' | 'official' | 'faction' | 'crisis' | 'emperor' | 'trial_review';
  proposerId: string | null;
  params: Record<string, string | number>;
  cabinetDraft: { optionId: string; numericLevel: number; qualityTag: string };
  createdTurn: number;
}

export interface Modifier {
  id: string;
  target:
    | { kind: 'living_standard'; provinceId: string; socialClass: SocialClass }
    | { kind: 'province_morale'; provinceId: string }
    | { kind: 'commodity_shock'; provinceId: string; commodity: CommodityId }
    | { kind: 'fiscal_income' }
    | { kind: 'cabinet_approval' };
  delta: number;
  sourceType: 'tax' | 'price' | 'facility' | 'policy' | 'decision' | 'event' | 'intent' | 'wuwei';
  sourceId: string; // 指向 DecisionRecord.id 或设施/事件 ID
  label: string;
  createdTurn: number;
  expiresTurn: number | null;
}

export interface DecisionRecord {
  id: string;
  turnIndex: number;
  kind: string;
  summary: string;
  intentToken?: IntentToken;
  affectedIds: string[];
  causeDecisionIds: string[];
  impactScore: number; // 供 Top 3 因果复盘排序
}

export interface PurgeDecision {
  rootOfficialId: string;
  candidateIds: string[]; // 全部亲属与同党（含后宫妃嫔）
  exemptedIds: string[]; // 皇帝勾选豁免：不杀不贬只掉忠诚；未勾者一律处斩
}

export interface CrisisState {
  id: 'chain_famine_revolt' | 'chain_governor_rebellion' | 'chain_bankruptcy' | 'chain_cabinet_usurpation' | 'border_threat';
  stage: number; // 0 未激活，递增表示升级阶段
  targetId: string | null; // 相关省 ID 或总督 ID
  startedTurn: number | null;
  lastEscalatedTurn: number | null;
  triggerDecisionIds: string[];
}
```

*(其余辅助类型 `Faction`、`PendingTrial`、`ActivePolicy`、`ScenarioGoalProgress`、`ChronicleEntry`、`GameOverState`、`SuccessorSummary` 在 `packages/sim-core/src/state/` 中按同风格补全。)*

---

## 五、内容数据与封闭模板体系（`packages/content`）

1. **全数据化定义与 Zod 校验**：
   - 剧本、行省禀赋、官员原型、奏折模板、议题模板、方案 A 提案单、预算档位配置、危机链阶段定义均以 JSON/TS 数据导出，在构建与测试期通过 Zod 严格校验。
2. **`scope` 边界显式化**：
   - 每个议题模板强制声明 `scope: 'routine' | 'major_state'`，程序据此统一判定**休朝内阁代批**与**幼主摄政期**的可自决范围，不依赖临时特判。
3. **封闭完成谓词**：
   - 公事要求折生成 9 旬待办时，必须绑定结构化 `CompletionPredicate`（如 `agenda_created`、`tax_exemption_granted`），绝不让 AI 判断诉求是否达成。
4. **半文半白兜底模板渲染器**：
   - 每个模板内置 `fallbackTemplate` 槽位文案函数（按 `params` 与人物称谓拼装），确保 `P0` 以及 AI 不可用时依然具备可读的历史正剧文本体验。

---

## 六、AI 叙事层与防剧透工程护栏

### 6.1 Prompt 脱敏器（`sanitizeForPrompt`）

- 叙事层**严禁直接接收原始 `GameState` 或 `Official.hiddenStats` / `Official.wealth`**。
- 必须先经由 `sim-core` 提供的纯函数 `buildNarrativeContext(state, scene)` 构造只读脱敏对象：
  - **过滤不可登场人物**：剔除 `status` 为 `dead` / `exiled` / `retired` 的人物，防止台词引用已故或致仕大臣。
  - **隐藏数值 → 表演指令**：不向模型传递 `loyalty: 22`、`integrity: 18` 或真实家产数额，而是按规则转写为定性指令（如 `"你对皇帝暗怀不满，但表面言辞恭顺；若涉及本省兵权或查账，倾向于含糊推诿"`）。
  - **三层上下文结构**：底座铁律（文风 / 礼制 / 输出协议） + 宏观快照与压缩《起居注》（含近 3 旬事件） + 在场角色脱敏卡与玩家 `intentToken` + 自由附言。

### 6.2 意图令牌结算边界

- 召见、圣谕附言、朝会插话与朱批在 UI 层先选 `IntentToken`（`appease` / `pressure` / `promise` / `probe` / `reason`），再输入自由文本。
- 程序依据 `intentToken × traitTags × hiddenStats.loyalty` 执行有上限的数值结算（例如 `probe` 成功则刷新一条带智慧精度的 `ImpressionRecord`）；AI 仅拿到令牌与玩家文字来演出反应，**无权修改数值**。

### 6.3 输出容错、收敛与降级链

- **朝会群聊批输出**：单次请求生成 2～3 位大臣连贯交锋 JSON 数组，前端按打字节奏逐条弹出；每条议题设定最大交锋轮数上限（防 Token 失控）。
- **容错解析管线**：
  1. 去除模型包裹的 Markdown 代码围栏与多余前后缀，尝试修复常见截断 JSON；
  2. Zod Schema 校验结构与字段类型；
  3. 业务合法性校验（发言人 `officialId` 必须属于本场在场白名单）；
  4. 失败自动重试 **1 次**（附加简短纠错提示）；
  5. 仍失败、超时、断网或未填 Key → **无缝降级至本地兜底模板**，游戏绝不卡死。
- **双模型路由与成本透明**：快模型（密折润色、年度《起居注》摘要、传闻）与强模型（朝会群聊、召见、后宫、《本纪》）可独立配置；前端实时统计累计 Token 与预计单代消耗。

---

## 七、Node 后端服务与安全边界（`apps/server`）

### 7.1 账号与云存档同步

- **离线优先**：未登录游客可在纯浏览器本地（IndexedDB）完整游玩并导入 / 导出 JSON；登录后启用多槽位云存档同步。
- **主要接口**：
  - `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`（会话 Cookie `HttpOnly` + `Secure` + `SameSite=Lax`）。
  - `GET /api/saves`、`GET /api/saves/:slotId`、`PUT /api/saves/:slotId`、`DELETE /api/saves/:slotId`。
  - `POST /api/ai/chat`（支持 SSE 流式透传）。
- **乐观锁冲突处理**：每个存档槽位维护递增整数 `revision`。上传时携带 `expectedRevision`；若服务端已更新则返回 `409 Conflict`，前端弹窗由玩家选择「保留云端 / 覆盖为本地 / 另存新槽」，**绝不静默覆盖**。

### 7.2 AI 转发代理安全红线

1. **Key 零落盘 / 零日志**：
   - 玩家 API Key 仅存浏览器本地（`localStorage`，并提示共享设备风险），每次请求经 `X-LLM-API-Key` 请求头发送至 `/api/ai/chat`。
   - 后端仅在当次请求内存中组装转发请求头，请求结束即丢弃；**禁止写入数据库、磁盘缓存、错误上报或日志**。日志中间件（如 Pino redact）强制屏蔽 `authorization`、`x-llm-api-key`、`cookie` 等字段。
2. **SSRF 防护**：
   - 严格解析并校验用户传入的 `baseUrl`：仅允许 `http:` / `https:`（生产环境**强制 `https:`**），拒绝内嵌凭据、非预期路径注入。
   - 发起连接前执行 DNS 解析，拦截所有私有 / 回环 / 链路本地 / 云元数据地址段（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7` 等），并禁止自动跟随重定向至内网地址。
   - **本机模型直连例外**：当玩家填写 `localhost` / `127.0.0.1`（如 Ollama / KoboldCpp）时，前端**直接请求本机端点**，不经过公网 Node 代理。
3. **滥用与资源控制**：按账号 / IP 限流、限制单次请求体大小上限、设置上游超时，并绑定 `AbortController` 监听客户端断开立即中止上游请求。

---

## 八、存档版本控制与迁移（`schemaVersion`）

统一存档封包格式（同时用于 IndexedDB、云端同步与 JSON 导入 / 导出）：

```ts
export interface SaveEnvelope {
  schemaVersion: number;
  savedAt: string; // ISO-8601
  revision: number; // 乐观锁版本号
  meta: {
    slotId: string;
    dynastyName: string;
    eraName: string;
    emperorName: string;
    year: number;
    month: number;
    xun: 1 | 2 | 3;
    scenarioId: string;
  };
  state: GameState;
}
```

- **顺序迁移链**：当前 `CURRENT_SCHEMA_VERSION = 3`，`migrations: Record<number, (prev: unknown) => unknown>`（`v0 → v1 → v2 → v3`）。读档发现 `envelope.schemaVersion < CURRENT_SCHEMA_VERSION` 时，逐级执行纯函数迁移并最终用当前 Zod Schema 校验；遇到更高版本存档则拒载并提示升级前端，防止损坏数据。
  - `v0 → v1`：补齐 `wuweiScore`、`directorIdleXuns`、`regency`。
  - `v1 → v2`：补齐阶段 `1.1` 新增字段默认值（`cabinet.chiefTenureYears / entrenchment`、`fiscal.debtAnnualService / debtYearsRemaining / palaceAssetsSoldThisYear / merchantLoansCount`、`stats.activeGovernanceActionsThisYear / maxUsurpationStage / bankruptcyResolutionsTotal`）。
  - `v2 → v3`：补齐阶段 `1.2` 新增字段默认值（`factions`、`secretPolice.rewardCooldownUntilTurn / recentConfiscationTurns`、`stats.confiscationsTotal / governorRebellionsTotal` 及热层官员 `wealth` 初始账本）。
- 导出 JSON 前剥离一切账号令牌与 API Key（API Key 从不属于存档封包）。

---

## 九、无头数值试跑与测试策略

### 9.1 无头试跑脚本（`scripts/headless-sim.ts`）

直接 import `@emperor-sim/sim-core` 与 `@emperor-sim/content`，在 Node 下以多组固定随机种子（`1001 / 2002 / 3003`）运行 **8 套自动策略**（4 套基准 + 3 套**仅依赖玩家已知信息**的智能策略 + 1 套养猪抄家反例策略），覆盖「承平继位」1～20 个游戏年（36～720 旬），输出汇总表与深度诊断表（支持 CSV / JSON 导出）：

| 策略名 | 行为特征 | 预期观测点（阶段 1.2 基线） |
| :--- | :--- | :--- |
| `AlwaysAcceptCabinet` | 每次采纳票拟、不查案、不换相 | 约第 10 年被架空触发 `official_rebellion` |
| `HeavyTaxer` | 逐年上调常规税率且搁置赈灾 | 约第 3 年粮价飙升 → 民变爆发断代 |
| `WuWeiPassive` | 长期休朝、仅放任内阁代批 | 约第 6 年（快于橡皮图章）被架空断代 |
| `AggressiveReformer` | 强塞异阶层内阁、频繁强推与透支精力 | 皇权上限被压制，约第 13～17 年折寿绝嗣 |
| `PrudentEmperor` | 仅凭东厂情报/观感组阁、控预算安全垫、及时拆弹与体察 | 满 20 年，架空峰值 0，达成 3/3 阶段目标 |
| `CentralizerSpymaster` | 盯防督抚、适度上调起运比例、主动查贪 | 满 20 年，无破产且均廉高，高起运磨损督抚忠诚 |
| `OpportunistTaxSqueezer` | 高压加赋并用救灾与五毒药硬扛 | 大量触发平账毒药，吏治崩溃与高粮价反噬 |
| `TyrantConfiscator` | 高频厂卫私抄榨银（养猪抄家流） | 触发递增「兔死狐悲」，约第 13 年督抚低忠抗旨引发 `official_rebellion` 断代 |

### 9.2 Vitest 必备不变量测试

1. **确定性重放**：相同初始种子 + 相同 `GameCommand[]` 序列，两次运行的最终 `GameState` 深度相等。
2. **预示零副作用**：调用 `previewDecision(state, cmd)` 前后，`state`（含 `rngState`）深拷贝完全不变。
3. **数值健康不变量**：任意策略跑完 20 年，人口、银两、价格指数、民心、健康度无 `NaN` / `Infinity` / 负人口，全国基准价始终在 `[0.25, 1.75]`。
4. **预算硬约束**：新年预算阶段若账面预计常规支出 `>` 账面预计常规收入，指令必须被拒绝。
5. **防剧透红线**：针对任意未查明官员，序列化 `buildNarrativeContext(state, scene)` 后断言绝不包含 `hiddenStats` 键名、精确忠诚/清廉数字或 `wealth.realBalance`。
6. **对象结构红线**：`Official` 运行时对象与 Zod Schema 严禁出现 `ambition` 字段。
7. **存档迁移往返**：`save -> serialize -> parse -> migrate -> load` 后与原状态一致，且不含任何凭据字段。
