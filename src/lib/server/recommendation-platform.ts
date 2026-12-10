import { createHash, randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { estimateLearnedSemanticWeight, type SemanticFeedbackSample } from './local-ai-intelligence.js';
import { getOnetOccupation as getStaticOnetOccupation } from './onet-title-taxonomy.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';

export type RecommendationTaskType = 'onet_sync' | 'quality_batch' | 'job_embedding_batch' | 'profile_embedding' | 'recommendation_precompute' | 'model_training';
export interface RecommendationTask { id: string; taskType: RecommendationTaskType; payload: Record<string, unknown>; attempts: number; maxAttempts: number; }
export interface JobQualityInput {
  id: string; title: string; employerName: string; descriptionText: string | null;
  locationText?: string | null; payMinCents?: number | null; payMaxCents?: number | null;
  currency?: string | null; postedAt?: string | null; firstSeenAt?: string | null;
  lastSeenAt?: string | null; lastVerifiedAt?: string | null; status?: string | null;
  sourceUrl?: string | null; applyUrl?: string | null;
}
export interface JobQualityAssessment {
  score: number; riskLevel: 'low' | 'elevated' | 'high' | 'critical';
  sourceAssurance: 'platform_host' | 'domain_consistent' | 'unverified' | 'domain_mismatch';
  signals: Array<{ code: string; severity: 'info' | 'warning' | 'high' | 'critical'; message: string }>;
  contentHash: string;
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export interface PairwiseRankingSample {
  sessionId: string;
  features: readonly number[];
  relevant: boolean;
  weight: number;
}

export interface PairwiseRankingPair {
  preferred: PairwiseRankingSample;
  rejected: PairwiseRankingSample;
  weight: number;
}

export function buildPairwiseRankingPairs(samples: readonly PairwiseRankingSample[]): PairwiseRankingPair[] {
  const sessions = new Map<string, PairwiseRankingSample[]>();
  for (const sample of samples) {
    const group = sessions.get(sample.sessionId) ?? [];
    group.push(sample);
    sessions.set(sample.sessionId, group);
  }
  return [...sessions.values()].flatMap((group) => {
    const positive = group.filter((sample) => sample.relevant);
    const negative = group.filter((sample) => !sample.relevant);
    return positive.flatMap((preferred) => negative.map((rejected) => {
      const preferredWeight = clamp(Number.isFinite(preferred.weight) ? preferred.weight : 0.1, 0.1, 10);
      const rejectedWeight = clamp(Number.isFinite(rejected.weight) ? rejected.weight : 0.1, 0.1, 10);
      const balancedWeight = Math.sqrt(preferredWeight * rejectedWeight);
      const hasExtremeWeight = preferred.weight < 0.1 || preferred.weight > 10 ||
        rejected.weight < 0.1 || rejected.weight > 10;
      return {
        preferred,
        rejected,
        weight: hasExtremeWeight ? Math.min(balancedWeight, preferredWeight, rejectedWeight) : balancedWeight
      };
    }));
  });
}

const isoNow = () => new Date().toISOString();
const normalizeTitle = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}+#]+/gu, ' ').replace(/\s+/g, ' ').trim();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function enqueueRecommendationTask(type: RecommendationTaskType, dedupeKey: string, payload: Record<string, unknown> = {}, priority = 0, delayMs = 0): string {
  if (!dedupeKey.trim() || dedupeKey.length > 180) throw new Error('A valid recommendation task key is required.');
  const client = getDatabase().sqlite;
  const now = Date.now(), timestamp = new Date(now).toISOString(), available = new Date(now + clamp(delayMs, 0, 604800000)).toISOString();
  client.prepare('INSERT INTO recommendation_tasks(id,task_type,dedupe_key,payload_json,priority,available_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO UPDATE SET payload_json=excluded.payload_json,priority=MAX(recommendation_tasks.priority,excluded.priority),available_at=MIN(recommendation_tasks.available_at,excluded.available_at),completed_at=NULL,updated_at=excluded.updated_at')
    .run(randomUUID(), type, dedupeKey, JSON.stringify(payload), Math.trunc(priority), available, timestamp, timestamp);
  return (client.prepare('SELECT id FROM recommendation_tasks WHERE dedupe_key=?').get(dedupeKey) as { id: string }).id;
}

export function claimRecommendationTask(workerId: string, leaseMs = 120000): RecommendationTask | null {
  const client = getDatabase().sqlite, now = isoNow(), until = new Date(Date.now() + clamp(leaseMs, 10000, 900000)).toISOString();
  return client.transaction(() => {
    const row = client.prepare('SELECT id,task_type,payload_json,attempts,max_attempts FROM recommendation_tasks WHERE completed_at IS NULL AND available_at<=? AND attempts<max_attempts AND (lease_expires_at IS NULL OR lease_expires_at<=?) ORDER BY priority DESC,available_at,created_at LIMIT 1')
      .get(now, now) as { id: string; task_type: RecommendationTaskType; payload_json: string; attempts: number; max_attempts: number } | undefined;
    if (!row) return null;
    const updated = client.prepare('UPDATE recommendation_tasks SET lease_owner=?,lease_expires_at=?,attempts=attempts+1,updated_at=? WHERE id=? AND completed_at IS NULL AND (lease_expires_at IS NULL OR lease_expires_at<=?)')
      .run(workerId, until, now, row.id, now);
    if (updated.changes !== 1) return null;
    let payload: Record<string, unknown> = {};
    try { const parsed: unknown = JSON.parse(row.payload_json); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>; } catch { /* Invalid payloads are treated as empty. */ }
    return { id: row.id, taskType: row.task_type, payload, attempts: row.attempts + 1, maxAttempts: row.max_attempts };
  }).immediate();
}

export function completeRecommendationTask(id: string, workerId: string): void {
  const now = isoNow();
  getDatabase().sqlite.prepare('UPDATE recommendation_tasks SET completed_at=?,lease_owner=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=? WHERE id=? AND lease_owner=? AND completed_at IS NULL').run(now, now, id, workerId);
}

export function failRecommendationTask(task: RecommendationTask, workerId: string, failure: unknown): void {
  const now = isoNow(), delay = Math.min(60, 2 ** Math.min(task.attempts, 6)), retryAt = new Date(Date.now() + delay * 60000).toISOString();
  const message = failure instanceof Error ? failure.message.slice(0, 400) : 'Recommendation task failed.';
  getDatabase().sqlite.prepare('UPDATE recommendation_tasks SET lease_owner=NULL,lease_expires_at=NULL,last_error=?,completed_at=CASE WHEN attempts>=max_attempts THEN ? ELSE NULL END,available_at=?,updated_at=? WHERE id=? AND lease_owner=? AND completed_at IS NULL')
    .run(message, task.attempts >= task.maxAttempts ? now : null, retryAt, now, task.id, workerId);
}

export function getRecommendationTaskStatus() {
  const client = getDatabase().sqlite, now = isoNow();
  const row = client.prepare('SELECT SUM(CASE WHEN completed_at IS NULL AND attempts<max_attempts AND (lease_expires_at IS NULL OR lease_expires_at<=?) THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN completed_at IS NULL AND lease_expires_at>? THEN 1 ELSE 0 END) AS running,SUM(CASE WHEN completed_at IS NOT NULL AND last_error IS NOT NULL AND attempts>=max_attempts THEN 1 ELSE 0 END) AS failed,SUM(CASE WHEN completed_at IS NOT NULL AND last_error IS NULL THEN 1 ELSE 0 END) AS completed FROM recommendation_tasks').get(now, now) as Record<string, number | null>;
  const latest = client.prepare('SELECT last_error,completed_at FROM recommendation_tasks ORDER BY updated_at DESC LIMIT 1').get() as { last_error: string | null; completed_at: string | null } | undefined;
  return { pending: Number(row.pending ?? 0), running: Number(row.running ?? 0), failed: Number(row.failed ?? 0), completed: Number(row.completed ?? 0), lastError: latest?.last_error ?? null, lastCompletedAt: latest?.completed_at ?? null };
}

const ONET_FILES = [
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/occupation_data.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/job_titles.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/related_occupations.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/career_interest_types.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/job_zones.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/transferable_skills.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/software_skills.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/task_statements.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/abilities.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/knowledge.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/essential_skills.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/education.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/education_categories.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/work_activities.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/work_context.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/work_context_categories.csv',
  'https://www.onetcenter.org/dl_files/database/db_31_0_csv/task_ratings.csv',
  'https://www.onetcenter.org/dl_files/database/db_30_2_text/Work%20Values.txt'
] as const;

