// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPublicAddress } from './public-address.js';
export { isPublicAddress };
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { parse } from 'parse5';
import { getDatabase } from './db/index.js';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { assertSourceCapabilities, consumeSourceRequestBudget, getSourceAccessPolicy, recordSourceRobotsEvidence } from './source-access.js';
import type { RemoteJob, SourceConfig, SourceSearchOptions } from './sources.js';
import { detectEmployerBoardsFromHtml, type DetectedEmployerBoard } from './source-discovery.js';
import { recordSourceHttpHostResponse, waitForSourceHttpHost } from './source-http-cache.js';

const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;
const MAX_COLLECTION_MS = 60_000;
const MAX_DISCOVERY_URLS = 500;
const RESTRICTED_AUTOMATED_HOSTS = ['indeed.com', 'linkedin.com', 'ziprecruiter.com'];
const CAREER_PATH = /career|jobs?|opportunit|position|opening|vacanc|role|requisition/i;
const JOB_PATH = /(?:^|\/)(?:jobs?|positions?|openings?|vacancies|roles?|requisitions?|opportunit(?:y|ies))(?:\/|$)/i;

type Address = { address: string; family: number };
type PageResponse = { status: number; contentType: string; body: string };
type CollectionState = { pagesFetched: number; requestLimitReached: boolean; pageLimitReached: boolean; timeLimitReached: boolean };

function decodeEntities(value: string): string {
  return value.replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, digits: string) => {
      const code = Number(digits);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([\da-f]+);/gi, (_, digits: string) => {
      const code = Number.parseInt(digits, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function plainText(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const decoded = decodeEntities(value.replace(/\\(?=<\/?[a-z!/])/gi, ''));
  const text = decoded.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/li\s*>/gi, '\n')
    .replace(/<h[1-6]\b[^>]*>/gi, '\n\n')
    .replace(/<\/(?:p|div|section|article|h[1-6]|tr|ul|ol|table)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, '$1')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
}

export function isAutomatedScrapingRestrictedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return RESTRICTED_AUTOMATED_HOSTS.some((root) => host === root || host.endsWith('.' + root));
}

function hostIsInScope(hostname: string, sourceHost: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const root = sourceHost.toLowerCase().replace(/\.$/, '');
  return host === root;
}

async function validatePageUrl(value: string, sourceHost: string): Promise<{ url: URL; addresses: Address[] }> {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) throw new Error('Public-page URLs must use HTTPS and cannot contain credentials or private destinations.');
  const url = new URL(normalized);
  if (isAutomatedScrapingRestrictedHost(url.hostname)) throw new Error('Automated collection is disabled for this job board because its published terms prohibit unauthorized scraping. Use its public search page or an explicitly authorized API instead.');
  if (url.port && url.port !== '443') throw new Error('Public-page collection only supports the standard HTTPS port.');
  if (!hostIsInScope(url.hostname, sourceHost)) throw new Error('The page is outside the configured source host scope.');
  let addresses: Address[];
  let dnsTimer: NodeJS.Timeout | undefined;
  try {
    addresses = await Promise.race([
      lookup(url.hostname, { all: true, verbatim: true }),
      new Promise<Address[]>((_, reject) => {
        dnsTimer = setTimeout(() => reject(new Error('DNS lookup timed out.')), 5000);
      })
    ]);
  } catch {
    throw new Error('The public-page host could not be resolved within 5 seconds.');
  } finally {
    if (dnsTimer) clearTimeout(dnsTimer);
  }
  if (!addresses.length || addresses.some((item) => !isPublicAddress(item.address))) {
    throw new Error('The public-page host resolves to a private, reserved, or non-public network address.');
  }
  return { url, addresses };
}

async function requestPinnedHttps(url: URL, addresses: Address[], method = 'GET', body?: string): Promise<PageResponse> {
  const chosen = addresses[0];
  if (!chosen) throw new Error('The public-page host has no validated network address.');
  await waitForSourceHttpHost(url.hostname);
  return new Promise((resolve, reject) => {
    const options: RequestOptions = {
      method,
      headers: {
        accept: 'text/html, application/xhtml+xml, application/json, application/xml, text/xml, text/plain;q=0.8',
        ...(body ? { 'content-type': 'application/json' } : {}),
        'user-agent': 'Maxer/0.1 (+https://maxer.app/source-access; public job listing collector)'
      },
      servername: isIP(url.hostname) ? undefined : url.hostname,
      lookup: ((hostname: string, _lookupOptions: unknown, callback: (...args: unknown[]) => void) => {
        if (hostname.toLowerCase() !== url.hostname.toLowerCase()) {
          callback(new Error('Unexpected DNS lookup hostname.'));
          return;
        }
        callback(null, chosen.address, chosen.family);
      }) as NonNullable<RequestOptions['lookup']>
    };
    const request = httpsRequest(url, options, (response) => {
      const status = response.statusCode ?? 0;
      const retryAfterHeader = response.headers['retry-after'];
      recordSourceHttpHostResponse(url.hostname, status, Array.isArray(retryAfterHeader) ? retryAfterHeader[0] ?? null : retryAfterHeader ?? null);
      const contentLength = Number(response.headers['content-length'] ?? 0);
      if (contentLength > MAX_RESPONSE_BYTES) {
        response.destroy(new Error('Public-page response exceeded the 3 MB size limit.'));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.byteLength;
        if (bytes > MAX_RESPONSE_BYTES) {
          response.destroy(new Error('Public-page response exceeded the 3 MB size limit.'));
          return;
        }
        chunks.push(buffer);
      });
      response.on('end', () => resolve({
        status: response.statusCode ?? 0,
        contentType: String(response.headers['content-type'] ?? '').toLowerCase(),
        body: Buffer.concat(chunks).toString('utf8')
      }));
      response.on('error', reject);
    });
    const hardTimeout = setTimeout(() => request.destroy(new Error('Public-page request exceeded the 12-second timeout.')), 12000);
    request.setTimeout(12000, () => request.destroy(new Error('Public-page request timed out.')));
    request.on('close', () => clearTimeout(hardTimeout));
    request.on('error', reject);
    request.end(body);
  });
}

function parseEmploymentType(value: unknown): string | null {
  const text = (Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : '').toLowerCase().replace(/[_-]+/g, ' ');
  if (/full\s*time/.test(text)) return 'fulltime';
  if (/part[ -]?time/.test(text)) return 'parttime';
  if (/intern/.test(text)) return 'internship';
  if (/contract|freelance/.test(text)) return 'contract';
  if (/temporary|seasonal|casual/.test(text)) return 'temporary';
  return null;
}

function parseRelationship(value: unknown): string | null {
  const text = (Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : '').toLowerCase().replace(/[_-]+/g, ' ');
  if (/contract|freelance/.test(text)) return 'contract';
  if (/temporary|seasonal|casual/.test(text)) return 'temporary';
  if (/permanent|regular/.test(text)) return 'permanent';
  return null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function typeIsJobPosting(value: unknown): boolean {
  const types = Array.isArray(value) ? value : [value];
  return types.some((item) => typeof item === 'string' && /(?:^|\/)JobPosting$/i.test(item));
}

function collectJsonLdNodes(value: unknown, result: Record<string, unknown>[], depth = 0): void {
  if (depth > 12) return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 1000)) collectJsonLdNodes(item, result, depth + 1);
    return;
  }
  const item = record(value);
  if (!item) return;
  if (typeIsJobPosting(item['@type'])) result.push(item);
  const graph = item['@graph'];
  if (graph !== undefined) collectJsonLdNodes(graph, result, depth + 1);
  for (const key of ['mainEntity', 'mainEntityOfPage', 'itemListElement']) {
    if (item[key] !== undefined) collectJsonLdNodes(item[key], result, depth + 1);
  }
}

type MicrodataNode = {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: MicrodataNode[];
};

function microdataAttribute(node: MicrodataNode, name: string): string | undefined {
  return node.attrs?.find((attribute) => attribute.name === name)?.value;
}

