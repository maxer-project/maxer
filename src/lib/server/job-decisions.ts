import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import {
  createApplication,
  listApplications,
  listHiddenJobs,
  listJobs,
  updateDisposition,
  type JobListItem
} from './jobs.js';

export type JobDecision = 'interested' | 'apply' | 'pass' | 'revisit';

interface JobDecisionEvent {
  id: string;
  jobPostingId: string;
  decision: JobDecision;
  reason: string | null;
  createdAt: string;
}

export interface JobDecisionWorkspaceItem extends JobListItem {
  decision: JobDecision | null;
  decisionReason: string | null;
  decisionUpdatedAt: string | null;
  history: JobDecisionEvent[];
  applicationId: string | null;
  applicationStatus: string | null;
}

function legacyDecision(state: JobListItem['disposition']): JobDecision | null {
  if (state === 'saved') return 'interested';
  if (state === 'hidden') return 'pass';
  if (state === 'seen') return 'revisit';
  if (state === 'applied') return 'apply';
  return null;
}

/**
 * Builds the Jobs-only decision queue from existing job records and the
 * append-only decision history. Existing saved/hidden/seen states remain
 * readable so older workspace data appears in the new view.
 */
export function listJobDecisionWorkspace(): JobDecisionWorkspaceItem[] {
  const client = getDatabase().sqlite;
  const visibleJobs = listJobs(100, 'visible', true, false, false);
  const hiddenJobs = listHiddenJobs(100, false);
  const jobs = [...new Map([...visibleJobs, ...hiddenJobs].map((job) => [job.id, job])).values()];
  if (!jobs.length) return [];

  const jobIds = jobs.map((job) => job.id);
  const placeholders = jobIds.map(() => '?').join(', ');
  const events = client.prepare(`
    SELECT id, job_posting_id AS jobPostingId, decision, reason, created_at AS createdAt
    FROM (
      SELECT id, job_posting_id, decision, reason, created_at, rowid AS eventSequence,
        ROW_NUMBER() OVER (
          PARTITION BY job_posting_id
          ORDER BY created_at DESC, rowid DESC
        ) AS event_rank
      FROM job_decision_events
      WHERE job_posting_id IN (${placeholders})
    )
    WHERE event_rank <= 10
    ORDER BY createdAt DESC, eventSequence DESC
  `).all(...jobIds) as JobDecisionEvent[];

  const eventsByJob = new Map<string, JobDecisionEvent[]>();
  for (const event of events) {
    const history = eventsByJob.get(event.jobPostingId) ?? [];
    history.push(event);
    eventsByJob.set(event.jobPostingId, history);
  }

  const applicationsByJob = new Map(
    listApplications().map((application) => [application.jobPostingId, application])
  );

  const items = jobs.map((job): JobDecisionWorkspaceItem => {
    const history = eventsByJob.get(job.id) ?? [];
    const latest = history[0] ?? null;
    const application = applicationsByJob.get(job.id);
    return {
      ...job,
      decision: latest?.decision ?? legacyDecision(job.disposition),
      decisionReason: latest?.reason ?? null,
      decisionUpdatedAt: latest?.createdAt ?? null,
      history,
      applicationId: application?.id ?? null,
      applicationStatus: application?.status ?? null
    };
  });

  const decisionOrder: Record<string, number> = {
    undecided: 0,
    apply: 1,
    interested: 2,
    revisit: 3,
    pass: 4
  };
  return items.toSorted((left, right) =>
    (decisionOrder[left.decision ?? 'undecided'] ?? 5) - (decisionOrder[right.decision ?? 'undecided'] ?? 5) ||
    (right.score ?? -1) - (left.score ?? -1) ||
    Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt)
  );
}

/**
 * Records an explicit user decision. "Apply" creates or reuses an application
 * tracker only; it never opens an employer page or submits an application.
 */
export function recordJobDecision(
  jobId: string,
  decision: JobDecision,
  reason?: string | null
): { applicationId: string | null; createdAt: string } | null {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobId)) return null;

  const note = typeof reason === 'string' ? reason.trim().slice(0, 500) || null : null;
  const createdAt = new Date().toISOString();

  return client.transaction(() => {
    let applicationId: string | null = null;
    if (decision === 'apply') {
      applicationId = createApplication(jobId).id;
    } else {
      const disposition = decision === 'interested'
        ? 'saved'
        : decision === 'pass'
          ? 'hidden'
          : 'seen';
      if (!updateDisposition(jobId, disposition)) return null;
    }

    client.prepare(
      'INSERT INTO job_decision_events (id, job_posting_id, decision, reason, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), jobId, decision, note, createdAt);

    return { applicationId, createdAt };
  })();
}