function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = []; let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); if (row.some((v) => v.trim())) rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (quoted) throw new Error('O*NET CSV contains an unterminated quoted field.');
  if (field || row.length) { row.push(field.replace(/\r$/, '')); if (row.some((v) => v.trim())) rows.push(row); }
  return rows;
}

function records(text: string, delimiter = ','): Array<Record<string, string>> {
  const rows = parseCsv(text, delimiter), headers = (rows.shift() ?? []).map((value) => value.replace(/^\uFEFF/, '').trim().toLowerCase());
  if (!headers.length) throw new Error('O*NET CSV has no headers.');
  return rows.map((row) => Object.fromEntries(headers.map((key, index) => [key, row[index] ?? ''])));
}
const getField = (row: Record<string, string>, keys: string[]) => keys.map((key) => row[key]).find((value) => value?.trim())?.trim() ?? '';

const ONET_INTEREST_CODE_MAP: Record<string, string> = { realistic: 'R', investigative: 'I', artistic: 'A', social: 'S', enterprising: 'E', conventional: 'C' };

export function parseOnetCareerInterestRows(csv: string): Array<{ code: string; interest: string; score: number }> {
  return records(csv).filter((row) => getField(row, ['scale id']).toUpperCase() === 'OI').map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    interest: ONET_INTEREST_CODE_MAP[getField(row, ['element name']).toLowerCase()] ?? '',
    score: Number(getField(row, ['data value']))
  })).filter((row) => row.code && row.interest && Number.isFinite(row.score) && row.score >= 0 && row.score <= 100);
}

export function parseOnetJobZoneRows(csv: string): Array<{ code: string; jobZone: number }> {
  return records(csv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    jobZone: Number(getField(row, ['job zone']))
  })).filter((row) => row.code && [2, 3, 4, 5].includes(row.jobZone));
}

export interface OnetTransferableSkillRow {
  code: string;
  elementId: string;
  name: string;
  importanceScore: number;
  levelScore: number;
}

export function parseOnetTransferableSkillRows(csv: string): OnetTransferableSkillRow[] {
  const grouped = new Map<string, OnetTransferableSkillRow>();
  for (const row of records(csv)) {
    const code = getField(row, ['o*net-soc code', 'onet-soc code']);
    const elementId = getField(row, ['element id']);
    const name = getField(row, ['element name']);
    const scaleId = getField(row, ['scale id']).toUpperCase();
    const score = Number(getField(row, ['data value']));
    if (!code || !elementId || !name ||
      getField(row, ['recommend suppress']).toUpperCase() === 'Y' ||
      getField(row, ['not relevant']).toUpperCase() === 'Y' ||
      !Number.isFinite(score)) continue;
    const key = code + '\u0000' + elementId;
    const entry = grouped.get(key) ?? {
      code, elementId, name, importanceScore: Number.NaN, levelScore: Number.NaN
    };
    if (entry.name !== name) continue;
    if (scaleId === 'IM' && score >= 1 && score <= 5) entry.importanceScore = score;
    if (scaleId === 'LV' && score >= 0 && score <= 7) entry.levelScore = score;
    grouped.set(key, entry);
  }
  return [...grouped.values()].filter((item) =>
    Number.isFinite(item.importanceScore) && Number.isFinite(item.levelScore)
  );
}

export interface OnetSoftwareSkillRow {
  code: string;
  elementId: string;
  name: string;
  hotTechnology: boolean;
  inDemand: boolean;
}

export function parseOnetSoftwareSkillRows(csv: string): OnetSoftwareSkillRow[] {
  return records(csv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    elementId: getField(row, ['element id']),
    name: getField(row, ['workplace example']) || getField(row, ['element name']),
    hotTechnology: getField(row, ['hot technology']).toUpperCase() === 'Y',
    inDemand: getField(row, ['in demand']).toUpperCase() === 'Y'
  })).filter((item) => item.code && item.elementId && item.name);
}

const ONET_WORK_VALUE_CODE_MAP: Record<string, string> = {
  achievement: 'achievement',
  independence: 'independence',
  recognition: 'recognition',
  relationships: 'relationships',
  support: 'support',
  'working conditions': 'workingConditions'
};

export function parseOnetWorkValueRows(csv: string): Array<{ code: string; value: string; score: number }> {
  return records(csv, '\t').filter((row) => getField(row, ['scale id']).toUpperCase() === 'EX').map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    value: ONET_WORK_VALUE_CODE_MAP[getField(row, ['element name']).toLowerCase()] ?? '',
    score: Number(getField(row, ['data value']))
  })).filter((row) => row.code && row.value && Number.isFinite(row.score) && row.score >= 1 && row.score <= 7);
}

export type OnetOccupationEvidenceDomain =
  | 'abilities'
  | 'knowledge'
  | 'essential-skills'
  | 'education'
  | 'work-activities'
  | 'work-context'
  | 'task-ratings';

export interface OnetOccupationEvidenceRow {
  code: string;
  domain: OnetOccupationEvidenceDomain;
  elementId: string;
  elementName: string;
  scaleId: string;
  scaleName: string;
  category: number;
  dataValue: number;
  sampleSize: number | null;
  standardError: number | null;
  lowerCiBound: number | null;
  upperCiBound: number | null;
  recommendSuppress: boolean;
  notRelevant: boolean;
  dateUpdated: string | null;
  domainSource: string | null;
}

function optionalFiniteNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseOnetOccupationEvidenceRows(
  csv: string,
  domain: OnetOccupationEvidenceDomain
): OnetOccupationEvidenceRow[] {
  return records(csv).flatMap((row) => {
    const code = getField(row, ['o*net-soc code', 'onet-soc code']);
    const elementId = getField(row, ['element id']) || getField(row, ['task id']);
    const elementName = getField(row, ['element name']) || getField(row, ['task']);
    const scaleId = getField(row, ['scale id']).toUpperCase();
    const scaleName = getField(row, ['scale name']);
    const dataValue = optionalFiniteNumber(getField(row, ['data value']));
    const categoryValue = optionalFiniteNumber(getField(row, ['category']));
    if (!code || !elementId || !elementName || !scaleId || !scaleName ||
        dataValue === null || dataValue < 0 || dataValue > 100) return [];
    const recommendSuppress = getField(row, ['recommend suppress']).toUpperCase() === 'Y';
    const notRelevant = getField(row, ['not relevant']).toUpperCase() === 'Y';
    return [{
      code,
      domain,
      elementId,
      elementName,
      scaleId,
      scaleName,
      category: categoryValue !== null && Number.isInteger(categoryValue) ? categoryValue : -1,
      dataValue,
      sampleSize: optionalFiniteNumber(getField(row, ['n'])),
      standardError: optionalFiniteNumber(getField(row, ['standard error'])),
      lowerCiBound: optionalFiniteNumber(getField(row, ['lower ci bound'])),
      upperCiBound: optionalFiniteNumber(getField(row, ['upper ci bound'])),
      recommendSuppress,
      notRelevant,
      dateUpdated: getField(row, ['date']) || null,
      domainSource: getField(row, ['domain source']) || null
    }];
  });
}

interface OnetEducationCategoryRow {
  elementId: string;
  scaleId: string;
  category: number;
  description: string;
}

export function parseOnetEducationCategoryRows(csv: string): OnetEducationCategoryRow[] {
  return records(csv).flatMap((row) => {
    const elementId = getField(row, ['element id']);
    const scaleId = getField(row, ['scale id']).toUpperCase();
    const category = optionalFiniteNumber(getField(row, ['category']));
    const description = getField(row, ['category description']);
    if (!elementId || !scaleId || category === null || !Number.isInteger(category) || !description) return [];
    return [{ elementId, scaleId, category, description }];
  });
}

interface OnetWorkContextCategoryRow {
  elementId: string;
  scaleId: string;
  category: number;
  description: string;
}

export function parseOnetWorkContextCategoryRows(csv: string): OnetWorkContextCategoryRow[] {
  return records(csv).flatMap((row) => {
    const elementId = getField(row, ['element id']);
    const scaleId = getField(row, ['scale id']).toUpperCase();
    const category = optionalFiniteNumber(getField(row, ['category']));
    const description = getField(row, ['category description']);
    if (!elementId || !scaleId || category === null || !Number.isInteger(category) || !description) return [];
    return [{ elementId, scaleId, category, description }];
  });
}

