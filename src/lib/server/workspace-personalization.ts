import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  getSearchPreferences,
  updateSearchPreferences,
  type StoredPreferences
} from './jobs.js';
import { getDatabase } from './db/index.js';

const PROFILE_LIMIT = 30;
const MAX_WORKSPACE_PROFILE_SYNC_BYTES = 16 * 1024 * 1024;

function assertWorkspaceProfileSyncPayloadSize(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  const byteLength = Buffer.byteLength(serialized ?? '', 'utf8');
  if (byteLength > MAX_WORKSPACE_PROFILE_SYNC_BYTES) {
    throw new WorkspacePersonalizationError(
      'The workspace personalization sync payload exceeds the 16 MiB transfer limit. Export or import smaller snapshots.',
      413
    );
  }
}

const scoringSignalSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(60),
  type: z.enum(['builtin', 'custom']),
  enabled: z.boolean(),
  weight: z.number().int().min(0).max(100),
  terms: z.array(z.string().trim().min(2).max(60)).max(20).optional()
}).strict().superRefine((signal, context) => {
  if (signal.type === 'custom' && !/^custom-[a-z0-9-]{8,56}$/i.test(signal.id)) {
    context.addIssue({ code: 'custom', message: 'Custom match signal identifiers are invalid.' });
  }
  if (signal.type === 'custom' && !signal.terms?.length) {
    context.addIssue({ code: 'custom', message: 'Custom match signals require at least one term.' });
  }
}).transform(({ terms, ...signal }) => terms === undefined ? signal : { ...signal, terms });

export const workspaceProfilePreferencesSchema = z.object({
  locationLabel: z.string().trim().max(120),
  postalCode: z.string().trim().max(24).nullable(),
  radiusMiles: z.number().int().min(1).max(150),
  employmentTypes: z.array(z.string().trim().min(1).max(40)).max(30),
  includeRemote: z.boolean(),
  remoteRegionPreference: z.enum(['any', 'us-only']),
  preferredWorkArrangement: z.enum(['any', 'remote', 'hybrid', 'onsite']),
  includeContract: z.boolean(),
  includeGovernmentJobs: z.boolean(),
  minimumPayCents: z.number().int().min(0).max(500_000_000).nullable(),
  searchQuery: z.string().max(120),
  targetTitles: z.array(z.string().trim().min(1).max(80)).max(30),
  requiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  preferredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  excludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  maxPostingAgeDays: z.number().int().min(1).max(365).nullable(),
  softRequiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  softExcludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  allowedCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  preferredCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  blockedCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  preferredIndustries: z.array(z.string().trim().min(1).max(60)).max(30),
  preferredShifts: z.array(z.string().trim().min(1).max(60)).max(30),
  matchScoringSignals: z.array(scoringSignalSchema).max(28)
    .refine((signals) => new Set(signals.map((signal) => signal.id)).size === signals.length,
      'Match signal identifiers must be unique.')
    .refine((signals) => new Set(signals.map((signal) => signal.label.toLocaleLowerCase('en-US'))).size === signals.length,
      'Match signal names must be unique.'),
  maxCommuteMinutes: z.number().int().min(5).max(180),
  minimumPayHard: z.boolean(),
  maxPostingAgeHard: z.boolean(),
  maxCommuteHard: z.boolean(),
  workArrangementHard: z.boolean(),
  preferredIndustriesHard: z.boolean(),
  preferredShiftsHard: z.boolean(),
  recommendationFocus: z.enum(['balanced', 'pay', 'commute', 'relevance']),
  includeStretchRoles: z.boolean(),
  recommendationExplorationPercent: z.number().int().min(0).max(30),
  recommendationRelevanceWeight: z.number().int().min(0).max(100),
  recommendationQualificationWeight: z.number().int().min(0).max(100),
  recommendationPayWeight: z.number().int().min(0).max(100),
  recommendationCommuteWeight: z.number().int().min(0).max(100),
  recommendationFreshnessWeight: z.number().int().min(0).max(100),
  recommendationCompanyWeight: z.number().int().min(0).max(100),
  recommendationQualityWeight: z.number().int().min(0).max(100),
  recommendationBehaviorDecayDays: z.number().int().min(30).max(730),
  recommendationFeedbackDecayDays: z.number().int().min(7).max(730),
  recommendationMaxPerCompany: z.number().int().min(1).max(5),
  recommendationMaxPerSource: z.number().int().min(1).max(10),
  recommendationExplorationStrategy: z.enum(['balanced', 'adjacent-careers', 'new-employers', 'skill-expansion']),
  recommendationSemanticEnabled: z.boolean(),
  recommendationQualityTolerance: z.enum(['strict', 'balanced', 'inclusive']),
  marketDataRefreshHours: z.union([z.literal(6), z.literal(12), z.literal(24), z.literal(168), z.literal(720)]),
  marketDataProvider: z.enum(['bls', 'world-bank']),
  marketDataScope: z.enum(['world', 'country']),
  marketDataCountryCode: z.string().regex(/^[A-Z]{3}$/)
}).strict();

