import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { getDatabase } from './db/index.js';
import { clusterSourceKey } from './cluster.js';
import { recordLocalJobDeletionTombstone, recordLocalSourceDeletionTombstone } from './federated-job-tombstones.js';
import { fetchTextWithCache } from './source-http-cache.js';
import { getSourceAccessDefaults, type SourceAccessDefaults } from './source-access.js';
import { SOURCE_JOB_CAPABILITIES, type SourceJobCapability } from './source-adapter.js';
import type { RemoteJob } from './sources.js';

export const CUSTOM_FEED_FORMATS = ['auto', 'rss', 'atom', 'json'] as const;
export type CustomFeedFormat = (typeof CUSTOM_FEED_FORMATS)[number];
export const CUSTOM_FEED_PERMISSION_BASES = ['api_documentation', 'terms_of_service', 'partner_agreement', 'written_authorization'] as const;
export type CustomFeedPermissionBasis = (typeof CUSTOM_FEED_PERMISSION_BASES)[number];
export const CUSTOM_FEED_CAPABILITIES = SOURCE_JOB_CAPABILITIES;
export type CustomFeedCapability = SourceJobCapability;
interface CustomFeedPermission {
  capability: CustomFeedCapability;
  usesDefault: boolean;
  allowed: boolean;
}

export interface CustomFeed {
  id: string;
  displayName: string;
  feedUrl: string;
  feedFormat: CustomFeedFormat;
  permissionBasis: CustomFeedPermissionBasis;
  termsUrl: string;
  accessConfirmed: boolean;
  permissions: CustomFeedPermission[];
  enabled: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  lastJobCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CustomFeedDetectedFormat = Exclude<CustomFeedFormat, 'auto'>;

export const MAX_CUSTOM_FEED_HEALTH_EVENTS = 12_000;

export function pruneCustomFeedHealthEvents(maxEvents = MAX_CUSTOM_FEED_HEALTH_EVENTS): void {
  const retain = Number.isSafeInteger(maxEvents)
    ? Math.max(1, Math.min(MAX_CUSTOM_FEED_HEALTH_EVENTS, maxEvents))
    : MAX_CUSTOM_FEED_HEALTH_EVENTS;
  const client = getDatabase().sqlite;
  const total = (client.prepare('SELECT COUNT(*) AS count FROM custom_feed_health_events').get() as { count: number }).count;
  if (total <= retain) return;
  client.prepare(
    'DELETE FROM custom_feed_health_events WHERE id NOT IN (SELECT id FROM custom_feed_health_events ORDER BY id DESC LIMIT ?)'
  ).run(retain);
}

interface CustomFeedHealthEvent {
  id: number;
  status: 'success' | 'failure';
  checkedAt: string;
  durationMs: number;
  jobCount: number;
  detectedFormat: CustomFeedDetectedFormat | null;
  errorMessage: string | null;
}

export interface CustomFeedHealthHistoryPage {
  events: CustomFeedHealthEvent[];
  hasMore: boolean;
}

type StoredFeed = Omit<CustomFeed, 'accessConfirmed' | 'enabled' | 'permissions'> & {
  accessConfirmed: number;
  enabled: number;
  permissionsJson: string;
};

function mapFeed(row: StoredFeed, defaults: SourceAccessDefaults = getSourceAccessDefaults()): CustomFeed {
  const { permissionsJson, ...feed } = row;
  let stored: Array<{ capability?: string; usesDefault?: boolean; allowed?: boolean }> = [];
  try {
    const parsed: unknown = JSON.parse(permissionsJson);
    if (Array.isArray(parsed)) stored = parsed.filter((item): item is { capability?: string; usesDefault?: boolean; allowed?: boolean } => Boolean(item) && typeof item === 'object');
  } catch { /* Existing feeds inherit the workspace defaults. */ }
  const byCapability = new Map(stored.map((item) => [item.capability, item]));
  return {
    ...feed,
    accessConfirmed: row.accessConfirmed === 1,
    enabled: row.enabled === 1,
    permissions: CUSTOM_FEED_CAPABILITIES.map((capability) => {
      const saved = byCapability.get(capability);
      const usesDefault = saved?.usesDefault !== false;
      return {
        capability,
        usesDefault,
        allowed: usesDefault ? defaults[capability] : saved?.allowed === true
      };
    })
  };
}

function safeJobUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const parts = address.split('.').map(Number);
    const a = parts[0];
    const b = parts[1];
    if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return true;
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 0 || b === 168))
      || (a === 198 && (b === 18 || b === 19))
      || (a === 100 && b >= 64 && b <= 127);
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    return normalized === '::' || normalized === '::1'
      || normalized.startsWith('fc') || normalized.startsWith('fd')
      || /^fe[89ab]/.test(normalized) || normalized.startsWith('ff')
      || normalized.startsWith('2001:db8:')
      || !/^[23]/.test(normalized);
  }
  return true;
}