export function parseOnetTaskRows(csv: string): Array<{ code: string; id: string; text: string; type: string }> {
  return records(csv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    id: getField(row, ['task id']),
    text: getField(row, ['task']),
    type: getField(row, ['task type']) || 'Core'
  })).filter((row) => row.code && row.id && row.text);
}

async function downloadOnet(url: string): Promise<string> {
  if (!ONET_FILES.includes(url as never)) throw new Error('Unknown O*NET download URL.');
  const response = await fetchPinnedPublic(url, { headers: { accept: 'text/csv' }, signal: AbortSignal.timeout(120000), redirect: 'error' });
  if (!response.ok) throw new Error('O*NET download failed with HTTP ' + response.status + '.');
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > 64 * 1024 * 1024) throw new Error('O*NET file exceeds the configured 64 MiB import limit.');
  const value = await response.text();
  if (Buffer.byteLength(value, 'utf8') > 64 * 1024 * 1024) throw new Error('O*NET file exceeds the configured 64 MiB import limit.');
  return value;
}

export async function syncOnetDatabase(): Promise<{
  occupations: number;
  titles: number;
  related: number;
  interests: number;
  jobZones: number;
  transferableSkills: number;
  softwareSkills: number;
  tasks: number;
  workValues: number;
  occupationEvidence: number;
  workActivities: number;
  educationCategories: number;
  workContextCategories: number;
}> {
  const [
    occupationCsv, titleCsv, relatedCsv, interestCsv, jobZoneCsv,
    transferableSkillCsv, softwareSkillCsv, taskCsv, abilitiesCsv,
    knowledgeCsv, essentialSkillsCsv, educationCsv, educationCategoriesCsv, workActivitiesCsv,
    workContextCsv, workContextCategoriesCsv, taskRatingsCsv, workValueCsv
  ] = await Promise.all(ONET_FILES.map(downloadOnet));
  if ([
    occupationCsv, titleCsv, relatedCsv, interestCsv, jobZoneCsv,
    transferableSkillCsv, softwareSkillCsv, taskCsv, abilitiesCsv,
    knowledgeCsv, essentialSkillsCsv, educationCsv, educationCategoriesCsv, workActivitiesCsv,
    workContextCsv, workContextCategoriesCsv, taskRatingsCsv, workValueCsv
  ].some((item) => !item)) {
    throw new Error('O*NET data download returned an incomplete file set.');
  }

  const occupations = records(occupationCsv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    title: getField(row, ['title']),
    description: getField(row, ['description'])
  })).filter((row) => row.code && row.title);
  const titles = records(titleCsv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    title: getField(row, ['job title', 'title']),
    primary: getField(row, ['title']),
    short: getField(row, ['short title'])
  })).filter((row) => row.code && row.title);
  const related = records(relatedCsv).map((row) => ({
    code: getField(row, ['o*net-soc code', 'onet-soc code']),
    related: getField(row, ['related o*net-soc code', 'related onet-soc code']),
    relatedTitle: getField(row, ['related title']),
    tier: getField(row, ['relatedness tier']).toLowerCase(),
    position: Number(getField(row, ['index']))
  })).filter((row) => row.code && row.related);
  const interestRows = parseOnetCareerInterestRows(interestCsv);
  const jobZoneRows = parseOnetJobZoneRows(jobZoneCsv);
  const transferableSkillRows = parseOnetTransferableSkillRows(transferableSkillCsv);
  const softwareSkillRows = parseOnetSoftwareSkillRows(softwareSkillCsv);
  const tasks = parseOnetTaskRows(taskCsv);
  const workValueRows = parseOnetWorkValueRows(workValueCsv);
  const educationCategoryRows = parseOnetEducationCategoryRows(educationCategoriesCsv);
  const workContextCategoryRows = parseOnetWorkContextCategoryRows(workContextCategoriesCsv);
  const occupationEvidence = [
    ...parseOnetOccupationEvidenceRows(abilitiesCsv, 'abilities'),
    ...parseOnetOccupationEvidenceRows(knowledgeCsv, 'knowledge'),
    ...parseOnetOccupationEvidenceRows(essentialSkillsCsv, 'essential-skills'),
    ...parseOnetOccupationEvidenceRows(educationCsv, 'education'),
    ...parseOnetOccupationEvidenceRows(workActivitiesCsv, 'work-activities'),
    ...parseOnetOccupationEvidenceRows(workContextCsv, 'work-context'),
    ...parseOnetOccupationEvidenceRows(taskRatingsCsv, 'task-ratings')
  ];

  if (
    occupations.length < 1000 || titles.length < 50000 || related.length < 15000 ||
    interestRows.length < 4000 || jobZoneRows.length < 800 ||
    transferableSkillRows.length < 15000 || softwareSkillRows.length < 20000 ||
    tasks.length < 15000 || workValueRows.length < 4000 ||
    occupationEvidence.length < 650000 || educationCategoryRows.length < 20 || workContextCategoryRows.length < 250
  ) {
    throw new Error('O*NET row-count validation failed; existing taxonomy and career data were not changed.');
  }

  const codes = new Set(occupations.map((item) => item.code));
  const validRelated = related.filter((item) => codes.has(item.code) && codes.has(item.related));
  const validInterests = interestRows.filter((item) => codes.has(item.code));
  const validJobZones = jobZoneRows.filter((item) => codes.has(item.code));
  const validTransferableSkills = transferableSkillRows.filter((item) => codes.has(item.code));
  const validSoftwareSkills = softwareSkillRows.filter((item) => codes.has(item.code));
  const validTasks = tasks.filter((item) => codes.has(item.code));
  const validWorkValues = workValueRows.filter((item) => codes.has(item.code));
  const validEvidence = occupationEvidence.filter((item) => codes.has(item.code));
  const evidenceCount = (domain: OnetOccupationEvidenceDomain) => validEvidence.filter((item) => item.domain === domain).length;
  const workActivities = validEvidence.filter((item) =>
    item.domain === 'work-activities' && item.scaleId === 'IM' &&
    item.category === -1 && !item.recommendSuppress && !item.notRelevant
  ).length;
  if (
    validInterests.length < 4000 || validJobZones.length < 800 ||
    validTransferableSkills.length < 15000 || validSoftwareSkills.length < 20000 ||
    validTasks.length < 15000 || validWorkValues.length < 4000 ||
    validEvidence.length < 650000 || workActivities < 30000 ||
    evidenceCount('abilities') < 90000 || evidenceCount('knowledge') < 58000 ||
    evidenceCount('essential-skills') < 17000 || evidenceCount('education') < 11000 ||
    evidenceCount('work-activities') < 70000 || evidenceCount('work-context') < 290000 ||
    evidenceCount('task-ratings') < 160000
  ) {
    throw new Error('O*NET evidence did not match enough occupation records; existing data was not changed.');
  }

  const client = getDatabase().sqlite;
  client.transaction(() => {
    client.prepare('DELETE FROM onet_work_context_categories').run();
    client.prepare('DELETE FROM onet_education_categories').run();
    client.prepare('DELETE FROM onet_occupation_evidence').run();
    client.prepare('DELETE FROM onet_related_occupations').run();
    client.prepare('DELETE FROM onet_job_titles').run();
    client.prepare('DELETE FROM onet_occupation_tasks').run();
    client.prepare('DELETE FROM onet_occupation_job_zones').run();
    client.prepare('DELETE FROM onet_occupation_transferable_skills').run();
    client.prepare('DELETE FROM onet_occupation_software_skills').run();
    client.prepare('DELETE FROM onet_work_values').run();
    client.prepare('DELETE FROM onet_career_interests').run();
    client.prepare('DELETE FROM onet_occupations').run();

    const addOccupation = client.prepare('INSERT INTO onet_occupations(code,title,description) VALUES(?,?,?)');
    for (const item of occupations) addOccupation.run(item.code, item.title, item.description);

    const addTitle = client.prepare('INSERT OR IGNORE INTO onet_job_titles(normalized_title,title,occupation_code) VALUES(?,?,?)');
    for (const item of titles) {
      const normalized = normalizeTitle(item.title);
      if (normalized) addTitle.run(normalized, item.title.slice(0, 250), item.code);
      const primary = normalizeTitle(item.primary);
      if (primary) addTitle.run(primary, item.primary.slice(0, 250), item.code);
      const short = normalizeTitle(item.short);
      if (short) addTitle.run(short, item.short.slice(0, 250), item.code);
    }

    const addRelated = client.prepare('INSERT OR IGNORE INTO onet_related_occupations(occupation_code,related_code,related_title,relatedness_tier,position) VALUES(?,?,?,?,?)');
    const positions = new Map<string, number>();
    const titleByCode = new Map(occupations.map((item) => [item.code, item.title]));
    for (const item of validRelated) {
      const fallbackPosition = (positions.get(item.code) ?? 0) + 1;
      positions.set(item.code, Math.max(fallbackPosition, Number.isFinite(item.position) ? item.position : 0));
      const position = Number.isInteger(item.position) && item.position > 0 ? item.position : fallbackPosition;
      if (position <= 20) addRelated.run(item.code, item.related, item.relatedTitle || titleByCode.get(item.related) || item.related, item.tier || 'supplemental', position);
    }

    const addInterest = client.prepare('INSERT INTO onet_career_interests(occupation_code,interest_code,interest_score) VALUES(?,?,?)');
    for (const item of validInterests) addInterest.run(item.code, item.interest, item.score);
    const addJobZone = client.prepare('INSERT INTO onet_occupation_job_zones(occupation_code,job_zone) VALUES(?,?)');
    for (const item of validJobZones) addJobZone.run(item.code, item.jobZone);
    const addTransferableSkill = client.prepare('INSERT OR REPLACE INTO onet_occupation_transferable_skills(occupation_code,element_id,skill_name,importance_score,level_score) VALUES(?,?,?,?,?)');
    for (const item of validTransferableSkills) addTransferableSkill.run(item.code, item.elementId, item.name, item.importanceScore, item.levelScore);
    const addSoftwareSkill = client.prepare('INSERT OR IGNORE INTO onet_occupation_software_skills(occupation_code,element_id,software_skill,hot_technology,in_demand) VALUES(?,?,?,?,?)');
    for (const item of validSoftwareSkills) addSoftwareSkill.run(item.code, item.elementId, item.name, item.hotTechnology ? 1 : 0, item.inDemand ? 1 : 0);
    const addTask = client.prepare('INSERT OR IGNORE INTO onet_occupation_tasks(occupation_code,task_id,task_text,task_type) VALUES(?,?,?,?)');
    for (const item of validTasks) addTask.run(item.code, item.id, item.text.slice(0, 2000), item.type.slice(0, 40));
    const addWorkValue = client.prepare('INSERT INTO onet_work_values(occupation_code,value_code,value_score) VALUES(?,?,?)');
    for (const item of validWorkValues) addWorkValue.run(item.code, item.value, item.score);

    const addEducationCategory = client.prepare('INSERT INTO onet_education_categories(element_id,scale_id,category,category_description) VALUES(?,?,?,?)');
    for (const item of educationCategoryRows) {
      addEducationCategory.run(item.elementId, item.scaleId, item.category, item.description);
    }

    const addWorkContextCategory = client.prepare('INSERT INTO onet_work_context_categories(element_id,scale_id,category,category_description) VALUES(?,?,?,?)');
    for (const item of workContextCategoryRows) {
      addWorkContextCategory.run(item.elementId, item.scaleId, item.category, item.description);
    }

    const addEvidence = client.prepare(
      'INSERT OR REPLACE INTO onet_occupation_evidence(occupation_code,domain,element_id,element_name,scale_id,scale_name,category,data_value,sample_size,standard_error,lower_ci_bound,upper_ci_bound,recommend_suppress,not_relevant,date_updated,domain_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    );
    for (const item of validEvidence) {
      addEvidence.run(
        item.code, item.domain, item.elementId, item.elementName, item.scaleId, item.scaleName,
        item.category, item.dataValue, item.sampleSize, item.standardError, item.lowerCiBound,
        item.upperCiBound, item.recommendSuppress ? 1 : 0, item.notRelevant ? 1 : 0,
        item.dateUpdated, item.domainSource
      );
    }
  })();

  onetOccupationSkillProfileCache.clear();
  client.prepare('DELETE FROM recommendation_cache').run();
  enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:onet-sync:' + randomUUID(), {}, 6);
  return {
    occupations: occupations.length,
    titles: titles.length,
    related: validRelated.length,
    interests: validInterests.length,
    jobZones: validJobZones.length,
    transferableSkills: validTransferableSkills.length,
    softwareSkills: validSoftwareSkills.length,
    tasks: validTasks.length,
    workValues: validWorkValues.length,
    occupationEvidence: validEvidence.length,
    workActivities,
    educationCategories: educationCategoryRows.length,
    workContextCategories: workContextCategoryRows.length
  };
}

