// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, randomUUID } from 'node:crypto';
import { isBrowserChannel, type BrowserChannel } from '#lib/browser-channel.js';
import { normalizeJobDescription, parseJobContent } from '#lib/job-content.js';
import { createBehaviorProfile, scoreStructuredJobMatch, sanitizeMatchScoringSignals, type BehaviorProfile, type CandidateEvidence, type MatchScoringSignal, type MatchingPreferences, type RequirementMatch } from './job-matching.js';
import { listStructuredResumeEntries } from './structured-resume.js';
import { getUsdRates, refreshExchangeRates } from './exchange-rates.js';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { getDatabase } from './db/index.js';
import { clusterSourceKey } from './cluster.js';
import { recordLocalJobDeletionTombstone, recordLocalSourceDeletionTombstone } from './federated-job-tombstones.js';
import { distanceFromSearchOrigin, isRemoteLocation, nearbyUsPostalCodes, resolveLocationCoordinates, resolveSearchOrigin } from './geo.js';
import { isSafeJobUrl, type RemoteJob, type SourceConfig } from './sources.js';
import { fetchSourceJobs } from './source-adapters.js';
import { assertSourceCapabilities, ensureSourceAccessPolicy, getSourceAccessDefaults, requiresSourceAccessPolicy, SourcePermissionError } from './source-access.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { fetchCustomFeedJobs, listEnabledCustomFeeds, recordCustomFeedCheck, type CustomFeed } from './custom-feeds.js';
import { createUserNotification } from './notifications.js';
import { recordProgressEvent } from './gamification.js';
import { applyPluginsToStoredJobs, evaluateJobPlugins } from './plugins.js';
import { classifyStoredJobs, getJobCategoryIds } from './categories.js';
import {
  adjacentSkillTerms,
  rankRecommendations,
  type RecommendationFeedback,
  type RecommendationFocus,
  type RecommendationJob,
  type RecommendationProfile,
  type RecommendationSection,
  type RecommendationFeedbackReason
} from './recommendations.js';
import { assessStoredJobQuality, enqueueRecommendationTask, getRecommendationCache, getRecommendationModel, getRecommendationSignalState, getSemanticWeightEstimate, setRecommendationCache, getOnetRelatedOccupations, getOnetOccupationSkillProfile, type JobQualityAssessment } from './recommendation-platform.js';
import { getSemanticRecommendationCandidates } from './recommendation-embeddings.js';
import { reciprocalRankFusion } from './local-ai-intelligence.js';
import { detectEmployerBoardFromUrl } from './source-discovery.js';
import { recordEmployerDiscoveryFromJobPosting } from './employer-discovery.js';
import { acknowledgePublicPageCrawl } from './public-pages.js';
import { parseRemoteRegion, isRemoteRegionAllowed, isLikelyStale, employerSourcePriority, type HideFeedbackReason } from './discovery-intelligence.js';
import { parseCompensationRange } from './pay.js';
import { getDefaultApplicationFollowUpAt } from './application-workflow-preferences.js';
import { captureAppliedResumeVariant } from './application-outcome-snapshot.js';

export interface SearchPreferences extends MatchingPreferences {
  locationLabel: string;
  postalCode: string | null;
  remoteRegionPreference?: 'any' | 'us-only';
  includeGovernmentJobs?: boolean;
  recommendationFocus?: RecommendationFocus;
  includeStretchRoles?: boolean;
  recommendationExplorationPercent?: number;
  recommendationRelevanceWeight?: number;
  recommendationQualificationWeight?: number;
  recommendationPayWeight?: number;
  recommendationCommuteWeight?: number;
  recommendationFreshnessWeight?: number;
  recommendationCompanyWeight?: number;
  recommendationQualityWeight?: number;
  recommendationBehaviorDecayDays?: number;
  recommendationFeedbackDecayDays?: number;
  recommendationMaxPerCompany?: number;
  recommendationMaxPerSource?: number;
  recommendationExplorationStrategy?: 'balanced' | 'adjacent-careers' | 'new-employers' | 'skill-expansion';
  recommendationSemanticEnabled?: boolean;
  recommendationQualityTolerance?: 'strict' | 'balanced' | 'inclusive';
  autoTailorApplications?: boolean;
  browserHeadless?: boolean;
  browserChannel?: BrowserChannel;
  browserTorEnabled?: boolean;
  browserTorPort?: number;
  browserDebugEnabled?: boolean;
  autoUseReviewedApplicationAnswers?: boolean;
  marketDataRefreshHours?: number;
  marketDataProvider?: 'bls' | 'world-bank';
  marketDataScope?: 'world' | 'country';
  marketDataCountryCode?: string;
  sessionIdleTimeoutMinutes?: number;
  vaultIdleTimeoutMinutes?: number;
}

export interface StoredPreferences extends SearchPreferences {}

export interface ScoredJob {
  score: number;
  breakdown: Record<string, number>;
  reasons: string[];
  excluded: boolean;
  exclusionReason: string | null;
  requirementMatches: RequirementMatch[];
}

export interface SourceListItem {
  id: string;
  kind: SourceConfig['kind'];
  displayName: string;
  identifier: string;
  enabled: boolean;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
}

interface SourceHealthHistoryItem {
  id: number;
  searchRunId: string | null;
  status: 'success' | 'failure';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  jobsReturned: number;
  jobsDiscovered: number;
  jobsFetched: number;
  jobsParsed: number;
  jobsStored: number;
  jobsDeduplicated: number;
  jobsExcluded: number;
  rejectedJobs: number;
  exclusionReasons: Array<{ reason: string; count: number }>;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface SourceHealthHistoryPage {
  events: SourceHealthHistoryItem[];
  hasMore: boolean;
}

export interface JobMatchSummary {
  totalPostings: number;
  matchedPostings: number;
  visiblePostings: number;
  dismissedPostings: number;
  excludedPostings: number;
  unscoredPostings: number;
  exclusionReasons: Array<{ reason: string; count: number }>;
}

interface JobSourceDetail {
  sourceId: string;
  name: string;
  url: string | null;
  applyUrl: string | null;
  retrievedAt: string;
}

export interface JobListItem {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  employmentType: string | null;
  workArrangement: string | null;
  payMinCents: number | null;
  payMaxCents: number | null;
  payPeriod: string | null;
  currency: string | null;
  distanceMiles: number | null;
  descriptionText: string | null;
  manualUrl: string | null;
  postedAt: string | null;
  status: 'active' | 'stale' | 'closed' | 'unknown';
  likelyStale?: boolean;
  repostCount?: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastVerifiedAt: string | null;
  score: number | null;
  reasonsJson: string | null;
  requirementMatchesJson: string | null;
  breakdownJson: string | null;
  searchRelevance: number;
  sourceDetails: JobSourceDetail[];
  disposition: 'saved' | 'hidden' | 'seen' | 'applied' | null;
  sourceUrl: string | null;
  applyUrl: string | null;
  sourceNames: string | null;
  categoryIds: string[];
  isGovernment?: boolean;
  qualityScore?: number | null;
  sourceAssurance?: JobQualityAssessment['sourceAssurance'] | null;
  qualitySignals?: JobQualityAssessment['signals'];
  semanticSimilarity?: number;
  occupationSimilarity?: number;
}

export interface JobSearchFilters {
  query: string;
  location: string;
  employmentType: string;
  workArrangement: string;
  sourceId: string;
  postedWithinDays: number | null;
  sort: 'relevance' | 'newest' | 'oldest' | 'company' | 'recently_seen';
  page: number;
  pageSize: number;
  minScore?: number;
  hasDescription?: boolean;
  categoryIds?: string[];
  savedOnly?: boolean;
}

export interface JobSearchResults {
  jobs: JobListItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

interface ApplicationStatusEvent {
  fromStatus: string | null;
  toStatus: string;
  occurredAt: string;
}

export const APPLICATION_PREPARATION_KEYS = [
  'jobDetailsVerified',
  'applicationUrlVerified',
  'contactDetailsVerified',
  'resumeAccuracyVerified',
  'qualificationsVerified',
  'tailoredResumeReviewed',
  'coverLetterReviewedOrNotRequired',
  'attachmentsPrepared',
  'screeningAnswersVerified',
  'employerInstructionsReviewed'
] as const;

export type ApplicationPreparationChecklist = {
  [Key in (typeof APPLICATION_PREPARATION_KEYS)[number]]: boolean;
};

export interface ApplicationListItem {
  id: string;
  jobPostingId: string;
  status: string;
  appliedAt: string | null;
  followUpAt: string | null;
  notes: string | null;
  updatedAt: string;
  title: string;
  employerName: string;
  locationText: string | null;
  browserApplicationUrl: string | null;
  postingUrl: string | null;
  preparationChecklist: ApplicationPreparationChecklist;
  finalReviewedAt: string | null;
  history: ApplicationStatusEvent[];
}

export function parseApplicationPreparationChecklist(value: string | null): ApplicationPreparationChecklist {
  let parsed: unknown = {};
  try { parsed = JSON.parse(value ?? '{}'); } catch { parsed = {}; }
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  return Object.fromEntries(APPLICATION_PREPARATION_KEYS.map((key) => [key, source[key] === true])) as ApplicationPreparationChecklist;
}

const nowIso = () => new Date().toISOString();

function isGovernmentEmployer(value: string): boolean {
  return /\b(?:united states|u\.?s\.? (?:department|government|army|navy|air force|marine corps)|federal government|department of|state of|city of|county of|town of|village of|tribal government|school district|public schools|public library|municipal(?:ity| government)?|transit authority|port authority)\b|\b(?:[\w'’.-]+\s+){1,3}(?:county|city|township|borough)\b/i.test(value);
}
function isGovernmentUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try { return new URL(value).hostname.toLowerCase().endsWith('.gov'); } catch { return false; }
}
function normalizeJobDeduplicationText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isGovernmentPosting(job: RemoteJob): boolean {
  return job.isGovernment === true || isGovernmentEmployer(job.employerName) || isGovernmentUrl(job.sourceUrl) || isGovernmentUrl(job.applyUrl);
}

const SCORING_VERSION = 17;
let recommendationCache: { expiresAt: number; value: { searches: SearchSuggestion[]; jobs: SuggestedJob[]; sections: RecommendationSection[] } } | null = null;

export function invalidateRecommendationCache(): void {
  recommendationCache = null;
  try { getDatabase().sqlite.prepare('DELETE FROM recommendation_cache').run(); } catch { /* Database initialization may not have completed yet. */ }
}

async function mapWithConcurrency<T, R>(items: readonly T[], concurrency: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  results.length = items.length;
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      const item = items[index];
      if (item !== undefined) results[index] = await work(item);
    }
  });
  await Promise.all(workers);
  return results;
}

export function canonicalJobKey(
  employer: string,
  title: string,
  location: string | null,
  unknownLocationDisambiguator: string | null = null,
  sourceIdentity: string | null = null
): string {
  const normalizedLocation = normalizeJobDeduplicationText(location ?? '');
  const locationKey = normalizedLocation || 'unknown:' + normalizeJobDeduplicationText(unknownLocationDisambiguator ?? '');
  const parts = [normalizeJobDeduplicationText(employer), normalizeJobDeduplicationText(title), locationKey];
  if (sourceIdentity) parts.push('source:' + normalizeJobDeduplicationText(sourceIdentity));
  return parts.join('|');
}

function normalizePostingUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(?:utm_|fbclid$|gclid$|mc_[ce]id$|source$|ref$)/i.test(key)) url.searchParams.delete(key);
    }
    url.hostname = url.hostname.toLowerCase();
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    url.searchParams.sort();
    return url.toString();
  } catch {
    return null;
  }
}

function findPostingByUrl(
  client: ReturnType<typeof getDatabase>['sqlite'],
  value: string
): { id: string } | undefined {
  const target = normalizePostingUrl(value);
  if (!target) return undefined;
  const rows = client.prepare(`
    SELECT id, url FROM (
      SELECT id, manual_url AS url FROM job_postings WHERE manual_url IS NOT NULL
      UNION ALL
      SELECT job_posting_id AS id, source_url AS url FROM job_source_records WHERE source_url IS NOT NULL
      UNION ALL
      SELECT job_posting_id AS id, apply_url AS url FROM job_source_records WHERE apply_url IS NOT NULL
      UNION ALL
      SELECT job_posting_id AS id, source_url AS url FROM custom_feed_job_records WHERE source_url IS NOT NULL
      UNION ALL
      SELECT job_posting_id AS id, apply_url AS url FROM custom_feed_job_records WHERE apply_url IS NOT NULL
    )
    WHERE lower(url) = lower(?) OR url LIKE ?
    LIMIT 5000
  `).all(value, '%' + new URL(target).pathname) as Array<{ id: string; url: string }>;
  const match = rows.find((row) => normalizePostingUrl(row.url) === target);
  return match ? { id: match.id } : undefined;
}


const DEDUP_TITLE_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'of', 'on', 'or', 'the', 'to', 'with',
  'job', 'position', 'opportunity', 'role', 'our', 'your', 'you', 'we', 'will'
]);
const JOB_TITLE_TOKEN_ALIASES = new Map([
  ['assoc', 'associate'], ['asst', 'assistant'], ['coord', 'coordinator'],
  ['cust', 'customer'], ['fulfilment', 'fulfillment'], ['jr', 'junior'],
  ['mgr', 'manager'], ['rep', 'representative'], ['sr', 'senior'],
  ['tech', 'technician'], ['whse', 'warehouse']
]);
const DEDUP_DESCRIPTION_STOP_WORDS = new Set([
  ...DEDUP_TITLE_STOP_WORDS, 'about', 'across', 'also', 'all', 'can', 'company', 'employees', 'equal', 'etc',
  'including', 'may', 'must', 'one', 'other', 'per', 'please', 'provide', 'team', 'their', 'this', 'those',
  'work', 'working', 'within', 'years', 'apply', 'application', 'benefits', 'candidate', 'candidates',
  'description', 'duties', 'essential', 'functions', 'qualifications', 'responsibilities',
  'requirements', 'accommodation', 'employer'
]);
function identityTokens(value: string | null | undefined, stopWords = DEDUP_TITLE_STOP_WORDS): string[] {
  const tokens = (value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ').match(/[a-z0-9]+/g) ?? [];
  return [...new Set(tokens.filter((token) => token.length >= 2 && !stopWords.has(token)))].toSorted();
}

function employerDedupKey(value: string): string {
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b(?:incorporated|inc|llc|ltd|limited|corp|corporation|company|co|plc|lp|llp)\.?\s*$/i, '')
    .replace(/^\s*the\s+/i, '');
  return identityTokens(normalized).join(' ');
}

function locationDedupKey(value: string | null): string {
  return identityTokens(value, new Set(['the', 'at', 'in', 'near', 'area', 'and'])).join(' ');
}

function titleDedupTokens(value: string): string[] {
  return identityTokens(value).map((token) => JOB_TITLE_TOKEN_ALIASES.get(token) ?? token).toSorted();
}

function descriptionDedupTokens(value: string | null): string[] {
  return identityTokens(value, DEDUP_DESCRIPTION_STOP_WORDS).filter((token) => token.length >= 3).slice(0, 320);
}

function tokenSimilarity(left: string[], right: string[]): number {
  if (!left.length || !right.length) return 0;
  const rightSet = new Set(right);
  let intersection = 0;
  for (const token of new Set(left)) if (rightSet.has(token)) intersection++;
  const union = new Set([...left, ...right]).size;
  return union ? intersection / union : 0;
}

function parseDedupTokens(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

interface DedupPosting {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  employmentType: string | null;
  workArrangement: string | null;
  descriptionText: string | null;
  descriptionHash: string | null;
}

function writeJobDedupSignature(
  client: ReturnType<typeof getDatabase>['sqlite'],
  posting: DedupPosting,
  updatedAt: string
): void {
  const employerKey = employerDedupKey(posting.employerName);
  const titleTokens = titleDedupTokens(posting.title);
  const descriptionTokens = descriptionDedupTokens(posting.descriptionText);
  client.prepare('INSERT INTO job_posting_dedup_signatures (\n' +
    'job_posting_id, employer_key, title_key, location_key, title_tokens_json,\n' +
    'description_tokens_json, description_hash, updated_at\n' +
    ') VALUES (?, ?, ?, ?, ?, ?, ?, ?)\n' +
    'ON CONFLICT(job_posting_id) DO UPDATE SET\n' +
    'employer_key = excluded.employer_key,\n' +
    'title_key = excluded.title_key,\n' +
    'location_key = excluded.location_key,\n' +
    'title_tokens_json = excluded.title_tokens_json,\n' +
    'description_tokens_json = excluded.description_tokens_json,\n' +
    'description_hash = excluded.description_hash,\n' +
    'updated_at = excluded.updated_at'
  ).run(
    posting.id,
    employerKey,
    titleTokens.join(' '),
    locationDedupKey(posting.locationText),
    JSON.stringify(titleTokens),
    JSON.stringify(descriptionTokens),
    posting.descriptionHash,
    updatedAt
  );
}

function persistJobDedupSignature(
  client: ReturnType<typeof getDatabase>['sqlite'],
  postingId: string,
  updatedAt: string
): void {
  const posting = client.prepare('SELECT id, title, employer_name AS employerName, location_text AS locationText,\n' +
    'employment_type AS employmentType, work_arrangement AS workArrangement,\n' +
    'description_text AS descriptionText, description_hash AS descriptionHash\n' +
    'FROM job_postings WHERE id = ?'
  ).get(postingId) as DedupPosting | undefined;
  if (posting) writeJobDedupSignature(client, posting, updatedAt);
}

function ensureJobDedupIndex(client: ReturnType<typeof getDatabase>['sqlite']): void {
  while (true) {
    const missing = client.prepare('SELECT p.id, p.title, p.employer_name AS employerName, p.location_text AS locationText,\n' +
      'p.employment_type AS employmentType, p.work_arrangement AS workArrangement,\n' +
      'p.description_text AS descriptionText, p.description_hash AS descriptionHash\n' +
      'FROM job_postings p LEFT JOIN job_posting_dedup_signatures s ON s.job_posting_id = p.id\n' +
      'WHERE s.job_posting_id IS NULL ORDER BY p.first_seen_at, p.id LIMIT 500'
    ).all() as DedupPosting[];
    if (!missing.length) return;
    const updatedAt = nowIso();
    client.transaction(() => {
      for (const posting of missing) writeJobDedupSignature(client, posting, updatedAt);
    })();
  }
}

function findNearDuplicatePosting(
  client: ReturnType<typeof getDatabase>['sqlite'],
  job: RemoteJob,
  descriptionHash: string | null,
  sourceId: string,
  customFeedId: string | null
): { id: string } | undefined {
  const employerKey = employerDedupKey(job.employerName);
  const titleTokens = titleDedupTokens(job.title);
  if (!employerKey || !titleTokens.length) return undefined;
  const locationKey = locationDedupKey(job.locationText);
  const descriptionTokens = descriptionDedupTokens(job.descriptionText);
  const candidates = client.prepare('SELECT p.id, p.title, p.location_text AS locationText,\n' +
    'p.employment_type AS employmentType, p.work_arrangement AS workArrangement,\n' +
    's.title_tokens_json AS titleTokensJson, s.description_tokens_json AS descriptionTokensJson,\n' +
    's.description_hash AS descriptionHash,\n' +
    'CASE WHEN ? = 1 THEN EXISTS (\n' +
    'SELECT 1 FROM custom_feed_job_records r WHERE r.feed_id = ? AND r.job_posting_id = p.id AND r.source_job_id != ?\n' +
    ') ELSE EXISTS (\n' +
    'SELECT 1 FROM job_source_records r WHERE r.source_configuration_id = ? AND r.job_posting_id = p.id AND r.source_job_id != ?\n' +
    ') END AS sameSourceDifferent\n' +
    'FROM job_posting_dedup_signatures s JOIN job_postings p ON p.id = s.job_posting_id\n' +
    'WHERE s.employer_key = ? AND (s.location_key = ? OR s.location_key = \'\')\n' +
    'ORDER BY s.updated_at DESC LIMIT 500'
  ).all(
    customFeedId ? 1 : 0, customFeedId ?? '', job.sourceJobId,
    sourceId, job.sourceJobId, employerKey, locationKey
  ) as Array<{
    id: string;
    title: string;
    locationText: string | null;
    employmentType: string | null;
    workArrangement: string | null;
    titleTokensJson: string;
    descriptionTokensJson: string;
    descriptionHash: string | null;
    sameSourceDifferent: number;
  }>;

  for (const candidate of candidates) {
    if (candidate.sameSourceDifferent) continue;
    if (job.employmentType && candidate.employmentType && job.employmentType !== candidate.employmentType) continue;
    if (job.workArrangement && candidate.workArrangement && job.workArrangement !== candidate.workArrangement) continue;
    const candidateLocation = locationDedupKey(candidate.locationText);
    const locationKnown = Boolean(locationKey && candidateLocation);
    if (locationKnown && locationKey !== candidateLocation) continue;
    const candidateTitleTokens = parseDedupTokens(candidate.titleTokensJson);
    const candidateDescriptionTokens = parseDedupTokens(candidate.descriptionTokensJson);
    const titleSimilarity = tokenSimilarity(titleTokens, candidateTitleTokens);
    const descriptionSimilarity = tokenSimilarity(descriptionTokens, candidateDescriptionTokens);
    const exactDescription = Boolean(descriptionHash && candidate.descriptionHash === descriptionHash);
    const usefulDescriptions = descriptionTokens.length >= 12 && candidateDescriptionTokens.length >= 12;
    const strongDescription = exactDescription || usefulDescriptions && descriptionSimilarity >= 0.9;
    const veryStrongDescription = exactDescription || usefulDescriptions && descriptionSimilarity >= 0.96;
    const titleMatches = titleSimilarity >= 0.92 && strongDescription
      || titleSimilarity >= 0.82 && veryStrongDescription;
    if (!titleMatches) continue;
    if (!locationKnown && !(titleSimilarity >= 0.92 && veryStrongDescription)) continue;
    return { id: candidate.id };
  }
  return undefined;
}

function splitCandidateEvidenceItems(value: string | null | undefined): string[] {
  return [...new Set(
    (value ?? '').split(/[\r\n,;|•]+/).map((item) => item.replace(/^[\s•●▪◦*-]+/, '').trim())
      .filter((item) => item.length >= 2 && item.length <= 100)
  )];
}

function confirmedCandidateEvidence(): CandidateEvidence {
  const profile = getConfirmedResumeProfile();
  const entries = listStructuredResumeEntries(getDatabase().sqlite).filter((entry) =>
    entry.section === 'experience' && ['experience', 'experience_bullet'].includes(entry.entryType)
  );
  const experienceEntries = entries.filter((entry) => entry.entryType === 'experience').map((entry) => ({
    title: entry.title,
    organization: entry.organization,
    startDate: entry.startDate,
    endDate: entry.endDate,
    text: [entry.sourceText, ...entries.filter((bullet) =>
      bullet.entryType === 'experience_bullet' && bullet.groupId === entry.groupId
    ).map((bullet) => bullet.sourceText)].filter(Boolean).join('\n')
  }));
  return {
    skills: splitCandidateEvidenceItems(profile?.skills),
    certifications: splitCandidateEvidenceItems(profile?.certifications),
    education: profile?.education ?? '',
    experience: profile?.experience ?? '',
    languages: profile?.languages ?? '',
    summary: profile?.summary ?? '',
    portfolioUrl: profile?.portfolioUrl ?? '',
    projects: profile?.projects ?? '',
    volunteerExperience: profile?.volunteerExperience ?? '',
    awards: profile?.awards ?? '',
    experienceEntries
  };
}

type ScorableJob = Pick<RemoteJob,
  'title' | 'employerName' | 'locationText' | 'employmentType' | 'employmentRelationship' |
  'workArrangement' | 'descriptionText' | 'postedAt' | 'hourlyPayRange'
> & Partial<{
  status: 'active' | 'stale' | 'closed' | 'unknown';
  payMinCents: number | null;
  payMaxCents: number | null;
  payPeriod: string | null;
  currency: string | null;
}>;

interface ScoringContext {
  candidate: CandidateEvidence;
  behaviorProfile: BehaviorProfile;
  exchangeRatesToUsd: Record<string, number>;
}

function uniqueTerms(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function createScoringContext(): ScoringContext {
  const client = getDatabase().sqlite;
  const signalState = getRecommendationSignalState();
  const behaviorResetAt = signalState.behaviorResetAt ?? '0000-01-01T00:00:00.000Z';
  const behaviorDecayDays = getSearchPreferences().recommendationBehaviorDecayDays ?? 180;
  const examples = client.prepare(`
    SELECT j.title, j.description_text AS descriptionText, a.status AS state,
      MAX(0, julianday('now') - julianday(a.updated_at)) AS ageDays
    FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
    WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn') AND a.updated_at >= ?
    UNION ALL
    SELECT j.title, j.description_text AS descriptionText, d.state,
      MAX(0, julianday('now') - julianday(d.updated_at)) AS ageDays
    FROM job_dispositions d JOIN job_postings j ON j.id = d.job_posting_id
    WHERE d.state IN ('saved','hidden') AND d.updated_at >= ?
      AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_posting_id = d.job_posting_id)
    ORDER BY ageDays ASC LIMIT 400
  `).all(behaviorResetAt, behaviorResetAt) as Array<{
    title: string;
    descriptionText: string | null;
    state: 'saved' | 'applied' | 'hidden' | 'assessment' | 'interview_requested' |
      'interview_scheduled' | 'offer' | 'rejected' | 'withdrawn';
    ageDays: number;
  }>;
  return {
    candidate: confirmedCandidateEvidence(),
    behaviorProfile: createBehaviorProfile(examples, behaviorDecayDays),
    exchangeRatesToUsd: getUsdRates()
  };
}

export function scoreJob(
  job: ScorableJob,
  preferences: SearchPreferences,
  candidate: CandidateEvidence | string[] = { skills: [], certifications: [], education: '', experience: '', languages: '' },
  context?: ScoringContext
): ScoredJob {
  const candidateEvidence: CandidateEvidence = Array.isArray(candidate)
    ? { skills: candidate, certifications: [], education: '', experience: '', languages: '' }
    : candidate;
  const scoringContext = context ?? {
    candidate: candidateEvidence,
    behaviorProfile: createBehaviorProfile([]),
    exchangeRatesToUsd: getUsdRates()
  };
  const parsed = parseJobContent(job.descriptionText, { title: job.title });
  const remoteLocation = isRemoteLocation(job.locationText);
  const declaredArrangement = job.workArrangement?.toLowerCase();
  const remote = declaredArrangement
    ? declaredArrangement === 'remote'
    : parsed.logistics.workArrangement === 'remote' || remoteLocation;
  const remoteRegion = parseRemoteRegion([job.locationText, job.title, job.descriptionText].filter(Boolean).join(' '));
  if (remote && !isRemoteRegionAllowed(remoteRegion, preferences.remoteRegionPreference ?? 'any')) {
    return {
      score: 0,
      breakdown: {},
      reasons: ['Remote region conflicts with your US-only remote preference.'],
      excluded: true,
      exclusionReason: 'Remote role is explicitly outside the United States',
      requirementMatches: []
    };
  }
  const origin = resolveSearchOrigin(preferences.postalCode, preferences.locationLabel);
  const distance = remote ? null : distanceFromSearchOrigin(
    job.locationText,
    preferences.postalCode,
    preferences.locationLabel
  );
  const pluginEffect = evaluateJobPlugins({
    title: job.title,
    employerName: job.employerName,
    descriptionText: parsed.normalizedText
  });
  return scoreStructuredJobMatch({
    job,
    preferences,
    candidate: scoringContext.candidate,
    parsed,
    roleSkillProfile: parsed.normalizedText.trim() ? null : getOnetOccupationSkillProfile(job.title),
    remote,
    distanceMiles: distance,
    originAvailable: origin !== null,
    pluginAdjustment: pluginEffect.scoreAdjustment,
    behaviorProfile: scoringContext.behaviorProfile,
    exchangeRatesToUsd: scoringContext.exchangeRatesToUsd
  });
}


function safeJsonParse(value: string | null | undefined, fallback: unknown): unknown {
  try { return value ? JSON.parse(value) as unknown : fallback; } catch { return fallback; }
}

function parseStringArray(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 30) : [];
  } catch { return []; }
}

