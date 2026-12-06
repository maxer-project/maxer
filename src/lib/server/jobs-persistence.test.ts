import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { createOwner } from './auth.js';
import { deleteWorkspaceData } from './data-management.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from './source-access.js';
import { addManualJob, addSource, createApplication, getJobMatchSummary, getSourceIngestionStats, getSearchPreferences, getSearchSuggestions, listApplications, listHiddenJobs, listJobs, searchJobs, listSources, listSourceHealthHistory, recordRecommendationEvents, recordRecommendationFeedback, runSearch, updateApplication, updateDisposition, updateSearchPreferences, updateSourceEnabled } from './jobs.js';
import { addCustomFeed, recordCustomFeedCheck, saveCustomFeedPermissions, updateCustomFeed } from './custom-feeds.js';
import { getAnalyticsSnapshot } from './analytics.js';
import { getUsdRates, refreshExchangeRates } from './exchange-rates.js';
import { fetchJsonWithCache } from './source-http-cache.js';
import { acknowledgePublicPageCrawl, collectPublicPageJobs } from './public-pages.js';

vi.mock('node:dns/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns/promises')>();
  return {
    ...actual,
    lookup: vi.fn<(...args: unknown[]) => Promise<Array<{ address: string; family: number }>>>(async () => [
      { address: '93.184.216.34', family: 4 }
    ]) as unknown as typeof actual.lookup
  };
});

function approveTestSource(sourceId: string): void {
  const policy = getSourceAccessPolicy(sourceId);
  if (!policy) throw new Error('Test source policy was not initialized.');
  const evidenceUrl = 'https://example.com/test-source-permission';
  saveSourceAccessPolicy(sourceId, {
    status: 'approved',
    evidenceUrl,
    termsUrl: null,
    attributionText: 'Test fixture only.',
    retentionDays: 30,
    requestsPerMinute: 10,
    maxPages: 1,
    reviewNotes: 'Local test fixture; not a production permission record.',
    capabilities: policy.capabilities.map((item) => ({
      capability: item.capability,
      allowed: true,
      permissionBasis: 'written_authorization' as const,
      evidenceUrl
    }))
  });
}

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-jobs-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  client.prepare('INSERT INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('custom feed search ingestion', () => {
  it('fetches enabled feeds, stores provenance and links, and exposes source-filtered results', async () => {
    const previousSources = listSources();
    for (const source of previousSources) updateSourceEnabled(source.id, false);

    const feed = addCustomFeed({
      displayName: 'Custom Integration Feed',
      feedUrl: 'https://feeds.integration.example.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.integration.example.net/terms',
      accessConfirmed: true
    });
    saveCustomFeedPermissions(feed.id, feed.permissions.map((item) => ({ ...item, usesDefault: false, allowed: true })));
    recordCustomFeedCheck(feed.id, {
      checkedAt: new Date().toISOString(),
      jobCount: 1,
      error: null
    });
    expect(updateCustomFeed(feed.id, { enabled: true })).toBe(true);

    try {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      items: [{
        id: 'integration-job-101',
        title: 'Custom Feed Customer Support Associate',
        employer: 'Integration Employer',
        location: 'Bloomington, MN',
        employment_type: 'Full-time',
        content_text: 'Customer support. Training provided.',
        date_published: '2026-11-11T12:00:00.000Z',
        url: 'https://jobs.integration.example.net/roles/101',
        apply_url: 'https://jobs.integration.example.net/roles/101/apply'
      }]
    }), {
      status: 200,
      headers: { 'content-type': 'application/feed+json' }
    })));

      const result = await runSearch({ sourceIds: [feed.id] });
      expect(result).toMatchObject({
        status: 'completed',
        sourceCount: 1,
        successfulSourceCount: 1,
        failedSourceCount: 0,
        resultCount: 1,
        errorCount: 0
      });
      expect(result.sourceResults[0]).toMatchObject({
        sourceId: feed.id,
        sourceName: 'Custom Integration Feed',
        status: 'success',
        jobsReturned: 1
      });

      const jobs = searchJobs({
        query: 'Custom Feed Customer Support',
        location: '',
        employmentType: '',
        workArrangement: '',
        sourceId: feed.id,
        postedWithinDays: null,
        sort: 'relevance',
        page: 1,
        pageSize: 20
      });
      expect(jobs.total).toBe(1);
      expect(jobs.jobs[0]).toMatchObject({
        title: 'Custom Feed Customer Support Associate',
        employerName: 'Integration Employer',
        sourceUrl: 'https://jobs.integration.example.net/roles/101',
        applyUrl: 'https://jobs.integration.example.net/roles/101/apply',
        sourceNames: 'Custom Integration Feed',
        lastVerifiedAt: expect.any(String),
        searchRelevance: expect.any(Number)
      });
      expect(jobs.jobs[0]?.sourceDetails).toContainEqual({
        sourceId: feed.id,
        name: 'Custom Integration Feed',
        url: 'https://jobs.integration.example.net/roles/101',
        applyUrl: 'https://jobs.integration.example.net/roles/101/apply',
        retrievedAt: expect.any(String)
      });
      expect(fetch).toHaveBeenCalledTimes(1);

      const successfulCheck = getDatabase().sqlite.prepare(
        'SELECT status, detected_format AS detectedFormat, job_count AS jobCount, duration_ms AS durationMs FROM custom_feed_health_events WHERE feed_id = ? ORDER BY id DESC LIMIT 1'
      ).get(feed.id) as { status: string; detectedFormat: string | null; jobCount: number; durationMs: number } | undefined;
      expect(successfulCheck).toMatchObject({
        status: 'success',
        detectedFormat: 'json',
        jobCount: 1
      });
      expect(successfulCheck?.durationMs).toBeGreaterThanOrEqual(0);

      vi.mocked(fetch).mockClear();
      vi.mocked(fetch).mockResolvedValue(new Response('Upstream temporarily unavailable', {
        status: 503,
        headers: { 'content-type': 'text/plain' }
      }));
      const failedRun = await runSearch({ sourceIds: [feed.id] });
      expect(failedRun).toMatchObject({
        status: 'failed',
        sourceCount: 1,
        successfulSourceCount: 0,
        failedSourceCount: 1,
        errorCount: 1
      });
      const failedCheck = getDatabase().sqlite.prepare(
        'SELECT status, error_message AS errorMessage, job_count AS jobCount FROM custom_feed_health_events WHERE feed_id = ? ORDER BY id DESC LIMIT 1'
      ).get(feed.id) as { status: string; errorMessage: string | null; jobCount: number } | undefined;
      expect(failedCheck).toMatchObject({
        status: 'failure',
        errorMessage: expect.any(String),
        jobCount: 0
      });

      expect(updateCustomFeed(feed.id, { enabled: false })).toBe(true);
      vi.mocked(fetch).mockClear();
      const disabledRun = await runSearch({ sourceIds: [feed.id] });
      expect(disabledRun).toMatchObject({ status: 'completed', sourceCount: 0, resultCount: 0 });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      updateCustomFeed(feed.id, { enabled: false });
      for (const source of previousSources) updateSourceEnabled(source.id, source.enabled);
    }
  });
});