function getOnetOccupation(title: string): { code: string; title: string } | null {
  const normalized = normalizeTitle(title); if (!normalized) return null;
  const client = getDatabase().sqlite;
  const exact = client.prepare('SELECT o.code,o.title FROM onet_job_titles t JOIN onet_occupations o ON o.code=t.occupation_code WHERE t.normalized_title=? LIMIT 1').get(normalized) as { code: string; title: string } | undefined;
  if (exact) return exact;
  const staticMatch = getStaticOnetOccupation(title);
  if (staticMatch) return { code: staticMatch.code, title: staticMatch.title };
  const parts = normalized.split(' ').filter((part) => part.length > 2); if (parts.length < 2) return null;
  const candidates = client.prepare('SELECT o.code,o.title,t.normalized_title FROM onet_job_titles t JOIN onet_occupations o ON o.code=t.occupation_code WHERE t.normalized_title LIKE ? LIMIT 40').all(parts.slice(0, 2).join(' ') + '%') as Array<{ code: string; title: string; normalized_title: string }>;
  let best: { code: string; title: string; score: number } | null = null; const set = new Set(parts);
  for (const item of candidates) { const other = item.normalized_title.split(' ').filter((part) => part.length > 2); const score = other.filter((part) => set.has(part)).length / Math.max(1, new Set([...set, ...other]).size); if (score > (best?.score ?? 0)) best = { code: item.code, title: item.title, score }; }
  return best && best.score >= 0.55 ? { code: best.code, title: best.title } : null;
}

export function getOnetRelatedOccupations(title: string, limit = 12) {
  const occupation = getOnetOccupation(title); if (!occupation) return [];
  return getDatabase().sqlite.prepare("SELECT related_code AS code,related_title AS title,relatedness_tier AS tier,position FROM onet_related_occupations WHERE occupation_code=? ORDER BY CASE lower(relatedness_tier) WHEN 'primary-short' THEN 0 WHEN 'primary-long' THEN 1 ELSE 2 END,position LIMIT ?")
    .all(occupation.code, clamp(Math.floor(limit), 1, 20)) as Array<{ code: string; title: string; tier: string; position: number }>;
}

type OnetOccupationSkillProfile = {
  occupationCode: string;
  occupationTitle: string;
  skills: Array<{ name: string; importanceScore: number; levelScore: number; kind: 'transferable' | 'software' }>;
};
const onetOccupationSkillProfileCache = new Map<string, OnetOccupationSkillProfile | null>();

