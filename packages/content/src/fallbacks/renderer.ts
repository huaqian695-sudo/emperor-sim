import {
  CLASS_LABELS,
  FACILITY_LABELS,
  INTENT_TOKEN_LABELS,
  MINISTRY_LABELS,
} from '../constants.js';

export interface RenderMemorialInput {
  templateId: string;
  senderName: string;
  senderTitle: string;
  params: Record<string, string | number>;
}

export function renderMemorialFallback(input: RenderMemorialInput): string {
  const { templateId, senderName, senderTitle, params } = input;
  const prov = String(params.provinceName ?? '地方');
  const facKey = String(params.facility ?? 'irrigation') as keyof typeof FACILITY_LABELS;
  const facLabel = FACILITY_LABELS[facKey] ?? String(params.facility ?? '设施');

  switch (templateId) {
    case 'provincial_routine_build':
      return `${senderTitle}${senderName}谨奏：窃${prov}近岁地方存留尚足，臣已督属兴修${facLabel}，现进至第 ${params.newLevel ?? 1} 级。凡此皆仰赖圣德，用以安境保民，谨具折以闻。`;
    case 'censor_grain_warning':
      return `${senderTitle}${senderName}泣血直陈：近日${prov}米珠薪桂，粮价飙升至基准 ${params.grainPct ?? 140}%。小民糊口艰难，市井怨声载道，伏乞陛下早图赈济，免致流亡之祸。`;
    case 'censor_corruption_hint':
      return `${senderTitle}${senderName}风闻纠弹：窃闻近年收支账目颇有虚浮，${params.targetName ?? '户工各署'}经手火耗与采买报价似有不实。臣不敢隐匿，请陛下密饬厂卫或御史核查。`;
    case 'dongchang_report':
      return `东厂密呈：遵旨暗查${params.targetName ?? '涉事大臣'}已得实据，其忠诚约 ${params.loyalty ?? '—'}、清廉约 ${params.integrity ?? '—'}，谨密呈御览，切勿轻泄。`;
    case 'drought_report':
      return `${senderTitle}${senderName}急奏：${prov}今旬突遭${params.disasterType ?? '大旱'}，田禾焦枯，粮价骤涨。臣已严加抚慰，然地方存粮有限，伏望朝廷早作筹谋。`;
    case 'rebellion_alert':
      return `${senderTitle}${senderName}六百里急递：${prov}饥民聚集啸聚，民变声势已达 ${params.rebellionLevel ?? 30} 级！若不及时赈抚或弹压，恐蔓延邻省，恳请圣裁！`;
    case 'official_retirement_request':
      return `${senderTitle}${senderName}伏乞骸骨：臣年已 ${params.age ?? 65} 岁，精力渐衰，恐误朝政。伏乞陛下恩准致仕归里，臣生当衔环，死当结草。`;
    case 'dynasty_birth_news':
      return `司礼监报喜：恭贺陛下，宫中平安诞育皇嗣，天家血脉绵延，满朝文武皆呼万岁！`;
    case 'request_waterworks_grant':
      return `${senderTitle}${senderName}谨奏：${prov}水旱频仍，现有${facLabel}力有未逮。恳请陛下准交朝会，酌拨官银修浚，以固国本。`;
    case 'request_tax_exemption':
      return `${senderTitle}${senderName}叩首请命：${prov}连遭灾歉，百姓困苦已极，今民心降至 ${params.morale ?? 35}。恳请特旨蠲免本省正赋，以苏民困。`;
    case 'request_relief_grain':
      return `${senderTitle}${senderName}急请：${prov}粮荒逼近，饿殍渐现。乞陛下准开太仓发粟并拨赈银，救百万生灵于水火！`;
    case 'impeach_corrupt_official':
      return `${senderTitle}${senderName}参奏：臣风闻${params.targetName ?? '某员'}操守不谨、虚耗国帑，请陛下交廷议清查惩处，以儆效尤！`;
    case 'request_garrison_funding':
      return `${senderTitle}${senderName}谨请：${prov}防务日重，营伍修缮亟需协饷，恳请朝议增拨银两以壮军威。`;
    case 'censor_usurpation_warning':
      return `${senderTitle}${senderName}密奏：近年${params.chiefName ?? '首辅'}久任中枢、票拟渐专，朝中言官已颇有忌惮。伏乞陛下亲理庶政、派厂卫察访，免致大权旁落！`;
    case 'usurpation_escalation':
      return `${senderTitle}${senderName}冒险急呈：${params.chiefName ?? '权臣'}羽翼已成，政出私门，弹章多被留中，言官渐渐噤声！再不整肃清廉或撤换首辅，恐成架空之势！`;
    case 'usurpation_critical':
      return `${senderTitle}${senderName}泣血秘报：${params.chiefName ?? '权臣'}结党逼宫，内外勾连，御案屡遭封杀，政令几不出紫禁城！恳请陛下立刻借东厂实据拿下权臣，挽救社稷！`;
    case 'bankruptcy_emergency_report':
      return `户部急报：国库现银已然告罄，尚有亏空 ${params.gap ?? 0} 万两待平！伏乞陛下立决应急之策（举商债、开捐纳、加三饷、欠俸饷或卖内帑），以防朝廷瘫痪。`;
    case 'censor_incognito_remonstrance':
      return `${senderTitle}${senderName}泣谏：陛下乃万乘之尊，微服私行市井实非社稷长策！万一宵小窥伺，天下震动。伏乞陛下慎保玉体，今后体察民隐宜遣言官厂卫分赴采风。`;
    case 'governor_expansion_warning':
      return `密报：${prov}督抚${params.governorName ?? '主官'}近来心生怨望且手握重兵/厚财（驻军 ${params.garrison ?? 0} 千），恐生尾大不掉之患，请陛下及早防备！`;
    case 'governor_defiance_excuse':
      return `${senderTitle}${senderName}托病推辞：“微臣近染沉疴，兼${prov}防务吃紧，实难奉召赴京，乞陛下宽假时日。”（抗旨不来，局势愈急！）`;
    case 'governor_rebellion_alert':
      return `六百里加急：${prov}督抚${params.governorName ?? '叛臣'}截留起运、传檄“清君侧”！请陛下速决招抚或发兵征讨，迟则兵临京师！`;
    default:
      return `${senderTitle}${senderName}谨具奏章，陈说${prov}近况，伏乞圣览。`;
  }
}