describe('multi-source retailer search', () => {
  it('fetches multiple selected employer boards in one unified search run', async () => {
    const first = addSource({
      kind: 'greenhouse',
      displayName: 'First Retailer',
      identifier: 'first-retailer-board'
    });
    const second = addSource({
      kind: 'greenhouse',
      displayName: 'Second Retailer',
      identifier: 'second-retailer-board'
    });
    const request = vi.fn<typeof globalThis.fetch>((input) => {
      const url = String(input);
      const firstBoard = url.includes('/first-retailer-board/');
      const employer = firstBoard ? 'First Retailer' : 'Second Retailer';
      const id = firstBoard ? 101 : 202;
      return Promise.resolve(new Response(JSON.stringify({
        jobs: [{
          id,
          title: employer + ' Store Associate',
          absolute_url: 'https://boards.greenhouse.io/' + (firstBoard ? 'first-retailer-board' : 'second-retailer-board') + '/jobs/' + id,
          updated_at: '2026-11-13T12:00:00Z',
          content: '<p>Assist customers and keep the store organized.</p>',
          location: { name: 'Bloomington, MN' },
          metadata: [{ name: 'Employment Type', value: 'Part-time' }]
        }]
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', request);

    try {
      const result = await runSearch({ sourceIds: [first.id, second.id] });
      expect(result).toMatchObject({
        status: 'completed',
        sourceCount: 2,
        successfulSourceCount: 2,
        failedSourceCount: 0,
        resultCount: 2,
        uniqueResultCount: 2,
        errorCount: 0
      });
      expect(result.sourceResults.map((source) => source.sourceName).toSorted()).toEqual([
        'First Retailer',
        'Second Retailer'
      ]);
      expect(request).toHaveBeenCalledTimes(2);

      const titles = listJobs(50).map((job) => job.title);
      expect(titles).toContain('First Retailer Store Associate');
      expect(titles).toContain('Second Retailer Store Associate');
    } finally {
      updateSourceEnabled(first.id, false);
      updateSourceEnabled(second.id, false);
    }
  });

  it('tracks each ingestion stage and keeps same-title requisitions distinct', async () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Ingestion Collision Employer',
      identifier: 'ingestion-collision-board'
    });
    const payload = {
      jobs: [
        ...[101, 102].map((id) => ({
          id,
          title: 'Sales Associate',
          absolute_url: (id === 101 ? 'https://boards.greenhouse.io/discovered-retailer/jobs/' : 'https://boards.greenhouse.io/ingestion-collision-board/jobs/') + id,
          location: { name: 'Minneapolis, MN' },
          content: 'Help customers and maintain store inventory.'
        })),
        { id: 103, absolute_url: 'https://boards.greenhouse.io/ingestion-collision-board/jobs/103' }
      ]
    };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })));
    try {
      const first = await runSearch({ sourceIds: [source.id] });
      expect(first).toMatchObject({ resultCount: 2, uniqueResultCount: 2 });
      expect(first.sourceResults[0]).toMatchObject({
        jobsReturned: 3,
        jobsParsed: 2,
        jobsStored: 2,
        jobsDeduplicated: 0,
        rejectedJobs: 1
      });
      const stored = getDatabase().sqlite.prepare(`
        SELECT COUNT(*) AS count FROM job_postings j
        JOIN job_source_records r ON r.job_posting_id = j.id
        WHERE r.source_configuration_id = ?
      `).get(source.id) as { count: number };
      expect(stored.count).toBe(2);
      const discovered = getDatabase().sqlite.prepare("SELECT enabled FROM source_configurations WHERE kind = 'greenhouse' AND identifier = 'discovered-retailer'")
        .get() as { enabled: number } | undefined;
      expect(discovered).toEqual({ enabled: 0 });

      const second = await runSearch({ sourceIds: [source.id] });
      expect(second.sourceResults[0]).toMatchObject({
        jobsReturned: 3,
        jobsParsed: 2,
        jobsStored: 0,
        jobsDeduplicated: 2,
        rejectedJobs: 1
      });
      const events = listSourceHealthHistory(source.id, 3).events;
      expect(events[0]).toMatchObject({
        jobsReturned: 3,
        jobsParsed: 2,
        jobsStored: 0,
        jobsDeduplicated: 2,
        rejectedJobs: 1
      });
      expect(events[1]).toMatchObject({
        jobsReturned: 3,
        jobsParsed: 2,
        jobsStored: 2,
        jobsDeduplicated: 0,
        rejectedJobs: 1
      });
      const summary = getSourceIngestionStats(source.id);
      expect(summary).toMatchObject({
        fetchAttempts: 2,
        successfulFetches: 2,
        jobsReturned: 6,
        jobsParsed: 4,
        jobsStored: 2,
        jobsDeduplicated: 2,
        rejectedJobs: 2
      });
    } finally {
      updateSourceEnabled(source.id, false);
    }
  });


  it('deduplicates user-imported jobs by posting URL without collapsing separate requisitions', () => {
    const first = addManualJob({
      title: 'Sales Associate',
      employerName: 'Same Retailer',
      locationText: 'Minneapolis, MN',
      url: 'https://careers.example.test/jobs/100'
    });
    const second = addManualJob({
      title: 'Sales Associate',
      employerName: 'Same Retailer',
      locationText: 'Minneapolis, MN',
      url: 'https://careers.example.test/jobs/101'
    });
    const duplicate = addManualJob({
      title: 'Sales Associate',
      employerName: 'Same Retailer',
      locationText: 'Minneapolis, MN',
      url: 'https://careers.example.test/jobs/100?utm_source=alert&utm_campaign=jobs'
    });
    expect(second.id).not.toBe(first.id);
    expect(duplicate.id).toBe(first.id);
  });

});

describe('search-specific relevance ranking', () => {
  it('ranks an exact title phrase ahead of the same phrase found only in the description', () => {
    const titleMatch = addManualJob({
      title: 'Orchid Support Coordinator',
      employerName: 'Title Match Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/orchid-title-match',
      descriptionText: 'Coordinate support requests and customer follow-up.'
    });
    addManualJob({
      title: 'Operations Specialist',
      employerName: 'Description Match Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/orchid-description-match',
      descriptionText: 'This position supports Orchid Support Coordinator workflows.'
    });

    const results = searchJobs({
      query: 'Orchid Support Coordinator',
      location: '',
      employmentType: '',
      workArrangement: '',
      sourceId: '',
      postedWithinDays: null,
      sort: 'relevance',
      page: 1,
      pageSize: 20
    });
    expect(results.jobs[0]?.id).toBe(titleMatch.id);
    expect(results.jobs[0]?.searchRelevance).toBeGreaterThan(results.jobs[1]?.searchRelevance ?? 0);
  });
});

describe('job match summary', () => {
  it('counts eligible and excluded postings separately and reports exclusion reasons', () => {
    const original = getSearchPreferences();
    updateSearchPreferences({
      ...original,
      locationLabel: 'Bloomington, MN',
      postalCode: '55420',
      radiusMiles: 25
    });
    const before = getJobMatchSummary();

    try {
      addManualJob({
        title: 'Match Summary Nearby Test',
        employerName: 'Match Summary Test Employer',
        locationText: 'Bloomington, MN',
        url: 'https://example.com/jobs/match-summary-nearby'
      });
      addManualJob({
        title: 'Match Summary Outside Test',
        employerName: 'Match Summary Test Employer',
        locationText: 'London',
        url: 'https://example.com/jobs/match-summary-outside'
      });

      const after = getJobMatchSummary();
      expect(after.totalPostings - before.totalPostings).toBe(2);
      expect(after.matchedPostings - before.matchedPostings).toBe(2);
      expect(after.visiblePostings - before.visiblePostings).toBe(2);
      expect(after.excludedPostings - before.excludedPostings).toBe(0);
      expect(after.exclusionReasons).not.toContainEqual(expect.objectContaining({
        reason: 'Location could not be verified within your search radius'
      }));
    } finally {
      updateSearchPreferences(original);
    }
  });
});