export function getOnetOccupationSkillProfile(title: string, limit = 24): OnetOccupationSkillProfile | null {
  const titleKey = normalizeTitle(title);
  if (!titleKey) return null;
  const safeLimit = clamp(Number.isFinite(limit) ? Math.floor(limit) : 24, 1, 40);
  const cacheKey = titleKey + ':' + safeLimit;
  if (onetOccupationSkillProfileCache.has(cacheKey)) return onetOccupationSkillProfileCache.get(cacheKey) ?? null;
  const occupation = getOnetOccupation(title);
  if (!occupation) {
    onetOccupationSkillProfileCache.set(cacheKey, null);
    return null;
  }
  const occupationCacheKey = 'code:' + occupation.code + ':' + safeLimit;
  const cachedOccupation = onetOccupationSkillProfileCache.get(occupationCacheKey);
  if (cachedOccupation) {
    onetOccupationSkillProfileCache.set(cacheKey, cachedOccupation);
    return cachedOccupation;
  }
  const client = getDatabase().sqlite;
  const transferable = client.prepare(
    'SELECT skill_name AS name, importance_score AS importanceScore, level_score AS levelScore ' +
    'FROM onet_occupation_transferable_skills WHERE occupation_code = ? ' +
    'ORDER BY importance_score DESC, level_score DESC, skill_name COLLATE NOCASE LIMIT ?'
  ).all(occupation.code, safeLimit) as Array<{ name: string; importanceScore: number; levelScore: number }>;
  const software = client.prepare(
    'SELECT software_skill AS name, CASE WHEN in_demand = 1 THEN 5 WHEN hot_technology = 1 THEN 4 ELSE 3 END AS importanceScore, ' +
    '0 AS levelScore FROM onet_occupation_software_skills WHERE occupation_code = ? ' +
    'ORDER BY in_demand DESC, hot_technology DESC, software_skill COLLATE NOCASE LIMIT ?'
  ).all(occupation.code, safeLimit) as Array<{ name: string; importanceScore: number; levelScore: number }>;
  const unique = new Map<string, { name: string; importanceScore: number; levelScore: number; kind: 'transferable' | 'software' }>();
  for (const item of transferable) {
    const key = normalizeTitle(item.name);
    if (key) unique.set(key, { ...item, kind: 'transferable' });
  }
  for (const item of software) {
    const key = normalizeTitle(item.name);
    if (key && !unique.has(key)) unique.set(key, { ...item, kind: 'software' });
  }
  const skills = [...unique.values()]
    .toSorted((left, right) => right.importanceScore - left.importanceScore ||
      right.levelScore - left.levelScore || left.name.localeCompare(right.name))
    .slice(0, safeLimit);
  const profile = { occupationCode: occupation.code, occupationTitle: occupation.title, skills };
  if (onetOccupationSkillProfileCache.size >= 512) onetOccupationSkillProfileCache.clear();
  onetOccupationSkillProfileCache.set(cacheKey, profile);
  onetOccupationSkillProfileCache.set(occupationCacheKey, profile);
  return profile;
}
export function onetSimilarity(left: string, right: string): number {
  const a = getOnetOccupation(left), b = getOnetOccupation(right); if (!a || !b) return 0; if (a.code === b.code) return 1;
  const match = getDatabase().sqlite.prepare('SELECT relatedness_tier AS tier,position FROM onet_related_occupations WHERE occupation_code=? AND related_code=? LIMIT 1').get(a.code, b.code) as { tier: string; position: number } | undefined;
  if (!match) return 0;
  return match.tier.toLowerCase() === 'primary-short' ? Math.max(0.78, 0.94 - match.position * 0.025) : match.tier.toLowerCase() === 'primary-long' ? Math.max(0.62, 0.78 - (match.position - 5) * 0.025) : Math.max(0.35, 0.6 - (match.position - 10) * 0.02);
}

function host(value: string | null | undefined): string | null {
  if (!value) return null; try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.hostname.toLowerCase().replace(/^www\./, '') : null; } catch { return null; }
}
const PLATFORM_DOMAINS = ['greenhouse.io','lever.co','ashbyhq.com','smartrecruiters.com','workable.com','jobvite.com','icims.com','myworkdayjobs.com','bamboohr.com','successfactors.com'];

export function assessJobQuality(job: JobQualityInput): JobQualityAssessment {
  const description = (job.descriptionText ?? '').normalize('NFKC').toLowerCase(), signals: JobQualityAssessment['signals'] = [];
  const add = (code: string, severity: JobQualityAssessment['signals'][number]['severity'], message: string) => signals.push({ code, severity, message });
  const redFlags: Array<[RegExp, string, string]> = [
    [/\b(pay|payment)\s+to\s+(apply|interview|get hired|start work)\b|\bapplication\s+fee\b|\brecruitment\s+fee\b|\b(?:background|credit)\s+check\s+fee\b|\b(?:training|certification)\s+fee\s+(?:is\s+)?(?:required|due)\b|\bapplicants?\s+(?:must|required to)\s+pay\b.{0,60}\b(?:fee|check|training|certification)\b/, 'candidate_fee', 'Applicants are asked to pay an application, screening, or training fee.'],
    [/\b(?:you|applicants?|candidates?)\s+(?:must|will be asked to|are required to)\s+(?:wire|send|transfer|pay)\s+(?:money|funds|payment|bitcoin|crypto(?:currency)?)\b|\b(?:wire|send|transfer)\s+(?:money|funds|payment|bitcoin|crypto(?:currency)?)\s+to\s+(?:the\s+)?(?:employer|recruiter|company|hiring manager)\b|\bwestern union\b|\b(?:send|provide|pay with)\b.{0,40}\bgift cards?\b|\bgift cards?\b.{0,40}\b(?:as payment|to apply|for the fee)\b/, 'money_transfer', 'The listing asks applicants to send money, cryptocurrency, or gift cards.'],
    [/\b(cash|deposit)\s+(this|the|a)\s+check\b|\boverpayment\b|\brefund the difference\b/, 'fake_check', 'The listing contains a fake-check or overpayment pattern.'],
    [/\b(buy|purchase)\s+(your own|the required|our)\s+(equipment|laptop|computer)\s+from\s+us\b/, 'equipment_purchase', 'Applicants are directed to buy equipment from the recruiter.']
  ];
  for (const [pattern, code, message] of redFlags) if (pattern.test(description)) add(code, 'critical', message);
  if (/\b(?:before|prior to)\s+(?:an?\s+)?(?:interview|job offer|offer letter|hiring)\b[\s\S]{0,100}\b(?:ssn|social security(?: number)?|bank account|routing number|credit card|bank login)\b|\b(?:ssn|social security(?: number)?|bank account|routing number|credit card|bank login)\b[\s\S]{0,100}\b(?:before|prior to)\s+(?:an?\s+)?(?:interview|job offer|offer letter|hiring)\b/.test(description)) add('premature_sensitive_data','high','Sensitive identity or banking details are requested before an interview or job offer.');
  if (/\b(telegram|signal|whatsapp)\b/.test(description) && /\b(interview|application|recruiter|hiring)\b/.test(description)) add('off_platform_messaging','warning','Hiring communication is directed to an off-platform messaging account.');
  if (/\b(no experience required|no experience needed)\b/.test(description) && /\b(earn|salary|pay|income)\b/.test(description) && /\$\s?(?:\d{1,3}(?:,\d{3})+|\d{4,})\s*(?:per|\/)\s*(?:day|week)\b/.test(description)) add('unrealistic_compensation','high','No-experience claims are paired with unusually high advertised earnings.');
  if (!job.descriptionText?.trim()) add('missing_description','warning','No usable job description is available.');
  else if (job.descriptionText.trim().length < 180) add('short_description','info','The description is unusually short.');
  if (!job.locationText?.trim()) add('missing_location','info','No work location is specified.');
  if (job.payMinCents == null && job.payMaxCents == null) add('missing_pay','info','Compensation is not disclosed.');
  if (job.status === 'stale') add('stale_status','warning','The source marks this posting as stale.');
  if (job.lastVerifiedAt && Date.now() - Date.parse(job.lastVerifiedAt) > 45 * 86400000) add('old_verification','warning','The posting has not been checked recently.');
  if (job.postedAt && Date.now() - Date.parse(job.postedAt) > 90 * 86400000) add('old_posting','warning','The posting date is more than 90 days old.');
  if (/\b(independent contractor|1099)\b/.test(description) && /\b(employee benefits|paid vacation|health insurance)\b/.test(description)) add('worker_classification_conflict','warning','Confirm worker classification and the advertised benefits.');
  const sourceHost = host(job.sourceUrl), applyHost = host(job.applyUrl);
  const platform = [sourceHost, applyHost].some((value) => value && PLATFORM_DOMAINS.some((domain) => value === domain || value.endsWith('.' + domain)));
  let sourceAssurance: JobQualityAssessment['sourceAssurance'] = platform ? 'platform_host' : 'unverified';
  if (!platform && sourceHost && applyHost) {
    sourceAssurance = sourceHost === applyHost || sourceHost.endsWith('.' + applyHost) || applyHost.endsWith('.' + sourceHost) ? 'domain_consistent' : 'domain_mismatch';
    if (sourceAssurance === 'domain_mismatch') add('source_apply_domain_mismatch','warning','The posting and application links use different registrable domains.');
  }
  if (!applyHost) add('missing_apply_url','warning','A direct application destination is not available.');
  const contactEmails = [...description.matchAll(/[\w.+-]+@([a-z0-9.-]+\.[a-z]{2,})/gi)].map((match) => (match[1] ?? '').toLocaleLowerCase('en-US'));
  const freeMailDomains = new Set(['gmail.com','googlemail.com','yahoo.com','yahoo.co.uk','outlook.com','hotmail.com','live.com','icloud.com','me.com','proton.me','protonmail.com','aol.com']);
  if (contactEmails.some((domain) => freeMailDomains.has(domain))) {
    add('consumer_email_contact','warning','A recruiting contact uses a consumer email provider. Verify the sender through the employer’s official website before sharing personal information.');
  }
  if (!platform && applyHost) {
    const genericEmployerTokens = new Set(['inc','llc','ltd','limited','corp','corporation','company','co','plc','gmbh']);
    const employerTokens = job.employerName.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).filter((token) => token.length >= 3 && !genericEmployerTokens.has(token));
    const hostTokens = new Set(applyHost.split('.').flatMap((part) => part.split(/[^a-z0-9]+/)).filter((token) => token.length >= 3));
    if (employerTokens.length && !employerTokens.some((token) => hostTokens.has(token))) {
      add('employer_apply_host_unmatched','warning','The application host does not visibly match the employer name. Confirm that the destination is linked from the employer’s official careers site.');
    }
  }
  const critical = signals.some((item) => item.severity === 'critical'), high = signals.some((item) => item.severity === 'high');
  const warnings = signals.filter((item) => item.severity === 'warning').length, info = signals.filter((item) => item.severity === 'info').length;
  const score = clamp(100 - signals.reduce((sum, item) => sum + (item.severity === 'critical' ? 38 : item.severity === 'high' ? 24 : item.severity === 'warning' ? 11 : 3), 0) + (platform ? 4 : sourceAssurance === 'domain_consistent' ? 3 : 0), 0, 100);
  const riskLevel = critical ? 'critical' : high || warnings >= 3 ? 'high' : warnings || info >= 3 ? 'elevated' : 'low';
  const contentHash = digest([job.title,job.employerName,job.descriptionText ?? '',job.locationText ?? '',job.applyUrl ?? '',job.sourceUrl ?? '',String(job.payMinCents ?? ''),String(job.payMaxCents ?? '')].join('\n'));
  return { score, riskLevel, sourceAssurance, signals, contentHash };
}

