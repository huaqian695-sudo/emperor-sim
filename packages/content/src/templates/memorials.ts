import { MemorialTemplateSchema, type MemorialTemplate } from '../schemas.js';

const RAW_MEMORIAL_TEMPLATES: MemorialTemplate[] = [
  {
    id: 'provincial_routine_build',
    category: 'info',
    title: '地方兴修设施呈报',
    urgent: false,
  },
  {
    id: 'censor_grain_warning',
    category: 'info',
    title: '言官奏陈米珠薪桂',
    urgent: true,
  },
  {
    id: 'censor_corruption_hint',
    category: 'info',
    title: '都察院风闻纠弹折',
    urgent: false,
  },
  {
    id: 'dongchang_report',
    category: 'info',
    title: '东厂秘递暗查密报',
    urgent: false,
  },
  {
    id: 'drought_report',
    category: 'info',
    title: '急报旱涝灾情折',
    urgent: true,
  },
  {
    id: 'rebellion_alert',
    category: 'info',
    title: '流民啸聚急递塘报',
    urgent: true,
  },
  {
    id: 'official_retirement_request',
    category: 'info',
    title: '老臣乞骸骨请辞折',
    urgent: false,
  },
  {
    id: 'dynasty_birth_news',
    category: 'info',
    title: '宫中报喜诞育皇嗣',
    urgent: false,
  },
  {
    id: 'request_waterworks_grant',
    category: 'request',
    title: '请拨款修浚水利折',
    urgent: false,
    linkedAgendaTemplateId: 'provincial_waterworks_subsidy',
    predicateType: 'agenda_created',
  },
  {
    id: 'request_tax_exemption',
    category: 'request',
    title: '请特旨蠲免灾省折',
    urgent: true,
    linkedAgendaTemplateId: 'provincial_tax_exemption',
    predicateType: 'tax_exemption_granted',
  },
  {
    id: 'request_relief_grain',
    category: 'request',
    title: '请开太仓发粟赈灾折',
    urgent: true,
    linkedAgendaTemplateId: 'emergency_disaster_relief',
    predicateType: 'reserve_dispatched',
  },
  {
    id: 'impeach_corrupt_official',
    category: 'request',
    title: '弹劾不廉官吏折',
    urgent: false,
    linkedAgendaTemplateId: 'rectify_corruption_audit',
    predicateType: 'official_removed',
  },
  {
    id: 'request_garrison_funding',
    category: 'request',
    title: '请增拨边镇军饷折',
    urgent: false,
    linkedAgendaTemplateId: 'local_yamen_rectification',
    predicateType: 'agenda_passed',
  },
  {
    id: 'censor_usurpation_warning',
    category: 'info',
    title: '言官密奏阁臣专擅',
    urgent: true,
  },
  {
    id: 'usurpation_escalation',
    category: 'info',
    title: '政权旁落言官噤声急警',
    urgent: true,
  },
  {
    id: 'usurpation_critical',
    category: 'info',
    title: '权臣结党逼宫危警',
    urgent: true,
  },
  {
    id: 'bankruptcy_emergency_report',
    category: 'info',
    title: '户部急报国库告罄',
    urgent: true,
  },
  {
    id: 'censor_incognito_remonstrance',
    category: 'info',
    title: '言官谏阻微服出宫折',
    urgent: false,
  },
  {
    id: 'governor_expansion_warning',
    category: 'info',
    title: '密报督抚拥兵异动折',
    urgent: true,
  },
  {
    id: 'governor_defiance_excuse',
    category: 'info',
    title: '督抚托病抗旨推辞折',
    urgent: true,
  },
  {
    id: 'governor_rebellion_alert',
    category: 'info',
    title: '藩镇传檄清君侧急报',
    urgent: true,
  },
];

export const MEMORIAL_TEMPLATES: Record<string, MemorialTemplate> = Object.fromEntries(
  RAW_MEMORIAL_TEMPLATES.map((tpl) => {
    const validated = MemorialTemplateSchema.parse(tpl);
    return [validated.id, validated];
  })
);
