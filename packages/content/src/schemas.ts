import { z } from 'zod';

export const SocialClassSchema = z.enum([
  'tenant',
  'landlord',
  'townsman',
  'worker',
  'capitalist',
]);

export const CommodityIdSchema = z.enum([
  'grain',
  'military',
  'salt',
  'iron',
  'coal',
  'cloth',
  'silk',
]);

export const FacilityIdSchema = z.enum([
  'irrigation',
  'yamen',
  'barracks',
  'workshop',
  'market',
  'arsenal',
]);

export const MinistryIdSchema = z.enum([
  'personnel',
  'revenue',
  'rites',
  'war',
  'justice',
  'works',
  'censorate',
]);

export const OfficialPostSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ministry'),
    ministry: MinistryIdSchema,
    rank: z.enum(['minister', 'vice_minister']),
  }),
  z.object({
    kind: z.literal('governor'),
    provinceId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('none'),
  }),
]);

/**
 * 官员种子 Schema：使用 .strict() 并在 refine 中严禁 ambition 字段
 */
export const OfficialSeedSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    originProvinceId: z.string().min(1),
    ageYears: z.number().int().min(18).max(90),
    socialClass: SocialClassSchema,
    status: z.enum(['active', 'reserve']),
    post: OfficialPostSchema,
    factionId: z.string().nullable(),
    tier: z.enum(['hot', 'cold']),
    publicStats: z.object({
      admin: z.number().min(0).max(100),
      military: z.number().min(0).max(100),
      intrigue: z.number().min(0).max(100),
      prestige: z.number().min(0).max(100),
    }),
    hiddenStats: z.object({
      loyalty: z.number().min(0).max(100),
      integrity: z.number().min(0).max(100),
    }),
    traitTags: z.array(z.string()),
  })
  .strict()
  .refine((obj) => !('ambition' in obj), {
    message: 'Official MUST NOT contain an ambition field',
  });

export type OfficialSeed = z.infer<typeof OfficialSeedSchema>;

export const ProvinceSeedSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    travelXuns: z.number().int().min(1).max(4),
    populationByClass: z.object({
      tenant: z.number().nonnegative(),
      landlord: z.number().nonnegative(),
      townsman: z.number().nonnegative(),
      worker: z.number().nonnegative(),
      capitalist: z.number().nonnegative(),
    }),
    garrison: z.number().nonnegative(),
    localTreasury: z.number().nonnegative(),
    remittanceRate: z.number().min(0.35).max(0.85),
    facilities: z.object({
      irrigation: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
      yamen: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
      barracks: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
      workshop: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
      market: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
      arsenal: z.object({ level: z.number().int().min(0), cap: z.number().int().min(1) }),
    }),
    endowments: z.object({
      grain: z.number().positive(),
      military: z.number().positive(),
      salt: z.number().positive(),
      iron: z.number().positive(),
      coal: z.number().positive(),
      cloth: z.number().positive(),
      silk: z.number().positive(),
    }),
    droughtRisk: z.number().min(0).max(1),
    neighborProvinceIds: z.array(z.string()),
  })
  .strict();

export type ProvinceSeed = z.infer<typeof ProvinceSeedSchema>;

export const ScenarioGoalSeedSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
});

export const FactionSeedSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  leaderId: z.string().nullable(),
  memberIds: z.array(z.string()),
});
export type FactionSeed = z.infer<typeof FactionSeedSchema>;

export const ScenarioDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  difficulty: z.enum(['mild', 'standard', 'hardcore']),
  description: z.string().min(1),
  defaultDynastyName: z.string().min(1),
  defaultEraName: z.string().min(1),
  defaultRoyalSurname: z.string().min(1),
  defaultEmperorName: z.string().min(1),
  emperorStartAge: z.number().int().min(10).max(70),
  emperorStartWisdom: z.number().min(0).max(100),
  emperorStartMartial: z.number().min(0).max(100),
  openingTreasury: z.number().nonnegative(),
  openingDeficit: z.number().nonnegative(),
  openingUnexplainedShortfall: z.number().nonnegative(),
  openingGrainReserve: z.number().nonnegative(),
  openingMilitaryReserve: z.number().nonnegative(),
  initialCabinet: z.object({
    chiefId: z.string().min(1),
    secretaryIds: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  }),
  factions: z.array(FactionSeedSchema).optional(),
  provinces: z.array(ProvinceSeedSchema).min(1),
  officials: z.array(OfficialSeedSchema).min(14),
  successors: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      relation: z.enum(['heir_legitimate', 'son', 'brother']),
      ageYears: z.number().int().min(0).max(70),
      wisdom: z.number().min(0).max(100),
      martial: z.number().min(0).max(100),
    })
  ),
  goals: z.array(ScenarioGoalSeedSchema).min(1),
});

