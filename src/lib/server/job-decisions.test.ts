import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob } from './jobs.js';
import { listJobDecisionWorkspace, recordJobDecision } from './job-decisions.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-decisions-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec(
    'DELETE FROM job_decision_events; DELETE FROM applications; DELETE FROM job_dispositions; ' +
    'DELETE FROM recommendation_outcomes; DELETE FROM progress_events; DELETE FROM progress_achievements; ' +
    'DELETE FROM audit_events; DELETE FROM job_postings;'
  );
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function createJob() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  return addManualJob({
    title: 'Support Specialist',
    employerName: 'Decision Fixture ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix,
    descriptionText: 'Requirements: Customer support and accurate documentation.'
  });
}

describe('job decision workspace', () => {
  it('records append-only decisions and preserves their reasons in newest-first history', () => {
    const job = createJob();
    recordJobDecision(job.id, 'interested', 'Strong role match');
    recordJobDecision(job.id, 'revisit', 'Check the schedule with the employer');
    recordJobDecision(job.id, 'pass', 'Pay range is below my minimum');

    const item = listJobDecisionWorkspace().find((candidate) => candidate.id === job.id);
    expect(item?.decision).toBe('pass');
    expect(item?.decisionReason).toBe('Pay range is below my minimum');
    expect(item?.history.map((event) => event.decision)).toEqual(['pass', 'revisit', 'interested']);
    expect(item?.history.map((event) => event.reason)).toEqual([
      'Pay range is below my minimum',
      'Check the schedule with the employer',
      'Strong role match'
    ]);
    expect(getDatabase().sqlite.prepare(
      'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
    ).get(job.id)).toEqual({ state: 'hidden' });
  });

  it('orders decision events by insertion sequence when timestamps are identical', () => {
    const job = createJob();
    recordJobDecision(job.id, 'interested', 'Strong role match');
    recordJobDecision(job.id, 'revisit', 'Check the schedule');
    recordJobDecision(job.id, 'pass', 'Pay is below my minimum');

    getDatabase().sqlite.prepare(
      'UPDATE job_decision_events SET created_at = ? WHERE job_posting_id = ?'
    ).run('2026-12-07T12:00:00.000Z', job.id);

    const item = listJobDecisionWorkspace().find((candidate) => candidate.id === job.id);
    expect(item?.decision).toBe('pass');
    expect(item?.history.map((event) => event.decision)).toEqual(['pass', 'revisit', 'interested']);
  });

  it('creates or reuses an application tracker for the apply decision without submitting it', () => {
    const job = createJob();
    const first = recordJobDecision(job.id, 'apply', 'Worth preparing an application');
    const second = recordJobDecision(job.id, 'apply', 'Ready to start preparation');

    expect(first?.applicationId).toBeTruthy();
    expect(second?.applicationId).toBe(first?.applicationId);
    expect(getDatabase().sqlite.prepare(
      'SELECT status FROM applications WHERE job_posting_id = ?'
    ).get(job.id)).toEqual({ status: 'saved' });
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM job_decision_events WHERE job_posting_id = ?'
    ).get(job.id)).toEqual({ count: 2 });
  });

  it('maps existing dispositions when a posting has no new decision history', () => {
    const job = createJob();
    getDatabase().sqlite.prepare(
      'INSERT INTO job_dispositions (id, job_posting_id, state, updated_at) VALUES (?, ?, ?, ?)'
    ).run(randomUUID(), job.id, 'saved', new Date().toISOString());

    const item = listJobDecisionWorkspace().find((candidate) => candidate.id === job.id);
    expect(item?.decision).toBe('interested');
    expect(item?.history).toEqual([]);
  });

  it('rejects missing job records without creating a history event', () => {
    expect(recordJobDecision(randomUUID(), 'interested', 'Unknown job')).toBeNull();
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM job_decision_events'
    ).get()).toEqual({ count: 0 });
  });

  it('trims and bounds saved decision reasons', () => {
    const job = createJob();
    recordJobDecision(job.id, 'interested', '  ' + 'x'.repeat(600) + '  ');
    const row = getDatabase().sqlite.prepare(
      'SELECT reason FROM job_decision_events WHERE job_posting_id = ?'
    ).get(job.id) as { reason: string };
    expect(row.reason).toHaveLength(500);
  });
});