async function validateFeedUrl(value: string): Promise<string> {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) throw new Error('Use a public HTTPS feed URL. Local and private destinations are not allowed.');
  const hostname = new URL(normalized).hostname;
  let addresses: Array<{ address: string; family: number }>;
  try { addresses = await lookup(hostname, { all: true, verbatim: true }); }
  catch { throw new Error('The feed host could not be resolved.'); }
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) {
    throw new Error('The feed host resolves to a private or non-public network address.');
  }
  return normalized;
}

function decodeEntities(value: string): string {
  return value.replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

function xmlText(block: string, names: string[]): string | null {
  const alternatives = names.map((name) => name.replace(/[.*+?^{}()|[\]\\]/g, '\\$&')).join('|');
  const match = new RegExp('<(?:[\\w.-]+:)?(?:' + alternatives + ')\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?(?:' + alternatives + ')\\s*>', 'i').exec(block);
  if (!match?.[1]) return null;
  const value = match[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/i, '$1');
  return decodeEntities(value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 30000) || null;
}

function xmlLink(block: string): string | null {
  const direct = xmlText(block, ['link']);
  if (direct) return direct;
  const links = block.match(/<(?:[\w.-]+:)?link\b[^>]*>/gi) ?? [];
  for (const tag of links) {
    const rel = /\brel=["']([^"']+)["']/i.exec(tag)?.[1];
    const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
    if (href && (!rel || rel === 'alternate')) return decodeEntities(href);
  }
  return null;
}

function plainText(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = decodeEntities(value.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/li\s*>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|h[1-6]|tr)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim());
  return text || null;
}

function normalizeEmployment(value: string | null, pattern: RegExp, mappings: Array<[RegExp, string]>): string | null {
  if (!value || !pattern.test(value)) return null;
  return mappings.find(([test]) => test.test(value))?.[1] ?? null;
}

function toDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function makeJob(input: {
  id: unknown;
  title: unknown;
  employer: unknown;
  location: unknown;
  type: unknown;
  arrangement: unknown;
  description: unknown;
  posted: unknown;
  url: unknown;
  applyUrl?: unknown;
}, feedName: string): RemoteJob | null {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 500) : '';
  if (!title) return null;
  const sourceUrl = safeJobUrl(input.url);
  const id = typeof input.id === 'string' || typeof input.id === 'number' ? String(input.id).trim() : sourceUrl;
  if (!id) return null;
  const typeText = typeof input.type === 'string' ? input.type.toLowerCase() : '';
  const location = typeof input.location === 'string' ? input.location.trim().slice(0, 250) : '';
  const employer = typeof input.employer === 'string' && input.employer.trim() ? input.employer.trim().slice(0, 200) : feedName;
  const descriptionText = plainText(input.description);
  const arrangement = location + ' ' + (typeof input.arrangement === 'string' ? input.arrangement : '');
  return {
    sourceJobId: id.slice(0, 300),
    title,
    employerName: employer,
    locationText: location || null,
    employmentType: normalizeEmployment(typeText, /full|part|intern|contract|temporary|seasonal/i, [
      [/full/i, 'fulltime'], [/part/i, 'parttime'], [/intern/i, 'internship'], [/contract/i, 'contract'], [/temporary|seasonal/i, 'temporary']
    ]),
    employmentRelationship: normalizeEmployment(typeText, /permanent|regular|contract|temporary|seasonal/i, [
      [/contract/i, 'contract'], [/temporary|seasonal/i, 'temporary'], [/permanent|regular/i, 'permanent']
    ]),
    workArrangement: /remote/i.test(arrangement) ? 'remote'
      : /hybrid/i.test(arrangement) ? 'hybrid'
      : /on[ -]?site|office/i.test(arrangement) ? 'onsite' : null,
    descriptionText,
    postedAt: toDate(input.posted),
    sourceUrl,
    applyUrl: safeJobUrl(input.applyUrl) ?? sourceUrl
  };
}