describe('persisted job dispositions', () => {
  it('allows dismissed jobs to be reviewed and restored to visible results', () => {
    const job = addManualJob({
      title: 'Warehouse Associate',
      employerName: 'Example Logistics',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/warehouse-associate'
    });

    expect(updateDisposition(job.id, 'hidden')).toBe(true);
    expect(listJobs().some((item) => item.id === job.id)).toBe(false);
    expect(listHiddenJobs().some((item) => item.id === job.id)).toBe(true);

    expect(updateDisposition(job.id, 'seen')).toBe(true);
    expect(listHiddenJobs().some((item) => item.id === job.id)).toBe(false);
    expect(listJobs().some((item) => item.id === job.id)).toBe(true);
  });
  it('persists follow-up dates and private notes for tracked applications', () => {
    const job = addManualJob({
      title: 'Customer Support Associate',
      employerName: 'Example Services',
      locationText: 'Minneapolis, MN',
      url: 'https://example.com/jobs/customer-support-associate'
    });
    const application = createApplication(job.id);
    const followUpAt = '2026-11-12T15:00:00.000Z';

    expect(updateApplication(application.id, {
      followUpAt,
      notes: 'Recruiter requested a follow-up call.'
    })).toBe(true);

    const stored = listApplications().find((item) => item.id === application.id);
    expect(stored).toMatchObject({
      followUpAt,
      notes: 'Recruiter requested a follow-up call.'
    });
    expect(stored?.history).toHaveLength(1);
  });

  it('keeps status histories scoped to each application when listing multiple applications', () => {
    const firstJob = addManualJob({
      title: 'First Application History',
      employerName: 'History Employer One',
      locationText: 'Minneapolis, MN',
      url: 'https://example.com/jobs/history-one'
    });
    const secondJob = addManualJob({
      title: 'Second Application History',
      employerName: 'History Employer Two',
      locationText: 'Saint Paul, MN',
      url: 'https://example.com/jobs/history-two'
    });
    const firstApplication = createApplication(firstJob.id);
    const secondApplication = createApplication(secondJob.id);

    expect(updateApplication(firstApplication.id, { status: 'applied' })).toBe(true);

    const listed = listApplications();
    const first = listed.find((application) => application.id === firstApplication.id);
    const second = listed.find((application) => application.id === secondApplication.id);
    expect(first?.history).toHaveLength(2);
    expect(first?.history.at(-1)).toMatchObject({ fromStatus: 'saved', toStatus: 'applied' });
    expect(second?.history).toHaveLength(1);
    expect(second?.history[0]?.toStatus).toBe('saved');
  });

});

  it('updates an application to applied and records positive job feedback', () => {
    const job = addManualJob({
      title: 'Applied Status Persistence',
      employerName: 'Application Status Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/applied-status-persistence'
    });
    const application = createApplication(job.id);

    expect(updateApplication(application.id, { status: 'applied' })).toBe(true);

    const stored = listApplications().find((item) => item.id === application.id);
    expect(stored?.status).toBe('applied');
    expect(stored?.history.at(-1)).toMatchObject({ fromStatus: 'saved', toStatus: 'applied' });
    const disposition = getDatabase().sqlite.prepare(
      'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
    ).get(job.id) as { state: string } | undefined;
    expect(disposition?.state).toBe('applied');
  });

describe('source health history', () => {
  it('persists every successful and failed fetch and pages through older attempts', async () => {
    const previousSources = listSources();
    for (const source of previousSources) updateSourceEnabled(source.id, false);
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Health History Employer',
      identifier: 'health-history-employer'
    });
    approveTestSource(source.id);

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      }))
      .mockRejectedValueOnce(new Error('network unavailable')));

    try {
      expect(await runSearch({ sourceIds: [source.id] })).toMatchObject({ status: 'completed', resultCount: 0, errorCount: 0 });
      expect(await runSearch({ sourceIds: [source.id] })).toMatchObject({ status: 'failed', resultCount: 0, errorCount: 1 });

      const latest = listSourceHealthHistory(source.id, 1);
      expect(latest.events).toHaveLength(1);
      expect(latest.hasMore).toBe(true);
      expect(latest.events[0]).toMatchObject({
        status: 'failure',
        jobsReturned: 0,
        errorCode: 'FETCH_FAILED',
        errorMessage: 'network unavailable'
      });
      expect(latest.events[0]?.durationMs).toBeGreaterThanOrEqual(0);
      expect(latest.events[0]?.startedAt).toBeTruthy();
      expect(latest.events[0]?.completedAt).toBeTruthy();

      const older = listSourceHealthHistory(source.id, 1, latest.events[0]?.id);
      expect(older).toMatchObject({ hasMore: false });
      expect(older.events).toHaveLength(1);
      expect(older.events[0]).toMatchObject({
        status: 'success',
        jobsReturned: 0,
        errorCode: null,
        errorMessage: null
      });
      expect(older.events[0]?.id).toBeLessThan(latest.events[0]?.id ?? 0);

      const summary = listSources().find((item) => item.id === source.id);
      expect(summary?.lastSuccessAt).toBeTruthy();
      expect(summary?.lastErrorCode).toBe('FETCH_FAILED');
    } finally {
      updateSourceEnabled(source.id, false);
      for (const prior of previousSources) updateSourceEnabled(prior.id, prior.enabled);
    }
  });
});

describe('persisted source compensation', () => {
  it('stores and refreshes explicit hourly pay ranges from Greenhouse listings', async () => {
    for (const source of listSources()) updateSourceEnabled(source.id, false);
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Pay Persistence Employer',
      identifier: 'pay-persistence-employer'
    });
    approveTestSource(source.id);

    const response = (minimum: string, maximum: string) => new Response(JSON.stringify({
      jobs: [{
        id: 901,
        title: 'Customer Service Representative',
        location: { name: 'Minneapolis, MN' },
        metadata: [{ name: 'Salary Range', value: `$${minimum}-$${maximum} per hour` }]
      }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response('18.50', '22.75'))
      .mockResolvedValueOnce(response('19.50', '23.50')));

    const firstRun = await runSearch({ sourceIds: [source.id] });
    expect(firstRun).toMatchObject({ status: 'completed', resultCount: 1, errorCount: 0 });

    const readPay = () => getDatabase().sqlite.prepare(
      'SELECT pay_min_cents AS payMinCents, pay_max_cents AS payMaxCents, pay_period AS payPeriod, currency FROM job_postings WHERE title = ?'
    ).get('Customer Service Representative') as {
      payMinCents: number | null;
      payMaxCents: number | null;
      payPeriod: string | null;
      currency: string | null;
    } | undefined;

    expect(readPay()).toEqual({
      payMinCents: 1850,
      payMaxCents: 2275,
      payPeriod: 'hour',
      currency: 'USD'
    });
    expect(listJobs().find((job) => job.title === 'Customer Service Representative')).toMatchObject({
      payMinCents: 1850,
      payMaxCents: 2275,
      payPeriod: 'hour',
      currency: 'USD'
    });

    const secondRun = await runSearch({ sourceIds: [source.id] });
    expect(secondRun).toMatchObject({ status: 'completed', resultCount: 1, errorCount: 0 });
    expect(readPay()).toEqual({
      payMinCents: 1950,
      payMaxCents: 2350,
      payPeriod: 'hour',
      currency: 'USD'
    });
    expect(listJobs().find((job) => job.title === 'Customer Service Representative')).toMatchObject({
      payMinCents: 1950,
      payMaxCents: 2350,
      payPeriod: 'hour',
      currency: 'USD'
    });
  });
});

