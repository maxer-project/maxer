import { normalizePublicHttpsUrl } from '../application-platforms.js';
import {
  EMPLOYER_BOARD_DIRECTORY,
  type EmployerBoardDirectoryEntry
} from '../employer-board-directory.js';
import { getDatabase } from './db/index.js';
import { addSource, updateSourceEnabled } from './jobs.js';
import { resolveEmployerDiscovery } from './employer-discovery.js';

export interface EmployerBoardState extends EmployerBoardDirectoryEntry {
  configured: boolean;
  enabled: boolean;
  sourceId: string | null;
  permissionStatus: string | null;
  verificationStatus: 'live' | 'empty' | 'unreachable' | null;
  verificationError: string | null;
}

export interface EmployerBoardSearchOptions {
  query?: string;
  provider?: 'all' | 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'breezy' | 'recruitee' | 'teamtailor' | 'workday' | 'workable' | 'personio' | 'bamboohr' | 'jazzhr' | 'rippling' | 'paylocity' | 'ukg' | 'oracle_recruiting' | 'successfactors' | 'icims' | 'neogov' | 'career_page';
  page?: number;
  pageSize?: number;
  verification?: 'all' | 'live' | 'empty' | 'unreachable' | 'unverified' | 'configured' | 'not_configured';
}