export function getSearchPreferences(): StoredPreferences {
  const row = getDatabase().sqlite.prepare(
    'SELECT location_label, postal_code, radius_miles, employment_types_json, include_remote, remote_region_preference, preferred_work_arrangement, include_contract, include_government_jobs, minimum_pay_cents, search_query, target_titles_json, required_keywords_json, preferred_keywords_json, excluded_keywords_json, max_posting_age_days, soft_required_keywords_json, soft_excluded_keywords_json, allowed_companies_json, preferred_companies_json, blocked_companies_json, preferred_industries_json, preferred_shifts_json, match_signals_json, max_commute_minutes, minimum_pay_hard, max_posting_age_hard, max_commute_hard, work_arrangement_hard, preferred_industries_hard, preferred_shifts_hard, recommendation_focus, include_stretch_roles, recommendation_exploration_percent, recommendation_relevance_weight, recommendation_qualification_weight, recommendation_pay_weight, recommendation_commute_weight, recommendation_freshness_weight, recommendation_company_weight, recommendation_quality_weight, recommendation_behavior_decay_days, recommendation_feedback_decay_days, recommendation_max_per_company, recommendation_max_per_source, recommendation_exploration_strategy, recommendation_semantic_enabled, recommendation_quality_tolerance, auto_tailor_applications, market_data_refresh_hours, market_data_provider, market_data_scope, market_data_country_code, session_idle_timeout_minutes, vault_idle_timeout_minutes, browser_headless, browser_channel, browser_tor_enabled, browser_tor_port, auto_use_reviewed_application_answers, browser_debug_enabled FROM preferences WHERE id = 1'
  ).get() as {
    location_label: string; postal_code: string | null; radius_miles: number; employment_types_json: string;
    include_remote: number; remote_region_preference: string; preferred_work_arrangement: string; include_contract: number; include_government_jobs: number; minimum_pay_cents: number | null;
    search_query: string; target_titles_json: string; required_keywords_json: string; preferred_keywords_json: string;
    excluded_keywords_json: string; max_posting_age_days: number | null;
    soft_required_keywords_json: string; soft_excluded_keywords_json: string; allowed_companies_json: string;
    preferred_companies_json: string; blocked_companies_json: string; preferred_industries_json: string;
    preferred_shifts_json: string; match_signals_json: string; max_commute_minutes: number; minimum_pay_hard: number; max_posting_age_hard: number; max_commute_hard: number; work_arrangement_hard: number; preferred_industries_hard: number; preferred_shifts_hard: number;
    recommendation_focus: string; include_stretch_roles: number; recommendation_exploration_percent: number;
    recommendation_relevance_weight: number; recommendation_qualification_weight: number; recommendation_pay_weight: number;
    recommendation_commute_weight: number; recommendation_freshness_weight: number; recommendation_company_weight: number;
    recommendation_quality_weight: number; recommendation_behavior_decay_days: number; recommendation_feedback_decay_days: number;
    recommendation_max_per_company: number; recommendation_max_per_source: number; recommendation_exploration_strategy: string;
    recommendation_semantic_enabled: number; recommendation_quality_tolerance: string; auto_tailor_applications: number; market_data_refresh_hours: number; market_data_provider: string; market_data_scope: string; market_data_country_code: string; session_idle_timeout_minutes: number; vault_idle_timeout_minutes: number; browser_headless: number; browser_channel: string; browser_tor_enabled: number; browser_tor_port: number; auto_use_reviewed_application_answers: number; browser_debug_enabled: number;
  } | undefined;
  let employmentTypes = ['fulltime', 'parttime'];
  try {
    const parsed: unknown = JSON.parse(row?.employment_types_json ?? '["fulltime","parttime"]');
    if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) employmentTypes = parsed;
  } catch { /* Keep safe defaults when stored preference data is invalid. */ }
  const preferredWorkArrangement = (['remote', 'hybrid', 'onsite'] as const)
    .find((value) => value === row?.preferred_work_arrangement) ?? 'any';
  const recommendationFocus = (['pay', 'commute', 'relevance'] as const)
    .find((value) => value === row?.recommendation_focus) ?? 'balanced';
  const recommendationExplorationStrategy = (['adjacent-careers', 'new-employers', 'skill-expansion'] as const)
    .find((value) => value === row?.recommendation_exploration_strategy) ?? 'balanced';
  const recommendationQualityTolerance = (['strict', 'inclusive'] as const)
    .find((value) => value === row?.recommendation_quality_tolerance) ?? 'balanced';
  const browserTorPort = row?.browser_tor_port;
  return {
    locationLabel: row?.location_label ?? 'Minneapolis–Saint Paul, MN',
    postalCode: row?.postal_code ?? null,
    radiusMiles: row?.radius_miles ?? 25,
    employmentTypes,
    includeRemote: Boolean(row?.include_remote),
    remoteRegionPreference: row?.remote_region_preference === 'us-only' ? 'us-only' : 'any',
    preferredWorkArrangement,
    includeContract: Boolean(row?.include_contract),
    includeGovernmentJobs: Number(row?.include_government_jobs ?? 1) !== 0,
    minimumPayCents: row?.minimum_pay_cents ?? null,
    searchQuery: row?.search_query ?? '',
    targetTitles: parseStringArray(row?.target_titles_json),
    requiredKeywords: parseStringArray(row?.required_keywords_json),
    preferredKeywords: parseStringArray(row?.preferred_keywords_json),
    excludedKeywords: parseStringArray(row?.excluded_keywords_json),
    maxPostingAgeDays: row?.max_posting_age_days ?? null,
    softRequiredKeywords: parseStringArray(row?.soft_required_keywords_json),
    softExcludedKeywords: parseStringArray(row?.soft_excluded_keywords_json),
    allowedCompanies: parseStringArray(row?.allowed_companies_json),
    preferredCompanies: parseStringArray(row?.preferred_companies_json),
    blockedCompanies: parseStringArray(row?.blocked_companies_json),
    preferredIndustries: parseStringArray(row?.preferred_industries_json),
    preferredShifts: parseStringArray(row?.preferred_shifts_json),
    matchScoringSignals: sanitizeMatchScoringSignals(safeJsonParse(row?.match_signals_json, null)),
    maxCommuteMinutes: Math.max(5, Math.min(180, row?.max_commute_minutes ?? 45)),
    minimumPayHard: row?.minimum_pay_hard !== 0,
    maxPostingAgeHard: row?.max_posting_age_hard !== 0,
    maxCommuteHard: Boolean(row?.max_commute_hard),
    workArrangementHard: Boolean(row?.work_arrangement_hard),
    preferredIndustriesHard: Boolean(row?.preferred_industries_hard),
    preferredShiftsHard: Boolean(row?.preferred_shifts_hard),
    recommendationFocus,
    includeStretchRoles: row?.include_stretch_roles !== 0,
    recommendationExplorationPercent: Math.max(0, Math.min(30, row?.recommendation_exploration_percent ?? 10)),
    recommendationRelevanceWeight: Math.max(0, Math.min(100, row?.recommendation_relevance_weight ?? 34)),
    recommendationQualificationWeight: Math.max(0, Math.min(100, row?.recommendation_qualification_weight ?? 22)),
    recommendationPayWeight: Math.max(0, Math.min(100, row?.recommendation_pay_weight ?? 14)),
    recommendationCommuteWeight: Math.max(0, Math.min(100, row?.recommendation_commute_weight ?? 8)),
    recommendationFreshnessWeight: Math.max(0, Math.min(100, row?.recommendation_freshness_weight ?? 8)),
    recommendationCompanyWeight: Math.max(0, Math.min(100, row?.recommendation_company_weight ?? 6)),
    recommendationQualityWeight: Math.max(0, Math.min(100, row?.recommendation_quality_weight ?? 8)),
    recommendationBehaviorDecayDays: Math.max(30, Math.min(730, row?.recommendation_behavior_decay_days ?? 180)),
    recommendationFeedbackDecayDays: Math.max(7, Math.min(730, row?.recommendation_feedback_decay_days ?? 120)),
    recommendationMaxPerCompany: Math.max(1, Math.min(5, row?.recommendation_max_per_company ?? 2)),
    recommendationMaxPerSource: Math.max(1, Math.min(10, row?.recommendation_max_per_source ?? 3)),
    recommendationExplorationStrategy,
    recommendationSemanticEnabled: row?.recommendation_semantic_enabled !== 0,
    recommendationQualityTolerance,
    autoTailorApplications: Boolean(row?.auto_tailor_applications),
    browserHeadless: Boolean(row?.browser_headless),
    browserChannel: isBrowserChannel(row?.browser_channel) ? row.browser_channel : 'chromium',
    browserTorEnabled: Boolean(row?.browser_tor_enabled),
    browserTorPort: Number.isSafeInteger(browserTorPort) && browserTorPort !== undefined && browserTorPort >= 1 && browserTorPort <= 65535 ? browserTorPort : 9050,
    browserDebugEnabled: Boolean(row?.browser_debug_enabled),
    autoUseReviewedApplicationAnswers: Boolean(row?.auto_use_reviewed_application_answers),
    marketDataRefreshHours: [6,12,24,168,720].includes(row?.market_data_refresh_hours ?? 24) ? (row?.market_data_refresh_hours ?? 24) : 24,
    marketDataProvider: row?.market_data_provider === 'world-bank' ? 'world-bank' : 'bls',
    marketDataScope: row?.market_data_scope === 'country' ? 'country' : 'world',
    marketDataCountryCode: /^[A-Z]{3}$/.test(row?.market_data_country_code ?? 'USA') ? (row?.market_data_country_code ?? 'USA') : 'USA',
    sessionIdleTimeoutMinutes: [0,5,10,15,30,60,120].includes(row?.session_idle_timeout_minutes ?? 30) ? row?.session_idle_timeout_minutes ?? 30 : 30,
    vaultIdleTimeoutMinutes: [0,5,10,15,30,60,120].includes(row?.vault_idle_timeout_minutes ?? 5) ? row?.vault_idle_timeout_minutes ?? 5 : 5
  };
}

export interface NewStrongMatchDigestItem {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  score: number;
  firstSeenAt: string;
  sourceUrl: string | null;
  applyUrl: string | null;
}

export function getNewStrongMatchesSinceLastVisit(limit = 8): {
  since: string | null;
  checkedAt: string;
  jobs: NewStrongMatchDigestItem[];
} {
  const client = getDatabase().sqlite;
  const checkedAt = nowIso();
  const preference = client.prepare('SELECT last_discovery_visit_at AS lastVisit FROM preferences WHERE id = 1')
    .get() as { lastVisit: string | null } | undefined;
  const since = preference?.lastVisit ?? null;
  if (!since) {
    client.prepare('UPDATE preferences SET last_discovery_visit_at = ?, updated_at = ? WHERE id = 1')
      .run(checkedAt, checkedAt);
    return { since: null, checkedAt, jobs: [] };
  }
  const jobs = client.prepare(`
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.first_seen_at AS firstSeenAt, m.score,
      COALESCE(
        j.manual_url,
        (SELECT r.source_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id
          WHERE r.job_posting_id = j.id
          ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT r.source_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1)
      ) AS sourceUrl,
      COALESCE(
        (SELECT r.apply_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id
          WHERE r.job_posting_id = j.id
          ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT r.apply_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1)
      ) AS applyUrl
    FROM job_postings j
    JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE j.first_seen_at > ? AND j.status = 'active' AND j.likely_stale = 0
      AND (j.valid_through IS NULL OR j.valid_through > ?)
      AND m.excluded = 0 AND m.score >= 75
      AND (d.state IS NULL OR d.state NOT IN ('hidden','applied','saved'))
      AND NOT EXISTS (
        SELECT 1 FROM job_identity_cluster_members cluster_member
        JOIN job_identity_clusters cluster ON cluster.cluster_key = cluster_member.cluster_key
        WHERE cluster_member.job_posting_id = j.id AND cluster.canonical_job_posting_id != j.id
      )
    ORDER BY m.score DESC, j.first_seen_at DESC
    LIMIT ?
  `).all(since, checkedAt, Math.max(1, Math.min(20, Math.floor(limit)))) as NewStrongMatchDigestItem[];
  client.prepare('UPDATE preferences SET last_discovery_visit_at = ?, updated_at = ? WHERE id = 1')
    .run(checkedAt, checkedAt);
  return { since, checkedAt, jobs };
}

export function geocodeStoredJobLocationsBatch(limit = 250): { checked: number; located: number; remoteTagged: number } {
  const client = getDatabase().sqlite;
  const rows = client.prepare(`
    SELECT id, location_text AS locationText
    FROM job_postings
    WHERE location_geocoded_at IS NULL AND location_text IS NOT NULL AND trim(location_text) != ''
    ORDER BY first_seen_at DESC LIMIT ?
  `).all(Math.max(1, Math.min(1000, Math.floor(limit)))) as Array<{ id: string; locationText: string }>;
  if (!rows.length) return { checked: 0, located: 0, remoteTagged: 0 };
  const timestamp = nowIso();
  const update = client.prepare(`
    UPDATE job_postings SET location_latitude = ?, location_longitude = ?,
      location_geocoded_at = ?, remote_region = COALESCE(?, remote_region)
    WHERE id = ? AND location_geocoded_at IS NULL
  `);
  let located = 0;
  let remoteTagged = 0;
  client.transaction(() => {
    for (const row of rows) {
      const point = resolveLocationCoordinates(row.locationText);
      const region = parseRemoteRegion(row.locationText);
      if (point) located++;
      if (region) remoteTagged++;
      update.run(point?.latitude ?? null, point?.longitude ?? null, timestamp, region, row.id);
    }
  })();
  return { checked: rows.length, located, remoteTagged };
}

export interface ApplicationPreparationPreferences {
  autoTailorApplications: boolean;
  browserHeadless: boolean;
  browserChannel?: BrowserChannel;
  browserTorEnabled?: boolean;
  browserTorPort?: number;
  autoUseReviewedApplicationAnswers: boolean;
  browserDebugEnabled?: boolean;
}

export function updateApplicationPreparationPreferences(
  input: ApplicationPreparationPreferences
): ApplicationPreparationPreferences {
  const client = getDatabase().sqlite;
  const timestamp = nowIso();
  const currentPreferences = getSearchPreferences();
  const browserDebugEnabled = input.browserDebugEnabled ?? currentPreferences.browserDebugEnabled ?? false;
  const browserChannel = isBrowserChannel(input.browserChannel) ? input.browserChannel : currentPreferences.browserChannel ?? 'chromium';
  const browserTorEnabled = input.browserTorEnabled ?? currentPreferences.browserTorEnabled ?? false;
  const browserTorPort = input.browserTorPort ?? currentPreferences.browserTorPort ?? 9050;
  if (!Number.isSafeInteger(browserTorPort) || browserTorPort < 1 || browserTorPort > 65535) throw new Error('Choose a valid local Tor SOCKS port between 1 and 65535.');
  client.transaction(() => {
    client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(timestamp, timestamp);
    client.prepare(
      'UPDATE preferences SET auto_tailor_applications = ?, browser_headless = ?, browser_channel = ?, browser_tor_enabled = ?, browser_tor_port = ?, auto_use_reviewed_application_answers = ?, browser_debug_enabled = ?, updated_at = ? WHERE id = 1'
    ).run(
      input.autoTailorApplications ? 1 : 0,
      input.browserHeadless ? 1 : 0,
      browserChannel,
      browserTorEnabled ? 1 : 0,
      browserTorPort,
      input.autoUseReviewedApplicationAnswers ? 1 : 0,
      browserDebugEnabled ? 1 : 0,
      timestamp
    );
  })();
  const saved = getSearchPreferences();
  return {
    autoTailorApplications: Boolean(saved.autoTailorApplications),
    browserHeadless: Boolean(saved.browserHeadless),
    browserChannel: saved.browserChannel ?? 'chromium',
    browserTorEnabled: Boolean(saved.browserTorEnabled),
    browserTorPort: saved.browserTorPort ?? 9050,
    autoUseReviewedApplicationAnswers: Boolean(saved.autoUseReviewedApplicationAnswers),
    browserDebugEnabled: Boolean(saved.browserDebugEnabled)
  };
}