type WorkspaceProfilePreferences = z.infer<typeof workspaceProfilePreferencesSchema>;

const PROFILE_PREFERENCE_KEYS = [
  'locationLabel', 'postalCode', 'radiusMiles', 'employmentTypes', 'includeRemote',
  'remoteRegionPreference', 'preferredWorkArrangement', 'includeContract', 'includeGovernmentJobs',
  'minimumPayCents', 'searchQuery', 'targetTitles', 'requiredKeywords', 'preferredKeywords',
  'excludedKeywords', 'maxPostingAgeDays', 'softRequiredKeywords', 'softExcludedKeywords',
  'allowedCompanies', 'preferredCompanies', 'blockedCompanies', 'preferredIndustries',
  'preferredShifts', 'matchScoringSignals', 'maxCommuteMinutes', 'minimumPayHard',
  'maxPostingAgeHard', 'maxCommuteHard', 'workArrangementHard', 'preferredIndustriesHard',
  'preferredShiftsHard', 'recommendationFocus', 'includeStretchRoles',
  'recommendationExplorationPercent', 'recommendationRelevanceWeight',
  'recommendationQualificationWeight', 'recommendationPayWeight', 'recommendationCommuteWeight',
  'recommendationFreshnessWeight', 'recommendationCompanyWeight', 'recommendationQualityWeight',
  'recommendationBehaviorDecayDays', 'recommendationFeedbackDecayDays',
  'recommendationMaxPerCompany', 'recommendationMaxPerSource',
  'recommendationExplorationStrategy', 'recommendationSemanticEnabled',
  'recommendationQualityTolerance', 'marketDataRefreshHours', 'marketDataProvider',
  'marketDataScope', 'marketDataCountryCode'
] as const satisfies readonly (keyof StoredPreferences)[];

export interface WorkspacePersonalizationProfile {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceProfileSyncItem extends WorkspacePersonalizationProfile {
  preferences: WorkspaceProfilePreferences;
}

export interface WorkspaceProfileSyncDeletion {
  id: string;
  deletedAt: string;
}

export class WorkspacePersonalizationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'WorkspacePersonalizationError';
  }
}

function stripProfileControlCharacters(value: string, preserveLineBreaks = false): string {
  return Array.from(value).filter((character) => {
    const code = character.codePointAt(0) ?? 0;
    return (code > 0x1f && code !== 0x7f) ||
      (preserveLineBreaks && (code === 0x09 || code === 0x0a));
  }).join('');
}

function validateName(value: unknown): string {
  if (typeof value !== 'string') throw new WorkspacePersonalizationError('Provide a profile name.');
  const name = stripProfileControlCharacters(value).trim();
  if (!name || name.length > 80) throw new WorkspacePersonalizationError('Profile names must be 1 to 80 characters.');
  return name;
}

function validateDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new WorkspacePersonalizationError('Provide a valid profile description.');
  const description = stripProfileControlCharacters(value, true).trim();
  if (description.length > 300) throw new WorkspacePersonalizationError('Profile descriptions cannot exceed 300 characters.');
  return description;
}

function snapshotPreferences(preferences: StoredPreferences): WorkspaceProfilePreferences {
  const selected = Object.fromEntries(PROFILE_PREFERENCE_KEYS.map((key) => [key, preferences[key]]));
  const parsed = workspaceProfilePreferencesSchema.safeParse(selected);
  if (!parsed.success) throw new WorkspacePersonalizationError('The current search preferences cannot be saved as a profile.');
  return parsed.data;
}