function parseJsonFeed(body: string, feedName: string): RemoteJob[] {
  let payload: unknown;
  try { payload = JSON.parse(body) as unknown; } catch { throw new Error('The feed did not contain valid JSON.'); }
  const root = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : null;
  if (!root || !Array.isArray(root.items) || root.items.length > 5000) {
    throw new Error('JSON feed must contain an items array with no more than 5,000 entries.');
  }
  return root.items.slice(0, 500).flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const author = record.author && typeof record.author === 'object' && !Array.isArray(record.author)
      ? (record.author as Record<string, unknown>).name : null;
    const job = makeJob({
      id: record.id,
      title: record.title,
      employer: record.employer ?? record.company ?? author,
      location: record.location ?? record.job_location,
      type: record.employment_type ?? record.employmentType,
      arrangement: record.work_arrangement ?? record.workArrangement,
      description: record.content_text ?? record.content_html ?? record.summary,
      posted: record.date_published ?? record.date_modified,
      url: record.url ?? record.external_url,
      applyUrl: record.apply_url
    }, feedName);
    return job ? [job] : [];
  });
}

function parseXmlFeed(body: string, feedName: string): RemoteJob[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw new Error('XML feeds with document type or entity declarations are not supported.');
  const entries = body.match(/<(?:[\w.-]+:)?(?:item|entry)\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?(?:item|entry)\s*>/gi) ?? [];
  if (!entries.length && /<rss\b|<feed\b/i.test(body)) return [];
  if (!entries.length) throw new Error('The response is not a supported RSS or Atom feed.');
  return entries.slice(0, 500).flatMap((entry) => {
    const job = makeJob({
      id: xmlText(entry, ['guid', 'id']),
      title: xmlText(entry, ['title']),
      employer: xmlText(entry, ['company', 'employer', 'author', 'name']),
      location: xmlText(entry, ['location', 'job_location', 'jobLocation']),
      type: xmlText(entry, ['employment_type', 'employmentType', 'job_type']),
      arrangement: xmlText(entry, ['work_arrangement', 'workArrangement']),
      description: xmlText(entry, ['encoded', 'description', 'summary', 'content']),
      posted: xmlText(entry, ['pubDate', 'published', 'updated', 'date']),
      url: xmlLink(entry)
    }, feedName);
    return job ? [job] : [];
  });
}

export function parseCustomFeedContent(body: string, format: 'rss' | 'atom' | 'json', feedName = 'Custom feed'): RemoteJob[] {
  return format === 'json' ? parseJsonFeed(body, feedName) : parseXmlFeed(body, feedName);
}

export async function previewCustomFeed(input: {
  feedUrl: string;
  feedFormat: CustomFeedFormat;
  displayName?: string | undefined;
}): Promise<{ detectedFormat: 'rss' | 'atom' | 'json'; jobs: RemoteJob[] }> {
  const feedUrl = await validateFeedUrl(input.feedUrl);
  const response = await fetchTextWithCache(feedUrl, {
    headers: {
      accept: 'application/feed+json, application/json, application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      'user-agent': 'Maxer/0.1 (user-configured job feed)'
    },
    errorLabel: 'source',
    maxResponseBytes: 5 * 1024 * 1024
  });
  const contentType = (response.contentType ?? '').toLowerCase();
  if (contentType && !['json', 'xml', 'rss', 'atom', 'text/plain'].some((type) => contentType.includes(type))) {
    throw new Error('Feed response has an unsupported content type.');
  }
  const body = response.body;
  const normalizedBody = body.trimStart();
  const lowerBody = normalizedBody.slice(0, 200).toLowerCase();
  const format = input.feedFormat === 'auto'
    ? (contentType.includes('json') || normalizedBody.startsWith('{') ? 'json' : lowerBody.includes('<feed') ? 'atom' : 'rss')
    : input.feedFormat;
  const jobs = parseCustomFeedContent(body, format, input.displayName ?? 'Custom feed');
  return { detectedFormat: format, jobs: jobs.slice(0, 500) };
}