function microdataText(node: MicrodataNode): string {
  const parts: string[] = [];
  const visit = (current: MicrodataNode, depth: number) => {
    if (depth > 80 || current.nodeName === 'script' || current.nodeName === 'style') return;
    if (current.nodeName === '#text') {
      if (current.value) parts.push(current.value);
      return;
    }
    for (const child of current.childNodes ?? []) visit(child, depth + 1);
  };
  visit(node, 0);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function microdataValue(node: MicrodataNode): unknown {
  const tag = node.tagName?.toLowerCase();
  const content = microdataAttribute(node, 'content');
  if (content !== undefined) return content;
  if (tag === 'time') return microdataAttribute(node, 'datetime') ?? microdataText(node);
  if (tag === 'a' || tag === 'area' || tag === 'link') return microdataAttribute(node, 'href') ?? microdataText(node);
  if (tag === 'img' || tag === 'audio' || tag === 'video' || tag === 'source') {
    return microdataAttribute(node, 'src') ?? microdataText(node);
  }
  if (tag === 'data' || tag === 'meter') return microdataAttribute(node, 'value') ?? microdataText(node);
  return microdataText(node);
}

function microdataItemProperties(scope: MicrodataNode): Record<string, unknown[]> {
  const properties: Record<string, unknown[]> = {};
  const visit = (parent: MicrodataNode, depth: number) => {
    if (depth > 80) return;
    for (const child of parent.childNodes ?? []) {
      const itemprop = microdataAttribute(child, 'itemprop');
      const nestedScope = microdataAttribute(child, 'itemscope') !== undefined;
      if (itemprop) {
        const value = nestedScope ? microdataItemProperties(child) : microdataValue(child);
        for (const name of itemprop.trim().split(/\s+/).filter(Boolean)) {
          (properties[name] ??= []).push(value);
        }
      }
      if (!nestedScope) visit(child, depth + 1);
    }
  };
  visit(scope, 0);
  return properties;
}

function findMicrodataJobPostingScopes(root: MicrodataNode): MicrodataNode[] {
  const scopes: MicrodataNode[] = [];
  let visited = 0;
  const visit = (node: MicrodataNode, depth: number) => {
    if (depth > 80 || visited++ >= 50_000 || scopes.length >= 100) return;
    const itemtype = microdataAttribute(node, 'itemtype');
    if (
      microdataAttribute(node, 'itemscope') !== undefined
      && itemtype?.split(/\s+/).some((type) => /(?:^|\/)JobPosting$/i.test(type))
    ) {
      scopes.push(node);
      return;
    }
    for (const child of node.childNodes ?? []) visit(child, depth + 1);
  };
  visit(root, 0);
  return scopes;
}

function firstMicrodataValue(properties: Record<string, unknown[]>, name: string): unknown {
  return properties[name]?.[0];
}

function microdataString(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = microdataString(item);
      if (text) return text;
    }
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim();
    return text || null;
  }
  const item = record(value);
  if (!item) return null;
  for (const key of ['value', 'name', 'text']) {
    const text = microdataString(item[key]);
    if (text) return text;
  }
  return null;
}

function microdataJobPosting(
  scope: MicrodataNode,
  pageUrl: string,
  employerFallback: string,
  fallbackUrl: string
): RemoteJob | null {
  const properties = microdataItemProperties(scope);
  const title = microdataString(firstMicrodataValue(properties, 'title'));
  if (!title) return null;
  const organization = record(firstMicrodataValue(properties, 'hiringOrganization'));
  const employer = microdataString(organization?.name) ?? employerFallback;
  const locations = properties.jobLocation ?? [];
  const location = locations.map(addressText).find((item): item is string => Boolean(item))
    ?? addressText(firstMicrodataValue(properties, 'applicantLocationRequirements'));
  const description = microdataString(firstMicrodataValue(properties, 'description'));
  const locationType = microdataString(firstMicrodataValue(properties, 'jobLocationType')) ?? '';
  const arrangementText = [locationType, description?.slice(0, 1000) ?? ''].join(' ');
  const workArrangement = /telecommute|remote/i.test(locationType) ? 'remote'
    : /hybrid/i.test(arrangementText) ? 'hybrid'
    : /on[ -]?site/i.test(arrangementText) ? 'onsite' : null;
  const sourceUrl = safeListingUrl(
    microdataString(firstMicrodataValue(properties, 'url')), pageUrl, new URL(pageUrl).hostname
  ) ?? safeListingUrl(fallbackUrl, pageUrl, new URL(pageUrl).hostname) ?? pageUrl;
  const identifierValue = firstMicrodataValue(properties, 'identifier');
  const identifier = microdataString(identifierValue);
  const validThrough = microdataString(firstMicrodataValue(properties, 'validThrough'));
  if (validThrough && Number.isFinite(Date.parse(validThrough)) && Date.parse(validThrough) < Date.now()) return null;
  const datePosted = microdataString(firstMicrodataValue(properties, 'datePosted'));
  const employmentType = properties.employmentType?.map(microdataString).filter((item): item is string => Boolean(item)) ?? [];
  const jobType = employmentType.length ? employmentType : microdataString(firstMicrodataValue(properties, 'employmentType'));
  return {
    sourceJobId: (identifier ?? sourceUrl).slice(0, 300),
    title: title.slice(0, 500),
    employerName: employer.slice(0, 200),
    locationText: location,
    employmentType: parseEmploymentType(jobType),
    employmentRelationship: parseRelationship(jobType),
    workArrangement,
    descriptionText: plainText(description),
    postedAt: datePosted && Number.isFinite(Date.parse(datePosted)) ? new Date(datePosted).toISOString() : null,
    validThrough: validThrough && Number.isFinite(Date.parse(validThrough)) ? new Date(validThrough).toISOString() : null,
    sourceUrl,
    applyUrl: sourceUrl,
    hourlyPayRange: salaryRange(firstMicrodataValue(properties, 'baseSalary')) ?? null
  };
}

function canonicalUrl(html: string, pageUrl: string): string {
  const link = /<link\b(?=[^>]*\brel\s*=\s*["'][^"']*canonical[^"']*["'])(?=[^>]*\bhref\s*=\s*["']([^"']+)["'])[^>]*>/i.exec(html);
  const raw = link?.[1];
  if (!raw) return pageUrl;
  try {
    const url = new URL(decodeEntities(raw), pageUrl);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : pageUrl;
  } catch { return pageUrl; }
}

function addressText(value: unknown): string | null {
  if (Array.isArray(value)) {
    const addresses = [...new Set(value.map(addressText).filter((item): item is string => Boolean(item)))];
    return addresses.join(' · ').slice(0, 250) || null;
  }
  const item = record(value);
  if (!item) return typeof value === 'string' ? value.trim().slice(0, 250) || null : null;
  const nestedAddress = item.address;
  if (Array.isArray(nestedAddress)) {
    const nested = addressText(nestedAddress);
    if (nested) return nested;
  }
  const address = record(nestedAddress) ?? item;
  const parts = ['streetAddress', 'addressLocality', 'addressRegion', 'postalCode', 'addressCountry']
    .map((key) => microdataString(address[key])).filter((part): part is string => Boolean(part));
  const name = microdataString(item.name) ?? '';
  return (parts.length ? parts.join(', ') : name).slice(0, 250) || null;
}

function salaryRange(value: unknown): RemoteJob['hourlyPayRange'] {
  const salary = record(value);
  if (!salary) return null;
  const salaryValue = record(salary.value);
  if (!salaryValue) return null;
  const unit = String(salaryValue.unitText ?? salary.unitText ?? '').toLowerCase();
  if (!/hour|\bhr\b/.test(unit)) return null;
  const minimum = Number(salaryValue.minValue ?? salaryValue.value);
  const maximum = Number(salaryValue.maxValue ?? salaryValue.value ?? salaryValue.minValue);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 0 || maximum < minimum || maximum > 10000) return null;
  return { minCents: Math.round(minimum * 100), maxCents: Math.round(maximum * 100) };
}

function safeListingUrl(value: unknown, pageUrl: string, sourceHost: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, pageUrl);
    return url.protocol === 'https:' && !url.username && !url.password && hostIsInScope(url.hostname, sourceHost)
      ? url.toString()
      : null;
  } catch { return null; }
}