describe('minimum hourly pay filtering', () => {
  it('excludes confirmed below-minimum ranges, scores matches, and retains unknown or overlapping pay', async () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Minimum Pay Filter Employer',
      identifier: 'minimum-pay-filter-employer'
    });
    for (const configuredSource of listSources()) {
      if (configuredSource.id !== source.id) updateSourceEnabled(configuredSource.id, false);
    }
    approveTestSource(source.id);

    const listings = [
      { id: 911, title: 'Pay Filter Below Minimum', pay: '$15.00-$19.00 per hour' },
      { id: 912, title: 'Pay Filter Meets Minimum', pay: '$20.00-$24.00 per hour' },
      { id: 913, title: 'Pay Filter Overlaps Minimum', pay: '$18.00-$22.00 per hour' },
      { id: 914, title: 'Pay Filter Unknown', pay: null }
    ];
    const response = (includePay: boolean) => new Response(JSON.stringify({
      jobs: listings.map((listing) => ({
        id: listing.id,
        title: listing.title,
        location: { name: 'Minneapolis, MN' },
        ...(includePay && listing.pay !== null ? { metadata: [{ name: 'Salary Range', value: listing.pay }] } : {})
      }))
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response(true))
      .mockResolvedValueOnce(response(false)));

    const run = await runSearch({ sourceIds: [source.id] });
    expect(run).toMatchObject({ status: 'completed', resultCount: 4, errorCount: 0 });

    try {
      updateSearchPreferences({ ...getSearchPreferences(), minimumPayCents: 2000 });

      const refresh = await runSearch({ sourceIds: [source.id] });
      expect(refresh).toMatchObject({ status: 'completed', resultCount: 4, errorCount: 0 });

      const visibleTitles = listJobs()
        .filter((item) => item.title.startsWith('Pay Filter '))
        .map((item) => item.title);
      expect(visibleTitles).toEqual(expect.arrayContaining([
        'Pay Filter Meets Minimum',
        'Pay Filter Overlaps Minimum',
        'Pay Filter Unknown'
      ]));
      expect(visibleTitles).not.toContain('Pay Filter Below Minimum');

      const readMatch = (title: string) => getDatabase().sqlite.prepare(`
        SELECT m.score, m.excluded, m.exclusion_reason AS exclusionReason,
          m.breakdown_json AS breakdownJson, m.scoring_version AS scoringVersion
        FROM job_matches m
        JOIN job_postings j ON j.id = m.job_posting_id
        WHERE j.title = ?
      `).get(title) as {
        score: number;
        excluded: number;
        exclusionReason: string | null;
        breakdownJson: string;
        scoringVersion: number;
      };

      const below = readMatch('Pay Filter Below Minimum');
      expect(below).toMatchObject({
        excluded: 1,
        exclusionReason: 'Hourly pay is below your minimum',
        scoringVersion: 17
      });
      expect(JSON.parse(below.breakdownJson).pay).toBe(0);

      const meets = readMatch('Pay Filter Meets Minimum');
      expect(meets).toMatchObject({ excluded: 0, scoringVersion: 17 });
      expect(JSON.parse(meets.breakdownJson).pay).toBe(10);

      const overlaps = readMatch('Pay Filter Overlaps Minimum');
      expect(overlaps).toMatchObject({ excluded: 0, scoringVersion: 17 });
      expect(JSON.parse(overlaps.breakdownJson).pay).toBe(9);

      const unknown = readMatch('Pay Filter Unknown');
      expect(unknown).toMatchObject({ excluded: 0, scoringVersion: 17 });
      expect(JSON.parse(unknown.breakdownJson)).not.toHaveProperty('pay');

      updateSearchPreferences({ ...getSearchPreferences(), minimumPayCents: null });
      expect(listJobs().some((item) => item.title === 'Pay Filter Below Minimum')).toBe(true);
    } finally {
      updateSearchPreferences({ ...getSearchPreferences(), minimumPayCents: null });
    }
  });
});

describe('geographic radius filtering', () => {
  it('recalculates matches using Census ZIP and city points and soft-scores unverified locations', () => {
    const original = getSearchPreferences();
    addManualJob({
      title: 'Geo Filter Nearby',
      employerName: 'Geo Test Employer',
      locationText: 'Eden Prairie, MN',
      url: 'https://example.com/jobs/geo-nearby'
    });
    addManualJob({
      title: 'Geo Filter Outside Radius',
      employerName: 'Geo Test Employer',
      locationText: 'Duluth, MN',
      url: 'https://example.com/jobs/geo-outside'
    });
    addManualJob({
      title: 'Geo Filter Unknown Location',
      employerName: 'Geo Test Employer',
      locationText: 'Des Moines, IA',
      url: 'https://example.com/jobs/geo-unknown'
    });

    try {
      updateSearchPreferences({
        ...original,
        locationLabel: 'Bloomington, MN',
        postalCode: '55420',
        radiusMiles: 25
      });

      getDatabase().sqlite.prepare(`
        UPDATE job_matches SET excluded = 0, exclusion_reason = NULL, scoring_version = 2
        WHERE job_posting_id = (SELECT id FROM job_postings WHERE title = ?)
      `).run('Geo Filter Outside Radius');

      const visible = listJobs();
      const nearby = visible.find((job) => job.title === 'Geo Filter Nearby');
      expect(nearby?.distanceMiles).not.toBeNull();
      expect(nearby?.distanceMiles).toBeLessThanOrEqual(25);
      expect(visible.some((job) => job.title === 'Geo Filter Unknown Location')).toBe(true);
      expect(visible.some((job) => job.title === 'Geo Filter Outside Radius')).toBe(false);

      const readExclusion = (title: string) => getDatabase().sqlite.prepare(`
        SELECT m.excluded, m.exclusion_reason AS exclusionReason, m.scoring_version AS scoringVersion
        FROM job_matches m
        JOIN job_postings j ON j.id = m.job_posting_id
        WHERE j.title = ?
      `).get(title) as {
        excluded: number;
        exclusionReason: string | null;
        scoringVersion: number;
      };

      expect(readExclusion('Geo Filter Outside Radius')).toEqual({
        excluded: 1,
        exclusionReason: 'Outside your search radius',
        scoringVersion: 17
      });
      expect(readExclusion('Geo Filter Unknown Location')).toEqual({
        excluded: 0,
        exclusionReason: null,
        scoringVersion: 17
      });

      updateSearchPreferences({ ...getSearchPreferences(), radiusMiles: 150 });
      expect(listJobs().some((job) => job.title === 'Geo Filter Outside Radius')).toBe(true);
    } finally {
      updateSearchPreferences(original);
    }
  });
});