function parseStoredPreferences(value: string): WorkspaceProfilePreferences {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch {
    throw new WorkspacePersonalizationError('This personalization profile contains invalid saved settings.', 409);
  }
  const result = workspaceProfilePreferencesSchema.safeParse(parsed);
  if (!result.success) {
    throw new WorkspacePersonalizationError('This personalization profile contains unsupported or invalid settings.', 409);
  }
  return result.data;
}

function nextProfileTimestamp(previous?: string | null): string {
  const previousTime = previous ? Date.parse(previous) : Number.NaN;
  const nextTime = Number.isFinite(previousTime) ? Math.max(Date.now(), previousTime + 1) : Date.now();
  return new Date(nextTime).toISOString();
}

function mapProfile(row: {
  id: string; name: string; description: string; createdAt: string; updatedAt: string;
}): WorkspacePersonalizationProfile {
  return row;
}

export function listWorkspacePersonalizationProfiles(): WorkspacePersonalizationProfile[] {
  return getDatabase().sqlite.prepare(
    'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt ' +
    'FROM workspace_personalization_profiles ORDER BY name COLLATE NOCASE, id LIMIT ?'
  ).all(PROFILE_LIMIT) as WorkspacePersonalizationProfile[];
}

export function createWorkspacePersonalizationProfile(input: {
  name: unknown; description?: unknown;
}): WorkspacePersonalizationProfile {
  const client = getDatabase().sqlite;
  const id = randomUUID();
  const name = validateName(input.name);
  const description = validateDescription(input.description);
  const save = client.transaction(() => {
    const count = Number((client.prepare(
      'SELECT COUNT(*) AS count FROM workspace_personalization_profiles'
    ).get() as { count: number }).count);
    if (count >= PROFILE_LIMIT) {
      throw new WorkspacePersonalizationError('A workspace can contain up to 30 personalization profiles.', 409);
    }
    const preferences = snapshotPreferences(getSearchPreferences());
    const now = new Date().toISOString();
    client.prepare(
      'INSERT INTO workspace_personalization_profiles (id, name, description, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, name, description, JSON.stringify(preferences), now, now);
    return { id, name, description, createdAt: now, updatedAt: now };
  });
  try {
    return save.immediate();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new WorkspacePersonalizationError('A personalization profile with that name already exists.', 409);
    }
    throw error;
  }
}

export function updateWorkspacePersonalizationProfile(
  id: string,
  input: { name: unknown; description?: unknown }
): WorkspacePersonalizationProfile | null {
  const client = getDatabase().sqlite;
  const name = validateName(input.name);
  const description = validateDescription(input.description);
  const preferences = snapshotPreferences(getSearchPreferences());
  const save = client.transaction(() => {
    const current = client.prepare(
      'SELECT updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
    ).get(id) as { updatedAt: string } | undefined;
    if (!current) return null;
    const updatedAt = nextProfileTimestamp(current.updatedAt);
    client.prepare(
      'UPDATE workspace_personalization_profiles SET name = ?, description = ?, preferences_json = ?, updated_at = ? WHERE id = ?'
    ).run(name, description, JSON.stringify(preferences), updatedAt, id);
    const row = client.prepare(
      'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
    ).get(id) as WorkspacePersonalizationProfile | undefined;
    return row ? mapProfile(row) : null;
  });
  try {
    return save.immediate();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new WorkspacePersonalizationError('A personalization profile with that name already exists.', 409);
    }
    throw error;
  }
}

export function updateWorkspacePersonalizationProfileDetails(
  id: string,
  input: { name: unknown; description?: unknown }
): WorkspacePersonalizationProfile | null {
  const client = getDatabase().sqlite;
  const name = validateName(input.name);
  const description = validateDescription(input.description);
  const save = client.transaction(() => {
    const current = client.prepare(
      'SELECT updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
    ).get(id) as { updatedAt: string } | undefined;
    if (!current) return null;
    const updatedAt = nextProfileTimestamp(current.updatedAt);
    client.prepare(
      'UPDATE workspace_personalization_profiles SET name = ?, description = ?, updated_at = ? WHERE id = ?'
    ).run(name, description, updatedAt, id);
    const row = client.prepare(
      'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
    ).get(id) as WorkspacePersonalizationProfile | undefined;
    return row ? mapProfile(row) : null;
  });
  try {
    return save.immediate();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new WorkspacePersonalizationError('A personalization profile with that name already exists.', 409);
    }
    throw error;
  }
}