export function extractJobPostingStructuredData(html: string, pageUrl: string, employerFallback: string): RemoteJob[] {
  const rootHost = new URL(pageUrl).hostname;
  const fallbackUrl = canonicalUrl(html, pageUrl);
  const scripts = html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script\s*>/gi) ?? [];
  const jobs: RemoteJob[] = [];
  for (const script of scripts.slice(0, 100)) {
    const body = />([\s\S]*?)<\/script\s*>/i.exec(script)?.[1]?.trim();
    if (!body || body.length > 1024 * 1024) continue;
    let payload: unknown;
    try { payload = JSON.parse(body.replace(/^<!--|-->$/g, '').trim()) as unknown; } catch { continue; }
    const nodes: Record<string, unknown>[] = [];
    collectJsonLdNodes(payload, nodes);
    for (const node of nodes) {
      const title = typeof node.title === 'string' ? node.title.trim().slice(0, 500) : '';
      if (!title) continue;
      const organization = record(node.hiringOrganization);
      const employer = typeof organization?.name === 'string' && organization.name.trim()
        ? organization.name.trim().slice(0, 200) : employerFallback;
      const locations = Array.isArray(node.jobLocation) ? node.jobLocation : [node.jobLocation];
      const location = locations.map(addressText).find((item): item is string => Boolean(item)) ?? addressText(node.applicantLocationRequirements);
      const locationType = String(node.jobLocationType ?? '').toLowerCase();
      const arrangementText = [locationType, typeof node.description === 'string' ? node.description.slice(0, 1000) : ''].join(' ');
      const workArrangement = /telecommute|remote/.test(locationType) ? 'remote'
        : /hybrid/.test(arrangementText) ? 'hybrid'
        : /on[ -]?site/.test(arrangementText) ? 'onsite' : null;
      const sourceUrl = safeListingUrl(node.url, pageUrl, rootHost) ?? safeListingUrl(fallbackUrl, pageUrl, rootHost) ?? pageUrl;
      const identifier = record(node.identifier);
      const sourceJobId = (typeof identifier?.value === 'string' || typeof identifier?.value === 'number'
        ? String(identifier.value) : typeof node.identifier === 'string' || typeof node.identifier === 'number'
          ? String(node.identifier) : typeof node['@id'] === 'string' ? node['@id'] : sourceUrl).slice(0, 300);
      const validThrough = typeof node.validThrough === 'string' ? Date.parse(node.validThrough) : NaN;
      if (Number.isFinite(validThrough) && validThrough < Date.now()) continue;
      const type = node.employmentType;
      jobs.push({
        sourceJobId,
        title,
        employerName: employer,
        locationText: location,
        employmentType: parseEmploymentType(type),
        employmentRelationship: parseRelationship(type),
        workArrangement,
        descriptionText: plainText(node.description),
        postedAt: typeof node.datePosted === 'string' && Number.isFinite(Date.parse(node.datePosted))
          ? new Date(node.datePosted).toISOString() : null,
        validThrough: typeof node.validThrough === 'string' && Number.isFinite(Date.parse(node.validThrough))
          ? new Date(node.validThrough).toISOString() : null,
        sourceUrl,
        applyUrl: sourceUrl,
        hourlyPayRange: salaryRange(node.baseSalary) ?? null
      });
    }
  }
  const document = parse(html) as unknown as MicrodataNode;
  for (const scope of findMicrodataJobPostingScopes(document)) {
    const job = microdataJobPosting(scope, pageUrl, employerFallback, fallbackUrl);
    if (job) jobs.push(job);
  }
  return jobs;
}

type RobotsPolicy = {
  agents: string[];
  sitemaps: string[];
  rules: Array<{ allow: boolean; path: string }>;
};

export function parseRobots(body: string): RobotsPolicy {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  const sitemaps: string[] = [];
  let current: { agents: string[]; rules: Array<{ allow: boolean; path: string }> } | null = null;
  for (const raw of body.split(/\r?\n/).slice(0, 5000)) {
    const line = raw.split('#', 1)[0]?.trim() ?? '';
    if (!line) continue;
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === 'sitemap' && value) {
      sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow') && value) {
      current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const preferred = groups.filter((group) => group.agents.some((agent) => agent.includes('maxer')));
  const selected = preferred.length ? preferred : groups.filter((group) => group.agents.includes('*'));
  return {
    agents: selected.flatMap((group) => group.agents),
    sitemaps: [...new Set(sitemaps)].slice(0, 10),
    rules: selected.flatMap((group) => group.rules)
  };
}

export function isRobotsAllowed(value: URL, robots: RobotsPolicy): boolean {
  const path = value.pathname + value.search;
  let winner: { allow: boolean; length: number } | null = null;
  for (const rule of robots.rules) {
    const anchored = rule.path.endsWith('$');
    const raw = anchored ? rule.path.slice(0, -1) : rule.path;
    const expression = '^' + raw.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : '');
    let matches = false;
    try { matches = new RegExp(expression).test(path); } catch { continue; }
    if (matches && (!winner || raw.length > winner.length || raw.length === winner.length && rule.allow)) {
      winner = { allow: rule.allow, length: raw.length };
    }
  }
  return winner?.allow !== false;
}


export interface DiscoveredEmployerPageVerification {
  companyName: string;
  nameSource: 'job_posting' | 'open_graph' | 'page_title' | 'domain_guess';
  canonicalCareersUrl: string | null;
  detectedBoard: DetectedEmployerBoard | null;
  openJobs: number | null;
}

function discoveredCompanyName(domain: string): string {
  const label = domain.toLowerCase().replace(/^www\./, '').split('.')[0] ?? domain;
  return label.replace(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()).slice(0, 200);
}

function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /\b(?:property|name)\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2];
    const content = /\bcontent\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2];
    if (name?.toLowerCase() === key.toLowerCase() && content) return plainText(content)?.slice(0, 200) ?? null;
  }
  return null;
}

async function fetchDiscoveredPage(value: string, domain: string): Promise<{ url: URL; body: string }> {
  const target = await validatePageUrl(value, domain);
  const robotsTarget = await validatePageUrl(new URL('/robots.txt', target.url.origin).toString(), domain);
  const robotsResponse = await requestPinnedHttps(robotsTarget.url, robotsTarget.addresses);
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(robotsResponse.status)) {
    throw new Error('Employer verification stopped because robots.txt redirected, denied access, or rate-limited the request.');
  }
  let robots: RobotsPolicy = { agents: [], sitemaps: [], rules: [] };
  if (robotsResponse.status >= 200 && robotsResponse.status < 300) {
    if (!/^text\/plain(?:;|$)/.test(robotsResponse.contentType) || isAccessChallengePage(robotsResponse.body)) {
      throw new Error('Employer verification could not safely interpret robots.txt.');
    }
    robots = parseRobots(robotsResponse.body);
  } else if (robotsResponse.status !== 404 && robotsResponse.status !== 410) {
    throw new Error('Employer verification received HTTP ' + robotsResponse.status + ' from robots.txt.');
  }
  if (!isRobotsAllowed(target.url, robots)) throw new Error('robots.txt disallows this employer page.');
  const response = await requestPinnedHttps(target.url, target.addresses);
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(response.status)) {
    throw new Error('Employer page redirected, denied access, or rate-limited verification.');
  }
  if (response.status < 200 || response.status >= 300) throw new Error('Employer page returned HTTP ' + response.status + '.');
  if (!/text\/html|application\/xhtml\+xml/.test(response.contentType) || isAccessChallengePage(response.body)) {
    throw new Error('Employer page did not return a readable public HTML page.');
  }
  return { url: target.url, body: response.body };
}

export async function verifyDiscoveredEmployerPage(
  sampleUrl: string,
  domain: string
): Promise<DiscoveredEmployerPageVerification> {
  if (!/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)) {
    throw new Error('Employer domain is invalid.');
  }
  if (!/^https:\/\//i.test(sampleUrl)) throw new Error('Employer sample must use HTTPS.');
  const first = await fetchDiscoveredPage(sampleUrl, domain);
  const fallbackName = discoveredCompanyName(domain);
  const initialJobs = extractJobPostingStructuredData(first.body, first.url.toString(), fallbackName);
  const discoveredBoard = detectEmployerBoardsFromHtml(first.body, first.url.toString())[0] ?? null;
  const careerPage = careerLinks(first.body, first.url.toString(), domain)
    .map((value) => safeCandidate(value, first.url, domain))
    .filter((value): value is string => Boolean(value))
    .find((value) => !JOB_PATH.test(new URL(value).pathname)) ?? null;
  const canonical = safeCandidate(canonicalUrl(first.body, first.url.toString()), first.url, domain);
  const looksLikeCareerListing = CAREER_PATH.test(first.url.pathname) && !JOB_PATH.test(first.url.pathname);
  const canonicalCareersUrl = careerPage ?? (looksLikeCareerListing ? canonical : null);

  let openJobs = looksLikeCareerListing ? (initialJobs.length || null) : null;
  if (careerPage && careerPage !== first.url.toString()) {
    const listing = await fetchDiscoveredPage(careerPage, domain);
    const listingJobs = extractJobPostingStructuredData(listing.body, listing.url.toString(), fallbackName);
    if (listingJobs.length > 0) openJobs = listingJobs.length;
  }

  const structuredEmployer = initialJobs.find((job) =>
    job.employerName && job.employerName.toLowerCase() !== fallbackName.toLowerCase()
  )?.employerName;
  const openGraphName = metaContent(first.body, 'og:site_name') ?? metaContent(first.body, 'application-name');
  const titleName = plainText(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(first.body)?.[1] ?? '')
    ?.split(/\s+[|·—-]\s+/)[0]?.slice(0, 200);
  const companyName = structuredEmployer ?? openGraphName ?? titleName ?? fallbackName;
  const nameSource: DiscoveredEmployerPageVerification['nameSource'] = structuredEmployer ? 'job_posting'
    : openGraphName ? 'open_graph' : titleName ? 'page_title' : 'domain_guess';

  return {
    companyName: companyName.slice(0, 200),
    nameSource,
    canonicalCareersUrl,
    detectedBoard: discoveredBoard,
    openJobs
  };
}