export function assessStoredJobQuality(jobId: string): JobQualityAssessment | null {
  const client = getDatabase().sqlite;
  const job = client.prepare("SELECT j.id,j.title,j.employer_name AS employerName,j.description_text AS descriptionText,j.location_text AS locationText,j.pay_min_cents AS payMinCents,j.pay_max_cents AS payMaxCents,j.currency,j.posted_at AS postedAt,j.first_seen_at AS firstSeenAt,j.last_seen_at AS lastSeenAt,j.last_verified_at AS lastVerifiedAt,j.status,COALESCE(j.manual_url,(SELECT source_url FROM job_source_records WHERE job_posting_id=j.id ORDER BY retrieved_at DESC LIMIT 1),(SELECT source_url FROM custom_feed_job_records WHERE job_posting_id=j.id ORDER BY retrieved_at DESC LIMIT 1),(SELECT source_url FROM federated_job_records WHERE job_posting_id=j.id ORDER BY last_synced_at DESC LIMIT 1)) AS sourceUrl,COALESCE((SELECT apply_url FROM job_source_records WHERE job_posting_id=j.id ORDER BY retrieved_at DESC LIMIT 1),(SELECT apply_url FROM custom_feed_job_records WHERE job_posting_id=j.id ORDER BY retrieved_at DESC LIMIT 1),(SELECT apply_url FROM federated_job_records WHERE job_posting_id=j.id ORDER BY last_synced_at DESC LIMIT 1),j.manual_url) AS applyUrl FROM job_postings j WHERE j.id=?").get(jobId) as JobQualityInput | undefined;
  if (!job) return null;
  const assessment = assessJobQuality(job), now = isoNow();
  client.prepare('INSERT INTO recommendation_job_quality(job_posting_id,quality_score,risk_level,source_assurance,signals_json,content_hash,assessed_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(job_posting_id) DO UPDATE SET quality_score=excluded.quality_score,risk_level=excluded.risk_level,source_assurance=excluded.source_assurance,signals_json=excluded.signals_json,content_hash=excluded.content_hash,assessed_at=excluded.assessed_at')
    .run(jobId, assessment.score, assessment.riskLevel, assessment.sourceAssurance, JSON.stringify(assessment.signals), assessment.contentHash, now);
  return assessment;
}

export function assessJobQualityBatch(limit = 100) {
  const candidates = getDatabase().sqlite.prepare("SELECT j.id FROM job_postings j LEFT JOIN recommendation_job_quality q ON q.job_posting_id=j.id WHERE q.job_posting_id IS NULL OR q.assessed_at<j.last_seen_at ORDER BY COALESCE(q.assessed_at,'') LIMIT ?").all(clamp(Math.floor(limit), 1, 500)) as Array<{ id: string }>;
  const counts = { scanned: candidates.length, critical: 0, high: 0, elevated: 0, low: 0 };
  for (const item of candidates) { const result = assessStoredJobQuality(item.id); if (result) counts[result.riskLevel] += 1; }
  if (counts.scanned) {
    getDatabase().sqlite.prepare('DELETE FROM recommendation_cache').run();
    enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:quality:' + randomUUID(),{},4);
  }
  return counts;
}

export function resetRecommendationSignals(scope: 'behavior' | 'feedback' | 'all'): void {
  const client = getDatabase().sqlite;
  const now = isoNow();
  client.prepare("UPDATE recommendation_signal_state SET behavior_reset_at=CASE WHEN ? IN ('behavior','all') THEN ? ELSE behavior_reset_at END,feedback_reset_at=CASE WHEN ? IN ('feedback','all') THEN ? ELSE feedback_reset_at END,updated_at=? WHERE id=1").run(scope, now, scope, now, now);
  client.prepare("UPDATE recommendation_model_state SET coefficients_json='{}',training_samples=0,positive_samples=0,negative_samples=0,evaluation_json='{}',trained_at=NULL,updated_at=? WHERE id=1").run(now);
  client.prepare('UPDATE job_matches SET scoring_version=0').run();
  client.prepare('DELETE FROM recommendation_cache').run();
  semanticWeightEstimateCache = null;
  enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:reset:' + now,{},10);
}

export function getRecommendationSignalState() {
  const row = getDatabase().sqlite.prepare('SELECT behavior_reset_at,feedback_reset_at FROM recommendation_signal_state WHERE id=1').get() as { behavior_reset_at: string | null; feedback_reset_at: string | null } | undefined;
  return { behaviorResetAt: row?.behavior_reset_at ?? null, feedbackResetAt: row?.feedback_reset_at ?? null };
}

const FEATURE_KEYS = ['relevance','qualification','freshness','pay','commute','company','quality','semantic','occupation'] as const;
const sigmoid = (value: number) => value >= 0 ? 1 / (1 + Math.exp(-Math.min(35,value))) : Math.exp(Math.max(-35,value)) / (1 + Math.exp(Math.max(-35,value)));

export interface RankingTrainingResult {
  ready: boolean; modelVersion: number; trainingSamples: number; validationSamples: number;
  positiveSamples: number; negativeSamples: number;
  metrics: { precisionAtK: number | null; recallAtK: number | null; ndcgAtK: number | null; mrr: number | null; brierScore: number | null; expectedCalibrationError: number | null };
  reason: string;
}