describe('workspace deletion during an active search', () => {
  it('does not write results from a deleted owner into a reinitialized workspace', async () => {
    const client = getDatabase().sqlite;
    deleteWorkspaceData();
    await createOwner('initial-owner-password');
    addSource({
      kind: 'greenhouse',
      displayName: 'Deletion Race Employer',
      identifier: 'deletion-race-employer'
    });
    approveTestSource(listSources().find((source) => source.identifier === 'deletion-race-employer')!.id);

    let markFetchStarted!: () => void;
    let releaseResponse!: (response: Response) => void;
    const fetchStarted = new Promise<void>((resolve) => { markFetchStarted = resolve; });
    const pendingResponse = new Promise<Response>((resolve) => { releaseResponse = resolve; });
    vi.stubGlobal('fetch', vi.fn(() => {
      markFetchStarted();
      return pendingResponse;
    }));

    try {
      const search = runSearch();
      await fetchStarted;
      deleteWorkspaceData();
      await createOwner('recreated-owner-password');
      releaseResponse(new Response(JSON.stringify({
        jobs: [{
          id: 10001,
          title: 'Stale Owner Job',
          absolute_url: 'https://boards.greenhouse.io/deletion-race-employer/jobs/10001',
          location: { name: 'Minneapolis, MN' }
        }]
      }), { status: 200, headers: { 'content-type': 'application/json' } }));

      await expect(search).resolves.toMatchObject({ status: 'cancelled' });
      expect(client.prepare('SELECT COUNT(*) AS count FROM job_postings').get()).toEqual({ count: 0 });
      expect(client.prepare('SELECT COUNT(*) AS count FROM search_runs').get()).toEqual({ count: 0 });
      expect(client.prepare('SELECT COUNT(*) AS count FROM source_configurations').get()).toEqual({ count: 0 });
      expect(client.prepare('SELECT COUNT(*) AS count FROM owners').get()).toEqual({ count: 1 });
    } finally {
      vi.unstubAllGlobals();
      deleteWorkspaceData();
    }
  });
});


describe('job match feedback calibration', () => {
  it('reports precision among explicitly labeled top-ranked postings and tracks label coverage', () => {
    const jobs = [
      { title: 'Calibration Saved Positive', state: 'saved' as const, score: 100 },
      { title: 'Calibration Applied Positive', state: 'applied' as const, score: 99 },
      { title: 'Calibration Hidden Negative', state: 'hidden' as const, score: 98 },
      { title: 'Calibration Seen Unlabeled', state: 'seen' as const, score: 97 },
      { title: 'Calibration Unknown Unlabeled', state: null, score: 96 }
    ];
    for (const [index, item] of jobs.entries()) {
      const { id } = addManualJob({
        title: item.title,
        employerName: 'Calibration Test Employer',
        locationText: 'Bloomington, MN',
        url: 'https://example.com/calibration/' + index
      });
      if (item.state) updateDisposition(id, item.state);
      getDatabase().sqlite.prepare('UPDATE job_matches SET score = ?, excluded = 0 WHERE job_posting_id = ?')
        .run(item.score, id);
    }

    const calibration = getAnalyticsSnapshot().matchingCalibration;
    const topFive = calibration.atK.find((item) => item.k === 5);
    expect(topFive).toMatchObject({
      k: 5,
      positive: 2,
      negative: 1,
      judged: 3,
      precisionAtK: 2 / 3,
      labelCoverage: 3 / 5
    });
    expect(calibration.totalLabels).toBeGreaterThanOrEqual(3);
    expect(calibration.ready).toBe(false);
    expect(calibration.note).toContain('at least 10');
  });
});


describe('FTS5 job search index', () => {
  it('finds inserted postings and reflects title and description updates', () => {
    addManualJob({
      title: 'FTS Search Index Specialist',
      employerName: 'FTS Search Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/fts-index-specialist',
      descriptionText: 'Works with Kubernetes cluster operations and deployment automation.'
    });
    const search = (query: string) => searchJobs({
      query,
      location: '',
      employmentType: '',
      workArrangement: '',
      sourceId: '',
      postedWithinDays: null,
      sort: 'relevance',
      page: 1,
      pageSize: 20
    });
    expect(search('kubernetes deployment').jobs.some((item) => item.title === 'FTS Search Index Specialist')).toBe(true);

    addManualJob({
      title: 'FTS Search Index Specialist',
      employerName: 'FTS Search Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/fts-index-specialist',
      descriptionText: 'PostgreSQL database administration and query optimization.'
    });
    expect(search('kubernetes deployment').jobs.some((item) => item.title === 'FTS Search Index Specialist')).toBe(false);
    expect(search('postgresql optimization').jobs.some((item) => item.title === 'FTS Search Index Specialist')).toBe(true);
  });
});

describe('reference currency rates', () => {
  it('validates and caches the USD conversion factors from reference rates', async () => {
    const codes = ['AED','AUD','BGN','BRL','CAD','CHF','CNY','CZK','DKK','EUR','GBP','HKD',
      'HUF','IDR','ILS','INR','ISK','JPY','KRW','MXN','NOK','NZD','PLN','RON','SEK'];
    const payload = codes.map((quote) => ({
      date: '2026-11-13',
      base: 'USD',
      quote,
      rate: quote === 'CAD' ? 0.74 : quote === 'EUR' ? 0.92 : 1.1
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })));

    const status = await refreshExchangeRates(true);
    const rates = getUsdRates();
    expect(status.stale).toBe(false);
    expect(status.source).toContain('Frankfurter');
    expect(status.currencyCount).toBeGreaterThanOrEqual(26);
    expect(rates.USD).toBe(1);
    expect(rates.CAD).toBeCloseTo(1 / 0.74);
    expect(rates.EUR).toBeCloseTo(1 / 0.92);
  });
});