export function isAccessChallengePage(body: string): boolean {
  return /(?:\/cdn-cgi\/challenge-platform\/|cf-chl-|<title[^>]*>\s*(?:just a moment|attention required|access denied)|checking your browser|verify (?:that )?you are human|automated requests? (?:are|were) blocked|request has been blocked|unusual traffic detected|captcha-delivery|bot detection)/i.test(body.slice(0, 300000));
}

function sitemapLocations(body: string): string[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw new Error('Sitemaps with document type or entity declarations are not supported.');
  return [...body.matchAll(/<(?:[\w.-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?loc\s*>/gi)]
    .slice(0, MAX_DISCOVERY_URLS)
    .map((match) => decodeEntities((match[1] ?? '').trim()))
    .filter(Boolean);
}

function careerLinks(html: string, pageUrl: string, sourceHost: string): string[] {
  const results: string[] = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const match of html.matchAll(pattern)) {
    if (results.length >= 200) break;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(match[1] ?? '')?.[1];
    if (!href) continue;
    const label = plainText(match[2]) ?? '';
    try {
      const url = new URL(decodeEntities(href), pageUrl);
      if (url.protocol !== 'https:' || !hostIsInScope(url.hostname, sourceHost)) continue;
      if (CAREER_PATH.test(url.pathname + ' ' + label)) results.push(url.toString());
    } catch { /* Invalid links are ignored. */ }
  }
  return [...new Set(results)];
}

function safeCandidate(value: string, base: URL, sourceHost: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.username || url.password || !hostIsInScope(url.hostname, sourceHost)) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}

export interface PublicPageCollection {
  jobs: RemoteJob[];
  discoveredBoards: DetectedEmployerBoard[];
  pagesFetched: number;
  requestLimitReached: boolean;
  pageLimitReached: boolean;
  timeLimitReached: boolean;
}

export interface PublicPageCrawlHooks {
  afterCursorRead?: (cursorJson: string | null) => void | Promise<void>;
  afterSitemapResponse?: (url: string) => void | Promise<void>;
  afterPageResponse?: (url: string) => void | Promise<void>;
}