export function applyWorkspacePersonalizationProfile(id: string): WorkspacePersonalizationProfile {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
  ).get(id) as (WorkspacePersonalizationProfile & { preferencesJson: string }) | undefined;
  if (!row) throw new WorkspacePersonalizationError('Personalization profile was not found.', 404);
  const preferences = parseStoredPreferences(row.preferencesJson);
  updateSearchPreferences({ ...getSearchPreferences(), ...preferences });
  return mapProfile(row);
}

export function deleteWorkspacePersonalizationProfile(id: string): boolean {
  const client = getDatabase().sqlite;
  const remove = client.transaction(() => {
    const current = client.prepare(
      'SELECT updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
    ).get(id) as { updatedAt: string } | undefined;
    if (!current) return false;
    const deletedAt = nextProfileTimestamp(current.updatedAt);
    const changes = client.prepare(
      'DELETE FROM workspace_personalization_profiles WHERE id = ?'
    ).run(id).changes;
    if (!changes) return false;
    client.prepare(
      'INSERT INTO workspace_sync_profile_deletions (profile_id, deleted_at) VALUES (?, ?) ' +
      'ON CONFLICT(profile_id) DO UPDATE SET deleted_at = excluded.deleted_at'
    ).run(id, deletedAt);
    return true;
  });
  return remove.immediate();
}

export function listWorkspaceProfileSyncItems(): WorkspaceProfileSyncItem[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt ' +
    'FROM workspace_personalization_profiles ORDER BY name COLLATE NOCASE, id LIMIT ?'
  ).all(PROFILE_LIMIT) as Array<WorkspacePersonalizationProfile & { preferencesJson: string }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    preferences: parseStoredPreferences(row.preferencesJson)
  }));
}

export function listWorkspaceProfileSyncDeletions(): WorkspaceProfileSyncDeletion[] {
  const client = getDatabase().sqlite;
  const deletions = client.prepare(
    'SELECT profile_id AS id, deleted_at AS deletedAt FROM workspace_sync_profile_deletions ' +
    'ORDER BY deleted_at DESC, profile_id'
  ).all() as WorkspaceProfileSyncDeletion[];
  assertWorkspaceProfileSyncPayloadSize({ deletions });
  return deletions;
}

export function getWorkspaceProfileSyncSnapshot(): {
  profiles: WorkspaceProfileSyncItem[];
  deletions: WorkspaceProfileSyncDeletion[];
} {
  const client = getDatabase().sqlite;
  const read = client.transaction(() => {
    const rows = client.prepare(
      'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt ' +
      'FROM workspace_personalization_profiles ORDER BY name COLLATE NOCASE, id LIMIT ?'
    ).all(PROFILE_LIMIT) as Array<WorkspacePersonalizationProfile & { preferencesJson: string }>;
    const deletions = client.prepare(
      'SELECT profile_id AS id, deleted_at AS deletedAt FROM workspace_sync_profile_deletions ' +
      'ORDER BY deleted_at DESC, profile_id'
    ).all() as WorkspaceProfileSyncDeletion[];
    return {
      profiles: rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        preferences: parseStoredPreferences(row.preferencesJson)
      })),
      deletions
    };
  });
  const snapshot = read();
  assertWorkspaceProfileSyncPayloadSize(snapshot);
  return snapshot;
}

function uniqueImportedProfileName(desiredName: string, names: Map<string, string>): string {
  if (!names.has(desiredName.toLocaleLowerCase('en-US'))) return desiredName;
  let suffixNumber = 1;
  while (suffixNumber < 100_000) {
    const suffix = suffixNumber === 1 ? ' (Imported)' : ' (Imported ' + suffixNumber + ')';
    const candidate = desiredName.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!names.has(candidate.toLocaleLowerCase('en-US'))) return candidate;
    suffixNumber += 1;
  }
  throw new WorkspacePersonalizationError('A unique imported profile name could not be created.', 409);
}

