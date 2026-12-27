import { z } from 'zod';
import { ERROR_CODES, type ErrorCode } from './errors.js';

export const CURRENT_SCHEMA_VERSION = 3;

const FORBIDDEN_CREDENTIAL_KEYS = new Set([
  'apiKey',
  'api_key',
  'token',
  'accessToken',
  'authorization',
  'Authorization',
  'x-llm-api-key',
  'password',
  'secret',
]);

export const SaveMetaSchema = z
  .object({
    slotId: z.string().min(1),
    dynastyName: z.string().min(1),
    eraName: z.string().min(1),
    emperorName: z.string().min(1),
    year: z.number().int().min(1),
    month: z.number().int().min(1).max(12),
    xun: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    scenarioId: z.string().min(1),
  })
  .strict();

export type SaveMeta = z.infer<typeof SaveMetaSchema>;

export interface SaveEnvelope<TState = unknown> {
  schemaVersion: number;
  savedAt: string;
  revision: number;
  meta: SaveMeta;
  state: TState;
}

const MinimalStateShapeSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    rngState: z.number().finite(),
    scenarioId: z.string().min(1),
    calendar: z.object({
      year: z.number().int().min(1),
      month: z.number().int().min(1).max(12),
      xun: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      turnIndex: z.number().int().min(0),
    }),
    imperialPower: z.object({
      current: z.number().finite(),
      cap: z.number().finite(),
      lastYield: z.number().finite(),
      wuweiScore: z.number().finite(),
    }),
    directorIdleXuns: z.number().int().min(0),
    regency: z.unknown().nullable(),
    officials: z.record(z.unknown()),
  })
  .passthrough();

export const SaveEnvelopeSchema = z
  .object({
    schemaVersion: z.number().int().min(0),
    savedAt: z.string().min(1),
    revision: z.number().int().min(0),
    meta: SaveMetaSchema,
    state: MinimalStateShapeSchema,
  })
  .strict();

/**
 * Strip forbidden credential keys recursively so secrets can never enter a save envelope.
 */
export function stripForbiddenKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenKeys(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_CREDENTIAL_KEYS.has(k)) continue;
      out[k] = stripForbiddenKeys(v);
    }
    return out as T;
  }
  return value;
}

function findForbiddenKey(value: unknown, path = '$'): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const found = findForbiddenKey(value[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_CREDENTIAL_KEYS.has(k)) {
        return `${path}.${k}`;
      }
      const found = findForbiddenKey(v, `${path}.${k}`);
      if (found) return found;
    }
  }
  return null;
}