export function updateSearchPreferences(input: StoredPreferences): void {
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const now = nowIso();
    client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
    const storedPreferences = client.prepare('SELECT match_signals_json, auto_tailor_applications, market_data_refresh_hours, market_data_provider, market_data_scope, market_data_country_code, session_idle_timeout_minutes, vault_idle_timeout_minutes, browser_headless, browser_channel, auto_use_reviewed_application_answers, browser_debug_enabled FROM preferences WHERE id = 1').get() as { match_signals_json: string; auto_tailor_applications: number; market_data_refresh_hours: number; market_data_provider: string; market_data_scope: string; market_data_country_code: string; session_idle_timeout_minutes: number; vault_idle_timeout_minutes: number; browser_headless: number; browser_channel: string; auto_use_reviewed_application_answers: number; browser_debug_enabled: number } | undefined;
    const autoTailorApplications = input.autoTailorApplications === undefined
      ? Number(storedPreferences?.auto_tailor_applications ?? 0)
      : input.autoTailorApplications ? 1 : 0;
    const requestedMarketDataRefreshHours = input.marketDataRefreshHours;
    const marketDataRefreshHours = [6,12,24,168,720].includes(requestedMarketDataRefreshHours ?? -1)
      ? requestedMarketDataRefreshHours ?? 24
      : Number(storedPreferences?.market_data_refresh_hours ?? 24);
    const marketDataProvider = input.marketDataProvider === 'world-bank' ? 'world-bank' : input.marketDataProvider === 'bls' ? 'bls' : storedPreferences?.market_data_provider === 'world-bank' ? 'world-bank' : 'bls';
    const marketDataScope = input.marketDataScope === 'country' ? 'country' : input.marketDataScope === 'world' ? 'world' : storedPreferences?.market_data_scope === 'country' ? 'country' : 'world';
    const storedMarketDataCountryCode = storedPreferences?.market_data_country_code;
    const marketDataCountryCode = /^[A-Z]{3}$/.test(input.marketDataCountryCode ?? '')
      ? input.marketDataCountryCode ?? 'USA'
      : /^[A-Z]{3}$/.test(storedMarketDataCountryCode ?? '') ? storedMarketDataCountryCode ?? 'USA' : 'USA';
    const requestedSessionIdleTimeoutMinutes = input.sessionIdleTimeoutMinutes;
    const sessionIdleTimeoutMinutes = [0,5,10,15,30,60,120].includes(requestedSessionIdleTimeoutMinutes ?? -1)
      ? requestedSessionIdleTimeoutMinutes ?? 30 : Number(storedPreferences?.session_idle_timeout_minutes ?? 30);
    const requestedVaultIdleTimeoutMinutes = input.vaultIdleTimeoutMinutes;
    const vaultIdleTimeoutMinutes = [0,5,10,15,30,60,120].includes(requestedVaultIdleTimeoutMinutes ?? -1)
      ? requestedVaultIdleTimeoutMinutes ?? 5 : Number(storedPreferences?.vault_idle_timeout_minutes ?? 5);
    const browserHeadless = input.browserHeadless === undefined ? Number(storedPreferences?.browser_headless ?? 0) : input.browserHeadless ? 1 : 0;
    const storedBrowserChannel = storedPreferences?.browser_channel;
    const browserChannel = isBrowserChannel(storedBrowserChannel) ? storedBrowserChannel : 'chromium';
    const autoUseReviewedApplicationAnswers = input.autoUseReviewedApplicationAnswers === undefined ? Number(storedPreferences?.auto_use_reviewed_application_answers ?? 0) : input.autoUseReviewedApplicationAnswers ? 1 : 0;
    const browserDebugEnabled = input.browserDebugEnabled === undefined ? Number(storedPreferences?.browser_debug_enabled ?? 0) : input.browserDebugEnabled ? 1 : 0;
    const previousMarketDataProvider = storedPreferences?.market_data_provider === 'world-bank' ? 'world-bank' : 'bls';
    const previousMarketDataScope = storedPreferences?.market_data_scope === 'country' ? 'country' : 'world';
    const previousStoredCountryCode = storedPreferences?.market_data_country_code;
    const previousMarketDataCountryCode = /^[A-Z]{3}$/.test(previousStoredCountryCode ?? '') ? previousStoredCountryCode ?? 'USA' : 'USA';
    const marketDataSelectionChanged = previousMarketDataProvider !== marketDataProvider ||
      (marketDataProvider === 'world-bank' &&
        (previousMarketDataScope !== marketDataScope || previousMarketDataCountryCode !== marketDataCountryCode));
    client.prepare(
      'UPDATE preferences SET location_label = ?, postal_code = ?, radius_miles = ?, employment_types_json = ?, include_remote = ?, preferred_work_arrangement = ?, include_contract = ?, include_government_jobs = ?, minimum_pay_cents = ?, search_query = ?, target_titles_json = ?, required_keywords_json = ?, preferred_keywords_json = ?, excluded_keywords_json = ?, max_posting_age_days = ?, soft_required_keywords_json = ?, soft_excluded_keywords_json = ?, allowed_companies_json = ?, preferred_companies_json = ?, blocked_companies_json = ?, preferred_industries_json = ?, preferred_shifts_json = ?, max_commute_minutes = ?, minimum_pay_hard = ?, max_posting_age_hard = ?, max_commute_hard = ?, work_arrangement_hard = ?, preferred_industries_hard = ?, preferred_shifts_hard = ?, recommendation_focus = ?, include_stretch_roles = ?, recommendation_exploration_percent = ?, recommendation_relevance_weight = ?, recommendation_qualification_weight = ?, recommendation_pay_weight = ?, recommendation_commute_weight = ?, recommendation_freshness_weight = ?, recommendation_company_weight = ?, recommendation_quality_weight = ?, recommendation_behavior_decay_days = ?, recommendation_feedback_decay_days = ?, recommendation_max_per_company = ?, recommendation_max_per_source = ?, recommendation_exploration_strategy = ?, recommendation_semantic_enabled = ?, recommendation_quality_tolerance = ?, auto_tailor_applications = ?, market_data_refresh_hours = ?, market_data_provider = ?, market_data_scope = ?, market_data_country_code = ?, session_idle_timeout_minutes = ?, vault_idle_timeout_minutes = ?, browser_headless = ?, browser_channel = ?, auto_use_reviewed_application_answers = ?, browser_debug_enabled = ?, match_signals_json = ?, updated_at = ?'
    ).run(
      input.locationLabel, input.postalCode, input.radiusMiles, JSON.stringify(input.employmentTypes),
      input.includeRemote ? 1 : 0, input.preferredWorkArrangement ?? 'any', input.includeContract ? 1 : 0,
      input.includeGovernmentJobs === false ? 0 : 1, input.minimumPayCents, input.searchQuery, JSON.stringify(input.targetTitles), JSON.stringify(input.requiredKeywords),
      JSON.stringify(input.preferredKeywords), JSON.stringify(input.excludedKeywords), input.maxPostingAgeDays,
      JSON.stringify(input.softRequiredKeywords ?? []), JSON.stringify(input.softExcludedKeywords ?? []),
      JSON.stringify(input.allowedCompanies ?? []), JSON.stringify(input.preferredCompanies ?? []),
      JSON.stringify(input.blockedCompanies ?? []), JSON.stringify(input.preferredIndustries ?? []),
      JSON.stringify(input.preferredShifts ?? []), input.maxCommuteMinutes ?? 45, input.minimumPayHard === false ? 0 : 1, input.maxPostingAgeHard === false ? 0 : 1, input.maxCommuteHard ? 1 : 0, input.workArrangementHard ? 1 : 0, input.preferredIndustriesHard ? 1 : 0, input.preferredShiftsHard ? 1 : 0,
      input.recommendationFocus ?? 'balanced', input.includeStretchRoles === false ? 0 : 1,
      Math.max(0, Math.min(30, Math.round(input.recommendationExplorationPercent ?? 10))),
      Math.max(0, Math.min(100, Math.round(input.recommendationRelevanceWeight ?? 34))),
      Math.max(0, Math.min(100, Math.round(input.recommendationQualificationWeight ?? 22))),
      Math.max(0, Math.min(100, Math.round(input.recommendationPayWeight ?? 14))),
      Math.max(0, Math.min(100, Math.round(input.recommendationCommuteWeight ?? 8))),
      Math.max(0, Math.min(100, Math.round(input.recommendationFreshnessWeight ?? 8))),
      Math.max(0, Math.min(100, Math.round(input.recommendationCompanyWeight ?? 6))),
      Math.max(0, Math.min(100, Math.round(input.recommendationQualityWeight ?? 8))),
      Math.max(30, Math.min(730, Math.round(input.recommendationBehaviorDecayDays ?? 180))),
      Math.max(7, Math.min(730, Math.round(input.recommendationFeedbackDecayDays ?? 120))),
      Math.max(1, Math.min(5, Math.round(input.recommendationMaxPerCompany ?? 2))),
      Math.max(1, Math.min(10, Math.round(input.recommendationMaxPerSource ?? 3))),
      ['adjacent-careers','new-employers','skill-expansion'].includes(input.recommendationExplorationStrategy ?? '') ? input.recommendationExplorationStrategy : 'balanced',
      input.recommendationSemanticEnabled === false ? 0 : 1,
      ['strict','inclusive'].includes(input.recommendationQualityTolerance ?? '') ? input.recommendationQualityTolerance : 'balanced', autoTailorApplications, marketDataRefreshHours, marketDataProvider, marketDataScope, marketDataCountryCode, sessionIdleTimeoutMinutes, vaultIdleTimeoutMinutes, browserHeadless, browserChannel, autoUseReviewedApplicationAnswers, browserDebugEnabled,
      JSON.stringify(sanitizeMatchScoringSignals(input.matchScoringSignals ?? safeJsonParse(storedPreferences?.match_signals_json, null))), now
    );
    client.prepare('UPDATE preferences SET remote_region_preference = ? WHERE id = 1').run(input.remoteRegionPreference === 'us-only' ? 'us-only' : 'any');
    if (marketDataSelectionChanged) {
      client.prepare('UPDATE labor_market_cache SET next_refresh_at = ?, last_error = NULL WHERE id = 1').run(now);
    }
    client.prepare('UPDATE job_matches SET scoring_version = 0').run();
  }).immediate();
  invalidateRecommendationCache();
  enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:preferences', {}, 8);
  if (input.recommendationSemanticEnabled !== false) {
    enqueueRecommendationTask('profile_embedding', 'recommendation-profile:preferences', {}, 5);
    enqueueRecommendationTask('job_embedding_batch', 'recommendation-jobs:preferences:' + new Date().toISOString().slice(0, 16), {}, 3);
  }
}

export function updateMatchScoringSignals(value: unknown): MatchScoringSignal[] {
  const signals = sanitizeMatchScoringSignals(value);
  if (!signals.some((signal) => signal.enabled && signal.weight > 0)) {
    throw new Error('Enable at least one match signal with a positive weight.');
  }
  const client = getDatabase().sqlite;
  const now = nowIso();
  client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
  client.prepare('UPDATE preferences SET match_signals_json = ?, updated_at = ? WHERE id = 1')
    .run(JSON.stringify(signals), now);
  client.prepare('UPDATE job_matches SET scoring_version = 0').run();
  invalidateRecommendationCache();
  enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:match-signals', {}, 8);
  return signals;
}

export function rescoreStaleJobMatches(limit = 50): number {
  const client = getDatabase().sqlite;
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const refreshBefore = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const postings = client.prepare(
    'SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText, ' +
    'j.employment_type AS employmentType, j.employment_relationship AS employmentRelationship, ' +
    'j.work_arrangement AS workArrangement, j.description_text AS descriptionText, ' +
    'j.posted_at AS postedAt, j.status, j.pay_min_cents AS payMinCents, ' +
    'j.pay_max_cents AS payMaxCents, j.pay_period AS payPeriod, j.currency ' +
    'FROM job_postings j LEFT JOIN job_matches m ON m.job_posting_id = j.id ' +
    'WHERE m.job_posting_id IS NULL OR m.scoring_version < ? OR m.evaluated_at < ? ' +
    'ORDER BY CASE WHEN m.job_posting_id IS NULL OR m.scoring_version < ? THEN 0 ELSE 1 END, ' +
    "COALESCE(m.evaluated_at, '') ASC LIMIT ?"
  ).all(SCORING_VERSION, refreshBefore, SCORING_VERSION, safeLimit) as Array<{
    id: string;
    title: string;
    employerName: string;
    locationText: string | null;
    employmentType: string | null;
    employmentRelationship: string | null;
    workArrangement: string | null;
    descriptionText: string | null;
    postedAt: string | null;
    status: 'active' | 'stale' | 'closed' | 'unknown';
    payMinCents: number | null;
    payMaxCents: number | null;
    payPeriod: string | null;
    currency: string | null;
  }>;
  if (!postings.length) return 0;

  const preferences = getSearchPreferences();
  const scoringContext = createScoringContext();
  const evaluatedAt = nowIso();
  const upsert = client.prepare(
    'INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, requirement_matches_json, ' +
    'excluded, exclusion_reason, scoring_version, evaluated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ' + SCORING_VERSION + ', ?) ' +
    'ON CONFLICT(job_posting_id) DO UPDATE SET score = excluded.score, breakdown_json = excluded.breakdown_json, ' +
    'reasons_json = excluded.reasons_json, requirement_matches_json = excluded.requirement_matches_json, ' +
    'excluded = excluded.excluded, exclusion_reason = excluded.exclusion_reason, ' +
    'scoring_version = excluded.scoring_version, evaluated_at = excluded.evaluated_at'
  );
  const save = client.transaction(() => {
    for (const posting of postings) {
      const hourlyPayRange = posting.payPeriod === 'hour' && posting.currency === 'USD' &&
        typeof posting.payMinCents === 'number' && Number.isSafeInteger(posting.payMinCents) &&
        typeof posting.payMaxCents === 'number' && Number.isSafeInteger(posting.payMaxCents) &&
        posting.payMinCents >= 0 && posting.payMaxCents >= posting.payMinCents
        ? { minCents: posting.payMinCents, maxCents: posting.payMaxCents }
        : null;
      const scored = scoreJob({ ...posting, hourlyPayRange }, preferences, scoringContext.candidate, scoringContext);
      upsert.run(
        randomUUID(), posting.id, scored.score, JSON.stringify(scored.breakdown),
        JSON.stringify(scored.reasons), JSON.stringify(scored.requirementMatches),
        scored.excluded ? 1 : 0, scored.exclusionReason, evaluatedAt
      );
    }
  });
  save();
  invalidateRecommendationCache();
  return postings.length;
}