function averageFiniteMetric(values: readonly (number | null)[]): number | null {
  const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

export function trainRecommendationRankingModel(): RankingTrainingResult {
  const client = getDatabase().sqlite;
  const signalState = getRecommendationSignalState();
  const behaviorResetAt = signalState.behaviorResetAt ?? '0000-01-01T00:00:00.000Z';
  const feedbackResetAt = signalState.feedbackResetAt ?? '0000-01-01T00:00:00.000Z';
  const rows = client.prepare(`
    WITH labeled_outcomes AS (
      SELECT e.id,COALESCE(e.session_id,e.id) AS sessionId,e.feature_vector_json AS features,
        o.label,o.weight,o.occurred_at AS occurredAt,
        ROW_NUMBER() OVER(PARTITION BY e.id ORDER BY o.occurred_at DESC) AS outcome_rank
      FROM recommendation_events e
      JOIN recommendation_outcomes o ON o.recommendation_event_id=e.id
      WHERE e.event_type='impression' AND e.feature_vector_json<>'{}' AND o.label IN (-1,1)
        AND (
          (o.outcome_type IN ('saved','applied','assessment','interview_requested','interview_scheduled','offer')
            AND o.occurred_at>=? AND e.created_at>=?)
          OR
          (o.outcome_type IN ('hidden','not_interested','low_quality')
            AND o.occurred_at>=? AND e.created_at>=?)
        )
    )
    SELECT id,sessionId,features,label,weight,occurredAt
    FROM labeled_outcomes WHERE outcome_rank=1
    ORDER BY occurredAt,id
  `).all(behaviorResetAt,behaviorResetAt,feedbackResetAt,feedbackResetAt) as Array<{ id: string; sessionId: string; features: string; label: number; weight: number; occurredAt: string }>;
  const state = client.prepare('SELECT model_version,trained_at,evaluation_json,training_samples FROM recommendation_model_state WHERE id=1').get() as { model_version: number; trained_at: string | null; evaluation_json: string; training_samples: number };
  const positiveSamples = rows.filter((row) => row.label === 1).length;
  const negativeSamples = rows.filter((row) => row.label === -1).length;
  const newestOutcomeAt = rows[rows.length - 1]?.occurredAt ?? null;
  if (state.trained_at && newestOutcomeAt && state.trained_at > newestOutcomeAt) {
    let metrics = { precisionAtK: null as number | null, recallAtK: null as number | null, ndcgAtK: null as number | null, mrr: null as number | null, brierScore: null as number | null, expectedCalibrationError: null as number | null };
    try { metrics = { ...metrics, ...JSON.parse(state.evaluation_json) as typeof metrics }; } catch { /* Return empty stored evaluation if it is malformed. */ }
    return {
      ready: state.training_samples >= 50,
      modelVersion: state.model_version,
      trainingSamples: state.training_samples,
      validationSamples: 0,
      positiveSamples,
      negativeSamples,
      metrics,
      reason: 'The current model already includes every eligible attributed outcome.'
    };
  }
  const empty = { precisionAtK: null, recallAtK: null, ndcgAtK: null, mrr: null, brierScore: null, expectedCalibrationError: null };
  if (rows.length < 50 || positiveSamples < 10 || negativeSamples < 10) return {
    ready: false, modelVersion: state.model_version, trainingSamples: rows.length, validationSamples: 0,
    positiveSamples, negativeSamples, metrics: empty,
    reason: 'Training needs at least 50 attributed impressions, including 10 positive and 10 negative labels.'
  };
  const sessions = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = sessions.get(row.sessionId) ?? [];
    group.push(row);
    sessions.set(row.sessionId, group);
  }
  const orderedSessions = [...sessions.values()].toSorted((a, b) => (a[a.length - 1]?.occurredAt ?? '').localeCompare(b[b.length - 1]?.occurredAt ?? ''));
  if (orderedSessions.length < 5) return {
    ready: false, modelVersion: state.model_version, trainingSamples: rows.length, validationSamples: 0,
    positiveSamples, negativeSamples, metrics: empty,
    reason: 'At least five distinct recommendation sessions are required for a leakage-safe temporal holdout.'
  };
  const split = clamp(Math.floor(orderedSessions.length * 0.8), 1, orderedSessions.length - 1);
  const train = orderedSessions.slice(0, split).flat();
  const validation = orderedSessions.slice(split).flat();
  const parse = (row: typeof rows[number]) => {
    let data: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(row.features);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch { /* Invalid historical vectors are parsed as zero-valued samples. */ }
    return {
      sessionId: row.sessionId,
      x: FEATURE_KEYS.map((key) => clamp(Number(data[key] ?? 0), 0, 1)),
      y: row.label === 1 ? 1 : 0,
      weight: clamp(row.weight, 0.1, 10),
      date: row.occurredAt
    };
  };
  const samples = train.map(parse);
  const held = validation.map(parse);
  const trainingPairs = buildPairwiseRankingPairs(samples.map((sample) => ({
    sessionId: sample.sessionId,
    features: sample.x,
    relevant: sample.y === 1,
    weight: sample.weight
  })));
  if (trainingPairs.length < 50) return {
    ready: false, modelVersion: state.model_version, trainingSamples: rows.length, validationSamples: validation.length,
    positiveSamples, negativeSamples, metrics: empty,
    reason: 'Pairwise training needs at least 50 positive-versus-negative comparisons from the same recommendation sessions.'
  };
  let coefficients = Array(FEATURE_KEYS.length + 1).fill(0) as number[];
  for (let epoch = 0; epoch < 1200; epoch += 1) {
    const gradient = Array(coefficients.length).fill(0) as number[];
    let weightSum = 0;
    for (const pair of trainingPairs) {
      const difference = pair.preferred.features.map((value, index) => {
        const rejectedValue = pair.rejected.features[index];
        if (rejectedValue === undefined) throw new Error('Pairwise recommendation feature vectors are not aligned.');
        return value - rejectedValue;
      });
      const margin = difference.reduce((sum, value, index) => {
        const coefficient = coefficients[index + 1];
        if (coefficient === undefined) throw new Error('Pairwise recommendation coefficients are incomplete.');
        return sum + value * coefficient;
      }, 0);
      const error = (sigmoid(margin) - 1) * pair.weight;
      for (let index = 0; index < difference.length; index += 1) {
        const differenceValue = difference[index];
        const gradientIndex = index + 1;
        if (differenceValue === undefined) throw new Error('Pairwise recommendation feature difference is missing.');
        gradient[gradientIndex] = (gradient[gradientIndex] ?? 0) + error * differenceValue;
      }
      weightSum += pair.weight;
    }
    for (let index = 1; index < coefficients.length; index += 1) {
      const coefficient = coefficients[index];
      if (coefficient === undefined) throw new Error('Pairwise recommendation coefficient is missing.');
      gradient[index] = (gradient[index] ?? 0) + 0.06 * coefficient;
    }
    coefficients[0] = 0;
    for (let index = 1; index < coefficients.length; index += 1) {
      const coefficient = coefficients[index];
      const gradientValue = gradient[index];
      if (coefficient === undefined || gradientValue === undefined) {
        throw new Error('Pairwise recommendation training state is incomplete.');
      }
      coefficients[index] = clamp(coefficient - 0.08 * gradientValue / Math.max(1, weightSum), -6, 6);
    }
  }
  const intercept = coefficients[0];
  if (intercept === undefined) throw new Error('Pairwise recommendation intercept is missing.');
  const predictions = held.map((sample) => ({
    sessionId: sample.sessionId,
    score: intercept + sample.x.reduce((sum, value, index) => {
      const coefficient = coefficients[index + 1];
      if (coefficient === undefined) throw new Error('Pairwise recommendation coefficient is missing.');
      return sum + value * coefficient;
    }, 0),
    actual: sample.y
  }));
  const sessionGroups = new Map<string, typeof predictions>();
  for (const prediction of predictions) {
    const group = sessionGroups.get(prediction.sessionId) ?? [];
    group.push(prediction);
    sessionGroups.set(prediction.sessionId, group);
  }
  const sessionMetrics = [...sessionGroups.values()].map((group) => {
    const ranked = group.toSorted((a, b) => b.score - a.score);
    const k = Math.min(10, ranked.length);
    const positives = ranked.filter((item) => item.actual === 1).length;
    const relevant = ranked.slice(0, k).filter((item) => item.actual === 1).length;
    const dcg = ranked.slice(0, k).reduce((sum, item, index) => sum + item.actual / Math.log2(index + 2), 0);
    const ideal = Array.from({ length: Math.min(k, positives) }, (_, index) => 1 / Math.log2(index + 2)).reduce((sum, value) => sum + value, 0);
    const firstRelevant = ranked.findIndex((item) => item.actual === 1);
    return {
      precisionAtK: k ? relevant / k : 0,
      recallAtK: positives ? relevant / positives : null,
      ndcgAtK: ideal ? dcg / ideal : null,
      mrr: firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0
    };
  });
  const brierScore = null;
  const expectedCalibrationError = null;
  const metrics = {
    precisionAtK: averageFiniteMetric(sessionMetrics.map((item) => item.precisionAtK)),
    recallAtK: averageFiniteMetric(sessionMetrics.map((item) => item.recallAtK)),
    ndcgAtK: averageFiniteMetric(sessionMetrics.map((item) => item.ndcgAtK)),
    mrr: averageFiniteMetric(sessionMetrics.map((item) => item.mrr)),
    brierScore,
    expectedCalibrationError
  };
  const version = state.model_version + 1;
  const now = isoNow();
  const model = JSON.stringify({ keys: FEATURE_KEYS, values: coefficients, intercept: coefficients[0], l2: 0.06, trainedAt: now });
  const evaluation = JSON.stringify({
    ...metrics,
    sessions: sessionGroups.size,
    temporalSplitAt: validation[0]?.occurredAt ?? null
  });
  client.transaction(() => {
    client.prepare('UPDATE recommendation_model_state SET model_version=?,coefficients_json=?,training_samples=?,positive_samples=?,negative_samples=?,evaluation_json=?,trained_at=?,updated_at=? WHERE id=1')
      .run(version, model, rows.length, positiveSamples, negativeSamples, evaluation, now, now);
    client.prepare('INSERT INTO recommendation_model_evaluations(id,model_version,training_samples,validation_samples,metrics_json,created_at) VALUES(?,?,?,?,?,?)')
      .run(randomUUID(), version, train.length, validation.length, evaluation, now);
  })();
  client.prepare('DELETE FROM recommendation_cache').run();
  return {
    ready: true, modelVersion: version, trainingSamples: train.length, validationSamples: validation.length,
    positiveSamples, negativeSamples, metrics,
    reason: 'Pairwise ranking trained on same-session save, apply, and hide comparisons; hard exclusions remain in deterministic matching. Evaluation uses a later-session holdout.'
  };
}