export async function fetchCustomFeedJobs(feed: CustomFeed): Promise<{
  jobs: RemoteJob[];
  detectedFormat: CustomFeedDetectedFormat;
}> {
  const current = getCustomFeed(feed.id);
  if (!current || !current.enabled || !current.accessConfirmed) throw new Error('This custom feed is not enabled or permission-confirmed.');
  const denied = current.permissions.filter((item) => !item.allowed).map((item) => item.capability);
  if (denied.length) throw new Error('Custom feed permissions block these operations: ' + denied.join(', ') + '.');
  return previewCustomFeed({
    feedUrl: current.feedUrl,
    feedFormat: current.feedFormat,
    displayName: current.displayName
  });
}

const SELECT_FEEDS = `SELECT id, display_name AS displayName, feed_url AS feedUrl,
  feed_format AS feedFormat, permission_basis AS permissionBasis, terms_url AS termsUrl,
  access_confirmed AS accessConfirmed, permissions_json AS permissionsJson, enabled, last_checked_at AS lastCheckedAt,
  last_error AS lastError, last_job_count AS lastJobCount, created_at AS createdAt,
  updated_at AS updatedAt FROM custom_feeds`;

export function listCustomFeeds(defaults: SourceAccessDefaults = getSourceAccessDefaults()): CustomFeed[] {
  const rows = getDatabase().sqlite.prepare(SELECT_FEEDS + ' ORDER BY display_name COLLATE NOCASE').all() as StoredFeed[];
  return rows.map((row) => mapFeed(row, defaults));
}

export function listEnabledCustomFeeds(): CustomFeed[] {
  const rows = getDatabase().sqlite.prepare(SELECT_FEEDS + ' WHERE enabled = 1 AND access_confirmed = 1 ORDER BY display_name COLLATE NOCASE').all() as StoredFeed[];
  const defaults = getSourceAccessDefaults();
  return rows.map((row) => mapFeed(row, defaults));
}

export function getCustomFeed(id: string): CustomFeed | null {
  const row = getDatabase().sqlite.prepare(SELECT_FEEDS + ' WHERE id = ?').get(id) as StoredFeed | undefined;
  return row ? mapFeed(row) : null;
}

export function addCustomFeed(input: {
  displayName: string;
  feedUrl: string;
  feedFormat: CustomFeedFormat;
  permissionBasis: CustomFeedPermissionBasis;
  termsUrl: string;
  accessConfirmed: boolean;
  initialTest?: { checkedAt: string; jobCount: number; durationMs?: number | undefined; detectedFormat?: CustomFeedDetectedFormat | undefined } | undefined;
}): CustomFeed {
  const name = input.displayName.trim();
  if (!name || name.length > 120) throw new Error('Feed name must contain between 1 and 120 characters.');
  if (!input.accessConfirmed) throw new Error('Confirm that you reviewed the feed terms and have permission to use this feed.');
  const feedUrl = normalizePublicHttpsUrl(input.feedUrl);
  const termsUrl = normalizePublicHttpsUrl(input.termsUrl);
  if (!feedUrl || !termsUrl) throw new Error('Feed and terms URLs must use public HTTPS addresses.');
  if (!(CUSTOM_FEED_FORMATS as readonly string[]).includes(input.feedFormat)) throw new Error('Select a supported feed format.');
  if (!(CUSTOM_FEED_PERMISSION_BASES as readonly string[]).includes(input.permissionBasis)) throw new Error('Select a permission basis.');
  const now = new Date().toISOString();
  const id = randomUUID();
  try {
    getDatabase().sqlite.prepare(`INSERT INTO custom_feeds
      (id, display_name, feed_url, feed_format, permission_basis, terms_url, access_confirmed, enabled, last_checked_at, last_job_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)`).run(
      id, name, feedUrl, input.feedFormat, input.permissionBasis, termsUrl,
      input.initialTest?.checkedAt ?? null,
      input.initialTest?.jobCount ?? 0,
      now,
      now
    );
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('This feed URL is already configured.', { cause: error });
    throw error;
  }
  if (input.initialTest) {
    recordCustomFeedCheck(id, {
      checkedAt: input.initialTest.checkedAt,
      durationMs: input.initialTest.durationMs ?? 0,
      jobCount: input.initialTest.jobCount,
      detectedFormat: input.initialTest.detectedFormat ?? null,
      error: null
    });
  }
  const createdFeed = getCustomFeed(id);
  if (!createdFeed) throw new Error('The custom feed was saved but could not be reloaded.');
  return createdFeed;
}