export const migrations: Record<number, (prev: unknown) => unknown> = {
  0: (prev: unknown) => {
    if (prev === null || typeof prev !== 'object') {
      throw new Error('Invalid v0 save envelope');
    }
    const env = structuredClone(prev) as Record<string, unknown>;
    const rawState =
      env.state !== null && typeof env.state === 'object'
        ? (env.state as Record<string, unknown>)
        : {};
    const rawIp =
      rawState.imperialPower !== null && typeof rawState.imperialPower === 'object'
        ? (rawState.imperialPower as Record<string, unknown>)
        : { current: 50, cap: 100, lastYield: 10 };

    env.schemaVersion = 1;
    env.state = {
      ...rawState,
      schemaVersion: 1,
      imperialPower: {
        ...rawIp,
        wuweiScore: typeof rawIp.wuweiScore === 'number' ? rawIp.wuweiScore : 0,
      },
      directorIdleXuns:
        typeof rawState.directorIdleXuns === 'number' ? rawState.directorIdleXuns : 0,
      regency: rawState.regency === undefined ? null : rawState.regency,
    };
    return env;
  },
  1: (prev: unknown) => {
    if (prev === null || typeof prev !== 'object') {
      throw new Error('Invalid v1 save envelope');
    }
    const env = structuredClone(prev) as Record<string, unknown>;
    const rawState =
      env.state !== null && typeof env.state === 'object'
        ? (env.state as Record<string, unknown>)
        : {};
    const rawCabinet =
      rawState.cabinet !== null && typeof rawState.cabinet === 'object'
        ? (rawState.cabinet as Record<string, unknown>)
        : {};
    const rawFiscal =
      rawState.fiscal !== null && typeof rawState.fiscal === 'object'
        ? (rawState.fiscal as Record<string, unknown>)
        : {};
    const rawStats =
      rawState.stats !== null && typeof rawState.stats === 'object'
        ? (rawState.stats as Record<string, unknown>)
        : {};

    env.schemaVersion = 2;
    env.state = {
      ...rawState,
      schemaVersion: 2,
      ...(rawState.cabinet !== undefined
        ? {
            cabinet: {
              ...rawCabinet,
              chiefTenureYears:
                typeof rawCabinet.chiefTenureYears === 'number'
                  ? rawCabinet.chiefTenureYears
                  : 1,
              entrenchment:
                typeof rawCabinet.entrenchment === 'number' ? rawCabinet.entrenchment : 0,
            },
          }
        : {}),
      ...(rawState.fiscal !== undefined
        ? {
            fiscal: {
              ...rawFiscal,
              debtAnnualService:
                typeof rawFiscal.debtAnnualService === 'number' ? rawFiscal.debtAnnualService : 0,
              debtYearsRemaining:
                typeof rawFiscal.debtYearsRemaining === 'number'
                  ? rawFiscal.debtYearsRemaining
                  : 0,
              palaceAssetsSoldThisYear:
                typeof rawFiscal.palaceAssetsSoldThisYear === 'number'
                  ? rawFiscal.palaceAssetsSoldThisYear
                  : 0,
              merchantLoansCount:
                typeof rawFiscal.merchantLoansCount === 'number'
                  ? rawFiscal.merchantLoansCount
                  : 0,
            },
          }
        : {}),
      ...(rawState.stats !== undefined
        ? {
            stats: {
              ...rawStats,
              activeGovernanceActionsThisYear:
                typeof rawStats.activeGovernanceActionsThisYear === 'number'
                  ? rawStats.activeGovernanceActionsThisYear
                  : 0,
              maxUsurpationStage:
                typeof rawStats.maxUsurpationStage === 'number'
                  ? rawStats.maxUsurpationStage
                  : 0,
              bankruptcyResolutionsTotal:
                typeof rawStats.bankruptcyResolutionsTotal === 'number'
                  ? rawStats.bankruptcyResolutionsTotal
                  : 0,
            },
          }
        : {}),
    };
    return env;
  },
  2: (prev: unknown) => {
    if (prev === null || typeof prev !== 'object') {
      throw new Error('Invalid v2 save envelope');
    }
    const env = structuredClone(prev) as Record<string, unknown>;
    const rawState =
      env.state !== null && typeof env.state === 'object'
        ? (env.state as Record<string, unknown>)
        : {};
    const rawSpy =
      rawState.secretPolice !== null && typeof rawState.secretPolice === 'object'
        ? (rawState.secretPolice as Record<string, unknown>)
        : {};
    const rawStats =
      rawState.stats !== null && typeof rawState.stats === 'object'
        ? (rawState.stats as Record<string, unknown>)
        : {};
    const rawOfficials =
      rawState.officials !== null && typeof rawState.officials === 'object'
        ? (rawState.officials as Record<string, Record<string, unknown>>)
        : undefined;

    if (rawOfficials) {
      for (const off of Object.values(rawOfficials)) {
        if (off && typeof off === 'object' && off.tier === 'hot' && off.wealth === null) {
          const post = off.post as Record<string, unknown> | undefined;
          const isVice = post?.kind === 'ministry' && post.rank === 'vice_minister';
          const base = isVice ? 5 : 8;
          off.wealth = {
            realBalance: 25,
            salary: base,
            stipend: 1,
            upkeep: base,
            grayIncomeTotal: 0,
          };
        }
      }
    }

    env.schemaVersion = 3;
    env.state = {
      ...rawState,
      schemaVersion: 3,
      factions:
        rawState.factions !== null && typeof rawState.factions === 'object'
          ? rawState.factions
          : {},
      ...(rawState.secretPolice !== undefined
        ? {
            secretPolice: {
              ...rawSpy,
              rewardCooldownUntilTurn:
                rawSpy.rewardCooldownUntilTurn !== null &&
                typeof rawSpy.rewardCooldownUntilTurn === 'object'
                  ? rawSpy.rewardCooldownUntilTurn
                  : {},
              recentConfiscationTurns: Array.isArray(rawSpy.recentConfiscationTurns)
                ? rawSpy.recentConfiscationTurns
                : [],
            },
          }
        : {}),
      ...(rawState.stats !== undefined
        ? {
            stats: {
              ...rawStats,
              confiscationsTotal:
                typeof rawStats.confiscationsTotal === 'number'
                  ? rawStats.confiscationsTotal
                  : 0,
              governorRebellionsTotal:
                typeof rawStats.governorRebellionsTotal === 'number'
                  ? rawStats.governorRebellionsTotal
                  : 0,
            },
          }
        : {}),
    };
    return env;
  },
};

