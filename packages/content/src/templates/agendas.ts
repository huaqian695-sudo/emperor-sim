import { AgendaTemplateSchema, type AgendaTemplate } from '../schemas.js';

const RAW_AGENDA_TEMPLATES: AgendaTemplate[] = [
  {
    id: 'provincial_waterworks_subsidy',
    title: '各省水利补贴案',
    scope: 'routine',
    defaultMinistry: 'works',
    description: '户部与工部议定是否自国库拨银协助地方兴修农田水利，提振粮食产出与佃农生计。',
    baseIpCostOnVeto: 14,
    baseIpCostOnModify: 7,
    options: [
      { optionId: 'grant_small', label: '酌拨 25 万两', numericLevel: 1 },
      { optionId: 'grant_mid', label: '拨银 40 万两', numericLevel: 2 },
      { optionId: 'grant_large', label: '特拨 60 万两', numericLevel: 3 },
    ],
  },
  {
    id: 'merchants_salt_quota',
    title: '盐商引额调剂案',
    scope: 'routine',
    defaultMinistry: 'revenue',
    description: '户部议定盐引放宽与商税折中方案，牵动大商/资本家与国库收入平衡。',
    baseIpCostOnVeto: 15,
    baseIpCostOnModify: 8,
    options: [
      { optionId: 'tighten', label: '收紧盐引保官税', numericLevel: 1 },
      { optionId: 'balance', label: '照旧平准', numericLevel: 2 },
      { optionId: 'loosen', label: '放宽盐引活商市', numericLevel: 3 },
    ],
  },
  {
    id: 'granary_inspection',
    title: '常平仓核查案',
    scope: 'routine',
    defaultMinistry: 'revenue',
    description: '清查太仓及州县常平仓实存谷米，平抑粮价波动并防虚报。',
    baseIpCostOnVeto: 12,
    baseIpCostOnModify: 6,
    options: [
      { optionId: 'routine', label: '例行抽查', numericLevel: 1 },
      { optionId: 'strict', label: '从严盘点补仓', numericLevel: 2 },
    ],
  },
  {
    id: 'local_yamen_rectification',
    title: '州县吏治与军需核议',
    scope: 'routine',
    defaultMinistry: 'personnel',
    description: '考评地方衙门与边镇军需报销，酌情增减协饷。',
    baseIpCostOnVeto: 14,
    baseIpCostOnModify: 7,
    options: [
      { optionId: 'maintain', label: '照例维持', numericLevel: 1 },
      { optionId: 'reinforce', label: '增拨 30 万两', numericLevel: 2 },
    ],
  },
  {
    id: 'official_commendation',
    title: '京官考课叙功案',
    scope: 'routine',
    defaultMinistry: 'personnel',
    description: '褒奖勤廉劳绩之臣，或暂缓叙功以待后效。',
    baseIpCostOnVeto: 12,
    baseIpCostOnModify: 6,
    options: [
      { optionId: 'praise', label: '嘉奖赐银', numericLevel: 1 },
      { optionId: 'defer', label: '留待年终考课', numericLevel: 2 },
    ],
  },
  {
    id: 'cabinet_fiscal_review',
    title: '年中收支检点案',
    scope: 'routine',
    defaultMinistry: 'revenue',
    description: '内阁就本年已支费用与火耗情形略陈管见，涉及日常裁节。',
    baseIpCostOnVeto: 15,
    baseIpCostOnModify: 8,
    options: [
      { optionId: 'keep', label: '仍按年初预算行', numericLevel: 1 },
      { optionId: 'trim', label: '稍节浮费', numericLevel: 2 },
    ],
  },
  {
    id: 'emergency_disaster_relief',
    title: '急赈灾省钱粮案',
    scope: 'major_state',
    defaultMinistry: 'revenue',
    description: '先动赈灾预备金及太仓粮米急赈灾民；不足部分由国库直拨，受支出端清廉系数影响。',
    baseIpCostOnVeto: 22,
    baseIpCostOnModify: 10,
    options: [
      { optionId: 'relief_small', label: '轻赈（25 万两 + 20 粮）', numericLevel: 1 },
      { optionId: 'relief_std', label: '中赈（45 万两 + 35 粮）', numericLevel: 2 },
      { optionId: 'relief_heavy', label: '重赈（75 万两 + 55 粮）', numericLevel: 3 },
    ],
  },
  {
    id: 'provincial_tax_exemption',
    title: '特旨蠲免灾省赋税案',
    scope: 'major_state',
    defaultMinistry: 'revenue',
    description: '暂免受灾省份半年正赋（18 旬），立减底层负担并显著安抚地方民心。',
    baseIpCostOnVeto: 24,
    baseIpCostOnModify: 12,
    options: [
      { optionId: 'half', label: '免税 9 旬', numericLevel: 1 },
      { optionId: 'full', label: '免税 18 旬', numericLevel: 2 },
    ],
  },
  {
    id: 'rebellion_suppression',
    title: '发兵平叛议案',
    scope: 'major_state',
    defaultMinistry: 'war',
    description: '调拨军饷与武库军备进剿啸聚流民，成效取决于驻军兵力与兵部清廉实发比例。',
    baseIpCostOnVeto: 24,
    baseIpCostOnModify: 11,
    options: [
      { optionId: 'local_patrol', label: '省兵清剿', numericLevel: 1 },
      { optionId: 'imperial_army', label: '大军进剿（65 万两 + 28 军备）', numericLevel: 2 },
    ],
  },
  {
    id: 'rebellion_appeasement',
    title: '招安流民议案',
    scope: 'major_state',
    defaultMinistry: 'justice',
    description: '以银粮安抚流民、编户复耕，可迅速缓和民变但耗损国库与部分士绅威严。',
    baseIpCostOnVeto: 20,
    baseIpCostOnModify: 9,
    options: [
      { optionId: 'standard_appease', label: '招安复业（50 万两）', numericLevel: 1 },
      { optionId: 'generous_appease', label: '厚抚授田（80 万两）', numericLevel: 2 },
    ],
  },
  {
    id: 'rectify_corruption_audit',
    title: '清查不廉官吏案',
    scope: 'major_state',
    defaultMinistry: 'censorate',
    description: '责成刑部与都察院严核涉事衙门账目，震慑贪腐并提升朝堂清廉水平。',
    baseIpCostOnVeto: 28,
    baseIpCostOnModify: 14,
    options: [
      { optionId: 'warn', label: '申饬警示', numericLevel: 1 },
      { optionId: 'audit', label: '严查惩处', numericLevel: 2 },
    ],
  },
  {
    id: 'dismiss_senior_official',
    title: '罢黜大臣议案',
    scope: 'major_state',
    defaultMinistry: 'personnel',
    description: '罢免在朝或地方重臣，以储备库人员暂补其缺（影响同阶层及朝臣忠诚）。',
    baseIpCostOnVeto: 26,
    baseIpCostOnModify: 12,
    options: [
      { optionId: 'demote', label: '降职留用', numericLevel: 1 },
      { optionId: 'dismiss', label: '罢官致仕', numericLevel: 2 },
    ],
  },
  {
    id: 'review_secret_police_trial',
    title: '议厂卫办案正当案',
    scope: 'major_state',
    defaultMinistry: 'justice',
    description: '复核厂卫绕过朝会私抄封存银两之正当性；判正当则抄银入库返点，判不正当则退银复职。',
    baseIpCostOnVeto: 34,
    baseIpCostOnModify: 34,
    options: [
      { optionId: 'invalid', label: '判办案不正当·退银复职', numericLevel: 1 },
      { optionId: 'valid', label: '判办案正当·银归国库返点', numericLevel: 2 },
    ],
  },
  {
    id: 'suppress_governor_rebellion',
    title: '平定藩镇督抚抗旨案',
    scope: 'major_state',
    defaultMinistry: 'war',
    description: '就截税抗旨乃至传檄清君侧之督抚议定招抚或发兵征讨。',
    baseIpCostOnVeto: 24,
    baseIpCostOnModify: 12,
    options: [
      { optionId: 'negotiate', label: '遣使招抚削权（50万）', numericLevel: 1 },
      { optionId: 'expedition', label: '发兵征讨叛镇（85万+35军备）', numericLevel: 2 },
    ],
  },
];

export const AGENDA_TEMPLATES: Record<string, AgendaTemplate> = Object.fromEntries(
  RAW_AGENDA_TEMPLATES.map((tpl) => {
    const validated = AgendaTemplateSchema.parse(tpl);
    return [validated.id, validated];
  })
);