export function saveCustomFeedPermissions(
  id: string,
  permissions: Array<{ capability: CustomFeedCapability; usesDefault: boolean; allowed: boolean }>
): CustomFeed {
  const current = getCustomFeed(id);
  if (!current) throw new Error('Custom feed was not found.');
  if (!current.accessConfirmed) throw new Error('Review and confirm feed permissions before editing source overrides.');
  if (permissions.length !== CUSTOM_FEED_CAPABILITIES.length ||
      new Set(permissions.map((item) => item.capability)).size !== CUSTOM_FEED_CAPABILITIES.length ||
      CUSTOM_FEED_CAPABILITIES.some((capability) => !permissions.some((item) => item.capability === capability))) {
    throw new Error('Every custom feed operation needs a default or a source-specific override.');
  }
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  client.transaction(() => {
    client.prepare('UPDATE custom_feeds SET permissions_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(permissions), now, id);
    client.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), 'custom_feed_permissions.updated', 'custom_feed', id, now);
  })();
  const saved = getCustomFeed(id);
  if (!saved) throw new Error('Custom feed permissions could not be saved.');
  return saved;
}

export function updateCustomFeed(id: string, input: { enabled?: boolean | undefined; displayName?: string | undefined }): boolean {
  const current = getCustomFeed(id);
  if (!current) return false;
  if (input.enabled === true && !current.accessConfirmed) throw new Error('Review and confirm feed permissions before enabling this feed.');
  if (input.enabled === true && current.permissions.some((item) => !item.allowed)) throw new Error('Enable the required job-source permissions in Settings or add source-specific overrides before enabling this feed.');
  if (input.enabled === true && !current.enabled && (!current.lastCheckedAt || current.lastError)) {
    throw new Error('Test and preview the feed successfully before enabling it.');
  }
  const name = input.displayName === undefined ? current.displayName : input.displayName.trim();
  if (!name || name.length > 120) throw new Error('Feed name must contain between 1 and 120 characters.');
  return getDatabase().sqlite.prepare(`UPDATE custom_feeds SET display_name = ?, enabled = COALESCE(?, enabled), updated_at = ? WHERE id = ?`)
    .run(name, input.enabled === undefined ? null : input.enabled ? 1 : 0, new Date().toISOString(), id).changes > 0;
}

export function removeCustomFeed(id: string): boolean {
  const client = getDatabase().sqlite;
  const feed = client.prepare('SELECT feed_url AS feedUrl FROM custom_feeds WHERE id = ?')
    .get(id) as { feedUrl: string } | undefined;
  if (!feed) return false;
  const affectedJobs = client.prepare(
    'SELECT DISTINCT job_posting_id AS jobPostingId FROM custom_feed_job_records WHERE feed_id = ?'
  ).all(id) as Array<{ jobPostingId: string }>;
  const sourceKey = clusterSourceKey('custom_feed', feed.feedUrl);
  const remove = client.transaction(() => {
    recordLocalSourceDeletionTombstone(sourceKey);
    for (const { jobPostingId } of affectedJobs) {
      const remainingSource = client.prepare(
        'SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? AND feed_id != ? ' +
        'UNION ALL SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
        'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? ' +
        'UNION ALL SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL LIMIT 1'
      ).get(jobPostingId, id, jobPostingId, jobPostingId, jobPostingId);
      if (!remainingSource) recordLocalJobDeletionTombstone(jobPostingId);
    }
    const deleted = client.prepare('DELETE FROM custom_feeds WHERE id = ?').run(id).changes === 1;
    if (!deleted) return false;
    const hasSource = client.prepare(
      'SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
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
          .run(new Date().toISOString(), jobPostingId);
      } else {
        client.prepare('DELETE FROM job_postings WHERE id = ?').run(jobPostingId);
      }
    }
    client.prepare(
      'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), 'custom_feed.deleted', 'custom_feed', id, new Date().toISOString());
    return true;
  });
  return remove.immediate();
}