export async function collectPublicPageJobs(
  config: SourceConfig,
  _options: SourceSearchOptions = { searchQuery: '', targetTitles: [], locationLabel: '' },
  hooks: PublicPageCrawlHooks = {}
): Promise<PublicPageCollection> {
  const initial = normalizePublicHttpsUrl(config.identifier);
  if (!initial) throw new Error('Configure a public HTTPS career-page URL.');
  const sourceHost = new URL(initial).hostname;
  const policy = getSourceAccessPolicy(config.id);
  if (!policy || policy.status !== 'approved') throw new Error('Public-page access must be approved before testing or collecting.');
  assertSourceCapabilities(config.id, ['jobs.discover', 'jobs.fetch_details']);
  const maxPages = Math.max(1, Math.min(100, policy.maxPages));
  const requestsPerMinute = Math.max(1, Math.min(120, policy.requestsPerMinute));
  const startedAt = Date.now();
  const state: CollectionState = { pagesFetched: 0, requestLimitReached: false, pageLimitReached: false, timeLimitReached: false };
  const database = getDatabase().sqlite;
  const cursorRow = database.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
    .get(config.id) as { cursorJson: string | null } | undefined;
  let expectedCursorJson = cursorRow?.cursorJson ?? null;
  let checkpointPending: string[] = [];
  let checkpointCareerPages: string[] = [];
  let checkpointSitemaps: string[] = [];
  let checkpointVisitedSitemaps: string[] = [];
  let checkpointReady = false;
  let checkpointValid = false;
  let checkpointTrace: Record<string, unknown> | null = null;
  const traceTestCrawl = (event: string, details: Record<string, unknown>): void => {
    if (process.env.MAXER_TEST_PUBLIC_PAGE_TRACE === '1') {
      process.stdout.write('MAXER_TEST_PUBLIC_PAGE_CRAWL ' + JSON.stringify({
        event,
        sourceId: config.id,
        ...details
      }) + '\\n');
    }
  };
  if (cursorRow?.cursorJson) {
    try {
      const saved = JSON.parse(cursorRow.cursorJson) as { version?: number; phase?: string; host?: string; pending?: unknown; careerPages?: unknown; pendingSitemaps?: unknown; visitedSitemaps?: unknown };
      checkpointTrace = {
        version: saved.version ?? null,
        phase: saved.phase ?? null,
        host: saved.host ?? null,
        pending: Array.isArray(saved.pending) ? saved.pending : null,
        careerPages: Array.isArray(saved.careerPages) ? saved.careerPages : null,
        pendingSitemaps: Array.isArray(saved.pendingSitemaps) ? saved.pendingSitemaps : null,
        visitedSitemaps: Array.isArray(saved.visitedSitemaps) ? saved.visitedSitemaps : null
      };
      if ((saved.version === 1 || saved.version === 2) && saved.host === sourceHost && Array.isArray(saved.pending)) {
        checkpointValid = true;
        checkpointReady = saved.version === 2 && saved.phase === 'ready';
        checkpointPending = saved.pending.flatMap((value) => {
          if (typeof value !== 'string') return [];
          const safe = safeCandidate(value, new URL(initial), sourceHost);
          return safe ? [safe] : [];
        }).slice(0, MAX_DISCOVERY_URLS);
        checkpointCareerPages = Array.isArray(saved.careerPages)
          ? saved.careerPages.flatMap((value) => {
            if (typeof value !== 'string') return [];
            const safe = safeCandidate(value, new URL(initial), sourceHost);
            return safe && checkpointPending.includes(safe) ? [safe] : [];
          }).slice(0, MAX_DISCOVERY_URLS)
          : [];
        checkpointSitemaps = Array.isArray(saved.pendingSitemaps)
          ? saved.pendingSitemaps.flatMap((value) => {
            if (typeof value !== 'string') return [];
            const safe = safeCandidate(value, new URL(initial), sourceHost);
            return safe ? [safe] : [];
          }).slice(0, 10)
          : [];
        checkpointVisitedSitemaps = Array.isArray(saved.visitedSitemaps)
          ? saved.visitedSitemaps.flatMap((value) => {
            if (typeof value !== 'string') return [];
            const safe = safeCandidate(value, new URL(initial), sourceHost);
            return safe ? [safe] : [];
          }).slice(0, 10)
          : [];
      }
    } catch { /* Discard malformed or stale page cursors. */ }
  }
  traceTestCrawl('cursor-read', {
    initial,
    sourceHost,
    saved: checkpointTrace,
    checkpointValid,
    checkpointReady,
    checkpointPending
  });
  if (cursorRow?.cursorJson && !checkpointValid) {
    database.transaction(() => {
      database.prepare('DELETE FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?').run(config.id);
      database.prepare('UPDATE source_crawl_state SET cursor_json = NULL WHERE source_configuration_id = ?').run(config.id);
    })();
    expectedCursorJson = null;
  }
  await hooks.afterCursorRead?.(expectedCursorJson);
  const jobs = new Map<string, RemoteJob>();
  const discoveredBoards = new Map<string, DetectedEmployerBoard>();
  const rememberDetectedBoard = (html: string): void => {
    if (discoveredBoards.size || isIP(sourceHost)) return;
    const detected = detectEmployerBoardsFromHtml(html, initial)[0];
    if (!detected) return;
    const board: DetectedEmployerBoard = { kind: detected.kind, identifier: detected.identifier };
    discoveredBoards.set(board.kind + ':' + board.identifier, board);
    const time = new Date().toISOString();
    database.prepare(`
      INSERT INTO employer_board_discoveries (
        domain, sample_url, job_posting_records, samples_json, files_json, source_release,
        first_seen_at, last_seen_at, resolved_kind, resolved_identifier, resolution_status, last_resolved_at
      ) VALUES (?, ?, 0, ?, '[]', 'career-page-link-discovery', ?, ?, ?, ?, 'provider_detected', ?)
      ON CONFLICT(domain) DO UPDATE SET
        resolved_kind = excluded.resolved_kind,
        resolved_identifier = excluded.resolved_identifier,
        resolution_status = excluded.resolution_status,
        last_resolved_at = excluded.last_resolved_at,
        last_seen_at = excluded.last_seen_at
    `).run(sourceHost.toLowerCase(), initial, JSON.stringify([initial]), time, time,
      board.kind, board.identifier, time);
  };
  const checkpointRows = database.prepare('SELECT job_json AS jobJson FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
    .all(config.id) as Array<{ jobJson: string }>;
  for (const row of checkpointRows) {
    try {
      const job = JSON.parse(row.jobJson) as RemoteJob;
      if (job && typeof job.sourceJobId === 'string' && typeof job.title === 'string' && typeof job.employerName === 'string') {
        jobs.set(job.sourceUrl ?? job.sourceJobId, job);
      }
    } catch { /* Skip a damaged checkpoint record. */ }
  }
  if (checkpointReady) {
    return {
      jobs: [...jobs.values()].slice(0, 500),
      discoveredBoards: [],
      pagesFetched: 0,
      requestLimitReached: false,
      pageLimitReached: false,
      timeLimitReached: false
    };
  }
  const jobPages = new Set<string>();
  const careerPages = new Set<string>([initial, ...checkpointCareerPages]);
  const sitemapQueue: string[] = [];
  const visitedSitemaps = new Set<string>(checkpointVisitedSitemaps);
  let pendingSitemapUrls = [...checkpointSitemaps];
  const persistCheckpoint = (
    pending: string[],
    additions: RemoteJob[] = [],
    pendingSitemaps = pendingSitemapUrls,
    phase: 'crawling' | 'ready' = pending.length || pendingSitemaps.length ? 'crawling' : 'ready'
  ): void => {
    const time = new Date().toISOString();
    database.prepare(`
      INSERT OR IGNORE INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      VALUES (?, 'active', ?, ?)
    `).run(config.id, time, time);
    const payload = phase === 'ready' || pending.length || pendingSitemaps.length
      ? JSON.stringify({
        version: 2,
        phase,
        host: sourceHost,
        pending: pending.slice(0, MAX_DISCOVERY_URLS),
        careerPages: pending.filter((page) => careerPages.has(page)).slice(0, MAX_DISCOVERY_URLS),
        pendingSitemaps: pendingSitemaps.slice(0, 10),
        visitedSitemaps: [...visitedSitemaps].slice(-10),
        updatedAt: time
      })
      : null;
    database.transaction(() => {
      const insert = database.prepare(`
        INSERT INTO source_crawl_checkpoint_jobs (source_configuration_id, source_job_id, job_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(source_configuration_id, source_job_id) DO UPDATE SET job_json = excluded.job_json, updated_at = excluded.updated_at
      `);
      for (const job of additions.slice(0, 500)) insert.run(config.id, job.sourceJobId, JSON.stringify(job), time);
      const updated = database.prepare('UPDATE source_crawl_state SET cursor_json = ?, updated_at = ? WHERE source_configuration_id = ? AND cursor_json IS ?')
        .run(payload, time, config.id, expectedCursorJson);
      if (updated.changes !== 1) {
        throw new Error('Public-page crawl checkpoint changed during collection; refusing to overwrite another worker\'s progress.');
      }
    })();
    expectedCursorJson = payload;
  };
  let robots: RobotsPolicy = { agents: [], sitemaps: [], rules: [] };

  const getPage = async (value: string, capability: 'jobs.discover' | 'jobs.fetch_details'): Promise<PageResponse | null> => {
    if (state.pagesFetched >= maxPages) {
      state.pageLimitReached = true;
      return null;
    }
    if (Date.now() - startedAt >= MAX_COLLECTION_MS) {
      state.timeLimitReached = true;
      return null;
    }
    assertSourceCapabilities(config.id, [capability]);
    const { url, addresses } = await validatePageUrl(value, sourceHost);
    if (Date.now() - startedAt >= MAX_COLLECTION_MS) {
      state.timeLimitReached = true;
      return null;
    }
    if (!consumeSourceRequestBudget(config.id, requestsPerMinute)) {
      state.requestLimitReached = true;
      return null;
    }
    state.pagesFetched++;
    let response: PageResponse;
    try { response = await requestPinnedHttps(url, addresses); }
    catch (error) {
      if (error instanceof Error && /redirect/i.test(error.message)) {
        throw new Error('This source redirected the request. Add the final HTTPS career-page URL instead; redirects are not followed.', { cause: error });
      }
      throw error;
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      throw new Error('This source redirected the request. Add the final HTTPS career-page URL instead; redirects are not followed.');
    }
    if ([401, 403, 429].includes(response.status)) {
      throw new Error('Collection stopped after HTTP ' + response.status + '. Access denials, rate limits, and bot challenges are never bypassed.');
    }
    if (response.status === 404 || response.status === 410) return null;
    if (response.status < 200 || response.status >= 300) throw new Error('Public page returned HTTP ' + response.status + '.');
    return response;
  };

  const origin = new URL(initial).origin;
  const robotsResponse = await getPage(origin + '/robots.txt', 'jobs.discover');
  recordSourceRobotsEvidence(config.id, robotsResponse?.status ?? 'not_checked', robotsResponse?.body ?? '');
  if (robotsResponse) {
    if (!/^text\/plain(?:;|$)/.test(robotsResponse.contentType)) throw new Error('robots.txt returned an unsupported content type.');
    if (isAccessChallengePage(robotsResponse.body)) throw new Error('The source returned a bot challenge or access-denied page. Collection was stopped.');
    robots = parseRobots(robotsResponse.body);
  }
  if (checkpointSitemaps.length) sitemapQueue.push(...new Set(checkpointSitemaps));
  else sitemapQueue.push(...new Set([...robots.sitemaps, origin + '/sitemap.xml']));

  const startUrl = await validatePageUrl(initial, sourceHost).then((result) => result.url);
  // A valid cursor already contains discoveries from the landing page. Re-fetching it on
  // every restart wastes the per-source request budget before queued pages can resume.
  if (!checkpointValid && isRobotsAllowed(startUrl, robots)) {
    const landing = await getPage(initial, 'jobs.fetch_details');
    if (landing) {
      if (!/text\/html|application\/xhtml\+xml/.test(landing.contentType)) throw new Error('Career page returned an unsupported content type.');
      if (isAccessChallengePage(landing.body)) throw new Error('The source returned a bot challenge or access-denied page. Collection was stopped.');
      rememberDetectedBoard(landing.body);
      for (const job of extractJobPostingStructuredData(landing.body, initial, config.displayName)) {
        jobs.set(job.sourceUrl ?? job.sourceJobId, job);
      }
      for (const link of careerLinks(landing.body, initial, sourceHost)) {
        const safe = safeCandidate(link, startUrl, sourceHost);
        if (safe) careerPages.add(safe);
      }
      for (const link of [...landing.body.matchAll(/(?:href|data-job-url)\s*=\s*["']([^"']+)["']/gi)].slice(0, 300)) {
        const candidate = safeCandidate(decodeEntities(link[1] ?? ''), startUrl, sourceHost);
        if (candidate && JOB_PATH.test(new URL(candidate).pathname)) jobPages.add(candidate);
      }
    }
  }

  const pendingDiscoveredPages = () => [...new Set([...checkpointPending, ...careerPages, ...jobPages])]
    .filter((value) => value !== initial);
  let sitemapIndex = 0;
  for (; sitemapIndex < sitemapQueue.length && sitemapIndex < 10; sitemapIndex++) {
    const raw = sitemapQueue[sitemapIndex];
    if (!raw || state.requestLimitReached || state.pagesFetched >= maxPages) break;
    if (visitedSitemaps.has(raw)) continue;
    const sitemapUrl = safeCandidate(raw, startUrl, sourceHost);
    if (!sitemapUrl) {
      persistCheckpoint(pendingDiscoveredPages(), [...jobs.values()], sitemapQueue.slice(sitemapIndex + 1));
      continue;
    }
    const url = new URL(sitemapUrl);
    if (!isRobotsAllowed(url, robots)) {
      persistCheckpoint(pendingDiscoveredPages(), [...jobs.values()], sitemapQueue.slice(sitemapIndex + 1));
      continue;
    }
    persistCheckpoint(pendingDiscoveredPages(), [...jobs.values()], sitemapQueue.slice(sitemapIndex));
    const response = await getPage(sitemapUrl, 'jobs.discover');
    await hooks.afterSitemapResponse?.(sitemapUrl);
    if (!response && (state.requestLimitReached || state.pageLimitReached || state.timeLimitReached)) break;
    visitedSitemaps.add(sitemapUrl);
    if (response && /xml|text\/plain/.test(response.contentType)) {
      for (const location of sitemapLocations(response.body)) {
        const candidate = safeCandidate(location, url, sourceHost);
        if (!candidate) continue;
        const candidateUrl = new URL(candidate);
        if (/\.xml(?:$|\?)/i.test(candidateUrl.pathname) || /sitemap/i.test(candidateUrl.pathname)) {
          if (sitemapQueue.length < 10 && !visitedSitemaps.has(candidate) && !sitemapQueue.includes(candidate)) sitemapQueue.push(candidate);
        } else if (JOB_PATH.test(candidateUrl.pathname)) {
          if (isRobotsAllowed(candidateUrl, robots)) jobPages.add(candidate);
        } else if (CAREER_PATH.test(candidateUrl.pathname) && isRobotsAllowed(candidateUrl, robots)) {
          careerPages.add(candidate);
        }
      }
    }
    persistCheckpoint(pendingDiscoveredPages(), [...jobs.values()], sitemapQueue.slice(sitemapIndex + 1));
  }
  pendingSitemapUrls = sitemapQueue.slice(sitemapIndex);
  const pageQueue = [...new Set([...checkpointPending, ...careerPages, ...jobPages])].filter((value) => value !== initial);
  traceTestCrawl('page-queue', {
    checkpointPending,
    careerPages: [...careerPages],
    jobPages: [...jobPages],
    visitedSitemaps: [...visitedSitemaps],
    robotsRules: robots.rules,
    pageQueue
  });
  const queuedPages = new Set(pageQueue);
  persistCheckpoint(pageQueue, [...jobs.values()], pendingSitemapUrls);
  let index = 0;
  for (; index < pageQueue.length && index < MAX_DISCOVERY_URLS; index++) {
    if (state.requestLimitReached || state.pagesFetched >= maxPages || state.timeLimitReached) {
      persistCheckpoint(pageQueue.slice(index));
      break;
    }
    const pageUrl = pageQueue[index];
    if (!pageUrl) continue;
    const url = new URL(pageUrl);
    if (!isRobotsAllowed(url, robots)) {
      traceTestCrawl('page-skipped-robots', { pageUrl, robotsRules: robots.rules });
      persistCheckpoint(pageQueue.slice(index + 1));
      continue;
    }
    // Keep the current page at the head until its result and new cursor commit together.
    traceTestCrawl('page-fetch', { pageUrl });
    persistCheckpoint(pageQueue.slice(index));
    const response = await getPage(pageUrl, 'jobs.fetch_details');
    traceTestCrawl('page-response', {
      pageUrl,
      status: response?.status ?? null,
      contentType: response?.contentType ?? null,
      requestLimitReached: state.requestLimitReached,
      pageLimitReached: state.pageLimitReached,
      timeLimitReached: state.timeLimitReached
    });
    await hooks.afterPageResponse?.(pageUrl);
    if (!response) {
      const interrupted = state.requestLimitReached || state.pageLimitReached || state.timeLimitReached;
      persistCheckpoint(pageQueue.slice(interrupted ? index : index + 1));
      continue;
    }
    if (!/text\/html|application\/xhtml\+xml/.test(response.contentType)) {
      persistCheckpoint(pageQueue.slice(index + 1));
      continue;
    }
    if (isAccessChallengePage(response.body)) throw new Error('The source returned a bot challenge or access-denied page. Collection was stopped.');
    rememberDetectedBoard(response.body);
    const pageJobs = extractJobPostingStructuredData(response.body, pageUrl, config.displayName);
    traceTestCrawl('page-parsed', { pageUrl, jobsFound: pageJobs.length });
    for (const job of pageJobs) jobs.set(job.sourceUrl ?? job.sourceJobId, job);
    if (careerPages.has(pageUrl)) {
      for (const link of careerLinks(response.body, pageUrl, sourceHost)) {
        const safe = safeCandidate(link, url, sourceHost);
        if (safe && !careerPages.has(safe) && !queuedPages.has(safe) && pageQueue.length < MAX_DISCOVERY_URLS) {
          careerPages.add(safe);
          queuedPages.add(safe);
          pageQueue.push(safe);
        }
      }
    }
    persistCheckpoint(pageQueue.slice(index + 1), pageJobs);
  }
  const remainingPages = pageQueue.slice(Math.min(index, pageQueue.length));
  const crawlIncomplete = remainingPages.length > 0 || pendingSitemapUrls.length > 0
    || state.requestLimitReached || state.pageLimitReached || state.timeLimitReached;
  if (crawlIncomplete) {
    persistCheckpoint(remainingPages, [...jobs.values()], pendingSitemapUrls, 'crawling');
  } else {
    persistCheckpoint([], [...jobs.values()], [], 'ready');
  }

  return {
    jobs: [...jobs.values()].slice(0, 500),
    discoveredBoards: [...discoveredBoards.values()],
    pagesFetched: state.pagesFetched,
    requestLimitReached: state.requestLimitReached,
    pageLimitReached: state.pageLimitReached || remainingPages.length > 0 || pendingSitemapUrls.length > 0,
    timeLimitReached: state.timeLimitReached
  };
}

export function acknowledgePublicPageCrawl(sourceId: string): boolean {
  const database = getDatabase().sqlite;
  const row = database.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
    .get(sourceId) as { cursorJson: string | null } | undefined;
  if (!row?.cursorJson) return false;
  try {
    const saved = JSON.parse(row.cursorJson) as { version?: number; phase?: string };
    if (saved.version !== 2 || saved.phase !== 'ready') return false;
  } catch {
    return false;
  }
  const time = new Date().toISOString();
  return database.transaction(() => {
    const cleared = database.prepare('UPDATE source_crawl_state SET cursor_json = NULL, updated_at = ? WHERE source_configuration_id = ? AND cursor_json = ?')
      .run(time, sourceId, row.cursorJson);
    if (cleared.changes !== 1) return false;
    database.prepare('DELETE FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?').run(sourceId);
    return true;
  })();
}

async function fetchSourceRobotsPolicy(
  sourceId: string,
  requestsPerMinute: number,
  target: Awaited<ReturnType<typeof validatePageUrl>>,
  resourceLabel: 'Employer feed' | 'Employer career'
): Promise<RobotsPolicy> {
  if (!consumeSourceRequestBudget(sourceId, requestsPerMinute)) {
    throw new Error('Source request budget reached before robots.txt verification.');
  }
  let response: PageResponse;
  try {
    response = await requestPinnedHttps(target.url, target.addresses);
  } catch (error) {
    recordSourceRobotsEvidence(sourceId, 'not_checked');
    throw error;
  }
  recordSourceRobotsEvidence(sourceId, response.status, response.body);
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(response.status)) {
    throw new Error(resourceLabel + ' robots.txt redirected, denied access, or rate-limited the request.');
  }
  if (response.status >= 200 && response.status < 300) {
    if (!/^text\/plain(?:;|$)/.test(response.contentType) || isAccessChallengePage(response.body)) {
      throw new Error(resourceLabel + ' robots.txt returned an unsupported response.');
    }
    return parseRobots(response.body);
  }
  if (response.status !== 404 && response.status !== 410) {
    throw new Error(resourceLabel + ' robots.txt returned HTTP ' + response.status + '.');
  }
  return { agents: [], sitemaps: [], rules: [] };
}