let semanticWeightEstimateCache: { expiresAt: number; value: ReturnType<typeof estimateLearnedSemanticWeight> } | null = null;

export function getSemanticWeightEstimate() {
  if (semanticWeightEstimateCache && semanticWeightEstimateCache.expiresAt > Date.now()) return semanticWeightEstimateCache.value;
  const rows = getDatabase().sqlite.prepare(`
    WITH outcomes AS (
      SELECT e.feature_vector_json AS features,o.label,o.outcome_type AS outcomeType,o.occurred_at AS occurredAt,
        ROW_NUMBER() OVER (PARTITION BY e.id ORDER BY o.occurred_at DESC,o.id DESC) AS outcome_rank
      FROM recommendation_events e
      JOIN recommendation_outcomes o ON o.recommendation_event_id=e.id
      WHERE e.event_type='impression'
        AND o.label IN (-1,1)
        AND o.outcome_type IN ('saved','applied','hidden','not_interested','low_quality')
        AND e.feature_vector_json <> '{}'
    )
    SELECT features,label,outcomeType FROM outcomes WHERE outcome_rank=1
    ORDER BY occurredAt DESC LIMIT 2000
  `).all() as Array<{ features: string; label: number; outcomeType: string }>;
  const samples: SemanticFeedbackSample[] = [];
  for (const row of rows) {
    try {
      const parsed: unknown = JSON.parse(row.features);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const similarity = (parsed as Record<string, unknown>).semantic;
      if (typeof similarity !== 'number' || !Number.isFinite(similarity)) continue;
      if (row.label !== -1 && row.label !== 1) continue;
      if (!['saved','applied','hidden','not_interested','low_quality'].includes(row.outcomeType)) continue;
      samples.push({
        similarity: Math.max(0,Math.min(1,similarity)),
        label: row.label,
        outcome: row.outcomeType as SemanticFeedbackSample['outcome']
      });
    } catch { /* Ignore malformed historical feature snapshots. */ }
  }
  const value = estimateLearnedSemanticWeight(samples,15);
  semanticWeightEstimateCache = { expiresAt: Date.now() + 60_000, value };
  return value;
}

export function getRecommendationModel() {
  const row = getDatabase().sqlite.prepare('SELECT model_version,coefficients_json,training_samples,trained_at FROM recommendation_model_state WHERE id=1').get() as { model_version: number; coefficients_json: string; training_samples: number; trained_at: string | null };
  let parsed: { keys?: string[]; values?: number[] } = {};
  try { parsed = JSON.parse(row.coefficients_json) as typeof parsed; } catch { /* Deterministic scoring remains active. */ }
  const coefficients: Record<string,number> = {};
  for (let index=0; index<(parsed.keys?.length ?? 0); index+=1) { const key=parsed.keys?.[index], value=parsed.values?.[index+1]; if (key && typeof value==='number' && Number.isFinite(value)) coefficients[key]=value; }
  let evaluation: Record<string, number | null> = {};
  try { evaluation = JSON.parse((getDatabase().sqlite.prepare('SELECT evaluation_json FROM recommendation_model_state WHERE id=1').get() as { evaluation_json: string }).evaluation_json) as Record<string, number | null>; } catch { /* No offline evaluation is available yet. */ }
  return { version: row.model_version, coefficients: { ...coefficients, intercept: Number(parsed.values?.[0] ?? 0) }, ready: Boolean(row.trained_at) && row.training_samples>=50, samples: row.training_samples, trainedAt: row.trained_at, evaluation, semanticCalibration: getSemanticWeightEstimate() };
}

export function getRecommendationPlatformAnalytics(days = 30) {
  const client = getDatabase().sqlite;
  const start = new Date(Date.now() - clamp(days, 1, 365) * 86400000).toISOString();
  const totals = client.prepare("SELECT (SELECT COUNT(*) FROM recommendation_events WHERE event_type='impression' AND created_at>=?) AS impressions,(SELECT COUNT(*) FROM recommendation_events WHERE event_type='click' AND created_at>=?) AS clicks,(SELECT COUNT(*) FROM recommendation_outcomes WHERE outcome_type='saved' AND occurred_at>=?) AS saves,(SELECT COUNT(*) FROM recommendation_outcomes WHERE outcome_type='applied' AND occurred_at>=?) AS applications,(SELECT COUNT(*) FROM recommendation_outcomes WHERE outcome_type IN ('assessment','interview_requested','interview_scheduled') AND occurred_at>=?) AS interviews,(SELECT COUNT(*) FROM recommendation_outcomes WHERE outcome_type='offer' AND occurred_at>=?) AS offers,(SELECT COUNT(*) FROM recommendation_outcomes WHERE outcome_type IN ('not_interested','low_quality') AND occurred_at>=?) AS negatives").get(start,start,start,start,start,start,start) as Record<string,number|null>;
  const sections = client.prepare("SELECT e.section,COUNT(DISTINCT CASE WHEN e.event_type='impression' THEN e.id END) AS impressions,COUNT(DISTINCT CASE WHEN e.event_type='click' THEN e.id END) AS clicks,COUNT(DISTINCT CASE WHEN o.outcome_type='saved' THEN o.id END) AS saves,COUNT(DISTINCT CASE WHEN o.outcome_type='applied' THEN o.id END) AS applications FROM recommendation_events e LEFT JOIN recommendation_outcomes o ON o.recommendation_event_id=e.id AND o.occurred_at>=? WHERE e.created_at>=? GROUP BY e.section ORDER BY impressions DESC,clicks DESC LIMIT 20").all(start,start) as Array<{section:string;impressions:number;clicks:number;saves:number;applications:number}>;
  const impressions=Number(totals.impressions??0), clicks=Number(totals.clicks??0), saves=Number(totals.saves??0), applications=Number(totals.applications??0);
  return {
    windowDays:clamp(days,1,365),impressions,clicks,saves,applications,
    interviews:Number(totals.interviews??0),offers:Number(totals.offers??0),negativeFeedback:Number(totals.negatives??0),
    clickThroughRate:impressions?clicks/impressions:null,saveRate:impressions?saves/impressions:null,
    applicationRate:impressions?applications/impressions:null,
    interviewRate:impressions?Number(totals.interviews??0)/impressions:null,
    offerRate:impressions?Number(totals.offers??0)/impressions:null,
    sections:sections.map((item)=>({section:item.section,impressions:Number(item.impressions),clicks:Number(item.clicks),saves:Number(item.saves),applications:Number(item.applications),ctr:item.impressions?item.clicks/item.impressions:null,applicationRate:item.impressions?item.applications/item.impressions:null}))
  };
}

export function getRecommendationCache<T>(key:string):T|null {
  const row=getDatabase().sqlite.prepare('SELECT payload_json FROM recommendation_cache WHERE cache_key=? AND expires_at>?').get(key,isoNow()) as {payload_json:string}|undefined;
  if(!row)return null; try{return JSON.parse(row.payload_json) as T;}catch{return null;}
}
export function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  if (left.length !== right.length || !left.length) return 0;
  let dot = 0, leftNorm = 0, rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  const denominator = Math.sqrt(leftNorm * rightNorm);
  return denominator > 0 ? clamp(dot / denominator, -1, 1) : 0;
}

export function setRecommendationCache(key:string,value:unknown,ttlMs=60000):void {
  if(!key||key.length>160)return; const payload=JSON.stringify(value); if(payload.length>4*1024*1024)return;
  const now=Date.now(),timestamp=new Date(now).toISOString();
  const db=getDatabase().sqlite;
  db.prepare('INSERT INTO recommendation_cache(cache_key,payload_json,expires_at,created_at) VALUES(?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET payload_json=excluded.payload_json,expires_at=excluded.expires_at,created_at=excluded.created_at').run(key,payload,new Date(now+clamp(ttlMs,1000,86400000)).toISOString(),timestamp);
  db.prepare('DELETE FROM recommendation_cache WHERE expires_at<?').run(timestamp);
}