function profileRevisionHash(profile: {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  preferences: WorkspaceProfilePreferences;
}): string {
  const canonicalPreferences = Object.fromEntries(
    Object.entries(profile.preferences).toSorted(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
  );
  return createHash('sha256').update(JSON.stringify({
    id: profile.id,
    name: profile.name,
    description: profile.description,
    updatedAt: profile.updatedAt,
    preferences: canonicalPreferences
  })).digest('hex');
}

function normalizedSyncDate(value: string, label: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new WorkspacePersonalizationError('The sync bundle contains an invalid ' + label + '.');
  return new Date(timestamp).toISOString();
}

export function importWorkspaceProfileSyncItems(
  bundleId: string,
  fingerprint: string,
  items: WorkspaceProfileSyncItem[],
  deletions: WorkspaceProfileSyncDeletion[] = []
): {
  created: number;
  updated: number;
  deleted: number;
  ignored: number;
  alreadyImported: boolean;
} {
  if (!/^[0-9a-f-]{36}$/i.test(bundleId) || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw new WorkspacePersonalizationError('The sync bundle identity is invalid.');
  }
  const client = getDatabase().sqlite;
  const receipt = client.prepare(
    'SELECT fingerprint FROM workspace_sync_imports WHERE bundle_id = ?'
  ).get(bundleId) as { fingerprint: string } | undefined;
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) {
      throw new WorkspacePersonalizationError('This sync bundle ID was already used with different contents.', 409);
    }
    return { created: 0, updated: 0, deleted: 0, ignored: 0, alreadyImported: true };
  }

  if (items.length > PROFILE_LIMIT) {
    throw new WorkspacePersonalizationError('The sync bundle contains too many profile records.');
  }
  const validated = items.map((item) => {
    if (!/^[0-9a-f-]{36}$/i.test(item.id)) {
      throw new WorkspacePersonalizationError('A sync bundle contains an invalid profile identifier.');
    }
    const name = validateName(item.name);
    const description = validateDescription(item.description);
    const preferences = workspaceProfilePreferencesSchema.safeParse(item.preferences);
    if (!preferences.success) throw new WorkspacePersonalizationError('A sync bundle contains invalid profile settings.');
    return {
      id: item.id,
      name,
      description,
      preferences: preferences.data,
      createdAt: normalizedSyncDate(item.createdAt, 'profile creation date'),
      updatedAt: normalizedSyncDate(item.updatedAt, 'profile update date')
    };
  });
  if (new Set(validated.map((item) => item.id)).size !== validated.length ||
      new Set(validated.map((item) => item.name.toLocaleLowerCase('en-US'))).size !== validated.length) {
    throw new WorkspacePersonalizationError('A sync bundle contains duplicate profile identifiers or names.');
  }
  const validatedDeletions = deletions.map((item) => {
    if (!/^[0-9a-f-]{36}$/i.test(item.id)) {
      throw new WorkspacePersonalizationError('A sync bundle contains an invalid deleted profile identifier.');
    }
    return { id: item.id, deletedAt: normalizedSyncDate(item.deletedAt, 'profile deletion date') };
  });
  if (new Set(validatedDeletions.map((item) => item.id)).size !== validatedDeletions.length) {
    throw new WorkspacePersonalizationError('A sync bundle contains duplicate profile deletion records.');
  }
  assertWorkspaceProfileSyncPayloadSize({ profiles: validated, deletions: validatedDeletions });

  const importedAt = new Date().toISOString();
  const save = client.transaction(() => {
    const concurrentReceipt = client.prepare(
      'SELECT fingerprint FROM workspace_sync_imports WHERE bundle_id = ?'
    ).get(bundleId) as { fingerprint: string } | undefined;
    if (concurrentReceipt) {
      if (concurrentReceipt.fingerprint !== fingerprint) {
        throw new WorkspacePersonalizationError('This sync bundle ID was already used with different contents.', 409);
      }
      return { created: 0, updated: 0, deleted: 0, ignored: 0, alreadyImported: true };
    }
    const rows = client.prepare(
      'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt ' +
      'FROM workspace_personalization_profiles'
    ).all() as Array<{
      id: string; name: string; description: string; preferencesJson: string; createdAt: string; updatedAt: string;
    }>;
    const profiles = new Map(rows.map((item) => {
      const revision = {
        id: item.id,
        name: item.name,
        description: item.description,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        preferences: parseStoredPreferences(item.preferencesJson)
      };
      return [item.id, { ...item, revisionHash: profileRevisionHash(revision) }] as const;
    }));
    const names = new Map(rows.map((item) => [item.name.toLocaleLowerCase('en-US'), item.id]));
    const tombstoneRows = client.prepare(
      'SELECT profile_id AS id, deleted_at AS deletedAt FROM workspace_sync_profile_deletions'
    ).all() as WorkspaceProfileSyncDeletion[];
    const tombstones = new Map(tombstoneRows.map((item) => [item.id, item.deletedAt]));
    let created = 0;
    let updated = 0;
    let deleted = 0;
    let ignored = 0;

    for (const item of validatedDeletions) {
      const current = profiles.get(item.id);
      const previousTombstone = tombstones.get(item.id);
      const effectiveDeletedAt = previousTombstone && previousTombstone > item.deletedAt
        ? previousTombstone
        : item.deletedAt;
      if (current && current.updatedAt > effectiveDeletedAt) {
        if (previousTombstone && current.updatedAt > previousTombstone) {
          client.prepare('DELETE FROM workspace_sync_profile_deletions WHERE profile_id = ?').run(item.id);
          tombstones.delete(item.id);
        }
        ignored += 1;
        continue;
      }

      if (current) {
        client.prepare('DELETE FROM workspace_personalization_profiles WHERE id = ?').run(item.id);
        names.delete(current.name.toLocaleLowerCase('en-US'));
        profiles.delete(item.id);
        deleted += 1;
      } else if (!previousTombstone) {
        ignored += 1;
      }
      client.prepare(
        'INSERT INTO workspace_sync_profile_deletions (profile_id, deleted_at) VALUES (?, ?) ' +
        'ON CONFLICT(profile_id) DO UPDATE SET deleted_at = excluded.deleted_at'
      ).run(item.id, effectiveDeletedAt);
      tombstones.set(item.id, effectiveDeletedAt);
    }

    for (const item of validated) {
      const current = profiles.get(item.id);
      const tombstone = tombstones.get(item.id);
      if (tombstone && tombstone >= item.updatedAt) {
        ignored += 1;
        continue;
      }
      const incomingRevisionHash = profileRevisionHash(item);
      const currentWins = current && (
        current.updatedAt > item.updatedAt ||
        (current.updatedAt === item.updatedAt && current.revisionHash >= incomingRevisionHash)
      );
      if (currentWins) {
        if (tombstone && current.updatedAt > tombstone) {
          client.prepare('DELETE FROM workspace_sync_profile_deletions WHERE profile_id = ?').run(item.id);
          tombstones.delete(item.id);
        }
        ignored += 1;
        continue;
      }

      if (current) names.delete(current.name.toLocaleLowerCase('en-US'));
      const name = uniqueImportedProfileName(item.name, names);
      const createdAt = current && current.createdAt < item.createdAt
        ? current.createdAt
        : item.createdAt;
      if (current) {
        client.prepare(
          'UPDATE workspace_personalization_profiles SET name = ?, description = ?, preferences_json = ?, created_at = ?, updated_at = ? WHERE id = ?'
        ).run(name, item.description, JSON.stringify(item.preferences), createdAt, item.updatedAt, item.id);
        updated += 1;
      } else {
        if (profiles.size >= PROFILE_LIMIT) {
          throw new WorkspacePersonalizationError('This workspace already has the maximum of 30 personalization profiles.', 409);
        }
        client.prepare(
          'INSERT INTO workspace_personalization_profiles (id, name, description, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(item.id, name, item.description, JSON.stringify(item.preferences), createdAt, item.updatedAt);
        created += 1;
      }
      names.set(name.toLocaleLowerCase('en-US'), item.id);
      profiles.set(item.id, {
        id: item.id,
        name,
        description: item.description,
        createdAt,
        updatedAt: item.updatedAt,
        preferencesJson: JSON.stringify(item.preferences),
        revisionHash: profileRevisionHash({
          ...item,
          name,
          createdAt
        })
      });
      if (tombstone) {
        client.prepare('DELETE FROM workspace_sync_profile_deletions WHERE profile_id = ?').run(item.id);
        tombstones.delete(item.id);
      }
    }

    if (profiles.size > PROFILE_LIMIT) {
      throw new WorkspacePersonalizationError('The sync merge would exceed the workspace profile limit.', 409);
    }
    client.prepare(
      'INSERT INTO workspace_sync_imports (bundle_id, fingerprint, imported_at, imported_count) VALUES (?, ?, ?, ?)'
    ).run(bundleId, fingerprint, importedAt, created + updated);
    return { created, updated, deleted, ignored, alreadyImported: false };
  });
  return save.immediate();
}