export async function fetchApprovedSourceText(
  config: SourceConfig,
  endpointValue: string,
  expectedHost: string,
  responseFormat: 'xml' | 'html' = 'xml'
): Promise<{ body: string; contentType: string; status: number }> {
  const policy = getSourceAccessPolicy(config.id);
  if (!policy || policy.status !== 'approved') throw new Error('This employer feed requires current access approval.');
  assertSourceCapabilities(config.id, ['jobs.discover', 'jobs.fetch_details']);
  const normalized = normalizePublicHttpsUrl(endpointValue);
  if (!normalized) throw new Error('Employer feed URLs must use HTTPS without credentials or a nonstandard port.');
  const endpoint = new URL(normalized);
  if (endpoint.hostname !== expectedHost.toLowerCase()) throw new Error('The employer feed endpoint is outside this source adapter’s host scope.');
  const validated = await validatePageUrl(normalized, expectedHost.toLowerCase());
  const robotsTarget = await validatePageUrl(new URL('/robots.txt', validated.url.origin).toString(), expectedHost.toLowerCase());
  const robots = await fetchSourceRobotsPolicy(config.id, policy.requestsPerMinute, robotsTarget, 'Employer feed');
  if (!isRobotsAllowed(validated.url, robots)) throw new Error('robots.txt disallows the employer feed endpoint.');
  if (!consumeSourceRequestBudget(config.id, policy.requestsPerMinute)) throw new Error('Source request budget reached before the employer feed request.');
  const response = await requestPinnedHttps(validated.url, validated.addresses);
  if ([301, 302, 303, 307, 308].includes(response.status)) throw new Error('Employer feed redirected the request. Redirects are not followed.');
  if ([401, 403, 429].includes(response.status)) throw new Error('Employer feed denied access or rate-limited the request (HTTP ' + response.status + ').');
  if (response.status < 200 || response.status >= 300) throw new Error('Employer feed returned HTTP ' + response.status + '.');
  const supportedContentType = responseFormat === 'html'
    ? /(?:text\/html|application\/xhtml\+xml)(?:;|$)/.test(response.contentType)
    : /(?:application|text)\/(?:xml|rss\+xml|atom\+xml)(?:;|$)/.test(response.contentType);
  if (!supportedContentType) {
    throw new Error(responseFormat === 'html' ? 'Employer career page returned a non-HTML response.' : 'Employer feed returned a non-XML response.');
  }
  if (isAccessChallengePage(response.body)) throw new Error('Employer feed returned an access challenge.');
  if (responseFormat === 'xml' && /<!DOCTYPE|<!ENTITY/i.test(response.body)) throw new Error('XML feeds with document type or entity declarations are not supported.');
  return response;
}

