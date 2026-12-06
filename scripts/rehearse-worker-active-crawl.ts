import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner } from '../src/lib/server/auth.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { getDatabaseEncryptionKey } from '../src/lib/server/db/database-crypto.js';
import { addSource } from '../src/lib/server/jobs.js';
import { saveSourceAccessPolicy, getSourceAccessPolicy } from '../src/lib/server/source-access.js';
import { updateSearchSchedule } from '../src/lib/server/scheduler.js';

interface WorkerProcess {
  child: ChildProcessWithoutNullStreams;
  stdout: string;
  stderr: string;
}

const root = mkdtempSync(join(tmpdir(), 'maxer-active-crawl-crash-'));
const dataDirectory = join(root, 'data');
const blockFile = join(root, 'block-request');
const markerFile = join(root, 'request-started');
const requestLogFile = join(root, 'request-log.ndjson');
const fixtureHost = 'active-crawl-fixture-example.com';
const fixtureUrl = 'https://' + fixtureHost + '/careers';
const jobUrl = 'https://' + fixtureHost + '/jobs/store-associate-1';
const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
const databaseKey = getDatabaseEncryptionKey();
const workers: WorkerProcess[] = [];
let database: Database.Database | undefined;

function startWorker(): WorkerProcess {
  const child = spawn(process.execPath, [
    '--import', 'tsx',
    '--import', './scripts/test-public-page-http-preload.mjs',
    'src/lib/server/worker.ts'
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      MAXER_DATA_DIR: dataDirectory,
      ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey.toString('hex') } : {}),
      MAXER_TEST_PUBLIC_PAGE_HOST: fixtureHost,
      MAXER_TEST_PUBLIC_PAGE_MARKER: markerFile,
      MAXER_TEST_PUBLIC_PAGE_BLOCK_FILE: blockFile,
      MAXER_TEST_PUBLIC_PAGE_REQUEST_LOG: requestLogFile,
      MAXER_TEST_PUBLIC_PAGE_TRACE: '1',
      MAXER_SKIP_STARTUP_RECOMMENDATION_BOOTSTRAP: '1',
      MAXER_SOURCE_CRAWL_SPACING_MS: '1000',
      MAXER_SOURCE_WORKER_CONCURRENCY: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const worker: WorkerProcess = { child, stdout: '', stderr: '' };
  child.stdout.setEncoding('utf8').on('data', (value: string) => { worker.stdout += value; });
  child.stderr.setEncoding('utf8').on('data', (value: string) => { worker.stderr += value; });
  child.on('error', (error) => { worker.stderr += error.message; });
  workers.push(worker);
  return worker;
}

async function waitFor(
  worker: WorkerProcess,
  predicate: () => boolean,
  description: string,
  timeoutMs = 30000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    if (worker.child.exitCode !== null || worker.child.signalCode !== null) {
      throw new Error('Worker exited before ' + description + ': ' + worker.stderr);
    }
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + description + ': ' + worker.stderr);
}

async function killWorker(worker: WorkerProcess): Promise<void> {
  if (worker.child.exitCode !== null || worker.child.signalCode !== null) return;
  const exited = new Promise<{ signal: NodeJS.Signals | null }>((resolveExit) => {
    worker.child.once('exit', (_code, signal) => resolveExit({ signal }));
  });
  worker.child.kill('SIGKILL');
  const result = await exited;
  assert.equal(result.signal, 'SIGKILL');
}

async function stopWorker(worker: WorkerProcess): Promise<void> {
  if (worker.child.exitCode !== null || worker.child.signalCode !== null) return;
  const exited = new Promise<{ code: number | null }>((resolveExit) => {
    worker.child.once('exit', (code) => resolveExit({ code }));
  });
  worker.child.kill('SIGTERM');
  const timer = setTimeout(() => {
    if (worker.child.exitCode === null && worker.child.signalCode === null) worker.child.kill('SIGKILL');
  }, 10000);
  const result = await exited;
  clearTimeout(timer);
  assert.equal(result.code, 0, worker.stderr || 'Worker did not exit cleanly.');
}