describe('personalized recommendation feedback and exposure', () => {
  it('deduplicates recommendation impressions, records clicks, and applies reason-specific feedback', () => {
    const job = addManualJob({
      title: 'Recommendation Feedback Test',
      employerName: 'Recommendation Test Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/recommendation-feedback',
      descriptionText: 'Customer support, troubleshooting, and Windows experience.'
    });
    const impression = {
      jobId: job.id,
      eventType: 'impression' as const,
      section: 'top-picks',
      position: 1,
      recommendationScore: 82
    };
    recordRecommendationEvents([impression, impression]);
    recordRecommendationEvents([{
      jobId: job.id,
      eventType: 'click',
      section: 'top-picks',
      position: 1,
      recommendationScore: 82
    }]);

    const counts = getDatabase().sqlite.prepare(`
      SELECT event_type AS eventType, COUNT(*) AS count
      FROM recommendation_events
      WHERE job_posting_id = ?
      GROUP BY event_type
    `).all(job.id);
    expect(counts).toEqual(expect.arrayContaining([
      { eventType: 'impression', count: 1 },
      { eventType: 'click', count: 1 }
    ]));

    expect(recordRecommendationFeedback(job.id, 'pay_too_low')).toBe(true);
    expect(getDatabase().sqlite.prepare(
      'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
    ).get(job.id)).toEqual({ state: 'hidden' });
    expect(getDatabase().sqlite.prepare(
      "SELECT feedback_reason AS feedbackReason FROM recommendation_events WHERE job_posting_id = ? AND event_type = 'feedback'"
    ).get(job.id)).toEqual({ feedbackReason: 'pay_too_low' });
  });

  it('returns recommendation sections from the merged indexed candidate pool', () => {
    const preferences = getSearchPreferences();
    try {
      updateSearchPreferences({
        ...preferences,
        searchQuery: 'Recommendation Candidate',
        targetTitles: ['Recommendation Candidate Specialist']
      });
      addManualJob({
        title: 'Recommendation Candidate Specialist',
        employerName: 'Recommendation Candidate Employer',
        locationText: 'Bloomington, MN',
        url: 'https://example.com/jobs/recommendation-candidate',
        descriptionText: 'Responsibilities include customer support, troubleshooting, and Windows administration. Full-time position.'
      });

      const suggestions = getSearchSuggestions();
      expect(suggestions).toHaveProperty('sections');
      expect(suggestions.sections.length).toBeGreaterThan(0);
      expect(suggestions.sections.flatMap((section) => section.jobs).length).toBeGreaterThan(0);
    } finally {
      updateSearchPreferences(preferences);
    }
  });
});

 
describe('government job visibility preference', () => {
  it('persists the toggle and filters government jobs from lists and search', () => {
    const previous = getSearchPreferences();
    const government = addManualJob({
      title: 'Government Library Assistant',
      employerName: 'City of Bloomington',
      locationText: 'Bloomington, MN',
      url: 'https://www.bloomingtonmn.gov/jobs/library-assistant'
    });
    addManualJob({
      title: 'Private Customer Support Associate',
      employerName: 'Private Example Company',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.example.com/customer-support'
    });
    const filters = {
      query: '', location: '', employmentType: '', workArrangement: '', sourceId: '',
      postedWithinDays: null, sort: 'newest' as const, page: 1, pageSize: 50
    };
    try {
      updateSearchPreferences({ ...previous, includeGovernmentJobs: false });
      expect(getSearchPreferences().includeGovernmentJobs).toBe(false);
      expect(searchJobs(filters).jobs.some((item) => item.id === government.id)).toBe(false);
      expect(listJobs(100).some((item) => item.id === government.id)).toBe(false);
      expect(searchJobs(filters).jobs.some((item) => item.employerName === 'Private Example Company')).toBe(true);
      updateSearchPreferences({ ...previous, includeGovernmentJobs: true });
      expect(getSearchPreferences().includeGovernmentJobs).toBe(true);
      expect(searchJobs(filters).jobs.some((item) => item.id === government.id)).toBe(true);
    } finally {
      updateSearchPreferences(previous);
    }
  });
});

 
describe('incremental job description updates', () => {
  it('keeps the same hash for unchanged descriptions and updates it when text changes', () => {
    const input = {
      title: 'Description Hash Test',
      employerName: 'Hash Test Employer',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.example.com/hash-test'
    };
    const job = addManualJob({ ...input, descriptionText: 'First version of the job description.' });
    const readHash = () => getDatabase().sqlite.prepare(
      'SELECT description_text AS descriptionText, description_hash AS descriptionHash FROM job_postings WHERE id = ?'
    ).get(job.id) as { descriptionText: string; descriptionHash: string };
    const first = readHash();
    expect(first.descriptionHash).toMatch(/^[a-f0-9]{64}$/);

    addManualJob({ ...input, descriptionText: 'First version of the job description.' });
    expect(readHash().descriptionHash).toBe(first.descriptionHash);

    addManualJob({ ...input, descriptionText: 'Updated duties and required qualifications.' });
    const updated = readHash();
    expect(updated.descriptionHash).not.toBe(first.descriptionHash);
    expect(updated.descriptionText).toContain('Updated duties');
  });
});

 
describe('conditional HTTP source caching', () => {
  it('sends ETag validators and reuses the persisted response after HTTP 304', async () => {
    const request = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [{ id: 'cached-job' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"jobs-v1"' }
      }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    vi.stubGlobal('fetch', request);
    const url = 'https://cache.integration.example/jobs?fixture=etag-v1';
    const first = await fetchJsonWithCache(url);
    const second = await fetchJsonWithCache(url);
    expect(first).toEqual({ jobs: [{ id: 'cached-job' }] });
    expect(second).toEqual(first);
    expect(request).toHaveBeenCalledTimes(2);
    const secondRequest = request.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(secondRequest.headers).get('If-None-Match')).toBe('"jobs-v1"');
  });
});

 
describe('adaptive host throttling', () => {
  it('persists a bounded host cooldown when a provider returns HTTP 429', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'rate limited' }),
      { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '30' } }
    )));
    await expect(fetchJsonWithCache('https://throttle.integration.example/jobs?fixture=429'))
      .rejects.toThrow('HTTP 429');
    const state = getDatabase().sqlite.prepare(
      'SELECT throttle_streak AS throttleStreak, cooldown_until AS cooldownUntil FROM source_http_host_limits WHERE host = ?'
    ).get('throttle.integration.example') as { throttleStreak: number; cooldownUntil: string };
    expect(state.throttleStreak).toBe(1);
    expect(Date.parse(state.cooldownUntil)).toBeGreaterThan(Date.now());
    expect(Date.parse(state.cooldownUntil)).toBeLessThanOrEqual(Date.now() + 900000);
  });
});