async function fetchApprovedSourcePages(
  config: SourceConfig,
  endpointValue: string,
  expectedHost: string,
  responseFormat: 'html' | 'json',
  nextEndpoint: (pageIndex: number, body: string) => string | null
): Promise<string[]> {
  const policy = getSourceAccessPolicy(config.id);
  if (!policy || policy.status !== 'approved') throw new Error('This employer career source requires current access approval.');
  assertSourceCapabilities(config.id, ['jobs.discover', 'jobs.fetch_details']);
  const normalized = normalizePublicHttpsUrl(endpointValue);
  if (!normalized) throw new Error('Employer career URLs must use HTTPS without credentials or a nonstandard port.');
  const endpoint = new URL(normalized);
  if (endpoint.hostname !== expectedHost.toLowerCase()) throw new Error('The employer career endpoint is outside this source adapter’s host scope.');
  const firstPage = await validatePageUrl(normalized, expectedHost.toLowerCase());
  const robotsTarget = await validatePageUrl(new URL('/robots.txt', firstPage.url.origin).toString(), expectedHost.toLowerCase());
  const robots = await fetchSourceRobotsPolicy(config.id, policy.requestsPerMinute, robotsTarget, 'Employer career');

  const results: string[] = [];
  const seen = new Set<string>([normalized]);
  const startedAt = Date.now();
  const maxPages = Math.max(1, Math.min(20, policy.maxPages));
  let currentUrl = normalized;
  for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
    const validated = pageIndex === 0 ? firstPage : await validatePageUrl(currentUrl, expectedHost.toLowerCase());
    if (!isRobotsAllowed(validated.url, robots)) {
      if (pageIndex === 0) throw new Error('robots.txt disallows the employer career endpoint.');
      break;
    }
    if (Date.now() - startedAt >= MAX_COLLECTION_MS) break;
    if (!consumeSourceRequestBudget(config.id, policy.requestsPerMinute)) break;
    const response = await requestPinnedHttps(validated.url, validated.addresses);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      throw new Error('Employer career page redirected the request. Redirects are not followed.');
    }
    if ([401, 403, 429].includes(response.status)) {
      throw new Error('Employer career page denied access or rate-limited the request (HTTP ' + response.status + ').');
    }
    if (response.status === 404 || response.status === 410) {
      if (pageIndex === 0) throw new Error('Employer career page is no longer available (HTTP ' + response.status + ').');
      break;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error('Employer career page returned HTTP ' + response.status + '.');
    }
    const supported = responseFormat === 'html'
      ? /(?:text\/html|application\/xhtml\+xml)(?:;|$)/.test(response.contentType)
      : /application\/(?:[\w.+-]*\+)?json(?:;|$)|text\/json(?:;|$)/.test(response.contentType);
    if (!supported) throw new Error(responseFormat === 'html' ? 'Employer career page returned a non-HTML response.' : 'Employer career API returned a non-JSON response.');
    if (isAccessChallengePage(response.body)) throw new Error('Employer career page returned an access challenge.');
    results.push(response.body);
    const next = nextEndpoint(pageIndex, response.body);
    if (!next) break;
    const nextNormalized = normalizePublicHttpsUrl(next);
    if (!nextNormalized) throw new Error('Employer career pagination returned an invalid HTTPS URL.');
    if (new URL(nextNormalized).hostname !== expectedHost.toLowerCase()) throw new Error('Employer career pagination escaped the configured host.');
    if (seen.has(nextNormalized)) throw new Error('Employer career pagination returned a repeated page URL.');
    seen.add(nextNormalized);
    currentUrl = nextNormalized;
  }
  return results;
}

export async function fetchApprovedSourceHtmlPages(
  config: SourceConfig,
  endpointValue: string,
  expectedHost: string,
  nextEndpoint: (pageIndex: number, html: string) => string | null
): Promise<string[]> {
  return fetchApprovedSourcePages(config, endpointValue, expectedHost, 'html', nextEndpoint);
}

export async function fetchApprovedSourceJsonPages(
  config: SourceConfig,
  endpointValue: string,
  nextEndpoint: (pageIndex: number, payload: unknown) => string | null
): Promise<unknown[]> {
  const bodies = await fetchApprovedSourcePages(config, endpointValue, new URL(config.identifier).hostname, 'json', (pageIndex, body) => {
    let payload: unknown;
    try { payload = JSON.parse(body) as unknown; }
    catch { throw new Error('Employer career API returned malformed JSON.'); }
    return nextEndpoint(pageIndex, payload);
  });
  return bodies.map((body) => {
    try { return JSON.parse(body) as unknown; }
    catch { throw new Error('Employer career API returned malformed JSON.'); }
  });
}