export function updateSourceEnabled(id: string, enabled: boolean): boolean {
  const client = getDatabase().sqlite;
  const source = client.prepare('SELECT kind, last_tested_at AS lastTestedAt, last_test_error AS lastTestError FROM source_configurations WHERE id = ?')
    .get(id) as { kind: SourceConfig['kind']; lastTestedAt: string | null; lastTestError: string | null } | undefined;
  if (!source) return false;
  if (enabled) {
    if (source.kind === 'public_page') {
      const testedAt = source.lastTestedAt ? Date.parse(source.lastTestedAt) : NaN;
      if (!Number.isFinite(testedAt) || Date.now() - testedAt > 7 * 86400000 || source.lastTestError) {
        throw new Error('Test and preview this public career page successfully within the last 7 days before enabling it.');
      }
    }
    assertSourceCapabilities(id, ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display']);
  }
  const result = client.prepare('UPDATE source_configurations SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  return result.changes > 0;
}

export function deleteSourceConfiguration(id: string): boolean {
  const client = getDatabase().sqlite;
  const source = client.prepare(
    'SELECT kind, identifier FROM source_configurations WHERE id = ?'
  ).get(id) as { kind: SourceConfig['kind']; identifier: string } | undefined;
  if (!source) return false;

  const affectedJobs = client.prepare(
    'SELECT DISTINCT job_posting_id AS jobPostingId FROM job_source_records WHERE source_configuration_id = ?'
  ).all(id) as Array<{ jobPostingId: string }>;
  const sourceKey = clusterSourceKey(source.kind, source.identifier);
  const remove = client.transaction(() => {
    recordLocalSourceDeletionTombstone(sourceKey);

    for (const { jobPostingId } of affectedJobs) {
      const remainingSource = client.prepare(
        'SELECT 1 FROM job_source_records WHERE job_posting_id = ? AND source_configuration_id != ? ' +
        'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
        'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? ' +
        'UNION ALL SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL LIMIT 1'
      ).get(jobPostingId, id, jobPostingId, jobPostingId, jobPostingId);
      if (!remainingSource) recordLocalJobDeletionTombstone(jobPostingId);
    }

    const removed = client.prepare('DELETE FROM source_configurations WHERE id = ?').run(id).changes === 1;
    if (!removed) return false;
    const hasSource = client.prepare(
      'SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL LIMIT 1'
    );
    const hasRetainedHistory = client.prepare(
      "SELECT 1 FROM applications WHERE job_posting_id = ? " +
      "UNION ALL SELECT 1 FROM job_dispositions WHERE job_posting_id = ? AND state IN ('saved','applied') LIMIT 1"
    );
    for (const { jobPostingId } of affectedJobs) {
      if (hasSource.get(jobPostingId, jobPostingId, jobPostingId, jobPostingId)) continue;
      if (hasRetainedHistory.get(jobPostingId, jobPostingId)) {
        client.prepare("UPDATE job_postings SET status = 'closed', last_verified_at = ?, likely_stale = 0 WHERE id = ?")
          .run(nowIso(), jobPostingId);
      } else {
        client.prepare('DELETE FROM job_postings WHERE id = ?').run(jobPostingId);
      }
    }
    client.prepare(
      'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), 'source_configuration.deleted', 'source_configuration', id, nowIso());
    return true;
  });
  const deleted = remove.immediate();
  if (deleted) invalidateRecommendationCache();
  return deleted;
}

export function hardDeleteJobPosting(jobPostingId: string): boolean {
  if (!jobPostingId.trim() || jobPostingId.length > 128) throw new Error('Invalid job identifier.');
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobPostingId)) return false;
  if (client.prepare('SELECT 1 FROM federated_job_records WHERE job_posting_id = ? LIMIT 1').get(jobPostingId)) {
    throw new Error('Federated job mirrors cannot be hard-deleted locally. Hide the job instead.');
  }
  if (client.prepare('SELECT 1 FROM applications WHERE job_posting_id = ? LIMIT 1').get(jobPostingId) ||
      client.prepare("SELECT 1 FROM job_dispositions WHERE job_posting_id = ? AND state IN ('saved','applied') LIMIT 1").get(jobPostingId)) {
    throw new Error('Jobs with application history cannot be hard-deleted.');
  }
  const remove = client.transaction(() => {
    recordLocalJobDeletionTombstone(jobPostingId);
    const deleted = client.prepare('DELETE FROM job_postings WHERE id = ?').run(jobPostingId).changes === 1;
    if (deleted) {
      client.prepare(
        'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(randomUUID(), 'job_posting.hard_deleted', 'job_posting', jobPostingId, nowIso());
    }
    return deleted;
  });
  const deleted = remove.immediate();
  if (deleted) invalidateRecommendationCache();
  return deleted;
}

export function listSources(): SourceListItem[] {
  const rows = getDatabase().sqlite.prepare('SELECT id, kind, display_name AS displayName, identifier, enabled, last_success_at AS lastSuccessAt, last_error_at AS lastErrorAt, last_error_code AS lastErrorCode FROM source_configurations ORDER BY display_name').all() as Array<Omit<SourceListItem, 'enabled'> & { enabled: number }>;
  return rows.map((source) => ({ ...source, enabled: source.enabled === 1 }));
}

export interface SourceListPageOptions {
  query?: string;
  status?: 'all' | 'enabled' | 'disabled';
  page?: number;
  pageSize?: number;
}

export interface SourceListPage {
  sources: SourceListItem[];
  total: number;
  configuredTotal: number;
  enabledTotal: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export function listSourcesPage(options: SourceListPageOptions = {}): SourceListPage {
  const client = getDatabase().sqlite;
  const query = options.query?.trim().toLowerCase().slice(0, 200) ?? '';
  const status = options.status ?? 'all';
  const pageValue = options.page ?? 1;
  const pageSizeValue = options.pageSize ?? 10;
  const requestedPage = Number.isFinite(pageValue) ? Math.max(1, Math.floor(pageValue)) : 1;
  const pageSize = Number.isFinite(pageSizeValue) ? Math.max(1, Math.min(100, Math.floor(pageSizeValue))) : 10;
  const conditions: string[] = [];
  const values: Array<string | number> = [];

  if (query) {
    conditions.push('(instr(lower(display_name), ?) > 0 OR instr(lower(kind), ?) > 0 OR instr(lower(identifier), ?) > 0)');
    values.push(query, query, query);
  }
  if (status !== 'all') {
    conditions.push('enabled = ?');
    values.push(status === 'enabled' ? 1 : 0);
  }

  const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
  const matching = client.prepare('SELECT COUNT(*) AS total FROM source_configurations' + where)
    .get(...values) as { total: number };
  const aggregate = client.prepare(
    'SELECT COUNT(*) AS configuredTotal, COALESCE(SUM(enabled), 0) AS enabledTotal FROM source_configurations'
  ).get() as { configuredTotal: number; enabledTotal: number };
  const pageCount = Math.ceil(matching.total / pageSize);
  const page = Math.min(requestedPage, Math.max(1, pageCount));
  const rows = client.prepare(
    'SELECT id, kind, display_name AS displayName, identifier, enabled, last_success_at AS lastSuccessAt, last_error_at AS lastErrorAt, last_error_code AS lastErrorCode ' +
    'FROM source_configurations' + where + ' ORDER BY display_name COLLATE NOCASE, id LIMIT ? OFFSET ?'
  ).all(...values, pageSize, (page - 1) * pageSize) as Array<Omit<SourceListItem, 'enabled'> & { enabled: number }>;

  return {
    sources: rows.map((source) => ({ ...source, enabled: source.enabled === 1 })),
    total: matching.total,
    configuredTotal: aggregate.configuredTotal,
    enabledTotal: aggregate.enabledTotal,
    page,
    pageSize,
    pageCount
  };
}

export function listEnabledPublicPageSourceIds(): string[] {
  const rows = getDatabase().sqlite.prepare(
    "SELECT id FROM source_configurations WHERE kind = 'public_page' AND enabled = 1 ORDER BY display_name COLLATE NOCASE, id"
  ).all() as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

function parseSourceHealthExclusionReasons(value: string | null | undefined): Array<{ reason: string; count: number }> {
  try {
    const parsed: unknown = JSON.parse(value ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.entries(parsed as Record<string, unknown>)
        .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] > 0)
        .map(([reason, count]) => ({ reason, count }))
        .toSorted((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
    }
  } catch { /* Older or malformed event data has no exclusion breakdown. */ }
  return [];
}

export const MAX_SOURCE_HEALTH_EVENTS = 12_000;

export function pruneSourceHealthEvents(maxEvents = MAX_SOURCE_HEALTH_EVENTS): void {
  const retain = Number.isSafeInteger(maxEvents)
    ? Math.max(1, Math.min(MAX_SOURCE_HEALTH_EVENTS, maxEvents))
    : MAX_SOURCE_HEALTH_EVENTS;
  const client = getDatabase().sqlite;
  const total = (client.prepare('SELECT COUNT(*) AS count FROM source_health_events').get() as { count: number }).count;
  if (total <= retain) return;
  client.prepare(`
    DELETE FROM source_health_events
    WHERE id NOT IN (SELECT id FROM source_health_events ORDER BY id DESC LIMIT ?)
  `).run(retain);
}

export function listSourceHealthHistory(sourceId: string, limit = 20, beforeId?: number): SourceHealthHistoryPage {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const query = beforeId === undefined
    ? getDatabase().sqlite.prepare(`
        SELECT id, search_run_id AS searchRunId, status, started_at AS startedAt,
          completed_at AS completedAt, duration_ms AS durationMs, jobs_returned AS jobsReturned,
          jobs_discovered AS jobsDiscovered, jobs_fetched AS jobsFetched,
          jobs_parsed AS jobsParsed, jobs_stored AS jobsStored, jobs_deduplicated AS jobsDeduplicated,
          jobs_excluded AS jobsExcluded, rejected_jobs AS rejectedJobs, exclusion_reasons_json AS exclusionReasonsJson,
          error_code AS errorCode, error_message AS errorMessage
        FROM source_health_events
        WHERE source_configuration_id = ?
        ORDER BY id DESC LIMIT ?
      `)
    : getDatabase().sqlite.prepare(`
        SELECT id, search_run_id AS searchRunId, status, started_at AS startedAt,
          completed_at AS completedAt, duration_ms AS durationMs, jobs_returned AS jobsReturned,
          jobs_discovered AS jobsDiscovered, jobs_fetched AS jobsFetched,
          jobs_parsed AS jobsParsed, jobs_stored AS jobsStored, jobs_deduplicated AS jobsDeduplicated,
          jobs_excluded AS jobsExcluded, rejected_jobs AS rejectedJobs, exclusion_reasons_json AS exclusionReasonsJson,
          error_code AS errorCode, error_message AS errorMessage
        FROM source_health_events
        WHERE source_configuration_id = ? AND id < ?
        ORDER BY id DESC LIMIT ?
      `);
  const rows = (beforeId === undefined
    ? query.all(sourceId, safeLimit + 1)
    : query.all(sourceId, beforeId, safeLimit + 1)) as Array<SourceHealthHistoryItem & { exclusionReasonsJson?: string }>;
  return {
    events: rows.slice(0, safeLimit).map(({ exclusionReasonsJson, ...event }) => ({
      ...event,
      exclusionReasons: parseSourceHealthExclusionReasons(exclusionReasonsJson)
    })),
    hasMore: rows.length > safeLimit
  };
}


export interface SourceIngestionStats {
  periodDays: number;
  fetchAttempts: number;
  successfulFetches: number;
  failedFetches: number;
  jobsReturned: number;
  jobsDiscovered: number;
  jobsFetched: number;
  jobsParsed: number;
  jobsStored: number;
  jobsInserted: number;
  jobsDeduplicated: number;
  jobsMerged: number;
  jobsExcluded: number;
  rejectedJobs: number;
  jobsShown: number;
  exclusionReasons: Array<{ reason: string; count: number }>;
  lastFetchedAt: string | null;
}

export function listSourceHealthHistories(sourceIds: string[], limit = 5): Record<string, SourceHealthHistoryPage> {
  if (!sourceIds.length) return {};
  const uniqueIds = [...new Set(sourceIds)];
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rows = getDatabase().sqlite.prepare(`
    WITH ranked AS (
      SELECT id, source_configuration_id AS sourceId, search_run_id AS searchRunId,
        status, started_at AS startedAt, completed_at AS completedAt,
        duration_ms AS durationMs, jobs_returned AS jobsReturned,
        jobs_discovered AS jobsDiscovered, jobs_fetched AS jobsFetched,
        jobs_parsed AS jobsParsed, jobs_stored AS jobsStored,
        jobs_deduplicated AS jobsDeduplicated, jobs_excluded AS jobsExcluded,
        rejected_jobs AS rejectedJobs, exclusion_reasons_json AS exclusionReasonsJson,
        error_code AS errorCode, error_message AS errorMessage,
        ROW_NUMBER() OVER (PARTITION BY source_configuration_id ORDER BY id DESC) AS rowNumber
      FROM source_health_events
      WHERE source_configuration_id IN (${placeholders})
    )
    SELECT id, sourceId, searchRunId, status, startedAt, completedAt, durationMs,
      jobsReturned, jobsDiscovered, jobsFetched, jobsParsed, jobsStored,
      jobsDeduplicated, jobsExcluded, rejectedJobs, exclusionReasonsJson,
      errorCode, errorMessage, rowNumber
    FROM ranked
    WHERE rowNumber <= ?
    ORDER BY sourceId, id DESC
  `).all(...uniqueIds, safeLimit + 1) as Array<SourceHealthHistoryItem & {
    sourceId: string;
    exclusionReasonsJson?: string;
    rowNumber: number;
  }>;
  const grouped = new Map<string, SourceHealthHistoryPage>();
  for (const row of rows) {
    const { sourceId, exclusionReasonsJson, rowNumber, ...event } = row;
    const page = grouped.get(sourceId) ?? { events: [], hasMore: false };
    if (rowNumber <= safeLimit) {
      page.events.push({
        ...event,
        exclusionReasons: parseSourceHealthExclusionReasons(exclusionReasonsJson)
      });
    } else {
      page.hasMore = true;
    }
    grouped.set(sourceId, page);
  }
  return Object.fromEntries(uniqueIds.map((id) => [id, grouped.get(id) ?? { events: [], hasMore: false }]));
}

export function getSourceIngestionStatsForSources(sourceIds: string[], periodDays = 30): Record<string, SourceIngestionStats> {
  if (!sourceIds.length) return {};
  const uniqueIds = [...new Set(sourceIds)];
  const safeDays = Math.max(1, Math.min(365, Math.floor(periodDays)));
  const since = new Date(Date.now() - safeDays * 86400000).toISOString();
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const client = getDatabase().sqlite;
  const aggregates = client.prepare(`
    SELECT source_configuration_id AS sourceId, COUNT(*) AS fetchAttempts,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS successfulFetches,
      SUM(CASE WHEN status = 'failure' THEN 1 ELSE 0 END) AS failedFetches,
      SUM(jobs_returned) AS jobsReturned, SUM(jobs_discovered) AS jobsDiscovered,
      SUM(jobs_fetched) AS jobsFetched, SUM(jobs_parsed) AS jobsParsed,
      SUM(jobs_stored) AS jobsStored, SUM(jobs_deduplicated) AS jobsDeduplicated,
      SUM(jobs_excluded) AS jobsExcluded, SUM(rejected_jobs) AS rejectedJobs,
      MAX(completed_at) AS lastFetchedAt
    FROM source_health_events
    WHERE source_configuration_id IN (${placeholders}) AND completed_at >= ?
    GROUP BY source_configuration_id
  `).all(...uniqueIds, since) as Array<{
    sourceId: string;
    fetchAttempts: number;
    successfulFetches: number | null;
    failedFetches: number | null;
    jobsReturned: number | null;
    jobsDiscovered: number | null;
    jobsFetched: number | null;
    jobsParsed: number | null;
    jobsStored: number | null;
    jobsDeduplicated: number | null;
    jobsExcluded: number | null;
    rejectedJobs: number | null;
    lastFetchedAt: string | null;
  }>;
  const reasonRows = client.prepare(`
    SELECT source_configuration_id AS sourceId, exclusion_reasons_json AS exclusionReasonsJson
    FROM source_health_events
    WHERE source_configuration_id IN (${placeholders}) AND completed_at >= ? AND status = 'success'
  `).all(...uniqueIds, since) as Array<{ sourceId: string; exclusionReasonsJson: string | null }>;
  const shownRows = client.prepare(`
    SELECT r.source_configuration_id AS sourceId, COUNT(DISTINCT j.id) AS count
    FROM job_source_records r
    JOIN job_postings j ON j.id = r.job_posting_id
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE r.source_configuration_id IN (${placeholders})
      AND COALESCE(m.excluded, 0) = 0
      AND COALESCE(d.state, '') != 'hidden'
    GROUP BY r.source_configuration_id
  `).all(...uniqueIds) as Array<{ sourceId: string; count: number }>;
  const aggregateBySource = new Map(aggregates.map((row) => [row.sourceId, row]));
  const shownBySource = new Map(shownRows.map((row) => [row.sourceId, row.count]));
  const reasonsBySource = new Map<string, Map<string, number>>();
  for (const row of reasonRows) {
    let parsed: unknown;
    try { parsed = JSON.parse(row.exclusionReasonsJson ?? '{}'); } catch { continue; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    const counts = reasonsBySource.get(row.sourceId) ?? new Map<string, number>();
    for (const [reason, count] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0) {
        counts.set(reason, (counts.get(reason) ?? 0) + count);
      }
    }
    reasonsBySource.set(row.sourceId, counts);
  }

  return Object.fromEntries(uniqueIds.map((sourceId) => {
    const aggregate = aggregateBySource.get(sourceId);
    const reasonCounts = reasonsBySource.get(sourceId) ?? new Map<string, number>();
    return [sourceId, {
      periodDays: safeDays,
      fetchAttempts: aggregate?.fetchAttempts ?? 0,
      successfulFetches: aggregate?.successfulFetches ?? 0,
      failedFetches: aggregate?.failedFetches ?? 0,
      jobsReturned: aggregate?.jobsReturned ?? 0,
      jobsDiscovered: aggregate?.jobsDiscovered ?? 0,
      jobsFetched: aggregate?.jobsFetched ?? 0,
      jobsParsed: aggregate?.jobsParsed ?? 0,
      jobsStored: aggregate?.jobsStored ?? 0,
      jobsInserted: aggregate?.jobsStored ?? 0,
      jobsDeduplicated: aggregate?.jobsDeduplicated ?? 0,
      jobsMerged: aggregate?.jobsDeduplicated ?? 0,
      jobsExcluded: aggregate?.jobsExcluded ?? 0,
      rejectedJobs: aggregate?.rejectedJobs ?? 0,
      jobsShown: shownBySource.get(sourceId) ?? 0,
      exclusionReasons: [...reasonCounts].map(([reason, count]) => ({ reason, count }))
        .toSorted((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)).slice(0, 10),
      lastFetchedAt: aggregate?.lastFetchedAt ?? null
    }];
  }));
}

export function getSourceIngestionStats(sourceId: string, periodDays = 30): SourceIngestionStats {
  const safeDays = Math.max(1, Math.min(365, Math.floor(periodDays)));
  const client = getDatabase().sqlite;
  const since = new Date(Date.now() - safeDays * 86400000).toISOString();
  const aggregate = client.prepare(`
    SELECT COUNT(*) AS fetchAttempts,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS successfulFetches,
      SUM(CASE WHEN status = 'failure' THEN 1 ELSE 0 END) AS failedFetches,
      SUM(jobs_returned) AS jobsReturned,
      SUM(jobs_discovered) AS jobsDiscovered,
      SUM(jobs_fetched) AS jobsFetched,
      SUM(jobs_parsed) AS jobsParsed,
      SUM(jobs_stored) AS jobsStored,
      SUM(jobs_deduplicated) AS jobsDeduplicated,
      SUM(jobs_excluded) AS jobsExcluded,
      SUM(rejected_jobs) AS rejectedJobs,
      MAX(completed_at) AS lastFetchedAt
    FROM source_health_events
    WHERE source_configuration_id = ? AND completed_at >= ?
  `).get(sourceId, since) as {
    fetchAttempts: number;
    successfulFetches: number | null;
    failedFetches: number | null;
    jobsReturned: number | null;
    jobsDiscovered: number | null;
    jobsFetched: number | null;
    jobsParsed: number | null;
    jobsStored: number | null;
    jobsDeduplicated: number | null;
    jobsExcluded: number | null;
    rejectedJobs: number | null;
    lastFetchedAt: string | null;
  };
  const reasonRows = client.prepare(`
    SELECT exclusion_reasons_json AS exclusionReasonsJson
    FROM source_health_events
    WHERE source_configuration_id = ? AND completed_at >= ? AND status = 'success'
  `).all(sourceId, since) as Array<{ exclusionReasonsJson: string }>;
  const reasonCounts = new Map<string, number>();
  for (const row of reasonRows) {
    try {
      const parsed: unknown = JSON.parse(row.exclusionReasonsJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      for (const [reason, count] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0) {
          reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + count);
        }
      }
    } catch { /* Ignore malformed historical summaries. */ }
  }
  const jobsShown = (client.prepare(`
    SELECT COUNT(DISTINCT j.id) AS count
    FROM job_source_records r
    JOIN job_postings j ON j.id = r.job_posting_id
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE r.source_configuration_id = ?
      AND COALESCE(m.excluded, 0) = 0
      AND COALESCE(d.state, '') != 'hidden'
  `).get(sourceId) as { count: number }).count;
  return {
    periodDays: safeDays,
    fetchAttempts: aggregate.fetchAttempts,
    successfulFetches: aggregate.successfulFetches ?? 0,
    failedFetches: aggregate.failedFetches ?? 0,
    jobsReturned: aggregate.jobsReturned ?? 0,
    jobsDiscovered: aggregate.jobsDiscovered ?? 0,
    jobsFetched: aggregate.jobsFetched ?? 0,
    jobsParsed: aggregate.jobsParsed ?? 0,
    jobsStored: aggregate.jobsStored ?? 0,
    jobsInserted: aggregate.jobsStored ?? 0,
    jobsDeduplicated: aggregate.jobsDeduplicated ?? 0,
    jobsMerged: aggregate.jobsDeduplicated ?? 0,
    jobsExcluded: aggregate.jobsExcluded ?? 0,
    rejectedJobs: aggregate.rejectedJobs ?? 0,
    jobsShown,
    exclusionReasons: [...reasonCounts].map(([reason, count]) => ({ reason, count }))
      .toSorted((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)).slice(0, 10),
    lastFetchedAt: aggregate.lastFetchedAt
  };
}

export function addSource(input: { kind: SourceConfig['kind']; displayName: string; identifier: string; enabled?: boolean }) {
  const id = randomUUID();
  const displayName = input.displayName.trim();
  const tenantUrlKinds = new Set(["bamboohr","jazzhr","rippling","paylocity","ukg","oracle_recruiting","successfactors","icims","neogov"]);
  const identifier = input.kind === 'public_page' || tenantUrlKinds.has(input.kind)
    ? normalizePublicHttpsUrl(input.identifier)
    : input.identifier.trim();
  if (!displayName || displayName.length > 100) throw new Error('Enter a source name between 1 and 100 characters.');
  const validIdentifier = identifier !== null && (
    tenantUrlKinds.has(input.kind)
      ? detectEmployerBoardFromUrl(identifier)?.kind === input.kind
      : input.kind === 'workday'
      ? /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-z0-9_-]+$/i.test(identifier)
      : input.kind === 'lever' || input.kind === 'ashby'
        ? /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(identifier)
        : /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(identifier)
  );
  if (!identifier || input.kind !== 'public_page' && !validIdentifier) {
    throw new Error(input.kind === 'public_page' ? 'Enter a public HTTPS career-page URL.' : 'Enter a valid employer board identifier.');
  }
  const permissionDefaults = getSourceAccessDefaults();
  const defaultsAllowSourceOperations = permissionDefaults['jobs.discover'] &&
    permissionDefaults['jobs.fetch_details'] && permissionDefaults['jobs.store'] && permissionDefaults['jobs.display'];
  const enabled = Number(!requiresSourceAccessPolicy(input.kind) && defaultsAllowSourceOperations && (input.enabled ?? true));
  const result = getDatabase().sqlite.prepare(`
    INSERT INTO source_configurations (id, kind, display_name, identifier, enabled, created_at)
    SELECT ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)
    )
  `).run(id, input.kind, displayName, identifier, enabled, nowIso(), input.kind, identifier);
  if (result.changes !== 1) throw new Error('This source is already configured.');
  ensureSourceAccessPolicy(id, input.kind);
  return { id };
}

export function getJobMatchSummary(): JobMatchSummary {
  const client = getDatabase().sqlite;
  const counts = client.prepare(`
    SELECT COUNT(*) AS totalPostings,
      SUM(CASE WHEN m.excluded = 0 THEN 1 ELSE 0 END) AS matchedPostings,
      SUM(CASE WHEN m.excluded = 0 AND COALESCE(d.state, '') != 'hidden' THEN 1 ELSE 0 END) AS visiblePostings,
      SUM(CASE WHEN m.excluded = 0 AND d.state = 'hidden' THEN 1 ELSE 0 END) AS dismissedPostings,
      SUM(CASE WHEN m.excluded = 1 THEN 1 ELSE 0 END) AS excludedPostings,
      SUM(CASE WHEN m.job_posting_id IS NULL THEN 1 ELSE 0 END) AS unscoredPostings
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
  `).get() as {
    totalPostings: number;
    matchedPostings: number | null;
    visiblePostings: number | null;
    dismissedPostings: number | null;
    excludedPostings: number | null;
    unscoredPostings: number | null;
  };
  const exclusionReasons = client.prepare(`
    SELECT COALESCE(exclusion_reason, 'Unspecified filter') AS reason, COUNT(*) AS count
    FROM job_matches
    WHERE excluded = 1
    GROUP BY exclusion_reason
    ORDER BY count DESC, reason ASC
    LIMIT 10
  `).all() as Array<{ reason: string; count: number }>;
  return {
    totalPostings: counts.totalPostings,
    matchedPostings: counts.matchedPostings ?? 0,
    visiblePostings: counts.visiblePostings ?? 0,
    dismissedPostings: counts.dismissedPostings ?? 0,
    excludedPostings: counts.excludedPostings ?? 0,
    unscoredPostings: counts.unscoredPostings ?? 0,
    exclusionReasons
  };
}

type JobRow = Omit<JobListItem, 'distanceMiles' | 'sourceDetails'>;

function enrichJobRows(rows: JobRow[], preferences: SearchPreferences): JobListItem[] {
  if (!rows.length) return [];
  const client = getDatabase().sqlite;
  const ids = rows.map((job) => job.id);
  const placeholders = ids.map(() => '?').join(', ');
  const sourceRows = client.prepare(`
    SELECT r.job_posting_id AS jobPostingId, s.id AS sourceId,
      s.display_name AS name, r.source_url AS url, r.apply_url AS applyUrl,
      r.retrieved_at AS retrievedAt
    FROM job_source_records r
    JOIN source_configurations s ON s.id = r.source_configuration_id
    WHERE r.job_posting_id IN (${placeholders})
    UNION ALL
    SELECT r.job_posting_id AS jobPostingId, f.id AS sourceId,
      f.display_name AS name, r.source_url AS url, r.apply_url AS applyUrl,
      r.retrieved_at AS retrievedAt
    FROM custom_feed_job_records r
    JOIN custom_feeds f ON f.id = r.feed_id
    WHERE r.job_posting_id IN (${placeholders})
    ORDER BY retrievedAt DESC
  `).all(...ids, ...ids) as Array<JobSourceDetail & { jobPostingId: string }>;
  const grouped = new Map<string, JobSourceDetail[]>();
  for (const source of sourceRows) {
    const items = grouped.get(source.jobPostingId) ?? [];
    if (!items.some((item) => item.sourceId === source.sourceId)) {
      items.push({
        sourceId: source.sourceId,
        name: source.name,
        url: source.url,
        applyUrl: source.applyUrl,
        retrievedAt: source.retrievedAt
      });
    }
    grouped.set(source.jobPostingId, items);
  }
  return rows.map((job) => {
    const sourceDetails = grouped.get(job.id) ?? (job.manualUrl ? [{
      sourceId: 'manual',
      name: 'Manual entry',
      url: job.manualUrl,
      applyUrl: job.manualUrl,
      retrievedAt: job.lastVerifiedAt ?? job.lastSeenAt
    }] : []);
    return {
      ...job,
      descriptionText: normalizeJobDescription(job.descriptionText),
      sourceDetails,
      sourceNames: job.sourceNames ?? (sourceDetails.map((source) => source.name).join(', ') || null),
      categoryIds: getJobCategoryIds(job.id),
      distanceMiles: distanceFromSearchOrigin(job.locationText, preferences.postalCode, preferences.locationLabel)
    };
  });
}

export function listJobs(limit = 50, view: 'visible' | 'hidden' = 'visible', includeFederated = true, sourceBackedOnly = false, rescoreMatches = true): JobListItem[] {
  if (rescoreMatches) rescoreStaleJobMatches(100);
  const preferences = getSearchPreferences();
  const jobs = getDatabase().sqlite.prepare(`
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.employment_type AS employmentType, j.work_arrangement AS workArrangement,
      j.pay_min_cents AS payMinCents, j.pay_max_cents AS payMaxCents,
      j.pay_period AS payPeriod, j.currency, j.description_text AS descriptionText,
      j.manual_url AS manualUrl, j.posted_at AS postedAt, j.status, j.is_government AS isGovernment, j.first_seen_at AS firstSeenAt, j.last_seen_at AS lastSeenAt, j.last_verified_at AS lastVerifiedAt, j.is_government AS isGovernment,
      j.likely_stale = 1 AS likelyStale, j.repost_count AS repostCount,
      m.score, m.reasons_json AS reasonsJson, m.requirement_matches_json AS requirementMatchesJson, m.breakdown_json AS breakdownJson, 0 AS searchRelevance, d.state AS disposition, j.is_government AS isGovernment,
      COALESCE(
        j.manual_url,
        (SELECT r.source_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM federated_job_records r WHERE r.job_posting_id = j.id ORDER BY r.last_synced_at DESC LIMIT 1)
      ) AS sourceUrl,
      COALESCE(
        (SELECT r.apply_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM federated_job_records r WHERE r.job_posting_id = j.id ORDER BY r.last_synced_at DESC LIMIT 1)
      ) AS applyUrl,
      COALESCE((SELECT group_concat(DISTINCT source_name) FROM (
        SELECT CASE WHEN s.kind = 'remotive' THEN 'Remotive' ELSE s.display_name END AS source_name FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id
        UNION
        SELECT f.display_name AS source_name FROM custom_feed_job_records r JOIN custom_feeds f ON f.id = r.feed_id WHERE r.job_posting_id = j.id
        UNION
        SELECT NULLIF(r.source_names, '') AS source_name FROM federated_job_records r WHERE r.job_posting_id = j.id
      )), '') AS sourceNames
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE ((? = 'visible' AND COALESCE(d.state, '') != 'hidden') OR (? = 'hidden' AND d.state = 'hidden'))
      AND COALESCE(m.excluded, 0) = 0 AND (? = 1 OR j.is_government = 0)
      AND (? = 1 OR NOT EXISTS (SELECT 1 FROM federated_job_records federation WHERE federation.job_posting_id = j.id))
      AND (NOT EXISTS (SELECT 1 FROM federated_job_records federation WHERE federation.job_posting_id = j.id)
        OR EXISTS (SELECT 1 FROM federated_job_records federation WHERE federation.job_posting_id = j.id AND federation.last_synced_at >= ?)
        OR EXISTS (SELECT 1 FROM job_source_records local_source WHERE local_source.job_posting_id = j.id)
        OR EXISTS (SELECT 1 FROM custom_feed_job_records local_feed WHERE local_feed.job_posting_id = j.id))
      AND (j.valid_through IS NULL OR j.valid_through > ?)
      AND (? = 0 OR EXISTS (SELECT 1 FROM job_source_records source_row WHERE source_row.job_posting_id = j.id)
        OR EXISTS (SELECT 1 FROM custom_feed_job_records feed_row WHERE feed_row.job_posting_id = j.id))
    ORDER BY COALESCE(m.score, 0) DESC, j.last_seen_at DESC
    LIMIT ?
  `).all(view, view, preferences.includeGovernmentJobs === false ? 0 : 1, includeFederated ? 1 : 0,
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), new Date().toISOString(), sourceBackedOnly ? 1 : 0,
    Math.max(1, Math.min(limit, 100))) as JobRow[];
  return enrichJobRows(jobs, preferences);
}

export function listHiddenJobs(limit = 50, rescoreMatches = true): JobListItem[] {
  return listJobs(limit, 'hidden', true, false, rescoreMatches);
}

export function searchJobs(filters: JobSearchFilters, rescoreMatches = true): JobSearchResults {
  const client = getDatabase().sqlite;
  if (rescoreMatches) rescoreStaleJobMatches(100);
  const preferences = getSearchPreferences();
  const query = filters.query.trim().slice(0, 120);
  const location = filters.location.trim().slice(0, 100);
  const employmentType = ['fulltime', 'parttime', 'internship', 'contract', 'temporary'].includes(filters.employmentType)
    ? filters.employmentType : '';
  const workArrangement = ['remote', 'hybrid', 'onsite'].includes(filters.workArrangement)
    ? filters.workArrangement : '';
  const sourceId = filters.sourceId.trim().slice(0, 80);
  const postedWithinDays = [7, 14, 30, 90].includes(filters.postedWithinDays ?? 0)
    ? filters.postedWithinDays : null;
  const sort = ['relevance', 'newest', 'oldest', 'company', 'recently_seen'].includes(filters.sort)
    ? filters.sort : 'relevance';
  const pageSize = [10, 20, 50].includes(filters.pageSize) ? filters.pageSize : 20;
  const requestedPage = Number.isSafeInteger(filters.page) ? Math.max(1, Math.min(filters.page, 10000)) : 1;

  const searchTerms = [...new Set(query.normalize('NFKC').toLocaleLowerCase('en-US')
    .match(/[\p{L}\p{N}]+(?:[+#.]+)?/gu) ?? [])].slice(0, 8);
  const ftsQuery = searchTerms.map((term) => '"' + term.replaceAll('"', '""') + '"*').join(' OR ');
  const ftsIds = ftsQuery
    ? (client.prepare(`
        SELECT j.id
        FROM job_postings_fts
        JOIN job_postings j ON j.rowid = job_postings_fts.rowid
        WHERE job_postings_fts MATCH ?
        ORDER BY CASE WHEN instr(lower(j.title), lower(?)) > 0 THEN 0 ELSE 1 END,
          bm25(job_postings_fts, 8.0, 3.0, 1.0)
        LIMIT 800
      `).all(ftsQuery, query) as Array<{ id: string }>).map((row) => row.id)
    : [];
  const semanticCandidates = preferences.recommendationSemanticEnabled === false
    ? []
    : getSemanticRecommendationCandidates(800);
  const fused = reciprocalRankFusion([ftsIds, semanticCandidates.map((item) => item.id)]);
  const searchRankRows = [...fused.entries()]
    .toSorted((left, right) => right[1] - left[1])
    .slice(0, 1200);
  const searchRankCte = searchRankRows.length
    ? 'search_rank(id, score) AS (VALUES ' + searchRankRows.map(() => '(?, ?)').join(',') + ')'
    : 'search_rank AS (SELECT NULL AS id, NULL AS score WHERE 0)';
  const searchRankParameters: Array<string | number> = searchRankRows.flatMap(([id, score]) => [id, score]);
  const semanticParameters: Array<string | number> = semanticCandidates.flatMap((item) => [item.id, item.similarity]);
  const semanticCte = semanticCandidates.length
    ? 'semantic_match(id, similarity) AS (VALUES ' + semanticCandidates.map(() => '(?, ?)').join(',') + ')'
    : 'semantic_match AS (SELECT NULL AS id, NULL AS similarity WHERE 0)';
  const semanticWeight = preferences.recommendationSemanticEnabled === false
    ? 0
    : getSemanticWeightEstimate().weightPercent / 100;
  const semanticScoreExpression = 'CASE WHEN semantic_match.similarity IS NOT NULL AND m.score IS NOT NULL ' +
    'THEN CAST(ROUND(m.score * ' + (1 - semanticWeight).toFixed(4) + ' + semantic_match.similarity * 100 * ' + semanticWeight.toFixed(4) + ') AS INTEGER) ELSE m.score END';
  const semanticJoin = 'LEFT JOIN semantic_match ON semantic_match.id = j.id';
  const searchRankJoin = 'LEFT JOIN search_rank ON search_rank.id = j.id';
  const relevanceExpression = query
    ? 'COALESCE(search_rank.score, 0) * 100 + CASE WHEN instr(lower(j.title), lower(?)) > 0 THEN 100 ELSE 0 END'
    : 'COALESCE(search_rank.score, 0) * 100';
  const relevanceParameters: string[] = query ? [query] : [];
  const values: Array<string | number> = [];
  const conditions = [
    "COALESCE(m.excluded, 0) = 0",
    "COALESCE(d.state, '') != 'hidden'",
    "COALESCE(j.status, 'unknown') != 'closed'",
    "(NOT EXISTS (SELECT 1 FROM federated_job_records federation WHERE federation.job_posting_id = j.id) OR EXISTS (SELECT 1 FROM federated_job_records federation WHERE federation.job_posting_id = j.id AND federation.last_synced_at >= ?) OR EXISTS (SELECT 1 FROM job_source_records local_source WHERE local_source.job_posting_id = j.id) OR EXISTS (SELECT 1 FROM custom_feed_job_records local_feed WHERE local_feed.job_posting_id = j.id))",
    "(j.valid_through IS NULL OR j.valid_through > ?)"
  ];
  values.push(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), new Date().toISOString());
  if (preferences.includeGovernmentJobs === false) conditions.push('j.is_government = 0');
  conditions.push(`(
    NOT EXISTS (
      SELECT 1 FROM job_identity_cluster_members cluster_member
      JOIN job_identity_clusters cluster ON cluster.cluster_key = cluster_member.cluster_key
      WHERE cluster_member.job_posting_id = j.id AND cluster.canonical_job_posting_id != j.id
    )
    OR EXISTS (SELECT 1 FROM job_dispositions retained WHERE retained.job_posting_id = j.id AND retained.state IN ('saved','applied'))
    OR EXISTS (SELECT 1 FROM applications retained_app WHERE retained_app.job_posting_id = j.id)
  )`);
  const categoryIds = [...new Set((filters.categoryIds ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 12);
  if (categoryIds.length) {
    conditions.push("EXISTS (SELECT 1 FROM job_category_assignments category_filter WHERE category_filter.job_posting_id = j.id AND category_filter.category_id IN (" + categoryIds.map(() => "?").join(",") + "))");
    values.push(...categoryIds);
  }
  if (ftsQuery) conditions.push('search_rank.id IS NOT NULL');
  if (location) {
    conditions.push("instr(lower(COALESCE(j.location_text, '')), lower(?)) > 0");
    values.push(location);
  }
  if (employmentType) {
    conditions.push('j.employment_type = ?');
    values.push(employmentType);
  }
  if (workArrangement) {
    conditions.push('j.work_arrangement = ?');
    values.push(workArrangement);
  }
  if (sourceId) {
    const sourceRow = client.prepare(
      'SELECT display_name AS displayName FROM source_configurations WHERE id = ? UNION ALL SELECT display_name AS displayName FROM custom_feeds WHERE id = ? LIMIT 1'
    ).get(sourceId, sourceId) as { displayName: string } | undefined;
    conditions.push("(EXISTS (SELECT 1 FROM job_source_records filter_r WHERE filter_r.job_posting_id = j.id AND filter_r.source_configuration_id = ?) OR EXISTS (SELECT 1 FROM custom_feed_job_records filter_f WHERE filter_f.job_posting_id = j.id AND filter_f.feed_id = ?) OR (? != '' AND EXISTS (SELECT 1 FROM federated_job_records remote_filter WHERE remote_filter.job_posting_id = j.id AND instr(',' || lower(remote_filter.source_names) || ',', ',' || lower(?) || ',') > 0)))");
    values.push(sourceId, sourceId, sourceRow?.displayName ?? '', sourceRow?.displayName ?? '');
  }
  if (postedWithinDays !== null) {
    conditions.push('j.posted_at >= ?');
    values.push(new Date(Date.now() - postedWithinDays * 86400000).toISOString());
  }
  const minScore = [0, 40, 60, 75, 90].includes(filters.minScore ?? 0) ? (filters.minScore ?? 0) : 0;
  if (minScore > 0) {
    conditions.push('COALESCE(' + semanticScoreExpression + ', 0) >= ?');
    values.push(minScore);
  }
  if (filters.hasDescription === true) conditions.push("length(trim(COALESCE(j.description_text, ''))) > 0");
  if (filters.savedOnly === true) conditions.push("d.state = 'saved'");

  const where = conditions.join(' AND ');
  const totalRow = client.prepare(`
    WITH ${searchRankCte}, ${semanticCte}
    SELECT COUNT(*) AS total
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    ${semanticJoin}
    ${searchRankJoin}
    WHERE ${where}
  `).get(...searchRankParameters, ...semanticParameters, ...values) as { total: number };
  const pageCount = Math.max(1, Math.ceil(totalRow.total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const ordering: Record<JobSearchFilters['sort'], string> = {
    relevance: `(${relevanceExpression} * 0.6 + COALESCE(${semanticScoreExpression}, 0) * 0.4) DESC, j.last_seen_at DESC, j.id ASC`,
    newest: "CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END ASC, j.posted_at DESC, j.last_seen_at DESC, j.id ASC",
    oldest: "CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END ASC, j.posted_at ASC, j.last_seen_at DESC, j.id ASC",
    company: 'j.employer_name COLLATE NOCASE ASC, j.title COLLATE NOCASE ASC, j.id ASC',
    recently_seen: 'j.last_seen_at DESC, j.id ASC'
  };
  const rows = client.prepare(`
    WITH ${searchRankCte}, ${semanticCte}
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.employment_type AS employmentType, j.work_arrangement AS workArrangement,
      j.pay_min_cents AS payMinCents, j.pay_max_cents AS payMaxCents,
      j.pay_period AS payPeriod, j.currency, j.description_text AS descriptionText,
      j.manual_url AS manualUrl, j.posted_at AS postedAt, j.status,
      j.first_seen_at AS firstSeenAt, j.last_seen_at AS lastSeenAt, j.last_verified_at AS lastVerifiedAt,
      ${semanticScoreExpression} AS score, m.reasons_json AS reasonsJson,
      m.requirement_matches_json AS requirementMatchesJson, m.breakdown_json AS breakdownJson,
      semantic_match.similarity AS semanticSimilarity, ${relevanceExpression} AS searchRelevance, d.state AS disposition,
      COALESCE(
        j.manual_url,
        (SELECT r.source_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM federated_job_records r WHERE r.job_posting_id = j.id ORDER BY r.last_synced_at DESC LIMIT 1)
      ) AS sourceUrl,
      COALESCE(
        (SELECT r.apply_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM federated_job_records r WHERE r.job_posting_id = j.id ORDER BY r.last_synced_at DESC LIMIT 1)
      ) AS applyUrl,
      COALESCE((SELECT group_concat(DISTINCT source_name) FROM (
        SELECT CASE WHEN s.kind = 'remotive' THEN 'Remotive' ELSE s.display_name END AS source_name FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id
        UNION
        SELECT f.display_name AS source_name FROM custom_feed_job_records r JOIN custom_feeds f ON f.id = r.feed_id WHERE r.job_posting_id = j.id
        UNION
        SELECT NULLIF(r.source_names, '') AS source_name FROM federated_job_records r WHERE r.job_posting_id = j.id
      )), '') AS sourceNames
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    ${semanticJoin}
    ${searchRankJoin}
    WHERE ${where}
    ORDER BY ${ordering[sort]}
    LIMIT ? OFFSET ?
  `).all(...searchRankParameters, ...semanticParameters, ...relevanceParameters, ...values,
    ...(sort === 'relevance' ? relevanceParameters : []), pageSize, (page - 1) * pageSize) as JobRow[];
  const jobs = enrichJobRows(rows, preferences).map((job) => {
    const assessment = assessStoredJobQuality(job.id);
    const assessedJob = assessment ? {
      ...job,
      qualityScore: assessment.score,
      sourceAssurance: assessment.sourceAssurance,
      qualitySignals: assessment.signals
    } : job;
    if (typeof job.semanticSimilarity !== 'number' || job.score === null) return assessedJob;
    const semanticPercent = Math.round(Math.max(0, Math.min(1, job.semanticSimilarity)) * 100);
    let breakdown: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(job.breakdownJson ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) breakdown = parsed as Record<string, unknown>;
    } catch { /* Keep the existing explanation empty if stored JSON is invalid. */ }
    breakdown['signal:semantic'] = semanticPercent;
    let reasons: string[] = [];
    try {
      const parsed: unknown = JSON.parse(job.reasonsJson ?? '[]');
      if (Array.isArray(parsed)) reasons = parsed.filter((item): item is string => typeof item === 'string').slice(0, 20);
    } catch { /* Keep the existing explanation empty if stored JSON is invalid. */ }
    const semanticReason = 'Local semantic relevance: ' + semanticPercent + '% similarity to your confirmed profile and search preferences';
    const uniqueReasons = [...new Set(reasons.filter((reason) => reason !== semanticReason))];
    if (uniqueReasons.length >= 20) uniqueReasons.length = 19;
    uniqueReasons.push(semanticReason);
    return {
      ...assessedJob,
      breakdownJson: JSON.stringify(breakdown),
      reasonsJson: JSON.stringify(uniqueReasons)
    };
  });
  return {
    jobs,
    total: totalRow.total,
    page,
    pageSize,
    pageCount
  };
}

export function updateDisposition(jobId: string, state: 'saved' | 'hidden' | 'seen' | 'applied', reason?: HideFeedbackReason) {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobId)) return false;
  const previous = client.prepare('SELECT state FROM job_dispositions WHERE job_posting_id=?').get(jobId) as { state: string } | undefined;
  const application = client.prepare('SELECT id,status FROM applications WHERE job_posting_id=?').get(jobId) as { id: string; status: string } | undefined;
  const time = nowIso();
  client.prepare(
    'INSERT INTO job_dispositions (id, job_posting_id, state, updated_at, reason) VALUES (?, ?, ?, ?, ?) ' +
    'ON CONFLICT(job_posting_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at, reason = COALESCE(excluded.reason, job_dispositions.reason)'
  ).run(randomUUID(), jobId, state, time, reason ?? null);
  if (state === 'saved' && previous?.state !== 'saved') {
    recordRecommendationOutcome(jobId, 'saved', 1, 0.8, application?.id ?? null);
    recordProgressEvent('job_saved', 'job-saved:' + jobId);
  } else if (state === 'hidden' && previous?.state !== 'hidden') {
    recordRecommendationOutcome(jobId, 'not_interested', -1, 0.8, application?.id ?? null);
  } else if (state === 'applied' && previous?.state !== 'applied' && application?.status !== 'applied') {
    recordRecommendationOutcome(jobId, 'applied', 1, 2.2, application?.id ?? null);
  }
  if (state === 'applied' && previous?.state !== 'applied') {
    recordProgressEvent('application_applied', application ? 'application-applied:' + application.id : 'job-applied:' + jobId);
  }
  if (state === 'saved' || state === 'applied' || state === 'hidden') {
    client.prepare('UPDATE job_matches SET scoring_version = 0').run();
  }
  invalidateRecommendationCache();
  return true;
}

export function addManualJob(input: { title: string; employerName: string; locationText: string; url: string; descriptionText?: string | undefined }) {
  if (!isSafeJobUrl(input.url)) throw new Error('Job URL must use HTTPS.');
  const client = getDatabase().sqlite;
  const key = canonicalJobKey(input.employerName, input.title, input.locationText || null, input.locationText ? null : input.url, input.url);
  const existing = client.prepare(`
    SELECT id FROM job_postings WHERE manual_url = ?
    UNION SELECT job_posting_id AS id FROM job_source_records WHERE source_url = ? OR apply_url = ?
    UNION SELECT job_posting_id AS id FROM custom_feed_job_records WHERE source_url = ? OR apply_url = ?
    LIMIT 1
  `).get(input.url, input.url, input.url, input.url, input.url) as { id: string } | undefined
    ?? findPostingByUrl(client, input.url)
    ?? client.prepare('SELECT id FROM job_postings WHERE canonical_key = ?').get(key) as { id: string } | undefined;
  const id = existing?.id ?? randomUUID();
  const time = nowIso();
  const descriptionText = input.descriptionText ? normalizeJobDescription(input.descriptionText) : null;
  const descriptionHash = descriptionText ? createHash('sha256').update(descriptionText).digest('hex') : null;
  const isGovernment = isGovernmentEmployer(input.employerName) || isGovernmentUrl(input.url);
  if (existing) {
    client.prepare('UPDATE job_postings SET title = ?, employer_name = ?, location_text = ?, manual_url = ?, description_text = CASE WHEN ? IS NOT NULL AND (description_hash IS NULL OR description_hash != ?) THEN ? ELSE description_text END, description_hash = COALESCE(?, description_hash), is_government = CASE WHEN ? = 1 THEN 1 ELSE is_government END, last_seen_at = ? WHERE id = ?').run(input.title, input.employerName, input.locationText || null, input.url, descriptionHash, descriptionHash, descriptionText, descriptionHash, isGovernment ? 1 : 0, time, id);
  } else {
    client.prepare("INSERT INTO job_postings (id, canonical_key, title, employer_name, location_text, description_text, description_hash, is_government, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?)").run(id, key, input.title, input.employerName, input.locationText || null, descriptionText, descriptionHash, isGovernment ? 1 : 0, input.url, time, time);
  }
  persistJobDedupSignature(client, id, time);
  const scoringContext = createScoringContext();
  const match = scoreJob({ title: input.title, employerName: input.employerName, locationText: input.locationText || null, employmentType: null, employmentRelationship: null, workArrangement: null, descriptionText: input.descriptionText ?? null, postedAt: null }, getSearchPreferences(), scoringContext.candidate, scoringContext);
  classifyStoredJobs(20000);
  client.prepare(`INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, requirement_matches_json, excluded, exclusion_reason, scoring_version, evaluated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${SCORING_VERSION}, ?) ON CONFLICT(job_posting_id) DO UPDATE SET score = excluded.score, breakdown_json = excluded.breakdown_json, reasons_json = excluded.reasons_json, requirement_matches_json = excluded.requirement_matches_json, excluded = excluded.excluded, exclusion_reason = excluded.exclusion_reason, scoring_version = excluded.scoring_version, evaluated_at = excluded.evaluated_at`).run(randomUUID(), id, match.score, JSON.stringify(match.breakdown), JSON.stringify(match.reasons), JSON.stringify(match.requirementMatches), match.excluded ? 1 : 0, match.exclusionReason, time);
  invalidateRecommendationCache();
  enqueueRecommendationTask('quality_batch', 'quality-manual:' + id + ':' + randomUUID(), {}, 6);
  if (getSearchPreferences().recommendationSemanticEnabled !== false) {
    enqueueRecommendationTask('job_embedding_batch', 'job-embedding-manual:' + id + ':' + randomUUID(), {}, 6);
  }
  return { id };
}


export function saveFederatedJobMirror(input: FederatedJobPayload, originNodeId: string): string | null {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(originNodeId) || !input.id || input.id.length > 128
    || !input.title.trim() || !input.employerName.trim()) return null;
  const sourceUrl = input.sourceUrl ?? input.manualUrl ?? input.applyUrl;
  if (!sourceUrl || !isSafeJobUrl(sourceUrl)) return null;
  const applyUrl = input.applyUrl && isSafeJobUrl(input.applyUrl) ? input.applyUrl : null;
  const client = getDatabase().sqlite;
  const save = client.transaction(() => {
  const activeJobTombstone = client.prepare(
    'SELECT 1 FROM federated_job_tombstones WHERE origin_node_id = ? AND remote_job_id = ? AND expires_at > ?'
  ).get(originNodeId, input.id, nowIso());
  if (activeJobTombstone) return null;
  const suppliedSourceKeys = input.sourceKeys === undefined
    ? undefined
    : [...new Set(input.sourceKeys.filter((value) => /^[a-f0-9]{64}$/.test(value)))].slice(0, 100);
  if (suppliedSourceKeys && suppliedSourceKeys.length === 0) return null;
  const activeSourceKeys = suppliedSourceKeys?.filter((sourceKey) => !client.prepare(
    'SELECT 1 FROM federated_source_tombstones WHERE origin_node_id = ? AND source_key = ? AND expires_at > ?'
  ).get(originNodeId, sourceKey, nowIso()));
  if (suppliedSourceKeys && !activeSourceKeys?.length) return null;
  let key = canonicalJobKey(input.employerName, input.title, input.locationText, input.locationText ? null : sourceUrl);
  const existing = client.prepare('SELECT id, canonical_key AS canonicalKey FROM job_postings WHERE canonical_key = ?')
    .get(key) as { id: string; canonicalKey: string } | undefined
    ?? (() => {
      const byUrl = findPostingByUrl(client, sourceUrl);
      if (!byUrl) return undefined;
      return client.prepare('SELECT id, canonical_key AS canonicalKey FROM job_postings WHERE id = ?')
        .get(byUrl.id) as { id: string; canonicalKey: string } | undefined;
    })();
  if (existing) key = existing.canonicalKey;
  const id = existing?.id ?? randomUUID();
  const timestamp = nowIso();
  const firstSeenAt = input.firstSeenAt && Number.isFinite(Date.parse(input.firstSeenAt)) ? input.firstSeenAt : timestamp;
  const lastSeenAt = input.lastSeenAt && Number.isFinite(Date.parse(input.lastSeenAt)) ? input.lastSeenAt : timestamp;
  const postedAt = input.postedAt && Number.isFinite(Date.parse(input.postedAt)) ? input.postedAt : null;
  const normalizedDescription = input.descriptionText ? normalizeJobDescription(input.descriptionText) : null;
  const descriptionText = normalizedDescription ? normalizedDescription.slice(0, 30000) : null;
  const descriptionHash = descriptionText ? createHash('sha256').update(descriptionText).digest('hex') : null;
  const status = ['active', 'stale', 'closed', 'unknown'].includes(input.status) ? input.status : 'unknown';
  const isGovernment = input.isGovernment || isGovernmentEmployer(input.employerName) || isGovernmentUrl(sourceUrl);
  client.prepare(`
    INSERT INTO job_postings (
      id, canonical_key, title, employer_name, location_text, employment_type, work_arrangement,
      pay_min_cents, pay_max_cents, pay_period, currency, description_text, description_hash,
      is_government, manual_url, posted_at, status, first_seen_at, last_seen_at, last_verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(canonical_key) DO UPDATE SET
      title = excluded.title,
      employer_name = excluded.employer_name,
      location_text = excluded.location_text,
      employment_type = COALESCE(excluded.employment_type, job_postings.employment_type),
      work_arrangement = COALESCE(excluded.work_arrangement, job_postings.work_arrangement),
      pay_min_cents = COALESCE(excluded.pay_min_cents, job_postings.pay_min_cents),
      pay_max_cents = COALESCE(excluded.pay_max_cents, job_postings.pay_max_cents),
      pay_period = COALESCE(excluded.pay_period, job_postings.pay_period),
      currency = COALESCE(excluded.currency, job_postings.currency),
      description_text = CASE WHEN excluded.description_text IS NOT NULL THEN excluded.description_text ELSE job_postings.description_text END,
      description_hash = COALESCE(excluded.description_hash, job_postings.description_hash),
      is_government = CASE WHEN excluded.is_government = 1 THEN 1 ELSE job_postings.is_government END,
      manual_url = COALESCE(job_postings.manual_url, excluded.manual_url),
      posted_at = COALESCE(excluded.posted_at, job_postings.posted_at),
      status = CASE WHEN excluded.status IN ('active','closed') THEN excluded.status ELSE job_postings.status END,
      last_seen_at = CASE WHEN excluded.last_seen_at > job_postings.last_seen_at THEN excluded.last_seen_at ELSE job_postings.last_seen_at END,
      last_verified_at = COALESCE(excluded.last_verified_at, job_postings.last_verified_at)
  `).run(
    id, key, input.title.slice(0, 250), input.employerName.slice(0, 200), input.locationText?.slice(0, 250) ?? null,
    input.employmentType?.slice(0, 80) ?? null, input.workArrangement,
    Number.isSafeInteger(input.payMinCents) ? input.payMinCents : null,
    Number.isSafeInteger(input.payMaxCents) ? input.payMaxCents : null,
    input.payPeriod?.slice(0, 40) ?? null, input.currency?.slice(0, 3) ?? null,
    descriptionText, descriptionHash, isGovernment ? 1 : 0, null, postedAt, status,
    firstSeenAt, lastSeenAt, input.lastVerifiedAt
  );
  const stored = client.prepare('SELECT id FROM job_postings WHERE canonical_key = ?').get(key) as { id: string } | undefined;
  const jobId = stored?.id ?? id;
  client.prepare(`
    INSERT INTO federated_job_records (origin_node_id, remote_job_id, job_posting_id, source_url, apply_url, source_names, last_synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(origin_node_id, remote_job_id) DO UPDATE SET
      job_posting_id = excluded.job_posting_id,
      source_url = excluded.source_url,
      apply_url = excluded.apply_url,
      source_names = excluded.source_names,
      last_synced_at = excluded.last_synced_at
  `).run(originNodeId, input.id, jobId, sourceUrl, applyUrl, (input.sourceNames ?? '').slice(0, 2000), timestamp);
  if (activeSourceKeys) {
    client.prepare('DELETE FROM federated_job_sources WHERE origin_node_id = ? AND remote_job_id = ?')
      .run(originNodeId, input.id);
    const addSourceKey = client.prepare(
      'INSERT OR IGNORE INTO federated_job_sources (origin_node_id, remote_job_id, source_key) VALUES (?, ?, ?)'
    );
    for (const sourceKey of activeSourceKeys) addSourceKey.run(originNodeId, input.id, sourceKey);
  }
  persistJobDedupSignature(client, jobId, timestamp);
  const scoringContext = createScoringContext();
  const match = scoreJob({
    title: input.title,
    employerName: input.employerName,
    locationText: input.locationText,
    employmentType: input.employmentType,
    employmentRelationship: null,
    workArrangement: input.workArrangement,
    descriptionText,
    postedAt
  }, getSearchPreferences(), scoringContext.candidate, scoringContext);
  client.prepare(`
    INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, requirement_matches_json, excluded, exclusion_reason, scoring_version, evaluated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${SCORING_VERSION}, ?)
    ON CONFLICT(job_posting_id) DO UPDATE SET
      score = excluded.score, breakdown_json = excluded.breakdown_json, reasons_json = excluded.reasons_json,
      requirement_matches_json = excluded.requirement_matches_json, excluded = excluded.excluded,
      exclusion_reason = excluded.exclusion_reason, scoring_version = excluded.scoring_version, evaluated_at = excluded.evaluated_at
  `).run(randomUUID(), jobId, match.score, JSON.stringify(match.breakdown), JSON.stringify(match.reasons),
    JSON.stringify(match.requirementMatches), match.excluded ? 1 : 0, match.exclusionReason, timestamp);
  return jobId;
  });
  const savedId = save.immediate();
  if (savedId) invalidateRecommendationCache();
  return savedId;
}

export type FederatedJobPayload = Pick<JobListItem,
  'id' | 'title' | 'employerName' | 'locationText' | 'employmentType' | 'workArrangement'
  | 'payMinCents' | 'payMaxCents' | 'payPeriod' | 'currency' | 'descriptionText' | 'manualUrl'
  | 'postedAt' | 'status' | 'firstSeenAt' | 'lastSeenAt' | 'lastVerifiedAt' | 'sourceUrl'
  | 'applyUrl' | 'sourceNames' | 'isGovernment'> & { sourceKeys?: string[] };


export function listLocalJobsForFederation(
  filters: Partial<JobSearchFilters> = {},
  limit = 100
): FederatedJobPayload[] {
  const client = getDatabase().sqlite;
  const query = typeof filters.query === 'string' ? filters.query.trim().slice(0, 120) : '';
  const location = typeof filters.location === 'string' ? filters.location.trim().slice(0, 100) : '';
  const employmentType = (['fulltime', 'parttime', 'internship', 'contract', 'temporary'] as const)
    .find((value) => value === filters.employmentType) ?? '';
  const workArrangement = (['remote', 'hybrid', 'onsite'] as const)
    .find((value) => value === filters.workArrangement) ?? '';
  const postedWithinDays = ([7, 14, 30, 90] as const)
    .find((value) => value === filters.postedWithinDays) ?? null;
  const searchTerms = [...new Set(query.normalize('NFKC').toLocaleLowerCase('en-US')
    .match(/[\p{L}\p{N}]+(?:[+#.]+)?/gu) ?? [])].slice(0, 8);
  const ftsQuery = searchTerms.map((term) => '"' + term.replaceAll('"', '""') + '"*').join(' AND ');
  const ftsJoin = ftsQuery
    ? 'JOIN (SELECT rowid, bm25(job_postings_fts, 8.0, 3.0, 1.0) AS rank FROM job_postings_fts WHERE job_postings_fts MATCH ?) fts ON fts.rowid = j.rowid'
    : '';
  const conditions = [
    "j.status != 'closed'",
    "(EXISTS (SELECT 1 FROM job_source_records source_row WHERE source_row.job_posting_id = j.id) OR EXISTS (SELECT 1 FROM custom_feed_job_records feed_row WHERE feed_row.job_posting_id = j.id))",
    "NOT EXISTS (SELECT 1 FROM job_source_records restricted_record JOIN source_configurations restricted_source ON restricted_source.id = restricted_record.source_configuration_id WHERE restricted_record.job_posting_id = j.id AND restricted_source.kind IN ('himalayas','remotive'))",
    "(j.valid_through IS NULL OR j.valid_through > ?)"
  ];
  const values: Array<string | number> = [new Date().toISOString()];
  if (ftsQuery) conditions.push('fts.rowid IS NOT NULL');
  if (location) {
    conditions.push("instr(lower(COALESCE(j.location_text, '')), lower(?)) > 0");
    values.push(location);
  }
  if (employmentType) {
    conditions.push('j.employment_type = ?');
    values.push(employmentType);
  }
  if (workArrangement) {
    conditions.push('j.work_arrangement = ?');
    values.push(workArrangement);
  }
  if (postedWithinDays !== null) {
    conditions.push('j.posted_at >= ?');
    values.push(new Date(Date.now() - postedWithinDays * 86400000).toISOString());
  }
  if (filters.hasDescription === true) conditions.push("length(trim(COALESCE(j.description_text, ''))) > 0");
  const rows = client.prepare(`
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.employment_type AS employmentType, j.work_arrangement AS workArrangement,
      j.pay_min_cents AS payMinCents, j.pay_max_cents AS payMaxCents,
      j.pay_period AS payPeriod, j.currency, j.description_text AS descriptionText,
      j.manual_url AS manualUrl, j.posted_at AS postedAt, j.status,
      j.first_seen_at AS firstSeenAt, j.last_seen_at AS lastSeenAt, j.last_verified_at AS lastVerifiedAt,
      j.is_government AS isGovernment,
      COALESCE(
        (SELECT source_url FROM job_source_records source_row WHERE source_row.job_posting_id = j.id ORDER BY source_row.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM custom_feed_job_records feed_row WHERE feed_row.job_posting_id = j.id ORDER BY feed_row.retrieved_at DESC LIMIT 1)
      ) AS sourceUrl,
      COALESCE(
        (SELECT apply_url FROM job_source_records source_row WHERE source_row.job_posting_id = j.id ORDER BY source_row.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM custom_feed_job_records feed_row WHERE feed_row.job_posting_id = j.id ORDER BY feed_row.retrieved_at DESC LIMIT 1)
      ) AS applyUrl,
      COALESCE((SELECT group_concat(DISTINCT source_name) FROM (
        SELECT CASE WHEN source.kind = 'remotive' THEN 'Remotive' ELSE source.display_name END AS source_name FROM job_source_records source_row
          JOIN source_configurations source ON source.id = source_row.source_configuration_id
          WHERE source_row.job_posting_id = j.id
        UNION
        SELECT feed.display_name AS source_name FROM custom_feed_job_records feed_row
          JOIN custom_feeds feed ON feed.id = feed_row.feed_id
          WHERE feed_row.job_posting_id = j.id
      )), '') AS sourceNames
    FROM job_postings j
    ${ftsJoin}
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${ftsQuery ? 'fts.rank ASC, ' : ''}CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END,
      j.posted_at DESC, j.last_seen_at DESC
    LIMIT ?
  `).all(...(ftsQuery ? [ftsQuery] : []), ...values, Math.max(1, Math.min(100, Math.floor(limit)))) as Array<Omit<FederatedJobPayload, 'sourceKeys'>>;
  if (!rows.length) return [];
  const placeholders = rows.map(() => '?').join(', ');
  const sourceRows = client.prepare(`
    SELECT record.job_posting_id AS jobPostingId, source.id AS sourceId, source.kind AS kind, source.identifier AS identifier
    FROM job_source_records record
    JOIN source_configurations source ON source.id = record.source_configuration_id
    WHERE record.job_posting_id IN (${placeholders})
    UNION
    SELECT record.job_posting_id AS jobPostingId, feed.id AS sourceId, 'custom_feed' AS kind, feed.feed_url AS identifier
    FROM custom_feed_job_records record
    JOIN custom_feeds feed ON feed.id = record.feed_id
    WHERE record.job_posting_id IN (${placeholders})
  `).all(...rows.map((row) => row.id), ...rows.map((row) => row.id)) as Array<{
    jobPostingId: string;
    sourceId: string;
    kind: string;
    identifier: string;
  }>;
  const keysByJob = new Map<string, Set<string>>();
  for (const source of sourceRows) {
    const keys = keysByJob.get(source.jobPostingId) ?? new Set<string>();
    keys.add(clusterSourceKey(source.kind, source.identifier));
    keysByJob.set(source.jobPostingId, keys);
  }
  return rows.map((row) => ({
    ...row,
    isGovernment: Boolean(row.isGovernment),
    sourceNames: row.sourceNames ?? '',
    sourceKeys: [...(keysByJob.get(row.id) ?? [])].slice(0, 100)
  }));
}

interface SearchSourceResult {
  sourceId: string;
  sourceName: string;
  status: 'success' | 'failed';
  jobsReturned: number;
  jobsDiscovered: number;
  jobsFetched: number;
  jobsParsed: number;
  jobsStored: number;
  jobsDeduplicated: number;
  jobsExcluded: number;
  rejectedJobs: number;
  exclusionReasons: Array<{ reason: string; count: number }>;
  errorCode: string | null;
  error: string | null;
}

export interface RunSearchResult {
  id: string;
  status: string;
  sourceCount: number;
  successfulSourceCount: number;
  failedSourceCount: number;
  resultCount: number;
  uniqueResultCount: number;
  errorCount: number;
  sourceResults: SearchSourceResult[];
  newMatchingJobs: number;
}

export async function runSearch(input: {
  searchQuery?: string | undefined;
  locationLabel?: string | undefined;
  sourceIds?: string[] | undefined;
  assertSourceLease?: (() => Promise<boolean>) | undefined;
} = {}): Promise<RunSearchResult> {
  const client = getDatabase().sqlite;
  ensureJobDedupIndex(client);
  const runId = randomUUID();
  const startedAt = nowIso();
  const ownerAtStart = client.prepare('SELECT password_hash FROM owners WHERE id = 1').get() as { password_hash: string } | undefined;
  const pref = getSearchPreferences();
  const searchQuery = typeof input.searchQuery === 'string' ? input.searchQuery.trim().slice(0, 120) : pref.searchQuery;
  const locationLabel = typeof input.locationLabel === 'string' ? input.locationLabel.trim().slice(0, 100) : pref.locationLabel;
  const requestedSourceIds = input.sourceIds === undefined ? null : [...new Set(input.sourceIds)].filter((id) => /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id)).slice(0, 50);
  const optionalSources: Array<{ id: string; kind: 'adzuna' | 'usajobs' | 'careeronestop' | 'jooble' | 'himalayas'; displayName: string; identifier: string }> = [
    { id: 'builtin-himalayas-us', kind: 'himalayas', displayName: 'Himalayas · US Remote Jobs', identifier: 'US' }
  ];
  if (process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim()) optionalSources.push({ id: 'builtin-adzuna-us', kind: 'adzuna', displayName: 'Adzuna', identifier: 'us' });
  if (process.env.USAJOBS_API_KEY?.trim() && process.env.USAJOBS_USER_AGENT_EMAIL?.trim()) optionalSources.push({ id: 'builtin-usajobs', kind: 'usajobs', displayName: 'USAJOBS', identifier: 'us' });
  if (process.env.CAREERONESTOP_API_TOKEN?.trim() && process.env.CAREERONESTOP_USER_ID?.trim()) optionalSources.push({ id: 'builtin-careeronestop-us', kind: 'careeronestop', displayName: 'CareerOneStop', identifier: 'us' });
  if (process.env.JOOBLE_API_KEY?.trim()) optionalSources.push({ id: 'builtin-jooble-us', kind: 'jooble', displayName: 'Jooble', identifier: 'us' });
  // Targeted worker crawls must not mutate the configured source catalog.
  if (requestedSourceIds === null) {
    for (const source of optionalSources) {
      client.prepare('INSERT OR IGNORE INTO source_configurations (id, kind, display_name, identifier, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)').run(source.id, source.kind, source.displayName, source.identifier, nowIso());
    }
  }
  const sources = (requestedSourceIds === null
    ? client.prepare("SELECT id, kind, display_name AS displayName, identifier, enabled FROM source_configurations WHERE enabled = 1 AND kind != 'public_page' ORDER BY display_name").all()
    : requestedSourceIds.length
      ? client.prepare("SELECT id, kind, display_name AS displayName, identifier, enabled FROM source_configurations WHERE enabled = 1 AND id IN (" + requestedSourceIds.map(() => "?").join(",") + ") ORDER BY display_name").all(...requestedSourceIds)
      : []) as SourceConfig[];
  const customFeeds = listEnabledCustomFeeds().filter((feed) => requestedSourceIds === null || requestedSourceIds.includes(feed.id));
  const sourceCount = sources.length + customFeeds.length;
  client.prepare('INSERT INTO search_runs (id, status, started_at, source_count) VALUES (?, ?, ?, ?)').run(runId, 'running', startedAt, sourceCount);
  const fetchedBuiltIn = await mapWithConcurrency(sources, 4, async (source) => {
    const requestStartedAt = Date.now();
    const sourceStartedAt = new Date(requestStartedAt).toISOString();
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    try {
      assertSourceCapabilities(source.id, ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display']);
      const jobs = await fetchSourceJobs(source, {
        searchQuery,
        targetTitles: pref.targetTitles,
        locationLabel,
        nearbyPostalCodes: locationLabel ? nearbyUsPostalCodes(pref.postalCode, locationLabel, pref.radiusMiles, 3) : [],
        radiusMiles: pref.radiusMiles
      }, diagnostics);
      return { source, customFeed: null as CustomFeed | null, detectedFormat: null, jobs, recordsSeen: diagnostics.recordsSeen || jobs.length, recordsRejected: diagnostics.recordsRejected, recordsDeduplicated: diagnostics.recordsDeduplicated, error: null as string | null, errorCode: null as string | null, startedAt: sourceStartedAt, completedAt: nowIso(), durationMs: Math.max(0, Date.now() - requestStartedAt) };
    } catch (error) {
      return {
        source,
        customFeed: null as CustomFeed | null,
        detectedFormat: null,
        jobs: [] as RemoteJob[],
        recordsSeen: diagnostics?.recordsSeen ?? 0,
        recordsRejected: diagnostics.recordsRejected,
        recordsDeduplicated: diagnostics.recordsDeduplicated,
        error: error instanceof Error ? error.message.slice(0, 250) : 'Source request failed.',
        errorCode: error instanceof SourcePermissionError ? error.code : 'FETCH_FAILED',
        startedAt: sourceStartedAt,
        completedAt: nowIso(),
        durationMs: Math.max(0, Date.now() - requestStartedAt)
      };
    }
  });
  const fetchedCustom = await mapWithConcurrency(customFeeds, 4, async (feed) => {
    const requestStartedAt = Date.now();
    const checkedAt = new Date(requestStartedAt).toISOString();
    try {
      const feedResult = await fetchCustomFeedJobs(feed);
      return {
        source: { id: feed.id, displayName: feed.displayName },
        customFeed: feed,
        jobs: feedResult.jobs,
        detectedFormat: feedResult.detectedFormat,
        recordsSeen: feedResult.jobs.length,
        recordsRejected: 0,
        recordsDeduplicated: 0,
        error: null as string | null,
        errorCode: null as string | null,
        startedAt: checkedAt,
        completedAt: nowIso(),
        durationMs: Math.max(0, Date.now() - requestStartedAt)
      };
    } catch (error) {
      return {
        source: { id: feed.id, displayName: feed.displayName },
        customFeed: feed,
        jobs: [] as RemoteJob[],
        recordsSeen: 0,
        recordsRejected: 0,
        recordsDeduplicated: 0,
        error: error instanceof Error ? error.message.slice(0, 250) : 'Custom feed request failed.',
        errorCode: 'CUSTOM_FEED_FAILED',
        detectedFormat: null,
        startedAt: checkedAt,
        completedAt: nowIso(),
        durationMs: Math.max(0, Date.now() - requestStartedAt)
      };
    }
  });
  if (input.assertSourceLease && !(await input.assertSourceLease())) {
    throw new Error('Distributed source lease was lost before fetched postings could be persisted.');
  }
  const fetched = [...fetchedBuiltIn, ...fetchedCustom];
  const sourceResults: SearchSourceResult[] = fetched.map((result) => ({
    sourceId: result.source.id,
    sourceName: result.source.displayName,
    status: result.error ? 'failed' : 'success',
    jobsReturned: result.recordsSeen ?? result.jobs.length,
    jobsDiscovered: result.recordsSeen ?? result.jobs.length,
    jobsFetched: result.jobs.length,
    jobsParsed: result.jobs.length,
    jobsStored: 0,
    jobsDeduplicated: result.recordsDeduplicated ?? 0,
    jobsExcluded: 0,
    rejectedJobs: result.recordsRejected ?? 0,
    exclusionReasons: [],
    errorCode: result.errorCode,
    error: result.error
  }));
  const successfulSourceCount = sourceResults.filter((result) => result.status === 'success').length;
  const failedSourceCount = sourceResults.length - successfulSourceCount;
  const ownerAtCompletion = client.prepare('SELECT password_hash FROM owners WHERE id = 1').get() as { password_hash: string } | undefined;
  if ((ownerAtStart?.password_hash ?? null) !== (ownerAtCompletion?.password_hash ?? null)) {
    return { id: runId, status: 'cancelled', sourceCount, successfulSourceCount, failedSourceCount, resultCount: 0, uniqueResultCount: 0, errorCount: failedSourceCount, sourceResults, newMatchingJobs: 0 };
  }
  const mayNeedCurrencyRates = fetched.some((result) => result.jobs.some((job) =>
    parseJobContent(job.descriptionText, { title: job.title }).salaries.some((salary) => salary.currency.toUpperCase() !== 'USD')
  ));
  if (mayNeedCurrencyRates) {
    try { await refreshExchangeRates(); } catch { /* Keep validated local rates when the provider is unavailable. */ }
  }
  const scoringContext = createScoringContext();
  let resultCount = 0;
  let errorCount = 0;
  const newlyMatchedJobs: string[] = [];
  const uniqueJobKeys = new Set<string>();
  const successfulSourceIds: string[] = [];
  for (const result of fetched) {
    const retrievedAt = nowIso();
    if (result.error) {
      errorCount++;
      if (result.customFeed) {
        recordCustomFeedCheck(result.customFeed.id, {
          checkedAt: result.completedAt,
          durationMs: result.durationMs,
          jobCount: 0,
          detectedFormat: result.detectedFormat,
          error: result.error
        });
      } else {
        client.prepare('UPDATE source_configurations SET last_error_at = ?, last_error_code = ? WHERE id = ?').run(result.completedAt, result.errorCode ?? 'FETCH_FAILED', result.source.id);
        client.prepare(`
          INSERT INTO source_health_events (
            source_configuration_id, search_run_id, status, started_at, completed_at,
            duration_ms, jobs_returned, jobs_discovered, jobs_fetched, rejected_jobs, error_code, error_message
          ) VALUES (?, ?, 'failure', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(result.source.id, runId, result.startedAt, result.completedAt, result.durationMs,
          result.recordsSeen ?? 0, result.recordsSeen ?? 0, 0, result.recordsRejected ?? 0, result.errorCode ?? 'FETCH_FAILED', result.error);
      }
      continue;
    }
    if (result.customFeed) {
      recordCustomFeedCheck(result.customFeed.id, {
        checkedAt: result.completedAt,
        durationMs: result.durationMs,
        jobCount: result.jobs.length,
        detectedFormat: result.detectedFormat,
        error: null
      });
    } else {
      client.prepare('UPDATE source_configurations SET last_success_at = ?, last_error_at = NULL, last_error_code = NULL WHERE id = ?').run(result.completedAt, result.source.id);
      successfulSourceIds.push(result.source.id);
    }
    const funnel = { jobsParsed: 0, jobsStored: 0, jobsDeduplicated: result.recordsDeduplicated ?? 0, jobsExcluded: 0, rejectedJobs: result.recordsRejected ?? 0 };
    const exclusionReasons = new Map<string, number>();
    for (const job of result.jobs) {
      if (!job || typeof job.sourceJobId !== 'string' || !job.sourceJobId.trim() ||
        typeof job.title !== 'string' || !job.title.trim() ||
        typeof job.employerName !== 'string' || !job.employerName.trim()) {
        funnel.rejectedJobs++;
        continue;
      }
      funnel.jobsParsed++;
      const isGovernment = isGovernmentPosting(job);
      const descriptionText = job.descriptionText ? normalizeJobDescription(job.descriptionText) : null;
      const descriptionHash = descriptionText ? createHash('sha256').update(descriptionText).digest('hex') : null;
      const seenDiscoveryHosts = new Set<string>();
      for (const discoveryUrl of [job.sourceUrl, job.applyUrl]) {
        if (!discoveryUrl) continue;
        try {
          const host = new URL(discoveryUrl).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
          if (seenDiscoveryHosts.has(host)) continue;
          const discoveredDomain = recordEmployerDiscoveryFromJobPosting(discoveryUrl, job.employerName);
          if (discoveredDomain) seenDiscoveryHosts.add(host);
        } catch {
          continue;
        }
      }
      for (const candidateUrl of [job.applyUrl, job.sourceUrl]) {
        const discoveredBoard = detectEmployerBoardFromUrl(candidateUrl);
        if (!discoveredBoard) continue;
        const exists = client.prepare('SELECT id FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)')
          .get(discoveredBoard.kind, discoveredBoard.identifier);
        if (!exists) {
          try {
            addSource({
              kind: discoveredBoard.kind,
              displayName: job.employerName.slice(0, 100),
              identifier: discoveredBoard.identifier,
              enabled: false
            });
          } catch {
            // Discovery is opportunistic; an unavailable source must not discard the posting.
          }
        }
        break;
      }
      const sourceIdentity = result.source.id + ':' + job.sourceJobId;
      const key = canonicalJobKey(job.employerName, job.title, job.locationText, job.locationText ? null : sourceIdentity, sourceIdentity);
      let prior = (result.customFeed
        ? client.prepare('SELECT job_posting_id AS id FROM custom_feed_job_records WHERE feed_id = ? AND source_job_id = ?')
          .get(result.customFeed.id, job.sourceJobId)
        : client.prepare('SELECT job_posting_id AS id FROM job_source_records WHERE source_configuration_id = ? AND source_job_id = ?')
          .get(result.source.id, job.sourceJobId)) as { id: string } | undefined;
      if (!prior && job.sourceUrl) {
        prior = client.prepare(`
          SELECT job_posting_id AS id FROM job_source_records
          WHERE source_url = ? OR apply_url = ?
          UNION
          SELECT job_posting_id AS id FROM custom_feed_job_records
          WHERE source_url = ? OR apply_url = ?
          LIMIT 1
        `).get(job.sourceUrl, job.sourceUrl, job.sourceUrl, job.sourceUrl) as { id: string } | undefined;
      }
      if (!prior && job.sourceUrl) prior = findPostingByUrl(client, job.sourceUrl);
      if (!prior && job.applyUrl) prior = findPostingByUrl(client, job.applyUrl);
      if (!prior) prior = client.prepare('SELECT id FROM job_postings WHERE canonical_key = ?').get(key) as { id: string } | undefined;
      if (!prior) prior = findNearDuplicatePosting(client, job, descriptionHash, result.source.id, result.customFeed?.id ?? null);
      uniqueJobKeys.add(key);
      const priorDetails = prior ? client.prepare(`SELECT pay_min_cents AS payMinCents, pay_max_cents AS payMaxCents,
        pay_period AS payPeriod, currency, posted_at AS postedAt, first_seen_at AS firstSeenAt,
        repost_count AS repostCount, description_hash AS descriptionHash, location_text AS locationText
        FROM job_postings WHERE id = ?`).get(prior.id) as {
          payMinCents: number | null;
          payMaxCents: number | null;
          payPeriod: string | null;
          currency: string | null;
          postedAt: string | null;
          firstSeenAt: string;
          repostCount: number;
          descriptionHash: string | null;
          locationText: string | null;
        } | undefined : undefined;
      const storedHourlyPayRange = priorDetails?.payPeriod === 'hour' && priorDetails.currency === 'USD'
        && typeof priorDetails.payMinCents === 'number' && Number.isSafeInteger(priorDetails.payMinCents)
        && typeof priorDetails.payMaxCents === 'number' && Number.isSafeInteger(priorDetails.payMaxCents)
        && priorDetails.payMinCents >= 0 && priorDetails.payMaxCents >= priorDetails.payMinCents
        ? { minCents: priorDetails.payMinCents, maxCents: priorDetails.payMaxCents }
        : null;
      const parsedCompensation = job.hourlyPayRange
        ? { ...job.hourlyPayRange, currency: 'USD', period: 'hour' as const }
        : parseCompensationRange(descriptionText ?? '', pref.marketDataCountryCode === 'USA' ? 'USD' : undefined);
      const payMinCents = parsedCompensation?.minCents ?? null;
      const payMaxCents = parsedCompensation?.maxCents ?? null;
      const payPeriod = parsedCompensation?.period ?? null;
      const currency = parsedCompensation?.currency ?? null;
      const remoteRegion = parseRemoteRegion([job.locationText, job.title, descriptionText].filter(Boolean).join(' '));
      const validThrough = job.validThrough && Number.isFinite(Date.parse(job.validThrough))
        ? new Date(job.validThrough).toISOString() : null;
      const reposted = Boolean(priorDetails?.postedAt && job.postedAt &&
        Date.parse(job.postedAt) - Date.parse(priorDetails.postedAt) >= 30 * 86400000);
      const repostCount = Math.max(0, priorDetails?.repostCount ?? 0) + (reposted ? 1 : 0);
      const likelyStale = isLikelyStale({
        firstSeenAt: priorDetails?.firstSeenAt ?? retrievedAt,
        postedAt: job.postedAt ?? priorDetails?.postedAt ?? null,
        repostCount,
        status: 'active'
      });
      const match = scoreJob({
        ...job,
        status: 'active',
        hourlyPayRange: job.hourlyPayRange ?? storedHourlyPayRange
      }, pref, scoringContext.candidate, scoringContext);
      const jobId = prior?.id ?? randomUUID();
      if (prior) funnel.jobsDeduplicated++;
      else funnel.jobsStored++;
      if (match.excluded) {
        funnel.jobsExcluded++;
        const reason = match.exclusionReason ?? 'Unspecified filter';
        exclusionReasons.set(reason, (exclusionReasons.get(reason) ?? 0) + 1);
      }
      if (!prior && !match.excluded) newlyMatchedJobs.push(job.title + ' — ' + job.employerName);
      if (prior) {
        client.prepare(`UPDATE job_postings SET title = ?, employer_name = ?, location_text = ?,
          employment_type = COALESCE(?, employment_type), employment_relationship = COALESCE(?, employment_relationship),
          work_arrangement = COALESCE(?, work_arrangement), is_government = CASE WHEN ? = 1 THEN 1 ELSE is_government END,
          pay_min_cents = COALESCE(?, pay_min_cents), pay_max_cents = COALESCE(?, pay_max_cents),
          pay_period = COALESCE(?, pay_period), currency = COALESCE(?, currency),
          description_text = CASE WHEN ? IS NOT NULL AND (description_hash IS NULL OR description_hash != ?) THEN ? ELSE description_text END,
          description_hash = COALESCE(?, description_hash), posted_at = COALESCE(?, posted_at),
          valid_through = COALESCE(?, valid_through), repost_count = ?, likely_stale = ?,
          remote_region = CASE WHEN COALESCE(location_text,'') != COALESCE(?, '') THEN ? ELSE COALESCE(?, remote_region) END,
          location_geocoded_at = CASE WHEN COALESCE(location_text,'') != COALESCE(?, '') THEN NULL ELSE location_geocoded_at END,
          status = 'active', last_seen_at = ?, last_verified_at = ? WHERE id = ?`)
          .run(job.title, job.employerName, job.locationText, job.employmentType, job.employmentRelationship, job.workArrangement,
            isGovernment ? 1 : 0, payMinCents, payMaxCents, payPeriod, currency,
            descriptionHash, descriptionHash, descriptionText, descriptionHash, job.postedAt,
            validThrough, repostCount, likelyStale ? 1 : 0, job.locationText, remoteRegion, remoteRegion,
            job.locationText, retrievedAt, retrievedAt, jobId);
      } else {
        client.prepare(`INSERT INTO job_postings (id, canonical_key, title, employer_name, location_text, employment_type, employment_relationship,
          work_arrangement, pay_min_cents, pay_max_cents, pay_period, currency, description_text, description_hash, is_government, posted_at,
          valid_through, repost_count, remote_region, likely_stale, status, first_seen_at, last_seen_at, last_verified_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?, ?)`)
          .run(jobId, key, job.title, job.employerName, job.locationText, job.employmentType, job.employmentRelationship,
            job.workArrangement, payMinCents, payMaxCents, payPeriod, currency,
            descriptionText, descriptionHash, isGovernment ? 1 : 0, job.postedAt, validThrough,
            remoteRegion, likelyStale ? 1 : 0, retrievedAt, retrievedAt, retrievedAt);
      }
      if (reposted && job.postedAt) {
        client.prepare(`INSERT OR IGNORE INTO job_repost_events
          (id, job_posting_id, source_configuration_id, source_job_id, previous_posted_at, posted_at, content_hash, detected_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(randomUUID(), jobId, result.customFeed ? null : result.source.id, job.sourceJobId,
            priorDetails?.postedAt ?? null, job.postedAt, descriptionHash, retrievedAt);
      }
      persistJobDedupSignature(client, jobId, retrievedAt);
      if (result.customFeed) {
        client.prepare(`INSERT INTO custom_feed_job_records (id, feed_id, job_posting_id, source_job_id, source_url, apply_url, retrieved_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(feed_id, source_job_id) DO UPDATE SET job_posting_id = excluded.job_posting_id,
          source_url = excluded.source_url, apply_url = excluded.apply_url, retrieved_at = excluded.retrieved_at`)
          .run(randomUUID(), result.customFeed.id, jobId, job.sourceJobId, job.sourceUrl, job.applyUrl, retrievedAt);
      } else {
        client.prepare(`INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(source_configuration_id, source_job_id) DO UPDATE SET job_posting_id = excluded.job_posting_id,
          source_url = excluded.source_url, apply_url = excluded.apply_url, retrieved_at = excluded.retrieved_at`)
          .run(randomUUID(), jobId, result.source.id, job.sourceJobId, job.sourceUrl, job.applyUrl, retrievedAt);
      }
      const identityClusterKey = createHash('sha256').update([
        employerDedupKey(job.employerName),
        titleDedupTokens(job.title).join(' '),
        locationDedupKey(job.locationText)
      ].join('|')).digest('hex');
      const sourcePriority = 'kind' in result.source ? employerSourcePriority(result.source.kind) : 40;
      const employerAtsSourceId = 'kind' in result.source && sourcePriority === 0 ? result.source.id : null;
      const previousCluster = client.prepare('SELECT cluster_key AS clusterKey FROM job_identity_cluster_members WHERE job_posting_id = ?')
        .get(jobId) as { clusterKey: string } | undefined;
      client.prepare(`INSERT INTO job_identity_clusters
        (cluster_key, canonical_job_posting_id, member_count, employer_ats_source_id, canonical_source_priority, updated_at)
        VALUES (?, ?, 1, ?, ?, ?)
        ON CONFLICT(cluster_key) DO UPDATE SET
          canonical_job_posting_id = CASE WHEN excluded.canonical_source_priority < job_identity_clusters.canonical_source_priority
            THEN excluded.canonical_job_posting_id ELSE job_identity_clusters.canonical_job_posting_id END,
          employer_ats_source_id = CASE WHEN excluded.canonical_source_priority < job_identity_clusters.canonical_source_priority
            THEN excluded.employer_ats_source_id ELSE job_identity_clusters.employer_ats_source_id END,
          canonical_source_priority = MIN(job_identity_clusters.canonical_source_priority, excluded.canonical_source_priority),
          updated_at = excluded.updated_at`)
        .run(identityClusterKey, jobId, employerAtsSourceId, sourcePriority, retrievedAt);
      client.prepare(`INSERT INTO job_identity_cluster_members
        (job_posting_id, cluster_key, source_configuration_id, source_priority, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(job_posting_id) DO UPDATE SET
          cluster_key = excluded.cluster_key,
          source_configuration_id = excluded.source_configuration_id,
          source_priority = MIN(job_identity_cluster_members.source_priority, excluded.source_priority),
          updated_at = excluded.updated_at`)
        .run(jobId, identityClusterKey, result.customFeed ? null : result.source.id, sourcePriority, retrievedAt);
      if (previousCluster && previousCluster.clusterKey !== identityClusterKey) {
        const previousCanonical = client.prepare(`
          SELECT member.job_posting_id AS jobPostingId,
            member.source_configuration_id AS sourceConfigurationId,
            member.source_priority AS sourcePriority
          FROM job_identity_cluster_members member
          JOIN job_postings posting ON posting.id = member.job_posting_id
          WHERE member.cluster_key = ?
          ORDER BY member.source_priority ASC, posting.first_seen_at ASC, member.job_posting_id ASC
          LIMIT 1
        `).get(previousCluster.clusterKey) as {
          jobPostingId: string;
          sourceConfigurationId: string | null;
          sourcePriority: number;
        } | undefined;
        if (previousCanonical) {
          client.prepare(`UPDATE job_identity_clusters SET
            canonical_job_posting_id = ?,
            member_count = (SELECT COUNT(*) FROM job_identity_cluster_members WHERE cluster_key = ?),
            employer_ats_source_id = ?,
            canonical_source_priority = ?,
            updated_at = ?
            WHERE cluster_key = ?`)
            .run(previousCanonical.jobPostingId, previousCluster.clusterKey,
              previousCanonical.sourcePriority === 0 ? previousCanonical.sourceConfigurationId : null,
              previousCanonical.sourcePriority, retrievedAt, previousCluster.clusterKey);
        } else {
          client.prepare('DELETE FROM job_identity_clusters WHERE cluster_key = ?').run(previousCluster.clusterKey);
        }
      }
      client.prepare(`UPDATE job_identity_clusters SET
        member_count = (SELECT COUNT(*) FROM job_identity_cluster_members WHERE cluster_key = ?),
        updated_at = ? WHERE cluster_key = ?`)
        .run(identityClusterKey, retrievedAt, identityClusterKey);
      client.prepare(`INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, requirement_matches_json, excluded, exclusion_reason, scoring_version, evaluated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${SCORING_VERSION}, ?)
        ON CONFLICT(job_posting_id) DO UPDATE SET score = excluded.score, breakdown_json = excluded.breakdown_json,
        reasons_json = excluded.reasons_json, requirement_matches_json = excluded.requirement_matches_json, excluded = excluded.excluded, exclusion_reason = excluded.exclusion_reason,
        scoring_version = excluded.scoring_version, evaluated_at = excluded.evaluated_at`)
        .run(randomUUID(), jobId, match.score, JSON.stringify(match.breakdown), JSON.stringify(match.reasons), JSON.stringify(match.requirementMatches), match.excluded ? 1 : 0, match.exclusionReason, retrievedAt);
      resultCount++;
    }
    const resultStats = sourceResults.find((item) => item.sourceId === result.source.id);
    if (resultStats) {
      resultStats.jobsParsed = funnel.jobsParsed;
      resultStats.jobsStored = funnel.jobsStored;
      resultStats.jobsDeduplicated = funnel.jobsDeduplicated;
      resultStats.jobsExcluded = funnel.jobsExcluded;
      resultStats.rejectedJobs = funnel.rejectedJobs;
      resultStats.exclusionReasons = [...exclusionReasons].map(([reason, count]) => ({ reason, count }))
        .toSorted((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
    }
    if (!result.customFeed) {
      client.prepare(`
        INSERT INTO source_health_events (
          source_configuration_id, search_run_id, status, started_at, completed_at,
          duration_ms, jobs_returned, jobs_discovered, jobs_fetched, jobs_parsed, jobs_stored, jobs_deduplicated,
          jobs_excluded, rejected_jobs, exclusion_reasons_json
        ) VALUES (?, ?, 'success', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(result.source.id, runId, result.startedAt, result.completedAt, result.durationMs,
        result.recordsSeen ?? result.jobs.length, result.recordsSeen ?? result.jobs.length, result.jobs.length,
        funnel.jobsParsed, funnel.jobsStored, funnel.jobsDeduplicated,
        funnel.jobsExcluded, funnel.rejectedJobs, JSON.stringify(Object.fromEntries(exclusionReasons)));
    }
    if (!result.customFeed && 'kind' in result.source && result.source.kind === 'public_page') acknowledgePublicPageCrawl(result.source.id);
  }
  pruneSourceHealthEvents();
  if (successfulSourceIds.length > 0) {
    const placeholders = successfulSourceIds.map(() => '?').join(', ');
    client.prepare(`
      UPDATE job_postings SET status = 'stale'
      WHERE status = 'active'
        AND EXISTS (SELECT 1 FROM job_source_records r WHERE r.job_posting_id = job_postings.id)
        AND NOT EXISTS (
          SELECT 1 FROM job_source_records r
          WHERE r.job_posting_id = job_postings.id
            AND r.source_configuration_id NOT IN (${placeholders})
        )
        AND NOT EXISTS (
          SELECT 1 FROM job_source_records r
          WHERE r.job_posting_id = job_postings.id AND r.retrieved_at >= ?
        )
    `).run(...successfulSourceIds, startedAt);
  }

  const status = sourceCount > 0 && errorCount === sourceCount ? 'failed' : errorCount ? 'partial' : 'completed';
  const completedAt = nowIso();
  client.prepare('UPDATE search_runs SET status = ?, completed_at = ?, result_count = ?, error_count = ? WHERE id = ?')
    .run(status, completedAt, resultCount, errorCount, runId);
  client.prepare('INSERT INTO search_activity (id, search_query, location_label, filters_json, result_count, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), searchQuery, locationLabel, JSON.stringify({
      targetTitles: pref.targetTitles,
      requiredKeywords: pref.requiredKeywords,
      preferredKeywords: pref.preferredKeywords,
      employmentTypes: pref.employmentTypes
    }), uniqueJobKeys.size, completedAt);
  client.prepare('DELETE FROM search_activity WHERE created_at < ? OR id NOT IN (SELECT id FROM search_activity ORDER BY created_at DESC LIMIT 5000)')
    .run(new Date(Date.now() - 180 * 86400000).toISOString());
  classifyStoredJobs(20000);
  applyPluginsToStoredJobs(20000);
  invalidateRecommendationCache();
  if (newlyMatchedJobs.length) {
    const preview = newlyMatchedJobs.slice(0, 4).join('\n');
    createUserNotification({
      kind: 'new_jobs',
      title: newlyMatchedJobs.length + ' new matching job' + (newlyMatchedJobs.length === 1 ? '' : 's'),
      body: preview + (newlyMatchedJobs.length > 4 ? '\n+' + (newlyMatchedJobs.length - 4) + ' more. Open Maxer to review.' : ''),
      href: '/',
      dedupeKey: 'new-jobs:' + runId
    });
  }
  return { id: runId, status, sourceCount, successfulSourceCount, failedSourceCount, resultCount, uniqueResultCount: uniqueJobKeys.size, errorCount, sourceResults, newMatchingJobs: newlyMatchedJobs.length };
}


export interface SuggestedJob {
  job: JobListItem;
  reason: string;
  recommendationScore: number;
  relevanceScore: number | null;
  qualificationScore: number | null;
  fitLabel: 'Strong fit' | 'Stretch' | 'Long shot' | 'Profile incomplete';
  reasons: string[];
  sectionId: string;
  impressionId?: string;
  featureVector?: Record<string, number>;
}

export interface SearchSuggestion {
  query: string;
  reason: string;
  searches: number;
}

function recommendationCandidatePool(preferences: SearchPreferences): JobListItem[] {
  const client = getDatabase().sqlite;
  const preferredCompanies = [...new Set([
    ...(preferences.preferredCompanies ?? []),
    ...(preferences.allowedCompanies ?? [])
  ])].slice(0, 30);
  const preferredCompanyClause = preferredCompanies.length
    ? ` OR lower(j.employer_name) IN (${preferredCompanies.map(() => '?').join(',')})`
    : '';
  const candidateSkills = confirmedCandidateEvidence().skills;
  const relatedCareerTitles = uniqueTerms(preferences.targetTitles.flatMap((title) => getOnetRelatedOccupations(title, 10).map((item) => item.title)));
  const semanticCandidates = preferences.recommendationSemanticEnabled === false ? [] : getSemanticRecommendationCandidates(180);
  const semanticCandidateIds = semanticCandidates.map((item) => item.id);
  const semanticSimilarityById = new Map(semanticCandidates.map((item) => [item.id, item.similarity]));
  const semanticCte = semanticCandidateIds.length
    ? 'semantic_candidates(id) AS (VALUES ' + semanticCandidateIds.map(() => '(?)').join(',') + ')'
    : 'semantic_candidates AS (SELECT id FROM job_postings WHERE 0)';
  const retrievalText = [
    ...preferences.targetTitles,
    ...relatedCareerTitles,
    preferences.searchQuery,
    ...preferences.requiredKeywords,
    ...preferences.preferredKeywords,
    ...(preferences.softRequiredKeywords ?? []),
    ...candidateSkills,
    ...adjacentSkillTerms(candidateSkills)
  ].join(' ');
  const profileTerms = [...new Set(retrievalText
    .normalize('NFKC').toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+(?:[+#.]+)?/gu) ?? [])].slice(0, 24);
  const profileFtsQuery = profileTerms.map((term) => '"' + term.replaceAll('"', '""') + '"*').join(' OR ');
  const rows = client.prepare(`
    WITH top_match AS (
      SELECT j.id
      FROM job_postings j
      JOIN job_matches m ON m.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
      ORDER BY m.score DESC, j.last_seen_at DESC
      LIMIT 250
    ),
    recent AS (
      SELECT j.id
      FROM job_postings j
      JOIN job_matches m ON m.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
        AND j.first_seen_at >= datetime('now','-90 days')
      ORDER BY j.first_seen_at DESC, j.last_seen_at DESC
      LIMIT 250
    ),
    saved_company AS (
      SELECT j.id
      FROM job_postings j
      JOIN job_matches m ON m.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
        AND (lower(j.employer_name) IN (
          SELECT lower(j2.employer_name)
          FROM job_postings j2 JOIN job_dispositions d2 ON d2.job_posting_id = j2.id
          WHERE d2.state IN ('saved','applied')
          UNION
          SELECT lower(j3.employer_name)
          FROM applications a JOIN job_postings j3 ON j3.id = a.job_posting_id
          WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer')
        )${preferredCompanyClause})
      ORDER BY j.last_seen_at DESC
      LIMIT 120
    ),
    saved_category AS (
      SELECT j.id
      FROM job_postings j
      JOIN job_matches m ON m.job_posting_id = j.id
      JOIN job_category_assignments candidate_category ON candidate_category.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
        AND candidate_category.category_id IN (
          SELECT DISTINCT saved_category.category_id
          FROM job_category_assignments saved_category
          JOIN job_dispositions saved_disposition ON saved_disposition.job_posting_id = saved_category.job_posting_id
          WHERE saved_disposition.state IN ('saved','applied')
        )
      ORDER BY m.score DESC
      LIMIT 120
    ),
    profile_fts AS (
      SELECT j.id
      FROM job_postings_fts
      JOIN job_postings j ON j.rowid = job_postings_fts.rowid
      JOIN job_matches m ON m.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE job_postings_fts MATCH ? AND m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
      ORDER BY bm25(job_postings_fts, 8.0, 3.0, 1.0)
      LIMIT 180
    ),
    skills_match AS (
      SELECT j.id
      FROM job_postings j
      JOIN job_matches m ON m.job_posting_id = j.id
      LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
      WHERE m.scoring_version = ? AND m.excluded = 0
        AND COALESCE(json_extract(m.breakdown_json, '$.resumeSkills'), 0) > 0
        AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
        AND j.status IN ('active','unknown','stale')
      ORDER BY json_extract(m.breakdown_json, '$.resumeSkills') DESC, m.score DESC
      LIMIT 180
    ),
    ${semanticCte},
    candidate_sources AS (
      SELECT id, 'top-match' AS source FROM top_match
      UNION ALL SELECT id, 'recent' FROM recent
      UNION ALL SELECT id, 'saved-company' FROM saved_company
      UNION ALL SELECT id, 'saved-category' FROM saved_category
      UNION ALL SELECT id, 'profile-fts' FROM profile_fts
      UNION ALL SELECT id, 'skills-match' FROM skills_match
      UNION ALL SELECT id, 'semantic' FROM semantic_candidates
    ),
    candidate_ids AS (SELECT DISTINCT id FROM candidate_sources)
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.employment_type AS employmentType, j.work_arrangement AS workArrangement,
      j.pay_min_cents AS payMinCents, j.pay_max_cents AS payMaxCents,
      j.pay_period AS payPeriod, j.currency, j.description_text AS descriptionText,
      j.manual_url AS manualUrl, j.posted_at AS postedAt, j.status,
      j.first_seen_at AS firstSeenAt, j.last_seen_at AS lastSeenAt, j.last_verified_at AS lastVerifiedAt,
      m.score, m.reasons_json AS reasonsJson, m.requirement_matches_json AS requirementMatchesJson,
      m.breakdown_json AS breakdownJson, 0 AS searchRelevance, d.state AS disposition,
      q.quality_score AS qualityScore,
      (SELECT group_concat(DISTINCT cs.source) FROM candidate_sources cs WHERE cs.id=j.id) AS candidateSources,
      COALESCE(
        j.manual_url,
        (SELECT r.source_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT source_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1)
      ) AS sourceUrl,
      COALESCE(
        (SELECT r.apply_url FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC LIMIT 1),
        (SELECT apply_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1),
        j.manual_url
      ) AS applyUrl,
      (SELECT group_concat(DISTINCT source_name) FROM (
        SELECT CASE WHEN s.kind = 'remotive' THEN 'Remotive' ELSE s.display_name END AS source_name FROM job_source_records r
          JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id
        UNION
        SELECT f.display_name AS source_name FROM custom_feed_job_records r
          JOIN custom_feeds f ON f.id = r.feed_id WHERE r.job_posting_id = j.id
      )) AS sourceNames
    FROM job_postings j
    JOIN candidate_ids picked ON picked.id = j.id
    JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    LEFT JOIN recommendation_job_quality q ON q.job_posting_id = j.id
    WHERE m.scoring_version = ? AND m.excluded = 0
      AND j.likely_stale = 0 AND (j.valid_through IS NULL OR j.valid_through > ?)
      AND COALESCE(d.state, '') NOT IN ('hidden','saved','applied')
      AND NOT EXISTS (
        SELECT 1 FROM job_identity_cluster_members cluster_member
        JOIN job_identity_clusters cluster ON cluster.cluster_key = cluster_member.cluster_key
        WHERE cluster_member.job_posting_id = j.id AND cluster.canonical_job_posting_id != j.id
      )
      AND (? = 1 OR j.is_government = 0)
    ORDER BY m.score DESC, j.first_seen_at DESC, j.last_seen_at DESC
    LIMIT 700
  `).all(
    SCORING_VERSION, SCORING_VERSION, SCORING_VERSION, ...preferredCompanies,
    SCORING_VERSION, profileFtsQuery || '"zzqmaxeremptyretrievaltoken"',
    SCORING_VERSION, SCORING_VERSION, ...semanticCandidateIds, SCORING_VERSION,
    new Date().toISOString(), preferences.includeGovernmentJobs === false ? 0 : 1
  ) as JobRow[];
  return enrichJobRows(rows, preferences).map((job) => ({ ...job, semanticSimilarity: semanticSimilarityById.get(job.id) ?? 0 }));
}

function recommendationProfile(preferences: StoredPreferences): RecommendationProfile {
  const client = getDatabase().sqlite;
  const signalState = getRecommendationSignalState();
  const behaviorResetAt = signalState.behaviorResetAt ?? '0000-01-01T00:00:00.000Z';
  const feedbackResetAt = signalState.feedbackResetAt ?? '0000-01-01T00:00:00.000Z';
  const examples = client.prepare(`
    SELECT j.title, j.employer_name AS employerName, d.state,
      MAX(0, julianday('now') - julianday(d.updated_at)) AS ageDays
    FROM job_dispositions d JOIN job_postings j ON j.id = d.job_posting_id
    WHERE d.state = 'saved' AND d.updated_at >= ?
    UNION ALL
    SELECT j.title, j.employer_name AS employerName, a.status AS state,
      MAX(0, julianday('now') - julianday(a.updated_at)) AS ageDays
    FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
    WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer') AND a.updated_at >= ?
  `).all(behaviorResetAt, behaviorResetAt) as Array<{ title: string; employerName: string; state: string; ageDays: number }>;
  const searches = client.prepare(`
    SELECT search_query AS query, COUNT(*) AS searches, MAX(created_at) AS lastUsed
    FROM search_activity
    WHERE trim(search_query) != '' AND created_at >= datetime('now','-45 days')
    GROUP BY lower(search_query)
    ORDER BY searches DESC, lastUsed DESC LIMIT 10
  `).all() as Array<{ query: string; searches: number; lastUsed: string }>;
  const behaviorExamples = client.prepare(`
    SELECT j.title, j.description_text AS descriptionText, a.status AS state,
      MAX(0, julianday('now') - julianday(a.updated_at)) AS ageDays
    FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
    WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn') AND a.updated_at >= ?
    UNION ALL
    SELECT j.title, j.description_text AS descriptionText, d.state,
      MAX(0, julianday('now') - julianday(d.updated_at)) AS ageDays
    FROM job_dispositions d JOIN job_postings j ON j.id = d.job_posting_id
    WHERE d.state IN ('saved','hidden') AND d.updated_at >= ?
      AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_posting_id = d.job_posting_id)
    ORDER BY ageDays ASC LIMIT 400
  `).all(behaviorResetAt, behaviorResetAt) as Array<{
    title: string;
    descriptionText: string | null;
    state: 'saved' | 'applied' | 'hidden' | 'assessment' | 'interview_requested' |
      'interview_scheduled' | 'offer' | 'rejected' | 'withdrawn';
    ageDays: number;
  }>;
  const behavior = createBehaviorProfile(behaviorExamples, preferences.recommendationBehaviorDecayDays ?? 180);
  const savedPaySamples = client.prepare(`
    SELECT j.pay_min_cents AS payMinCents
    FROM job_postings j JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE d.state = 'saved' AND d.updated_at >= ? AND j.currency = 'USD' AND j.pay_period = 'hour' AND j.pay_min_cents > 0
    UNION ALL
    SELECT j.pay_min_cents AS payMinCents
    FROM job_postings j JOIN applications a ON a.job_posting_id = j.id
    WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer') AND a.updated_at >= ?
      AND j.currency = 'USD' AND j.pay_period = 'hour' AND j.pay_min_cents > 0
    ORDER BY payMinCents
  `).all(behaviorResetAt, behaviorResetAt) as Array<{ payMinCents: number }>;
  const sortedSavedPay = savedPaySamples.map((item) => item.payMinCents).toSorted((a, b) => a - b);
  const savedPayBaselineCents = sortedSavedPay.length
    ? sortedSavedPay[Math.floor(sortedSavedPay.length / 2)] ?? null
    : null;
  const feedback = client.prepare(`
    SELECT e.feedback_reason AS reason, j.title, j.employer_name AS employerName,
      MAX(0, julianday('now') - julianday(e.created_at)) AS ageDays
    FROM recommendation_events e JOIN job_postings j ON j.id = e.job_posting_id
    WHERE e.event_type = 'feedback' AND e.feedback_reason IS NOT NULL
      AND e.created_at >= ?
    ORDER BY e.created_at DESC LIMIT 150
  `).all(new Date(Math.max(Date.parse(feedbackResetAt), Date.now() - (preferences.recommendationFeedbackDecayDays ?? 120) * 86400000)).toISOString()) as Array<RecommendationFeedback>;
  const lastExposure = client.prepare(
    "SELECT MAX(created_at) AS createdAt FROM recommendation_events WHERE event_type = 'impression'"
  ).get() as { createdAt: string | null };
  const recommendationModel = getRecommendationModel();
  return {
    targetTitles: preferences.targetTitles,
    searchTerms: uniqueTerms([preferences.searchQuery, ...searches.map((item) => item.query)]),
    skills: confirmedCandidateEvidence().skills,
    preferredKeywords: preferences.preferredKeywords,
    preferredCompanies: preferences.preferredCompanies ?? [],
    savedEmployers: uniqueTerms(examples.map((item) => item.employerName)),
    savedJobs: examples.map((item) => ({
      title: item.title,
      employerName: item.employerName,
      strength: item.state === 'offer' ? 3.8 : item.state === 'interview_scheduled' ? 3.2 :
        item.state === 'interview_requested' ? 3 : item.state === 'assessment' ? 2.5 :
          item.state === 'applied' ? 2.2 : 1.6,
      ageDays: Number(item.ageDays ?? 0)
    })).slice(0, 100),
    savedPayBaselineCents,
    positiveTerms: behavior.positive,
    negativeTerms: behavior.negative,
    feedback,
    minimumPayCents: preferences.minimumPayCents,
    maxCommuteMinutes: preferences.maxCommuteMinutes ?? 45,
    focus: preferences.recommendationFocus ?? 'balanced',
    includeStretchRoles: preferences.includeStretchRoles !== false,
    explorationPercent: Math.max(0, Math.min(30, preferences.recommendationExplorationPercent ?? 10)),
    lastExposureAt: lastExposure.createdAt,
    featureWeights: {
      relevance: (preferences.recommendationRelevanceWeight ?? 34) / 100,
      qualification: (preferences.recommendationQualificationWeight ?? 22) / 100,
      pay: (preferences.recommendationPayWeight ?? 14) / 100,
      commute: (preferences.recommendationCommuteWeight ?? 8) / 100,
      freshness: (preferences.recommendationFreshnessWeight ?? 8) / 100,
      company: (preferences.recommendationCompanyWeight ?? 6) / 100,
      quality: (preferences.recommendationQualityWeight ?? 8) / 100
    },
    feedbackDecayDays: preferences.recommendationFeedbackDecayDays ?? 120,
    maxPerCompany: preferences.recommendationMaxPerCompany ?? 2,
    maxPerSource: preferences.recommendationMaxPerSource ?? 3,
    explorationStrategy: preferences.recommendationExplorationStrategy ?? 'balanced',
    qualityTolerance: preferences.recommendationQualityTolerance ?? 'balanced',
    semanticWeightPercent: recommendationModel.semanticCalibration.weightPercent,
    ...(recommendationModel.ready ? { modelCoefficients: recommendationModel.coefficients } : {})
  };
}

export function getSearchSuggestions(options: { allowCompute?: boolean } = {}): {
  searches: SearchSuggestion[];
  jobs: SuggestedJob[];
  sections: RecommendationSection[];
} {
  const now = Date.now();
  if (recommendationCache && recommendationCache.expiresAt > now) return recommendationCache.value;
  const persisted = getRecommendationCache<{ searches: SearchSuggestion[]; jobs: SuggestedJob[]; sections: RecommendationSection[] }>('recommendations:home:v2');
  if (persisted) { recommendationCache = { expiresAt: now + 60_000, value: persisted }; return persisted; }
  const client = getDatabase().sqlite;
  const searches = client.prepare(`
    SELECT search_query AS query, COUNT(*) AS searches, MAX(created_at) AS lastUsed
    FROM search_activity
    WHERE trim(search_query) != '' AND created_at >= datetime('now','-45 days')
    GROUP BY lower(search_query)
    ORDER BY searches DESC, lastUsed DESC
    LIMIT 8
  `).all() as Array<{ query: string; searches: number; lastUsed: string }>;
  const preferences = getSearchPreferences();
  const searchSuggestions: SearchSuggestion[] = searches.map((item) => ({
    query: item.query,
    searches: item.searches,
    reason: item.searches > 1 ? 'You searched for this ' + item.searches + ' times recently.' : 'From your recent search history.'
  }));
  const suggestionLabels = new Set(searchSuggestions.map((item) => item.query.toLowerCase()));
  for (const title of preferences.targetTitles.slice(0, 6)) {
    if (!suggestionLabels.has(title.toLowerCase())) {
      searchSuggestions.push({ query: title, searches: 0, reason: 'Based on your saved target job titles.' });
      suggestionLabels.add(title.toLowerCase());
    }
  }
  if (preferences.searchQuery.trim() && !suggestionLabels.has(preferences.searchQuery.trim().toLowerCase())) {
    searchSuggestions.push({ query: preferences.searchQuery.trim(), searches: 0, reason: 'Based on your saved search preferences.' });
  }

  if (options.allowCompute === false) {
    return { searches: searchSuggestions.slice(0, 8), jobs: [], sections: [] };
  }

  const profile = recommendationProfile(preferences);
  const candidates = recommendationCandidatePool(preferences) as RecommendationJob[];
  const sections = rankRecommendations(candidates, profile, now);
  const suggestions = sections.flatMap((section) => section.jobs.map((item) => ({
    job: item.job as JobListItem,
    reason: item.reason,
    recommendationScore: item.recommendationScore,
    relevanceScore: item.relevanceScore,
    qualificationScore: item.qualificationScore,
    fitLabel: item.fitLabel,
    reasons: item.reasons,
    sectionId: section.id,
    ...(item.featureVector ? { featureVector: item.featureVector } : {})
  })));
  const value = {
    searches: searchSuggestions.slice(0, 8),
    jobs: suggestions.slice(0, 6),
    sections
  };
  recommendationCache = { expiresAt: now + 60_000, value };
  setRecommendationCache('recommendations:home:v2', value, 60_000);
  return value;
}

export interface RecommendationEventInput {
  jobId: string;
  eventType: 'impression' | 'click';
  section: string;
  position?: number;
  recommendationScore?: number;
  sessionId?: string;
  impressionId?: string;
  featureVector?: Record<string, number>;
  dwellSeconds?: number;
}

function findRecentRecommendationImpression(jobId: string, sessionId?: string, impressionId?: string): string | null {
  const row = getDatabase().sqlite.prepare("SELECT id FROM recommendation_events WHERE job_posting_id=? AND event_type='impression' AND created_at>=datetime('now','-30 days') AND ((? IS NOT NULL AND impression_id=?) OR (? IS NULL AND (? IS NULL OR session_id=?))) ORDER BY created_at DESC LIMIT 1")
    .get(jobId, impressionId ?? null, impressionId ?? null, impressionId ?? null, sessionId ?? null, sessionId ?? null) as { id: string } | undefined;
  return row?.id ?? null;
}

function recordRecommendationOutcome(jobId: string, outcomeType: string, label: -1 | 0 | 1 | null, weight: number, applicationId?: string | null, sessionId?: string, impressionId?: string): void {
  const prior = applicationId ? getDatabase().sqlite.prepare('SELECT recommendation_event_id AS eventId FROM recommendation_outcomes WHERE application_id=? AND job_posting_id=? AND recommendation_event_id IS NOT NULL ORDER BY occurred_at DESC LIMIT 1').get(applicationId, jobId) as { eventId: string } | undefined : undefined;
  const eventId = prior?.eventId ?? findRecentRecommendationImpression(jobId, sessionId, impressionId);
  getDatabase().sqlite.prepare('INSERT INTO recommendation_outcomes(id,recommendation_event_id,job_posting_id,application_id,outcome_type,label,weight,occurred_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(randomUUID(), eventId, jobId, applicationId ?? null, outcomeType, label, Math.max(0.1, Math.min(10, weight)), nowIso());
  if (eventId && label !== null) enqueueRecommendationTask('model_training', 'recommendation-model-training:' + randomUUID(), {}, 2, 30000);
}

export function recordRecommendationEvents(events: RecommendationEventInput[]): void {
  if (events.length > 100) throw new Error('Too many recommendation events.');
  const client = getDatabase().sqlite;
  const time = nowIso();
  const preferences = getSearchPreferences();
  const profileHash = createHash('sha256').update(JSON.stringify([preferences.targetTitles, preferences.preferredKeywords, preferences.preferredCompanies])).digest('hex');
  const insert = client.prepare(`INSERT OR IGNORE INTO recommendation_events(id,job_posting_id,event_type,section,position,recommendation_score,session_id,impression_id,feature_vector_json,dwell_seconds,created_at) SELECT ?,j.id,?,?,?,?,?,?,?,?,? FROM job_postings j WHERE j.id=? AND (? != 'impression' OR ? IS NOT NULL OR NOT EXISTS (SELECT 1 FROM recommendation_events prior WHERE prior.job_posting_id=j.id AND prior.section=? AND prior.event_type='impression' AND prior.session_id IS ? AND julianday(prior.created_at)>=julianday('now','-1 day')))`);
  client.transaction(() => {
    for (const event of events) {
      const section = event.section.trim().slice(0, 40) || 'unknown';
      const sessionId = event.sessionId?.slice(0, 80) ?? null;
      const impressionId = event.impressionId?.slice(0, 80) ?? null;
      if (sessionId) client.prepare('INSERT OR IGNORE INTO recommendation_sessions(id,profile_hash,model_version,created_at,expires_at) VALUES(?,?,?,?,?)')
        .run(sessionId, profileHash, 1, time, new Date(Date.now() + 12 * 60 * 60_000).toISOString());
      const eventId = randomUUID();
      const inserted = insert.run(
        eventId, event.eventType, section,
        event.position === undefined ? null : Math.max(1, Math.min(100, Math.floor(event.position))),
        event.recommendationScore === undefined ? null : Math.max(0, Math.min(100, Math.round(event.recommendationScore))),
        sessionId, event.eventType === 'impression' ? impressionId : null,
        event.featureVector ? JSON.stringify(Object.fromEntries(Object.entries(event.featureVector).filter(([,value]) => Number.isFinite(value)).map(([key,value]) => [key,Math.max(0,Math.min(1,value))]).slice(0,20))) : '{}',
        event.dwellSeconds === undefined ? null : Math.max(0, Math.min(86400, Math.floor(event.dwellSeconds))),
        time, event.jobId, event.eventType, impressionId, section, sessionId
      );
      if (inserted.changes && event.eventType === 'click') {
        const impressionEventId = findRecentRecommendationImpression(event.jobId, sessionId ?? undefined, impressionId ?? undefined);
        if (impressionEventId) {
          client.prepare('INSERT INTO recommendation_outcomes(id,recommendation_event_id,job_posting_id,outcome_type,label,weight,occurred_at) VALUES(?,?,?,?,?,?,?)')
            .run(randomUUID(), impressionEventId, event.jobId, 'clicked', 1, 0.25, time);
          enqueueRecommendationTask('model_training', 'recommendation-model-training:' + randomUUID(), {}, 1, 60000);
        }
      }
    }
    client.prepare('DELETE FROM recommendation_sessions WHERE expires_at<?').run(time);
    client.prepare('DELETE FROM recommendation_outcomes WHERE occurred_at<?').run(new Date(Date.now() - 730 * 86400000).toISOString());
    client.prepare('DELETE FROM recommendation_events WHERE created_at < ? OR id NOT IN (SELECT id FROM recommendation_events ORDER BY created_at DESC LIMIT 50000)')
      .run(new Date(Date.now() - 365 * 86400000).toISOString());
  })();
  invalidateRecommendationCache();
}

export function recordRecommendationFeedback(jobId: string, reason: RecommendationFeedbackReason, sessionId?: string, recommendationImpressionId?: string): boolean {
  if (!updateDisposition(jobId, 'hidden', reason)) return false;
  const client = getDatabase().sqlite;
  const impressionId = findRecentRecommendationImpression(jobId, sessionId, recommendationImpressionId);
  const time = nowIso();
  const feedbackEventId = randomUUID();
  client.prepare(`INSERT INTO recommendation_events(id,job_posting_id,event_type,section,feedback_reason,created_at) VALUES(?,?,'feedback','user-feedback',?,?)`).run(feedbackEventId, jobId, reason, time);
  if (impressionId) {
    client.prepare('INSERT INTO recommendation_outcomes(id,recommendation_event_id,job_posting_id,outcome_type,label,weight,occurred_at) VALUES(?,?,?,?,?,?,?)')
      .run(randomUUID(), impressionId, jobId, reason === 'low_quality' ? 'low_quality' : 'not_interested', -1, reason === 'low_quality' ? 2 : 1, time);
    enqueueRecommendationTask('model_training', 'recommendation-model-training:' + randomUUID(), {}, 3, 30000);
  }
  invalidateRecommendationCache();
  return true;
}

export function listApplications(): ApplicationListItem[] {
  const client = getDatabase().sqlite;
  const applications = client.prepare(`SELECT a.id, a.status, a.applied_at AS appliedAt, a.follow_up_at AS followUpAt,
    a.notes, a.updated_at AS updatedAt, a.preparation_checklist_json AS preparationChecklistJson,
    a.final_reviewed_at AS finalReviewedAt, a.browser_application_url AS browserApplicationUrl,
    j.title, j.employer_name AS employerName, j.location_text AS locationText,
    COALESCE(
      (SELECT NULLIF(r.source_url, '') FROM job_source_records r JOIN source_configurations s ON s.id = r.source_configuration_id WHERE r.job_posting_id = j.id ORDER BY CASE WHEN s.kind IN ('remotive','himalayas','greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors') THEN 0 ELSE 1 END, r.retrieved_at DESC, r.id DESC LIMIT 1),
      (SELECT NULLIF(r.source_url, '') FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1),
      NULLIF(j.manual_url, '')
    ) AS postingUrl,
    a.job_posting_id AS jobPostingId
    FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
    ORDER BY CASE WHEN a.follow_up_at IS NULL THEN 1 ELSE 0 END, a.follow_up_at, a.updated_at DESC`).all() as Array<Omit<ApplicationListItem, 'history' | 'preparationChecklist'> & { preparationChecklistJson: string }>;
  const historyRows = client.prepare(`
    SELECT event.application_id AS applicationId,
      event.from_status AS fromStatus, event.to_status AS toStatus,
      event.occurred_at AS occurredAt
    FROM applications application
    JOIN application_status_events event ON event.application_id = application.id
    ORDER BY application.id ASC, event.occurred_at ASC
  `).all() as Array<ApplicationStatusEvent & { applicationId: string }>;
  const histories = new Map<string, ApplicationStatusEvent[]>();
  for (const { applicationId, ...event } of historyRows) {
    const history = histories.get(applicationId) ?? [];
    history.push(event);
    histories.set(applicationId, history);
  }
  return applications.map(({ preparationChecklistJson, ...application }) => ({
    ...application,
    preparationChecklist: parseApplicationPreparationChecklist(preparationChecklistJson),
    history: histories.get(application.id) ?? []
  }));
}

export function createApplication(jobId: string) {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobId)) throw new Error('Job was not found.');
  const existing = client.prepare('SELECT id FROM applications WHERE job_posting_id = ?').get(jobId) as { id: string } | undefined;
  if (existing) return { id: existing.id, existing: true };
  const id = randomUUID();
  const time = nowIso();
  client.transaction(() => {
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, jobId, 'saved', time, time);
    client.prepare('INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, NULL, ?, ?)').run(randomUUID(), id, 'saved', time);
    client.prepare("UPDATE recommendation_outcomes SET application_id=? WHERE id=(SELECT id FROM recommendation_outcomes WHERE job_posting_id=? AND outcome_type='saved' AND application_id IS NULL AND recommendation_event_id IS NOT NULL ORDER BY occurred_at DESC LIMIT 1)").run(id, jobId);
    updateDisposition(jobId, 'saved');
    recordProgressEvent('application_created', 'application-created:' + id);
  })();
  return { id, existing: false };
}

export function createApplications(jobIds: string[]): Array<{ id: string; jobId: string; existing: boolean }> {
  const ids = [...new Set(jobIds)];
  if (!ids.length || ids.length > 25) throw new Error('Select between 1 and 25 jobs.');
  const client = getDatabase().sqlite;
  const placeholders = ids.map(() => '?').join(', ');
  const found = client.prepare('SELECT id FROM job_postings WHERE id IN (' + placeholders + ')').all(...ids) as Array<{ id: string }>;
  if (found.length !== ids.length) throw new Error('One or more selected jobs no longer exist. Refresh job search and try again.');
  return client.transaction(() => ids.map((jobId) => ({ jobId, ...createApplication(jobId) })))();
}

export function updateApplication(id: string, input: {
  status?: string;
  followUpAt?: string | null;
  notes?: string | null;
  preparationChecklist?: ApplicationPreparationChecklist;
  finalReview?: boolean;
}) {
  const client = getDatabase().sqlite;
  const current = client.prepare('SELECT job_posting_id, status, follow_up_at, notes, preparation_checklist_json, final_reviewed_at FROM applications WHERE id = ?').get(id) as {
    job_posting_id: string;
    status: string;
    follow_up_at: string | null;
    notes: string | null;
    preparation_checklist_json: string;
    final_reviewed_at: string | null;
  } | undefined;
  if (!current) return false;

  const previousChecklist = parseApplicationPreparationChecklist(current.preparation_checklist_json);
  const preparationChecklist = input.preparationChecklist ?? previousChecklist;
  let finalReviewedAt = current.final_reviewed_at;
  if (input.finalReview === true) finalReviewedAt = nowIso();

  const status = input.finalReview === true ? 'ready' : input.status ?? current.status;
  if (status === 'ready' && !finalReviewedAt) {
    throw new Error('Confirm the final application review before marking this application ready.');
  }

  const followUpAt = input.followUpAt === undefined
    ? current.follow_up_at ?? (status === 'applied' && current.status !== 'applied' ? getDefaultApplicationFollowUpAt() : null)
    : input.followUpAt;
  const notes = input.notes === undefined ? current.notes : input.notes;
  const time = nowIso();
  client.transaction(() => {
    if (status === 'applied') captureAppliedResumeVariant(id);
    client.prepare(`UPDATE applications SET status = ?, follow_up_at = ?,
      follow_up_notified_at = CASE WHEN follow_up_at IS NOT ? THEN NULL ELSE follow_up_notified_at END,
      notes = ?, preparation_checklist_json = ?, final_reviewed_at = ?,
      applied_at = CASE WHEN ? = 'applied' THEN COALESCE(applied_at, ?) ELSE applied_at END,
      updated_at = ? WHERE id = ?`)
      .run(status, followUpAt, followUpAt, notes, JSON.stringify(preparationChecklist), finalReviewedAt, status, time, time, id);
    if (status !== current.status) {
      client.prepare('INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), id, current.status, status, time);
      const outcomeWeights: Record<string, number> = { applied: 2.2, assessment: 2.6, interview_requested: 3, interview_scheduled: 3.2, offer: 4 };
      const outcomeWeight = outcomeWeights[status];
      if (outcomeWeight !== undefined) recordRecommendationOutcome(current.job_posting_id, status, 1, outcomeWeight, id);
      else if (status === 'rejected' || status === 'withdrawn' || status === 'closed') recordRecommendationOutcome(current.job_posting_id, status, 0, 0.5, id);
      if (status === 'applied') recordProgressEvent('application_applied', 'application-applied:' + id);
      else if (status === 'interview_requested' || status === 'interview_scheduled') recordProgressEvent('interview', 'application-interview:' + id);
      else if (status === 'offer') recordProgressEvent('offer', 'application-offer:' + id);
    }
  })();
  if (status === 'applied') updateDisposition(current.job_posting_id, 'applied');
  else if (status !== current.status) {
    client.prepare('UPDATE job_matches SET scoring_version = 0').run();
    invalidateRecommendationCache();
  }
  return true;
}