describe('resumable public-page crawl checkpoints', () => {
  it('replays staged postings after an interruption and acknowledges only after ingestion', async () => {
    const identifier = 'https://careers.recovery-example.net/jobs';
    const source = addSource({ kind: 'public_page', displayName: 'Checkpoint Recovery Fixture', identifier, enabled: true });
    approveTestSource(source.id);
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'UPDATE source_configurations SET enabled = 1, last_tested_at = ?, last_test_error = NULL WHERE id = ?'
    ).run(now, source.id);
    const job = {
      sourceJobId: 'recovery-requisition-1',
      title: 'Customer Support Associate',
      employerName: 'Recovery Fixture',
      locationText: 'Bloomington, MN',
      employmentType: 'fulltime',
      employmentRelationship: 'permanent',
      workArrangement: 'onsite',
      descriptionText: 'Support customers, document resolutions, and coordinate account requests.',
      postedAt: now,
      sourceUrl: identifier + '/customer-support-1',
      applyUrl: identifier + '/customer-support-1/apply'
    };
    const cursor = JSON.stringify({
      version: 2,
      phase: 'ready',
      host: new URL(identifier).hostname,
      pending: [],
      careerPages: [],
      pendingSitemaps: [],
      visitedSitemaps: [identifier + '/sitemap.xml'],
      updatedAt: now
    });
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, cursor_json, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(source.id, 'active', now, cursor, now);
    client.prepare('INSERT INTO source_crawl_checkpoint_jobs (source_configuration_id, source_job_id, job_json, updated_at) VALUES (?, ?, ?, ?)')
      .run(source.id, job.sourceJobId, JSON.stringify(job), now);

    const config = { id: source.id, kind: 'public_page' as const, displayName: 'Checkpoint Recovery Fixture', identifier, enabled: true };
    const interrupted = await collectPublicPageJobs(config);
    expect(interrupted.jobs).toEqual([job]);
    expect(interrupted.pagesFetched).toBe(0);

    const restarted = await collectPublicPageJobs(config);
    expect(restarted.jobs).toEqual([job]);
    expect(restarted.pagesFetched).toBe(0);

    const ingested = await runSearch({ sourceIds: [source.id] });
    expect(ingested.status).toBe('completed');
    expect(ingested.sourceResults[0]).toMatchObject({ sourceId: source.id, status: 'success', jobsStored: 1 });
    expect(acknowledgePublicPageCrawl(source.id)).toBe(false);
    expect(client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?').get(source.id))
      .toMatchObject({ cursorJson: null });
    expect(client.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?').get(source.id))
      .toMatchObject({ count: 0 });
  });
});

describe('cross-source near-duplicate ingestion', () => {
  it('merges highly similar postings across feeds but preserves separate requisitions within one feed', async () => {
    const feedA = addCustomFeed({
      displayName: 'Near Duplicate Feed A',
      feedUrl: 'https://feeds.neardedupe-a.integration.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.neardedupe-a.integration.net/terms',
      accessConfirmed: true
    });
    const feedB = addCustomFeed({
      displayName: 'Near Duplicate Feed B',
      feedUrl: 'https://feeds.neardedupe-b.integration.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.neardedupe-b.integration.net/terms',
      accessConfirmed: true
    });
    const feedC = addCustomFeed({
      displayName: 'Distinct Requisition Feed',
      feedUrl: 'https://feeds.neardedupe-c.integration.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.neardedupe-c.integration.net/terms',
      accessConfirmed: true
    });
    const sharedDescription = 'Join the store fulfillment team to assist customers, prepare online orders, restock merchandise, maintain accurate inventory, operate point-of-sale systems, and coordinate daily store operations. Support teammates while following safety procedures and delivering reliable customer service.';
    const distinctDescription = 'Lead evening warehouse operations, assign shift duties, reconcile inbound freight, coordinate dispatch priorities, maintain safety logs, and coach distribution associates through daily performance reviews.';
    const payloads = new Map<string, unknown>([
      [feedA.feedUrl, { items: [{
        id: 'store-associate-a',
        title: 'Store Fulfillment Associate',
        employer: 'Maxer Near Dedupe Retail Corporation',
        location: 'Bloomington, MN',
        employment_type: 'Full-time',
        content_text: sharedDescription,
        url: 'https://jobs.maxer-near-dedupe.example/jobs/store-associate-a'
      }] }],
      [feedB.feedUrl, { items: [{
        id: 'store-associate-b',
        title: 'Store Fulfillment Assoc.',
        employer: 'MAXER NEAR DEDUPE RETAIL, Inc.',
        location: 'Bloomington, MN',
        employment_type: 'Full-time',
        content_text: sharedDescription,
        url: 'https://jobs.maxer-near-dedupe.example/jobs/store-associate-b'
      }] }],
      [feedC.feedUrl, { items: [
        {
          id: 'warehouse-lead-1',
          title: 'Warehouse Team Lead',
          employer: 'Maxer Near Dedupe Retail LLC',
          location: 'Bloomington, MN',
          employment_type: 'Full-time',
          content_text: distinctDescription,
          url: 'https://jobs.maxer-near-dedupe.example/jobs/warehouse-lead-1'
        },
        {
          id: 'warehouse-lead-2',
          title: 'Warehouse Team Lead',
          employer: 'Maxer Near Dedupe Retail LLC',
          location: 'Bloomington, MN',
          employment_type: 'Full-time',
          content_text: distinctDescription,
          url: 'https://jobs.maxer-near-dedupe.example/jobs/warehouse-lead-2'
        }
      ] }]
    ]);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const key = input instanceof Request ? input.url : String(input);
      const payload = [...payloads].find(([url]) => key.startsWith(url))?.[1] ?? { items: [] };
      return new Response(JSON.stringify(payload) ?? '{}', { status: 200, headers: { 'content-type': 'application/feed+json' } });
    }));

    const checkedAt = new Date().toISOString();
    for (const [feed, jobCount] of [[feedA, 1], [feedB, 1], [feedC, 2]] as const) {
      recordCustomFeedCheck(feed.id, { checkedAt, jobCount, error: null });
      expect(updateCustomFeed(feed.id, { enabled: true })).toBe(true);
    }

    const first = await runSearch({ sourceIds: [feedA.id] });
    const second = await runSearch({ sourceIds: [feedB.id] });
    const separate = await runSearch({ sourceIds: [feedC.id] });
    expect(first.status).toBe('completed');
    expect(second.status).toBe('completed');
    expect(separate.status).toBe('completed');

    const client = getDatabase().sqlite;
    const rows = client.prepare("SELECT id, title FROM job_postings WHERE employer_name LIKE 'Maxer Near Dedupe Retail%'").all() as Array<{ id: string; title: string }>;
    expect(rows).toHaveLength(3);
    const crossFeedRecords = client.prepare('SELECT job_posting_id AS jobPostingId FROM custom_feed_job_records WHERE feed_id IN (?, ?) ORDER BY feed_id')
      .all(feedA.id, feedB.id) as Array<{ jobPostingId: string }>;
    expect(crossFeedRecords).toHaveLength(2);
    expect(crossFeedRecords[0]?.jobPostingId).toBe(crossFeedRecords[1]?.jobPostingId);
    const distinctRecords = client.prepare('SELECT DISTINCT job_posting_id AS jobPostingId FROM custom_feed_job_records WHERE feed_id = ?')
      .all(feedC.id) as Array<{ jobPostingId: string }>;
    expect(distinctRecords).toHaveLength(2);
  });

  it('does not merge near matches with different locations, employment types, arrangements, or role titles', async () => {
    const fixtures = [
      { key: 'base', title: 'Retail Customer Service Associate', employer: 'Northstar Retail LLC', location: 'Minneapolis, MN', type: 'Full-time', arrangement: 'On-site', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a clean customer area throughout each shift.' },
      { key: 'near', title: 'Retail Customer Service Assoc.', employer: 'NORTHSTAR RETAIL, Inc.', location: 'Minneapolis, MN', type: 'Full-time', arrangement: 'On-site', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a tidy customer area throughout each shift.' },
      { key: 'location', title: 'Retail Customer Service Associate', employer: 'Northstar Retail Corporation', location: 'Saint Paul, MN', type: 'Full-time', arrangement: 'On-site', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a clean customer area throughout each shift.' },
      { key: 'type', title: 'Retail Customer Service Associate', employer: 'Northstar Retail Inc.', location: 'Minneapolis, MN', type: 'Part-time', arrangement: 'On-site', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a clean customer area throughout each shift.' },
      { key: 'arrangement', title: 'Retail Customer Service Associate', employer: 'Northstar Retail LLC', location: 'Minneapolis, MN', type: 'Full-time', arrangement: 'Remote', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a clean customer area throughout each shift.' },
      { key: 'title', title: 'Retail Store Manager', employer: 'Northstar Retail LLC', location: 'Minneapolis, MN', type: 'Full-time', arrangement: 'On-site', description: 'Welcome shoppers, answer product questions, process purchases, resolve service issues, restock shelves, and maintain a clean customer area throughout each shift.' }
    ];
    const feeds = fixtures.map((fixture) => addCustomFeed({
      displayName: 'Dedup Accuracy ' + fixture.key,
      feedUrl: 'https://feeds.dedup-accuracy-' + fixture.key + '.integration.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.dedup-accuracy-' + fixture.key + '.integration.net/terms',
      accessConfirmed: true
    }));
    const payloads = new Map(feeds.map((feed, index) => {
      const fixture = fixtures[index]!;
      return [feed.feedUrl, { items: [{
        id: 'dedup-' + fixture.key,
        title: fixture.title,
        employer: fixture.employer,
        location: fixture.location,
        employment_type: fixture.type,
        work_arrangement: fixture.arrangement,
        content_text: fixture.description,
        url: 'https://jobs.northstar-retail.example/' + fixture.key
      }] }];
    }));
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const key = input instanceof Request ? input.url : String(input);
      const payload = [...payloads].find(([url]) => key.startsWith(url))?.[1] ?? { items: [] };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/feed+json' } });
    }));
    const checkedAt = new Date().toISOString();
    for (const feed of feeds) {
      recordCustomFeedCheck(feed.id, { checkedAt, jobCount: 1, error: null });
      expect(updateCustomFeed(feed.id, { enabled: true })).toBe(true);
    }
    for (const feed of feeds) {
      const result = await runSearch({ sourceIds: [feed.id] });
      expect(result.status).toBe('completed');
    }
    const records = getDatabase().sqlite.prepare(`
      SELECT f.display_name AS feedName, r.job_posting_id AS jobId
      FROM custom_feed_job_records r
      JOIN custom_feeds f ON f.id = r.feed_id
      WHERE f.display_name LIKE 'Dedup Accuracy %'
      ORDER BY f.display_name
    `).all() as Array<{ feedName: string; jobId: string }>;
    expect(records).toHaveLength(6);
    const byKey = new Map(records.map((record) => [record.feedName.replace('Dedup Accuracy ', ''), record.jobId]));
    expect(byKey.get('base')).toBe(byKey.get('near'));
    for (const key of ['location', 'type', 'arrangement', 'title']) {
      expect(byKey.get(key)).not.toBe(byKey.get('base'));
    }
    const distinct = getDatabase().sqlite.prepare(`
      SELECT COUNT(DISTINCT job_posting_id) AS count
      FROM custom_feed_job_records r
      JOIN custom_feeds f ON f.id = r.feed_id
      WHERE f.display_name LIKE 'Dedup Accuracy %'
    `).get() as { count: number };
    expect(distinct.count).toBe(5);
  });

  it('removes empty identity clusters when an existing source posting changes identity', async () => {
    const feed = addCustomFeed({
      displayName: 'Identity Cluster Lifecycle Feed',
      feedUrl: 'https://feeds.identity-lifecycle.integration.net/jobs.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.identity-lifecycle.integration.net/terms',
      accessConfirmed: true
    });
    saveCustomFeedPermissions(feed.id, feed.permissions.map((item) => ({ ...item, usesDefault: false, allowed: true })));

    let posting = {
      title: 'Customer Support Associate',
      employer: 'Identity Lifecycle Employer',
      location: 'Bloomington, MN'
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const key = input instanceof Request ? input.url : String(input);
      const payload = key.startsWith(feed.feedUrl) ? {
        items: [{
          id: 'identity-lifecycle-posting-1',
          title: posting.title,
          employer: posting.employer,
          location: posting.location,
          content_text: 'Assist customers, resolve service issues, and maintain accurate records.',
          url: 'https://jobs.identity-lifecycle.example/jobs/posting-1'
        }]
      } : { items: [] };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/feed+json' } });
    }));

    recordCustomFeedCheck(feed.id, { checkedAt: new Date().toISOString(), jobCount: 1, error: null });
    expect(updateCustomFeed(feed.id, { enabled: true })).toBe(true);
    try {
      const first = await runSearch({ sourceIds: [feed.id] });
      expect(first.status).toBe('completed');

      const client = getDatabase().sqlite;
      const record = client.prepare(`
        SELECT job_posting_id AS jobPostingId
        FROM custom_feed_job_records
        WHERE feed_id = ? AND source_job_id = ?
      `).get(feed.id, 'identity-lifecycle-posting-1') as { jobPostingId: string } | undefined;
      expect(record).toBeDefined();
      const originalCluster = client.prepare(`
        SELECT cluster.cluster_key AS clusterKey, cluster.member_count AS memberCount
        FROM job_identity_cluster_members member
        JOIN job_identity_clusters cluster ON cluster.cluster_key = member.cluster_key
        WHERE member.job_posting_id = ?
      `).get(record!.jobPostingId) as { clusterKey: string; memberCount: number } | undefined;
      expect(originalCluster).toMatchObject({ memberCount: 1 });

      posting = {
        title: 'Operations Coordinator',
        employer: 'Identity Lifecycle Services',
        location: 'Eden Prairie, MN'
      };
      const second = await runSearch({ sourceIds: [feed.id] });
      expect(second.status).toBe('completed');

      const movedCluster = client.prepare(`
        SELECT cluster.cluster_key AS clusterKey,
          cluster.member_count AS memberCount,
          cluster.canonical_job_posting_id AS canonicalJobPostingId
        FROM job_identity_cluster_members member
        JOIN job_identity_clusters cluster ON cluster.cluster_key = member.cluster_key
        WHERE member.job_posting_id = ?
      `).get(record!.jobPostingId) as {
        clusterKey: string;
        memberCount: number;
        canonicalJobPostingId: string;
      } | undefined;
      expect(movedCluster).toMatchObject({
        memberCount: 1,
        canonicalJobPostingId: record!.jobPostingId
      });
      expect(movedCluster?.clusterKey).not.toBe(originalCluster?.clusterKey);
      expect(client.prepare('SELECT 1 FROM job_identity_clusters WHERE cluster_key = ?')
        .get(originalCluster!.clusterKey)).toBeUndefined();
    } finally {
      updateCustomFeed(feed.id, { enabled: false });
    }
  });

  it('uses the indexed employer/location lookup for a 50,000-posting deduplication fixture', () => {
    const client = getDatabase().sqlite;
    const timestamp = new Date().toISOString();
    const insertPosting = client.prepare(`
      INSERT INTO job_postings (
        id, canonical_key, title, employer_name, location_text,
        employment_type, work_arrangement, description_text, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, 'fulltime', 'onsite', ?, ?, ?)
    `);
    const insertSignature = client.prepare(`
      INSERT INTO job_posting_dedup_signatures (
        job_posting_id, employer_key, title_key, location_key,
        title_tokens_json, description_tokens_json, description_hash, updated_at
      ) VALUES (?, 'northstar retail', 'store associate', 'minneapolis mn',
        '["store","associate"]', '["inventory","customer","service","retail"]', NULL, ?)
    `);
    client.transaction(() => {
      for (let index = 0; index < 50000; index++) {
        const id = 'dedup-scale-' + index;
        insertPosting.run(
          id,
          'dedup-scale-key-' + index,
          'Store Associate ' + index,
          'Northstar Retail',
          'Minneapolis, MN',
          'Assist customers and maintain store inventory.',
          timestamp,
          timestamp
        );
        insertSignature.run(id, timestamp);
      }
    })();

    const plan = client.prepare(`
      EXPLAIN QUERY PLAN
      SELECT p.id
      FROM job_posting_dedup_signatures s
      JOIN job_postings p ON p.id = s.job_posting_id
      WHERE s.employer_key = ? AND (s.location_key = ? OR s.location_key = '')
      ORDER BY s.updated_at DESC
      LIMIT 500
    `).all('northstar retail', 'minneapolis mn') as Array<{ detail: string }>;
    expect(plan.some((step) => step.detail.includes('job_posting_dedup_lookup_idx'))).toBe(true);

    const startedAt = Date.now();
    const candidates = client.prepare(`
      SELECT p.id
      FROM job_posting_dedup_signatures s
      JOIN job_postings p ON p.id = s.job_posting_id
      WHERE s.employer_key = ? AND (s.location_key = ? OR s.location_key = '')
      ORDER BY s.updated_at DESC
      LIMIT 500
    `).all('northstar retail', 'minneapolis mn');
    expect(candidates).toHaveLength(500);
    expect(Date.now() - startedAt).toBeLessThan(2000);
  }, 30000);
});