export function createSaveEnvelope<TState>(
  state: TState,
  meta: SaveMeta,
  revision = 1,
  savedAtIso = new Date().toISOString()
): SaveEnvelope<TState> {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    savedAt: savedAtIso,
    revision,
    meta,
    state: stripForbiddenKeys(structuredClone(state)),
  };
}

export function serializeSaveEnvelope<TState>(envelope: SaveEnvelope<TState>): string {
  return JSON.stringify(stripForbiddenKeys(envelope));
}

export class SaveError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'SaveError';
    this.code = code;
  }
}

export function deserializeAndMigrateSave<TState = unknown>(
  jsonString: string
): SaveEnvelope<TState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    throw new SaveError(
      ERROR_CODES.SAVE_VALIDATION_FAILED,
      `存档 JSON 解析失败: ${(err as Error).message}`
    );
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new SaveError(ERROR_CODES.SAVE_VALIDATION_FAILED, '存档根对象无效');
  }

  const forbiddenPath = findForbiddenKey(parsed);
  if (forbiddenPath) {
    throw new SaveError(
      ERROR_CODES.SAVE_VALIDATION_FAILED,
      `存档含非法凭据字段: ${forbiddenPath}`
    );
  }

  let current: unknown = parsed;
  const rawVersion = (current as Record<string, unknown>).schemaVersion;
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 0) {
    throw new SaveError(ERROR_CODES.SAVE_VALIDATION_FAILED, '存档缺少有效的 schemaVersion');
  }

  if (rawVersion > CURRENT_SCHEMA_VERSION) {
    throw new SaveError(
      ERROR_CODES.SCHEMA_VERSION_TOO_NEW,
      `存档版本 (v${rawVersion}) 高于当前客户端支持版本 (v${CURRENT_SCHEMA_VERSION})`
    );
  }

  let version = rawVersion;
  while (version < CURRENT_SCHEMA_VERSION) {
    const migrateFn = migrations[version];
    if (!migrateFn) {
      throw new SaveError(
        ERROR_CODES.SAVE_VALIDATION_FAILED,
        `缺少从 v${version} 迁移至 v${version + 1} 的迁移器`
      );
    }
    current = migrateFn(current);
    version += 1;
  }

  const validated = SaveEnvelopeSchema.safeParse(current);
  if (!validated.success) {
    throw new SaveError(
      ERROR_CODES.SAVE_VALIDATION_FAILED,
      `存档校验失败: ${validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`
    );
  }

  // Enforce no ambition field inside any official
  for (const [id, off] of Object.entries(validated.data.state.officials)) {
    if (off !== null && typeof off === 'object' && 'ambition' in off) {
      throw new SaveError(
        ERROR_CODES.SAVE_VALIDATION_FAILED,
        `官员 ${id} 含有禁止字段 ambition`
      );
    }
  }

  return validated.data as unknown as SaveEnvelope<TState>;
}