try {
  process.env.MAXER_DATA_DIR = dataDirectory;
  database = getDatabase().sqlite;
  await createOwner('active-crawl-rehearsal-owner-password');
  database.prepare('UPDATE source_configurations SET enabled = 0').run();
  updateSearchSchedule(true, 60);
  const source = addSource({
    kind: 'public_page',
    displayName: 'Crash Recovery Fixture',
    identifier: fixtureUrl,
    enabled: true
  });
  const policy = getSourceAccessPolicy(source.id);
  if (!policy) throw new Error('Public-page test policy was not initialized.');
  const evidenceUrl = 'https://example.com/authorized-test-fixture';
  saveSourceAccessPolicy(source.id, {
    status: 'approved',
    evidenceUrl,
    termsUrl: evidenceUrl,
    attributionText: 'Local worker crash test fixture.',
    retentionDays: 1,
    requestsPerMinute: 60,
    maxPages: 20,
    reviewNotes: 'Synthetic local test fixture, no external employer host is accessed.',
    capabilities: policy.capabilities.map((item) => ({
      capability: item.capability,
      allowed: item.capability !== 'applications.submit' && item.capability !== 'forms.automate',
      permissionBasis: 'written_authorization',
      evidenceUrl
    }))
  });
  database.prepare(
    'UPDATE source_configurations SET enabled = 1, last_tested_at = ?, last_test_error = NULL WHERE id = ?'
  ).run(new Date().toISOString(), source.id);
  database.prepare('UPDATE scheduled_tasks SET next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?')
    .run(new Date(Date.now() - 1000).toISOString(), 'scheduled-search');
  writeFileSync(blockFile, 'hold the first worker inside the active page request\n', { mode: 0o600 });
  writeFileSync(requestLogFile, '', { mode: 0o600 });

  const first = startWorker();
  const stateQuery = database.prepare(
    'SELECT lease_owner AS leaseOwner, lease_expires_at AS leaseExpiresAt, cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?'
  );
  await waitFor(first, () => {
    const state = stateQuery.get(source.id) as { leaseOwner: string | null; cursorJson: string | null } | undefined;
    return existsSync(markerFile) && Boolean(state?.leaseOwner && state.cursorJson && state.cursorJson.includes(jobUrl));
  }, 'the active page request checkpoint');
  const firstState = stateQuery.get(source.id) as {
    leaseOwner: string;
    leaseExpiresAt: string;
    cursorJson: string;
  };
  assert.ok(firstState.leaseOwner);
  assert.ok(JSON.parse(firstState.cursorJson).pending.includes(jobUrl));
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM source_health_events WHERE source_configuration_id = ?')
    .get(source.id)?.count, 0);

  const second = startWorker();
  await waitFor(second, () => {
    const count = database?.prepare('SELECT COUNT(*) AS count FROM worker_heartbeats').get() as { count: number } | undefined;
    return (count?.count ?? 0) >= 2;
  }, 'a second worker process heartbeat');
  const whileFirstActive = stateQuery.get(source.id) as { leaseOwner: string };
  assert.equal(whileFirstActive.leaseOwner, firstState.leaseOwner);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM search_runs').get()?.count, 1);

  await killWorker(first);
  rmSync(blockFile, { force: true });
  const expired = new Date(Date.now() - 1000).toISOString();
  database.prepare(
    'UPDATE source_crawl_state SET lease_expires_at = ? WHERE source_configuration_id = ? AND lease_owner = ?'
  ).run(expired, source.id, firstState.leaseOwner);

  await waitFor(second, () => {
    const rows = database?.prepare(
      'SELECT status FROM source_health_events WHERE source_configuration_id = ? ORDER BY id'
    ).all(source.id) as Array<{ status: string }> | undefined;
    return Boolean(rows?.some((row) => row.status === 'success'));
  }, 'the replacement worker to resume and finish the crawl', 45000);

  const posting = database.prepare(
    'SELECT title, employer_name AS employerName FROM job_postings WHERE canonical_key LIKE ? OR title = ? LIMIT 1'
  ).get('%active-crawl-crash-job-1%', 'Store Associate') as { title: string; employerName: string } | undefined;
  const healthDiagnostics = database.prepare(
    'SELECT status, jobs_returned AS jobsReturned, jobs_fetched AS jobsFetched, jobs_parsed AS jobsParsed, jobs_stored AS jobsStored, jobs_deduplicated AS jobsDeduplicated, rejected_jobs AS rejectedJobs, error_message AS errorMessage FROM source_health_events WHERE source_configuration_id = ? ORDER BY id'
  ).all(source.id);
  const storedPostings = database.prepare(
    'SELECT title, employer_name AS employerName, canonical_key AS canonicalKey FROM job_postings ORDER BY first_seen_at'
  ).all();
  assert.ok(posting, 'The posting returned after restart should be ingested. Diagnostics: ' + JSON.stringify({
    health: healthDiagnostics,
    storedPostings,
    checkpoint: stateQuery.get(source.id),
    workerStdout: second.stdout,
    workerStderr: second.stderr,
    firstCheckpoint: JSON.parse(firstState.cursorJson),
    requests: readFileSync(requestLogFile, 'utf8')
  }));
  assert.equal(posting.title, 'Store Associate');
  assert.equal(posting.employerName, 'Crash Fixture Retail');

  const checkpoint = stateQuery.get(source.id) as { cursorJson: string | null; leaseOwner: string | null };
  assert.equal(checkpoint.cursorJson, null, 'Successful replay must acknowledge and clear the ready crawl checkpoint.');
  assert.equal(checkpoint.leaseOwner, null);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
    .get(source.id)?.count, 0);
  const health = database.prepare(
    'SELECT status FROM source_health_events WHERE source_configuration_id = ? ORDER BY id'
  ).all(source.id) as Array<{ status: string }>;
  assert.deepEqual(health.map((event) => event.status), ['success']);
  assert.match(first.stdout, /worker started/i);
  await stopWorker(second);
  process.stdout.write('Active crawl crash rehearsal passed: two independent workers shared one lease, the first was SIGKILLed during an in-flight public-page request, and the replacement resumed the persisted page checkpoint and ingested the posting once.\n');
} finally {
  for (const worker of workers) {
    if (worker.child.exitCode === null && worker.child.signalCode === null) {
      try { await stopWorker(worker); } catch { worker.child.kill('SIGKILL'); }
    }
  }
  database?.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  rmSync(root, { recursive: true, force: true });
}