export async function fetchApprovedSourceJson(config: SourceConfig, endpointValue: string, method: 'GET' | 'POST' = 'GET', body?: string): Promise<unknown> {
  const policy = getSourceAccessPolicy(config.id);
  if (!policy || policy.status !== 'approved') throw new Error('This employer API source requires current access approval.');
  assertSourceCapabilities(config.id, ['jobs.discover', 'jobs.fetch_details']);
  const configuredBoard = new URL(config.identifier);
  const expectedApiHost = config.kind === 'rippling' ? 'api.rippling.com' : configuredBoard.hostname;
  const normalized = normalizePublicHttpsUrl(endpointValue);
  if (!normalized) throw new Error('Employer API URLs must use HTTPS without credentials or a nonstandard port.');
  const endpoint = new URL(normalized);
  if (endpoint.hostname !== expectedApiHost) throw new Error('The API endpoint is outside this source adapter’s documented host scope.');
  const validated = await validatePageUrl(normalized, expectedApiHost);
  const origin = validated.url.origin;
  const robotsUrl = new URL('/robots.txt', origin);
  let robots: RobotsPolicy = { agents: [], sitemaps: [], rules: [] };
  let robotsResponse: PageResponse;
  try {
    const robotsTarget = await validatePageUrl(robotsUrl.toString(), expectedApiHost);
    if (!consumeSourceRequestBudget(config.id, policy.requestsPerMinute)) throw new Error('Source request budget reached before robots.txt verification.');
    robotsResponse = await requestPinnedHttps(robotsTarget.url, robotsTarget.addresses);
  } catch (error) {
    recordSourceRobotsEvidence(config.id, 'not_checked');
    throw error;
  }
  recordSourceRobotsEvidence(config.id, robotsResponse.status, robotsResponse.body);
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(robotsResponse.status)) {
    throw new Error('Employer API robots.txt redirected, denied access, or rate-limited the request.');
  }
  if (robotsResponse.status >= 200 && robotsResponse.status < 300) {
    if (!/^text\/plain(?:;|$)/.test(robotsResponse.contentType) || isAccessChallengePage(robotsResponse.body)) {
      throw new Error('Employer API robots.txt returned an unsupported response.');
    }
    robots = parseRobots(robotsResponse.body);
  } else if (robotsResponse.status !== 404 && robotsResponse.status !== 410) {
    throw new Error('Employer API robots.txt returned HTTP ' + robotsResponse.status + '.');
  }
  if (!isRobotsAllowed(validated.url, robots)) throw new Error('robots.txt disallows the employer API endpoint.');
  if (!consumeSourceRequestBudget(config.id, policy.requestsPerMinute)) {
    throw new Error('Source request budget reached before the employer API request.');
  }
  const response = await requestPinnedHttps(validated.url, validated.addresses, method, body);
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    throw new Error('Employer API redirected the request. Redirects are not followed.');
  }
  if ([401, 403, 429].includes(response.status)) {
    throw new Error('Employer API denied access or rate-limited the request (HTTP ' + response.status + ').');
  }
  if (response.status === 404 || response.status === 410) {
    throw new Error('Employer API endpoint is no longer available (HTTP ' + response.status + ').');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error('Employer API returned HTTP ' + response.status + '.');
  }
  if (!/application\/(?:[\w.+-]*\+)?json(?:;|$)|text\/json(?:;|$)/.test(response.contentType)) {
    throw new Error('Employer API returned a non-JSON response.');
  }
  if (isAccessChallengePage(response.body)) throw new Error('Employer API returned an access challenge.');
  try {
    return JSON.parse(response.body) as unknown;
  } catch {
    throw new Error('Employer API returned malformed JSON.');
  }
}

export async function fetchPublicPageJobs(config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  return (await collectPublicPageJobs(config, options)).jobs;
}

export interface JobPostingAvailabilityResult {
  status: 'active' | 'closed' | 'unknown';
  httpStatus: number | null;
}

function jobPostingHasExpired(html: string): boolean {
  const scripts = html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script\s*>/gi) ?? [];
  for (const script of scripts.slice(0, 100)) {
    const body = />([\s\S]*?)<\/script\s*>/i.exec(script)?.[1]?.trim();
    if (!body || body.length > 1024 * 1024) continue;
    try {
      const payload = JSON.parse(body.replace(/^<!--|-->$/g, '').trim()) as unknown;
      const nodes: Record<string, unknown>[] = [];
      collectJsonLdNodes(payload, nodes);
      for (const node of nodes) {
        if (typeof node.validThrough !== 'string') continue;
        const expiry = Date.parse(node.validThrough);
        if (Number.isFinite(expiry) && expiry < Date.now()) return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

export async function verifyPublicJobUrlAvailability(value: string): Promise<JobPostingAvailabilityResult> {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) return { status: 'unknown', httpStatus: null };
  let validated: Awaited<ReturnType<typeof validatePageUrl>>;
  try {
    const parsed = new URL(normalized);
    validated = await validatePageUrl(normalized, parsed.hostname);
  } catch {
    return { status: 'unknown', httpStatus: null };
  }

  const robotsUrl = new URL('/robots.txt', validated.url.origin);
  let robots: RobotsPolicy = { agents: [], sitemaps: [], rules: [] };
  try {
    const robotsTarget = await validatePageUrl(robotsUrl.toString(), validated.url.hostname);
    const response = await requestPinnedHttps(robotsTarget.url, robotsTarget.addresses);
    if ([301, 302, 303, 307, 308, 401, 403, 429].includes(response.status)) {
      return { status: 'unknown', httpStatus: response.status };
    }
    if (response.status >= 200 && response.status < 300) {
      if (!/^text\/plain(?:;|$)/.test(response.contentType) || isAccessChallengePage(response.body)) {
        return { status: 'unknown', httpStatus: response.status };
      }
      robots = parseRobots(response.body);
    } else if (response.status !== 404 && response.status !== 410) {
      return { status: 'unknown', httpStatus: response.status };
    }
  } catch {
    return { status: 'unknown', httpStatus: null };
  }
  if (!isRobotsAllowed(validated.url, robots)) return { status: 'unknown', httpStatus: null };

  let response: PageResponse;
  try {
    response = await requestPinnedHttps(validated.url, validated.addresses);
  } catch {
    return { status: 'unknown', httpStatus: null };
  }
  if (response.status === 404 || response.status === 410) return { status: 'closed', httpStatus: response.status };
  if (response.status < 200 || response.status >= 300) return { status: 'unknown', httpStatus: response.status };
  if (!/text\/html|application\/xhtml\+xml/.test(response.contentType) || isAccessChallengePage(response.body)) {
    return { status: 'unknown', httpStatus: response.status };
  }
  const postings = extractJobPostingStructuredData(response.body, validated.url.toString(), 'Employer');
  if (!postings.length) return { status: 'unknown', httpStatus: response.status };
  return { status: jobPostingHasExpired(response.body) ? 'closed' : 'active', httpStatus: response.status };
}

export async function importJobPostingFromUrl(value: string, employerFallback = 'User-imported employer'): Promise<RemoteJob> {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) throw new Error('Paste a public HTTPS job-posting URL without credentials or a nonstandard port.');
  const target = new URL(normalized);
  const validated = await validatePageUrl(normalized, target.hostname);
  const robotsUrl = new URL('/robots.txt', target.origin);
  const robotsTarget = await validatePageUrl(robotsUrl.toString(), target.hostname);
  let robots: RobotsPolicy = { agents: [], sitemaps: [], rules: [] };
  let robotsResponse: PageResponse;
  try {
    robotsResponse = await requestPinnedHttps(robotsTarget.url, robotsTarget.addresses);
  } catch {
    throw new Error('The posting host could not be checked safely. Import was stopped.');
  }
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(robotsResponse.status)) {
    throw new Error('The host redirected, denied, or rate-limited the robots.txt check. Import was stopped.');
  }
  if (robotsResponse.status >= 200 && robotsResponse.status < 300) {
    if (!/^text\/plain(?:;|$)/.test(robotsResponse.contentType)) {
      throw new Error('The host returned an unsupported robots.txt content type.');
    }
    if (isAccessChallengePage(robotsResponse.body)) throw new Error('The host returned an access challenge. Import was stopped.');
    robots = parseRobots(robotsResponse.body);
  } else if (robotsResponse.status !== 404 && robotsResponse.status !== 410) {
    throw new Error('The host returned HTTP ' + robotsResponse.status + ' for robots.txt.');
  }
  if (!isRobotsAllowed(validated.url, robots)) throw new Error('robots.txt disallows fetching this posting URL.');
  const response = await requestPinnedHttps(validated.url, validated.addresses);
  if ([301, 302, 303, 307, 308, 401, 403, 429].includes(response.status)) {
    throw new Error('The posting URL redirected, denied access, or was rate-limited. Import was stopped.');
  }
  if (response.status === 404 || response.status === 410) throw new Error('This job posting is no longer available.');
  if (response.status < 200 || response.status >= 300) throw new Error('The posting URL returned HTTP ' + response.status + '.');
  if (!/text\/html|application\/xhtml\+xml/.test(response.contentType)) {
    throw new Error('The posting URL did not return an HTML job page.');
  }
  if (isAccessChallengePage(response.body)) throw new Error('The posting site returned a bot challenge or access-denied page.');
  const jobs = extractJobPostingStructuredData(response.body, validated.url.toString(), employerFallback.slice(0, 200));
  const job = jobs.find((item) => item.title.trim() && item.employerName.trim());
  if (!job) throw new Error('No Schema.org JobPosting data was found on this page. Paste a direct job-page URL that publishes structured job details.');
  return job;
}