export interface RenderDebateSpeaker {
  officialId: string;
  name: string;
  ministry?: keyof typeof MINISTRY_LABELS;
  socialClass: keyof typeof CLASS_LABELS;
  traitTags: string[];
  admin: number;
  loyalty: number;
  isChief?: boolean;
}

export function renderDebateLineFallback(
  speaker: RenderDebateSpeaker,
  agendaTitle: string,
  stance: 'support' | 'oppose' | 'neutral'
): string {
  const title = speaker.isChief
    ? '首辅'
    : speaker.ministry
      ? MINISTRY_LABELS[speaker.ministry]
      : '大臣';
  const cls = CLASS_LABELS[speaker.socialClass];

  if (stance === 'support') {
    if (speaker.traitTags.includes('清廉') || speaker.traitTags.includes('体恤')) {
      return `${speaker.name}出班拱手：“陛下，${agendaTitle}实系生民根本，臣以为正当早决施行，万不可迁延！”`;
    }
    if (speaker.socialClass === 'capitalist') {
      return `${speaker.name}奏曰：“此案若成，于市井商货流转颇有利便，国库亦得周转，臣附议${title}之见。”`;
    }
    return `${speaker.name}谨对：“就目前国势而论，${agendaTitle}利大于弊，臣以为可按票拟妥慎推行。”`;
  }

  if (stance === 'oppose') {
    if (speaker.socialClass === 'landlord') {
      return `${speaker.name}皱眉进言：“陛下明鉴，国朝体统与地方${cls}生计不可轻动；此案耗费颇巨，臣窃以为宜再斟酌。”`;
    }
    return `${speaker.name}直言：“陛下，此举恐增国库重负，或伤朝臣向心力，臣恳请暂缓议决。”`;
  }

  return `${speaker.name}沉吟奏曰：“${agendaTitle}利害相参，臣等不敢妄断，唯凭陛下圣心独裁。”`;
}

export function renderAudienceReplyFallback(params: {
  officialName: string;
  intentToken: keyof typeof INTENT_TOKEN_LABELS;
  traitTags: string[];
  loyaltyDelta: number;
  probeSuccess?: boolean;
  messageText?: string;
}): string {
  const intent = INTENT_TOKEN_LABELS[params.intentToken];
  const noteHint = params.messageText?.trim()
    ? `听罢圣谕「${params.messageText.trim().slice(0, 36)}」，`
    : '';
  const reaction =
    params.loyaltyDelta >= 2
      ? '神色大为动容，深深一揖：“臣蒙陛下如此体察，定当竭忠尽节！”'
      : params.loyaltyDelta <= -2
        ? '面色微变，伏地低声道：“臣惶恐，自当反省过失。”'
        : '神情持重，恭顺回道：“微臣谨遵圣意，唯尽分内之责。”';

  const probeHint =
    params.intentToken === 'probe'
      ? params.probeSuccess
        ? '（观感已然更新，似窥得其几分真实心意。）'
        : '（此人言辞滴水不漏，此次试探未见端倪。）'
      : '';

  return `【${intent}】${noteHint}${params.officialName}${reaction}${probeHint}`;
}

export function renderYearSummaryFallback(params: {
  year: number;
  eraName: string;
  netBalance: number;
  unexplainedShortfall: number;
  nationalMorale: number;
  grainPricePct: number;
  cabinetApproval: number;
}): string {
  const fiscalWord =
    params.netBalance >= 0
      ? `实盈 ${params.netBalance.toFixed(0)} 万两`
      : `实亏 ${Math.abs(params.netBalance).toFixed(0)} 万两`;
  const leakWord =
    params.unexplainedShortfall > 15
      ? `，然账实不明亏空达 ${params.unexplainedShortfall.toFixed(0)} 万两，朝野渐生疑议`
      : '';
  const grainWord =
    params.grainPricePct >= 130
      ? `米价偏高（${params.grainPricePct.toFixed(0)}%）`
      : `粮价平稳（${params.grainPricePct.toFixed(0)}%）`;
  return `${params.eraName}${params.year}年终纪：国库${fiscalWord}${leakWord}；天下民心 ${params.nationalMorale.toFixed(1)}，${grainWord}，内阁拥戴度 ${params.cabinetApproval.toFixed(0)}。`;
}
