import { ProposalTemplateSchema, type ProposalTemplate } from '../schemas.js';

const RAW_PROPOSAL_TEMPLATES: ProposalTemplate[] = [
  {
    id: 'propose_tax_exemption',
    title: '特旨蠲免某省正赋',
    description: '年中特例：只减不加，蠲免灾省正赋以稳民心、抑粮价怨潮。',
    scope: 'major_state',
    requiresTarget: 'province',
    baseOppositionIp: 18,
    minLevel: 9,
    maxLevel: 24,
    defaultLevel: 18,
  },
  {
    id: 'propose_disaster_relief',
    title: '紧急开仓拨银赈灾',
    description: '自赈灾预备金与太仓调拨粮银直抵受灾省份（不足走国库）。',
    scope: 'major_state',
    requiresTarget: 'province',
    baseOppositionIp: 12,
    minLevel: 1,
    maxLevel: 3,
    defaultLevel: 2,
  },
  {
    id: 'propose_suppress_rebellion',
    title: '调兵进剿流民民变',
    description: '发国库军费与武库军备进剿起事之省。',
    scope: 'major_state',
    requiresTarget: 'province',
    baseOppositionIp: 16,
    minLevel: 1,
    maxLevel: 2,
    defaultLevel: 2,
  },
  {
    id: 'propose_appease_rebels',
    title: '宣诏招安复耕',
    description: '拨银安抚起事流民，降低民变热度并恢复部分民心。',
    scope: 'major_state',
    requiresTarget: 'province',
    baseOppositionIp: 20,
    minLevel: 1,
    maxLevel: 2,
    defaultLevel: 1,
  },
  {
    id: 'propose_adjust_remittance',
    title: '特旨增减某省起运分成',
    description: '调整该省上解中央比例（不改变百姓总税负，但牵动督抚忠诚）。',
    scope: 'major_state',
    requiresTarget: 'province',
    baseOppositionIp: 22,
    minLevel: 40,
    maxLevel: 85,
    defaultLevel: 65,
  },
  {
    id: 'propose_anti_corruption_drive',
    title: '整肃收支清廉大查',
    description: '责成都察院与刑部清查火耗虚报，显著提升整体清廉但招致既得利益抵制。',
    scope: 'major_state',
    requiresTarget: 'none',
    baseOppositionIp: 28,
    minLevel: 1,
    maxLevel: 2,
    defaultLevel: 1,
  },
  {
    id: 'propose_reward_official',
    title: '朝廷赏赐大臣',
    description: '赏银 15 万两予目标官员，提升其忠诚与朝堂向心力。',
    scope: 'routine',
    requiresTarget: 'official',
    baseOppositionIp: 8,
    minLevel: 1,
    maxLevel: 2,
    defaultLevel: 1,
  },
  {
    id: 'propose_dismiss_official',
    title: '罢黜目标官员',
    description: '解除目标官员职务并以才人储备库补缺（牵动本阶层忠诚）。',
    scope: 'major_state',
    requiresTarget: 'official',
    baseOppositionIp: 26,
    minLevel: 1,
    maxLevel: 1,
    defaultLevel: 1,
  },
];

export const PROPOSAL_TEMPLATES: Record<string, ProposalTemplate> = Object.fromEntries(
  RAW_PROPOSAL_TEMPLATES.map((tpl) => {
    const validated = ProposalTemplateSchema.parse(tpl);
    return [validated.id, validated];
  })
);
