import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication, getSearchPreferences, listApplications, searchJobs, updateDisposition, type JobSearchFilters } from './jobs.js';
import { addCustomFeed } from './custom-feeds.js';
import { createSearchPreset, deleteSearchPreset, loadSearchPreset } from './search-presets.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
let firstJobId = '';
let secondJobId = '';
let lastPageJobId = '';
let customFeedId = '';
let closedJobId = '';

const filters = (overrides: Partial<JobSearchFilters> = {}): JobSearchFilters => ({
  query: '',
  location: '',
  employmentType: '',
  workArrangement: '',
  sourceId: '',
  postedWithinDays: null,
  sort: 'relevance',
  page: 1,
  pageSize: 20,
  ...overrides
});

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-search-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;

  firstJobId = addManualJob({
    title: 'Customer Support Specialist',
    employerName: 'Aster Services',
    locationText: 'Minneapolis, MN',
    url: 'https://example.com/aster',
    descriptionText: 'Customer support and account assistance.'
  }).id;
  secondJobId = addManualJob({
    title: 'Warehouse Associate',
    employerName: 'Beacon Logistics',
    locationText: 'Bloomington, MN',
    url: 'https://example.com/beacon',
    descriptionText: 'Full-time warehouse operations.'
  }).id;

  client.prepare("UPDATE job_postings SET employment_type = 'fulltime', work_arrangement = 'onsite', posted_at = ? WHERE id = ?")
    .run(new Date().toISOString(), firstJobId);
  client.prepare("UPDATE job_postings SET employment_type = 'parttime', work_arrangement = 'hybrid', posted_at = ? WHERE id = ?")
    .run(new Date().toISOString(), secondJobId);
  closedJobId = addManualJob({
    title: 'Closed Customer Support Specialist', employerName: 'Closed Employer', locationText: 'Minneapolis, MN',
    url: 'https://example.com/closed', descriptionText: 'Customer support role that is no longer available.'
  }).id;
  client.prepare("UPDATE job_postings SET status = 'closed' WHERE id = ?").run(closedJobId);

  const feed = addCustomFeed({
    displayName: 'Aster Custom Feed',
    feedUrl: 'https://feeds.aster.example.net/jobs.json',
    feedFormat: 'json',
    permissionBasis: 'terms_of_service',
    termsUrl: 'https://feeds.aster.example.net/terms',
    accessConfirmed: true
  });
  customFeedId = feed.id;
  client.prepare('INSERT INTO custom_feed_job_records (id, feed_id, job_posting_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('aster-feed-record', feed.id, firstJobId, 'aster-support-1', 'https://jobs.aster.example.net/roles/support', 'https://jobs.aster.example.net/roles/support/apply', new Date().toISOString());
  client.prepare('UPDATE job_postings SET manual_url = NULL WHERE id = ?').run(firstJobId);
  createApplication(firstJobId);

  for (let index = 1; index <= 9; index++) {
    const created = addManualJob({
      title: 'Office Support Assistant ' + index,
      employerName: 'Cinder Logistics ' + String(index).padStart(2, '0'),
      locationText: 'Minneapolis, MN',
      url: 'https://example.com/cinder-' + index,
      descriptionText: 'Office support and scheduling.'
    });
    if (index === 9) lastPageJobId = created.id;
  }
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('unified job search', () => {
  it('combines keyword, location, employment type, and work-arrangement filters', () => {
    const result = searchJobs(filters({
      query: 'customer support',
      location: 'Minneapolis',
      employmentType: 'fulltime',
      workArrangement: 'onsite'
    }));

    expect(result.total).toBe(1);
    expect(result.jobs.map((job) => job.id)).toEqual([firstJobId]);
    expect(result.jobs.some((job) => job.id === closedJobId)).toBe(false);
  });

  it('sorts consistently and paginates without repeating results', () => {
    const firstPage = searchJobs(filters({ sort: 'company', page: 1, pageSize: 10 }));
    const secondPage = searchJobs(filters({ sort: 'company', page: 2, pageSize: 10 }));

    expect(firstPage.total).toBe(11);
    expect(firstPage.pageCount).toBe(2);
    expect(firstPage.jobs).toHaveLength(10);
    expect(firstPage.jobs[0]?.id).toBe(firstJobId);
    expect(secondPage.jobs.map((job) => job.id)).toEqual([lastPageJobId]);
    expect(firstPage.jobs.some((job) => job.id === lastPageJobId)).toBe(false);
  });

  it('filters the saved-jobs view and excludes closed postings', () => {
    updateDisposition(secondJobId, 'saved');
    const result = searchJobs(filters({ savedOnly: true }), false);
    expect(result.jobs.map((job) => job.id).sort()).toEqual([firstJobId, secondJobId].sort());
    expect(result.jobs.some((job) => job.id === closedJobId)).toBe(false);
  });

  it('loads filter presets without overwriting workspace matching preferences', () => {
    const before = getSearchPreferences();
    const preset = createSearchPreset('Filter isolation test', { query: 'support', location: 'Minneapolis', savedOnly: true }, {
      ...before, searchQuery: 'do not overwrite', locationLabel: 'Preset location', radiusMiles: 7
    });
    const loaded = loadSearchPreset(preset.id);
    expect(loaded.filters).toMatchObject({ query: 'support', location: 'Minneapolis', savedOnly: true });
    expect(getSearchPreferences()).toEqual(before);
    expect(deleteSearchPreset(preset.id)).toBe(true);
    expect(deleteSearchPreset(preset.id)).toBe(false);
  });

  it('returns each posting at most once for every supported sort', () => {
    for (const sort of ['relevance', 'newest', 'oldest', 'company', 'recently_seen'] as const) {
      const result = searchJobs(filters({ sort, pageSize: 50 }), false);
      expect(new Set(result.jobs.map((job) => job.id)).size).toBe(result.jobs.length);
    }
  });
  it('filters listings by custom feed provenance and exposes the feed name', () => {
    const result = searchJobs(filters({ sourceId: customFeedId }));
    expect(result.total).toBe(1);
    expect(result.jobs[0]?.id).toBe(firstJobId);
    expect(result.jobs[0]?.sourceNames).toContain('Aster Custom Feed');
  });

  it('preserves custom feed posting and application links', () => {
    const result = searchJobs(filters({ sourceId: customFeedId }));
    expect(result.jobs[0]?.sourceUrl).toBe('https://jobs.aster.example.net/roles/support');
    expect(result.jobs[0]?.applyUrl).toBe('https://jobs.aster.example.net/roles/support/apply');
    expect(listApplications()[0]?.postingUrl).toBe('https://jobs.aster.example.net/roles/support');
  });

  it('blends indexed local semantic similarity into the explainable match score', () => {
    const client = getDatabase().sqlite;
    const before = searchJobs(filters({ query: 'customer support' }), false).jobs.find((job) => job.id === firstJobId);
    if (!before || before.score === null) throw new Error('Expected a scored customer-support job.');
    const vector = Buffer.alloc(768 * 4);
    vector.writeFloatLE(1, 0);
    const timestamp = new Date().toISOString();
    client.prepare('INSERT INTO recommendation_profile_embeddings (id, model_id, dimensions, embedding, profile_hash, embedded_at) VALUES (1, ?, 768, ?, ?, ?)')
      .run('nomic-embed-text-v1.5:layernorm-matryoshka-v2', vector, 'test-profile', timestamp);
    client.prepare('INSERT INTO recommendation_job_embeddings (job_posting_id, model_id, dimensions, embedding, content_hash, embedded_at) VALUES (?, ?, 768, ?, ?, ?)')
      .run(firstJobId, 'nomic-embed-text-v1.5:layernorm-matryoshka-v2', vector, 'test-job', timestamp);

    try {
      const matched = searchJobs(filters({ query: 'customer support' }), false).jobs.find((job) => job.id === firstJobId);
      expect(matched?.semanticSimilarity).toBeCloseTo(1);
      expect(matched?.score).toBe(Math.round(before.score * 0.85 + 15));
      expect(JSON.parse(matched?.breakdownJson ?? '{}')).toMatchObject({ 'signal:semantic': 100 });
      expect(JSON.parse(matched?.reasonsJson ?? '[]')).toContain(
        'Local semantic relevance: 100% similarity to your confirmed profile and search preferences'
      );

      client.prepare('UPDATE preferences SET recommendation_semantic_enabled = 0 WHERE id = 1').run();
      const disabled = searchJobs(filters({ query: 'customer support' }), false).jobs.find((job) => job.id === firstJobId);
      expect(disabled?.semanticSimilarity).toBeNull();
      expect(disabled?.score).toBe(before.score);
    } finally {
      client.prepare('UPDATE preferences SET recommendation_semantic_enabled = 1 WHERE id = 1').run();
      client.prepare('DELETE FROM recommendation_profile_embeddings WHERE id = 1').run();
      client.prepare('DELETE FROM recommendation_job_embeddings WHERE job_posting_id = ?').run(firstJobId);
    }
  });

  it('clamps invalid page sizes and pages to supported bounds', () => {
    const result = searchJobs(filters({ page: 999, pageSize: 999 }));
    expect(result.pageSize).toBe(20);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(1);
  });
});