export function recordCustomFeedCheck(id: string, result: {
  checkedAt: string;
  durationMs?: number | undefined;
  jobCount: number;
  detectedFormat?: CustomFeedDetectedFormat | null | undefined;
  error: string | null;
}): void {
  const client = getDatabase().sqlite;
  const error = result.error === null ? null : result.error.trim().slice(0, 250) || 'Feed check failed.';
  const jobCount = Number.isSafeInteger(result.jobCount) ? Math.max(0, result.jobCount) : 0;
  const durationMs = Number.isSafeInteger(result.durationMs) ? Math.max(0, result.durationMs ?? 0) : 0;
  const detectedFormat = result.detectedFormat && (['rss', 'atom', 'json'] as const).includes(result.detectedFormat)
    ? result.detectedFormat
    : null;
  const status = error ? 'failure' : 'success';
  const record = client.transaction(() => {
    const updated = client.prepare(
      'UPDATE custom_feeds SET last_checked_at = ?, last_job_count = ?, last_error = ?, updated_at = ? WHERE id = ?'
    ).run(result.checkedAt, jobCount, error, result.checkedAt, id);
    if (!updated.changes) return;
    client.prepare(
      'INSERT INTO custom_feed_health_events (feed_id, status, checked_at, duration_ms, job_count, detected_format, error_message) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, status, result.checkedAt, durationMs, jobCount, detectedFormat, error);
    client.prepare(
      'DELETE FROM custom_feed_health_events WHERE feed_id = ? AND id NOT IN (SELECT id FROM custom_feed_health_events WHERE feed_id = ? ORDER BY id DESC LIMIT 100)'
    ).run(id, id);
    pruneCustomFeedHealthEvents();
  });
  record.immediate();
}

export function listCustomFeedHealthHistories(feedIds: string[], limit = 5): Record<string, CustomFeedHealthHistoryPage> {
  if (!feedIds.length) return {};
  const uniqueIds = [...new Set(feedIds)];
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rows = getDatabase().sqlite.prepare(`
    WITH ranked AS (
      SELECT id, feed_id AS feedId, status, checked_at AS checkedAt,
        duration_ms AS durationMs, job_count AS jobCount,
        detected_format AS detectedFormat, error_message AS errorMessage,
        ROW_NUMBER() OVER (PARTITION BY feed_id ORDER BY id DESC) AS rowNumber
      FROM custom_feed_health_events
      WHERE feed_id IN (${placeholders})
    )
    SELECT id, feedId, status, checkedAt, durationMs, jobCount, detectedFormat, errorMessage
    FROM ranked
    WHERE rowNumber <= ?
    ORDER BY feedId, id DESC
  `).all(...uniqueIds, safeLimit + 1) as Array<CustomFeedHealthEvent & { feedId: string }>;
  const grouped = new Map<string, CustomFeedHealthEvent[]>();
  for (const row of rows) {
    const { feedId, ...event } = row;
    const events = grouped.get(feedId) ?? [];
    events.push(event);
    grouped.set(feedId, events);
  }
  return Object.fromEntries(uniqueIds.map((id) => {
    const events = grouped.get(id) ?? [];
    return [id, { events: events.slice(0, safeLimit), hasMore: events.length > safeLimit }];
  }));
}

export function listCustomFeedHealthHistory(feedId: string, limit = 20, beforeId?: number): CustomFeedHealthHistoryPage {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const query = beforeId === undefined
    ? getDatabase().sqlite.prepare(
        'SELECT id, status, checked_at AS checkedAt, duration_ms AS durationMs, job_count AS jobCount, detected_format AS detectedFormat, error_message AS errorMessage FROM custom_feed_health_events WHERE feed_id = ? ORDER BY id DESC LIMIT ?'
      )
    : getDatabase().sqlite.prepare(
        'SELECT id, status, checked_at AS checkedAt, duration_ms AS durationMs, job_count AS jobCount, detected_format AS detectedFormat, error_message AS errorMessage FROM custom_feed_health_events WHERE feed_id = ? AND id < ? ORDER BY id DESC LIMIT ?'
      );
  const rows = (beforeId === undefined
    ? query.all(feedId, safeLimit + 1)
    : query.all(feedId, beforeId, safeLimit + 1)) as CustomFeedHealthEvent[];
  return { events: rows.slice(0, safeLimit), hasMore: rows.length > safeLimit };
}