export type ScenarioDefinition = z.infer<typeof ScenarioDefinitionSchema>;

export const MemorialTemplateSchema = z.object({
  id: z.string().min(1),
  category: z.enum(['info', 'request']),
  title: z.string().min(1),
  urgent: z.boolean(),
  linkedAgendaTemplateId: z.string().optional(),
  predicateType: z
    .enum([
      'agenda_created',
      'agenda_passed',
      'official_removed',
      'tax_exemption_granted',
      'reserve_dispatched',
    ])
    .optional(),
});

export type MemorialTemplate = z.infer<typeof MemorialTemplateSchema>;

export const AgendaTemplateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  scope: z.enum(['routine', 'major_state']),
  defaultMinistry: MinistryIdSchema,
  description: z.string().min(1),
  baseIpCostOnVeto: z.number().min(0),
  baseIpCostOnModify: z.number().min(0),
  options: z.array(
    z.object({
      optionId: z.string().min(1),
      label: z.string().min(1),
      numericLevel: z.number(),
    })
  ),
});

export type AgendaTemplate = z.infer<typeof AgendaTemplateSchema>;

export const ProposalTemplateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  scope: z.enum(['routine', 'major_state']),
  requiresTarget: z.enum(['province', 'official', 'none']),
  baseOppositionIp: z.number().min(0),
  minLevel: z.number(),
  maxLevel: z.number(),
  defaultLevel: z.number(),
});

export type ProposalTemplate = z.infer<typeof ProposalTemplateSchema>;

export const InspectionEventCategorySchema = z.enum(['reward', 'penalty', 'mixed', 'unlock']);
export type InspectionEventCategory = z.infer<typeof InspectionEventCategorySchema>;

export const InspectionTalentSpecSchema = z.object({
  name: z.string().min(1),
  originProvinceId: z.string().min(1),
  ageYears: z.number().int().min(18).max(75),
  socialClass: SocialClassSchema,
  admin: z.number().min(0).max(100),
  military: z.number().min(0).max(100),
  intrigue: z.number().min(0).max(100),
  prestige: z.number().min(0).max(100),
  loyalty: z.number().min(0).max(100),
  integrity: z.number().min(0).max(100),
  traitTags: z.array(z.string()),
});
export type InspectionTalentSpec = z.infer<typeof InspectionTalentSpecSchema>;

export const InspectionEffectsSchema = z.object({
  wisdomDelta: z.number().optional(),
  martialDelta: z.number().optional(),
  healthDelta: z.number().optional(),
  treasuryDelta: z.number().optional(),
  imperialPowerDelta: z.number().optional(),
  grainReserveDelta: z.number().optional(),
  militaryReserveDelta: z.number().optional(),
  zhiliMoraleDelta: z.number().optional(),
  zhiliGrainShockDelta: z.number().optional(),
  zhiliGarrisonDelta: z.number().optional(),
  zhiliFacilityUpgrade: FacilityIdSchema.optional(),
  randomProvinceMoraleDelta: z.number().optional(),
  wuweiScoreDelta: z.number().optional(),
  entrenchmentDelta: z.number().optional(),
  randomOfficialLoyaltyDelta: z.number().optional(),
  cabinetApprovalDelta: z.number().optional(),
  unlockReformId: z.string().min(1).optional(),
  recruitReserveTalent: z.union([z.boolean(), InspectionTalentSpecSchema]).optional(),
  exposeCorruptOfficial: z.boolean().optional(),
  refreshRandomImpression: z.boolean().optional(),
  emitRemonstranceMemorial: z.boolean().optional(),
});
export type InspectionEffects = z.infer<typeof InspectionEffectsSchema>;

export const InspectionConditionsSchema = z.object({
  requireMissingReformId: z.string().min(1).optional(),
  minGrainPriceIndex: z.number().positive().optional(),
  minTreasury: z.number().nonnegative().optional(),
  maxTreasury: z.number().nonnegative().optional(),
  requireCorruptOfficial: z.boolean().optional(),
  minYear: z.number().int().min(1).optional(),
  minUsurpationStage: z.number().int().min(1).max(3).optional(),
  requireActiveRebellion: z.boolean().optional(),
});

export const InspectionEventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: InspectionEventCategorySchema,
  weight: z.number().positive(),
  months: z.array(z.number().int().min(1).max(12)).min(1).optional(),
  uniqueOnce: z.boolean().optional(),
  conditions: InspectionConditionsSchema.optional(),
  narrative: z.string().min(1),
  highStatCheck: z
    .object({
      stat: z.enum(['wisdom', 'martial']),
      threshold: z.number().min(0).max(100),
      altNarrative: z.string().min(1),
      altEffects: InspectionEffectsSchema,
    })
    .optional(),
  effects: InspectionEffectsSchema,
});
export type InspectionEvent = z.infer<typeof InspectionEventSchema>;