export interface EmployerBoardSearchResult {
  boards: EmployerBoardState[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

interface ConfiguredSource {
  id: string;
  kind: string;
  displayName: string;
  identifier: string;
  enabled: number;
  permissionStatus: string | null;
}

const directoryById = new Map(EMPLOYER_BOARD_DIRECTORY.map((entry) => [entry.id, entry]));

function listDiscoveredDirectoryEntries(): EmployerBoardDirectoryEntry[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT domain, sample_url AS sampleUrl, resolved_kind AS resolvedKind, resolved_identifier AS resolvedIdentifier, ' +
    'display_name AS displayName, canonical_careers_url AS canonicalCareersUrl, name_source AS nameSource ' +
    'FROM employer_board_discoveries ORDER BY job_posting_records DESC, display_name, domain'
  ).all() as Array<{
    domain: string; sampleUrl: string; resolvedKind: string | null; resolvedIdentifier: string | null;
    displayName: string | null; canonicalCareersUrl: string | null; nameSource: string | null;
  }>;
  return rows.flatMap((row) => {
    const resolved = resolveEmployerDiscovery(row.sampleUrl, row.domain);
    if (!resolved) return [];
    const careersUrl = row.canonicalCareersUrl ?? resolved.listingUrl;
    const kind = (row.resolvedKind ?? resolved.kind) as EmployerBoardDirectoryEntry['kind'];
    return [{
      id: 'wdc:' + row.domain,
      name: row.displayName ?? row.domain,
      kind,
      identifier: row.resolvedIdentifier ?? (kind === 'career_page' ? careersUrl : resolved.identifier),
      openJobs: null,
      status: 'curated',
      lastVerifiedAt: null,
      careersUrl,
      curated: false,
      nameFromSlug: !row.displayName || row.nameSource === 'domain_guess'
    }];
  });
}

function directoryIdentity(entry: EmployerBoardDirectoryEntry): string {
  return entry.kind === 'career_page'
    ? 'career_page:' + normalizedPublicPageUrl(entry.careersUrl)
    : entry.kind + ':' + entry.identifier.toLocaleLowerCase();
}

function sourceCareersUrl(kind: string, identifier: string): string {
  if (kind === 'public_page') return identifier;
  if (/^https:\/\//i.test(identifier)) return identifier;
  const slug = identifier.replace(/^\/+|\/+$/g, '');
  switch (kind) {
    case 'greenhouse': return 'https://boards.greenhouse.io/' + slug;
    case 'lever': return 'https://jobs.lever.co/' + slug;
    case 'ashby': return 'https://jobs.ashbyhq.com/' + slug;
    case 'smartrecruiters': return 'https://careers.smartrecruiters.com/' + slug;
    case 'workable': return 'https://apply.workable.com/' + slug + '/';
    case 'personio': return 'https://' + slug + '.jobs.personio.de/';
    case 'breezy': return 'https://' + slug + '.breezy.hr/';
    case 'recruitee': return 'https://' + slug + '.recruitee.com/';
    case 'teamtailor': return 'https://' + slug + '.teamtailor.com/';
    case 'workday': return 'https://' + slug;
    default: return identifier;
  }
}

function listConfiguredDirectoryEntries(sources: ConfiguredSource[]): EmployerBoardDirectoryEntry[] {
  return sources.map((source) => {
    const kind = (source.kind === 'public_page' ? 'career_page' : source.kind) as EmployerBoardDirectoryEntry['kind'];
    const careersUrl = sourceCareersUrl(source.kind, source.identifier);
    return {
      id: 'source:' + source.id,
      name: source.displayName,
      kind,
      identifier: source.identifier,
      openJobs: null,
      status: 'curated',
      lastVerifiedAt: null,
      careersUrl,
      curated: false,
      nameFromSlug: !source.displayName || source.displayName.toLowerCase() === source.identifier.toLowerCase()
    };
  });
}

function allDirectoryEntries(sources: ConfiguredSource[]): EmployerBoardDirectoryEntry[] {
  const seen = new Set(EMPLOYER_BOARD_DIRECTORY.map(directoryIdentity));
  const discovered = listDiscoveredDirectoryEntries().filter((entry) => {
    const identity = directoryIdentity(entry);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  const configured = listConfiguredDirectoryEntries(sources).filter((entry) => {
    const identity = directoryIdentity(entry);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  return [...discovered, ...configured, ...EMPLOYER_BOARD_DIRECTORY];
}

function normalizedPublicPageUrl(value: string): string {
  const normalized = normalizePublicHttpsUrl(value);
  return normalized ? normalized.replace(/\/$/, '') : value.trim().toLowerCase();
}

function listConfiguredSources(): ConfiguredSource[] {
  return getDatabase().sqlite.prepare(
    "SELECT s.id, s.kind, s.display_name AS displayName, s.identifier, s.enabled, p.status AS permissionStatus FROM source_configurations s LEFT JOIN source_access_policies p ON p.source_configuration_id = s.id WHERE s.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','workable','personio','bamboohr','jazzhr','rippling','paylocity','ukg','oracle_recruiting','successfactors','icims','neogov','public_page')"
  ).all() as ConfiguredSource[];
}

function indexConfiguredSources(sources: ConfiguredSource[]): Map<string, ConfiguredSource> {
  return new Map(sources.map((source) => [
    source.kind === 'public_page'
      ? 'career_page:' + normalizedPublicPageUrl(source.identifier)
      : source.kind + ':' + source.identifier.toLocaleLowerCase(),
    source
  ]));
}

function sourceForEntry(entry: EmployerBoardDirectoryEntry, sources: Map<string, ConfiguredSource>): ConfiguredSource | undefined {
  const key = entry.kind === 'career_page'
    ? 'career_page:' + normalizedPublicPageUrl(entry.careersUrl)
    : entry.kind + ':' + entry.identifier.toLocaleLowerCase();
  return sources.get(key);
}

type BoardVerification = {
  directoryId: string;
  status: 'live' | 'empty' | 'unreachable';
  openJobs: number | null;
  lastVerifiedAt: string | null;
  lastError: string | null;
};

function listBoardVerifications(): Map<string, BoardVerification> {
  const rows = getDatabase().sqlite.prepare(
    'SELECT directory_id AS directoryId, status, open_jobs AS openJobs, last_verified_at AS lastVerifiedAt, last_error AS lastError FROM employer_board_verifications'
  ).all() as BoardVerification[];
  return new Map(rows.map((row) => [row.directoryId, row]));
}

function mapBoard(entry: EmployerBoardDirectoryEntry, sources: Map<string, ConfiguredSource>, verifications: Map<string, BoardVerification>): EmployerBoardState {
  const source = sourceForEntry(entry, sources);
  const verification = verifications.get(entry.id);
  return {
    ...entry,
    openJobs: verification?.lastVerifiedAt && verification.openJobs !== null ? verification.openJobs : entry.openJobs,
    lastVerifiedAt: verification?.lastVerifiedAt ?? entry.lastVerifiedAt,
    configured: Boolean(source),
    enabled: source?.enabled === 1,
    sourceId: source?.id ?? null,
    permissionStatus: source?.permissionStatus ?? null,
    verificationStatus: verification?.status ?? null,
    verificationError: verification?.lastError ?? null
  };
}

export function searchEmployerBoardDirectory(options: EmployerBoardSearchOptions = {}): EmployerBoardSearchResult {
  const query = options.query?.trim().toLocaleLowerCase() ?? '';
  const provider = options.provider ?? 'all';
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(options.pageSize ?? 30)));
  const verification = options.verification ?? 'all';
  const configuredSources = listConfiguredSources();
  const sources = indexConfiguredSources(configuredSources);
  const verifications = listBoardVerifications();
  const matching = allDirectoryEntries(configuredSources).map((entry) => mapBoard(entry, sources, verifications)).filter((board) => {
    if (provider !== 'all' && board.kind !== provider) return false;
    if (verification === 'configured' && !board.configured) return false;
    if (verification === 'not_configured' && board.configured) return false;
    if (['live', 'empty', 'unreachable'].includes(verification) && board.verificationStatus !== verification) return false;
    if (verification === 'unverified' && board.verificationStatus !== null) return false;
    if (!query) return true;
    return `${board.name} ${board.identifier} ${board.kind} ${board.careersUrl}`.toLocaleLowerCase().includes(query);
  });
  const boards = matching.slice((page - 1) * pageSize, page * pageSize);
  return { boards, total: matching.length, page, pageSize, pageCount: Math.ceil(matching.length / pageSize) };
}


export function setEmployerBoardEnabled(id: string, enabled: boolean): EmployerBoardState {
  const entry = directoryById.get(id) ?? allDirectoryEntries(listConfiguredSources()).find((item) => item.id === id);
  if (!entry) throw new Error('Choose an employer from the built-in directory.');
  const sources = indexConfiguredSources(listConfiguredSources());
  const source = sourceForEntry(entry, sources);

  if (entry.kind === 'career_page') {
    if (source) {
      const desiredEnabled = enabled && source.permissionStatus === 'approved';
      if (source.enabled !== Number(desiredEnabled) && !updateSourceEnabled(source.id, desiredEnabled)) {
        throw new Error('Employer career page could not be updated.');
      }
    } else if (enabled) {
      addSource({ kind: 'public_page', displayName: entry.name, identifier: entry.careersUrl });
    }
    return mapBoard(entry, indexConfiguredSources(listConfiguredSources()), listBoardVerifications());
  }

  if (source) {
    if (source.enabled !== Number(enabled) && !updateSourceEnabled(source.id, enabled)) {
      throw new Error('Employer board could not be updated.');
    }
  } else if (enabled) {
    addSource({ kind: entry.kind, displayName: entry.name, identifier: entry.identifier });
  }

  const updated = mapBoard(entry, indexConfiguredSources(listConfiguredSources()), listBoardVerifications());
  return updated;
}
