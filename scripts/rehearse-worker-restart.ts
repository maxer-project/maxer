import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { configureDatabase } from './database-key.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner } from '../src/lib/server/auth.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { getDatabaseEncryptionKey } from '../src/lib/server/db/database-crypto.js';
import { updateSearchSchedule } from '../src/lib/server/scheduler.js';

interface WorkerProcess {
  child: ChildProcessWithoutNullStreams;
  stdout: string;
  stderr: string;
}

const root = mkdtempSync(join(tmpdir(), 'maxer-worker-restart-'));
const dataDirectory = join(root, 'data');
const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
const databaseKey = getDatabaseEncryptionKey();
let database: Database.Database | undefined;
const workers: WorkerProcess[] = [];
const smokeSourceId = randomUUID();

function startWorker(): WorkerProcess {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/lib/server/worker.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: dataDirectory, ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey.toString('hex') } : {}), MAXER_SKIP_STARTUP_RECOMMENDATION_BOOTSTRAP: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const worker: WorkerProcess = { child, stdout: '', stderr: '' };
  child.stdout.setEncoding('utf8').on('data', (value: string) => { worker.stdout += value; });
  child.stderr.setEncoding('utf8').on('data', (value: string) => { worker.stderr += value; });
  child.on('error', (error) => { worker.stderr += error.message; });
  workers.push(worker);
  return worker;
}

async function waitFor(worker: WorkerProcess, predicate: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    if (worker.child.exitCode !== null || worker.child.signalCode !== null) throw new Error('Worker exited early: ' + worker.stderr);
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + description + '. ' + worker.stderr);
}

async function stopWorker(worker: WorkerProcess): Promise<void> {
  if (worker.child.exitCode !== null || worker.child.signalCode !== null) return;
  const exited = new Promise<{ code: number | null }>((resolve) => {
    worker.child.once('exit', (code) => resolve({ code }));
  });
  worker.child.kill('SIGTERM');
  const killTimer = setTimeout(() => {
    if (worker.child.exitCode === null && worker.child.signalCode === null) worker.child.kill('SIGKILL');
  }, 10000);
  const result = await exited;
  clearTimeout(killTimer);
  assert.equal(result.code, 0, worker.stderr || `Worker did not stop cleanly (signal: ${worker.child.signalCode ?? 'unknown'}). ${worker.stdout}`);
}

async function killWorker(worker: WorkerProcess): Promise<void> {
  if (worker.child.exitCode !== null || worker.child.signalCode !== null) return;
  const exited = new Promise<{ signal: NodeJS.Signals | null }>((resolve) => {
    worker.child.once('exit', (_code, signal) => resolve({ signal }));
  });
  worker.child.kill('SIGKILL');
  const result = await exited;
  assert.equal(result.signal, 'SIGKILL');
}

try {
  process.env.MAXER_DATA_DIR = dataDirectory;
  database = getDatabase().sqlite;
  await createOwner('worker-rehearsal-only-password');
  database.prepare("UPDATE source_configurations SET enabled = 0 WHERE id IN ('builtin-jobicy', 'builtin-remoteok')").run();
  updateSearchSchedule(true, 60);

  const now = new Date().toISOString();
  database.prepare('UPDATE scheduled_tasks SET next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?')
    .run(new Date(Date.now() - 1000).toISOString(), 'scheduled-search');
  database.prepare("INSERT INTO source_configurations (id, kind, display_name, identifier, enabled, created_at) VALUES (?, 'greenhouse', ?, ?, 1, ?)")
    .run(smokeSourceId, 'Worker Smoke Test', 'invalid board id', now);

  const first = startWorker();
  await waitFor(first, () => {
    const state = database?.prepare('SELECT consecutive_failures, lease_owner, next_crawl_at FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(smokeSourceId) as { consecutive_failures: number; lease_owner: string | null; next_crawl_at: string } | undefined;
    return state?.consecutive_failures === 1 && state.lease_owner === null && Date.parse(state.next_crawl_at) > Date.now();
  }, 'failed-source crawl backoff');
  const firstWorkerId = (database.prepare('SELECT worker_id FROM worker_heartbeats ORDER BY started_at DESC LIMIT 1').get() as { worker_id: string }).worker_id;
  const retry = database.prepare('SELECT consecutive_failures, next_crawl_at, lease_owner FROM source_crawl_state WHERE source_configuration_id = ?')
    .get(smokeSourceId) as { consecutive_failures: number; next_crawl_at: string; lease_owner: string | null };
  assert.equal(retry.consecutive_failures, 1);
  assert.equal(retry.lease_owner, null);
  assert.ok(Date.parse(retry.next_crawl_at) > Date.now());
  await killWorker(first);
  assert.match(first.stdout, /worker started/i);
  const persistedAfterKill = new Database(join(dataDirectory, 'maxer.sqlite'));
  configureDatabase(persistedAfterKill, databaseKey);
  try {
    const persisted = persistedAfterKill.prepare('SELECT consecutive_failures, lease_owner, next_crawl_at FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(smokeSourceId) as { consecutive_failures: number; lease_owner: string | null; next_crawl_at: string };
    assert.equal(persisted.consecutive_failures, 1);
    assert.equal(persisted.lease_owner, null);
    assert.ok(Date.parse(persisted.next_crawl_at) > Date.now());
  } finally { persistedAfterKill.close(); }

  const second = startWorker();
  await waitFor(second, () => {
    const state = database?.prepare('SELECT consecutive_failures, lease_owner FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(smokeSourceId) as { consecutive_failures: number; lease_owner: string | null } | undefined;
    const newHeartbeat = database?.prepare('SELECT 1 FROM worker_heartbeats WHERE worker_id <> ?').get(firstWorkerId);
    return state?.consecutive_failures === 1 && state.lease_owner === null && Boolean(newHeartbeat);
  }, 'worker restart and persisted source-crawl backoff recovery');

  const runs = database.prepare('SELECT status FROM search_runs ORDER BY started_at').all() as Array<{ status: string }>;
  // Other scheduled work may complete during restart; only require this rehearsal's failure to be recorded.
  assert.ok(runs.some((run) => run.status === 'failed'));
  const sourceEvents = database.prepare('SELECT status FROM source_health_events WHERE source_configuration_id = ? ORDER BY id')
    .all(smokeSourceId) as Array<{ status: string }>;
  assert.deepEqual(sourceEvents.map((event) => event.status), ['failure']);
  const recovered = database.prepare('SELECT consecutive_failures, lease_owner, next_crawl_at FROM source_crawl_state WHERE source_configuration_id = ?')
    .get(smokeSourceId) as { consecutive_failures: number; lease_owner: string | null; next_crawl_at: string };
  assert.equal(recovered.consecutive_failures, 1);
  assert.equal(recovered.lease_owner, null);
  assert.ok(Date.parse(recovered.next_crawl_at) > Date.now());
  const control = database.prepare('SELECT lease_owner FROM source_crawl_control WHERE id = ?').get('primary') as { lease_owner: string | null };
  assert.equal(control.lease_owner, null);

  await stopWorker(second);
  assert.match(second.stdout, /worker started/i);
  assert.match(second.stdout, /worker stopped/i);
  process.stdout.write('Worker SIGKILL restart rehearsal passed: persisted source backoff survived abrupt process termination, and a replacement worker renewed its heartbeat without repeating the failed crawl.\n');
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
