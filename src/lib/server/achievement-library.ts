import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

const MAX_ACHIEVEMENT_RECORDS = 200;

const ACHIEVEMENT_CATEGORIES = [
  'work',
  'project',
  'education',
  'volunteer',
  'community',
  'personal'
] as const;

type AchievementCategory = typeof ACHIEVEMENT_CATEGORIES[number];
type AchievementStatus = 'draft' | 'reviewed';

export interface AchievementRecord {
  id: string;
  title: string;
  category: AchievementCategory;
  context: string;
  action: string;
  result: string;
  impact: string;
  skills: string[];
  evidenceNotes: string;
  evidenceUrl: string | null;
  status: AchievementStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AchievementInput {
  title: string;
  category: AchievementCategory;
  context: string;
  action: string;
  result: string;
  impact: string;
  skills: string[];
  evidenceNotes: string;
  evidenceUrl: string | null;
  status: AchievementStatus;
}

interface AchievementRow extends Omit<AchievementRecord, 'skills'> {
  skillsJson: string;
}

export class AchievementLibraryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'AchievementLibraryError';
  }
}

function validateOwner(ownerId: number): void {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) {
    throw new AchievementLibraryError('Authentication required.', 401);
  }
}

function boundedText(value: unknown, label: string, maximum: number, required = false): string {
  if (typeof value !== 'string') {
    throw new AchievementLibraryError('Provide a valid ' + label + '.');
  }
  const normalized = [...value].filter((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d ||
      (codePoint >= 0x20 && codePoint !== 0x7f);
  }).join('').trim();
  if (required && !normalized) throw new AchievementLibraryError('Provide ' + label + '.');
  if (normalized.length > maximum) {
    throw new AchievementLibraryError(label + ' cannot exceed ' + maximum + ' characters.');
  }
  return normalized;
}

function normalizeSkills(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 12) {
    throw new AchievementLibraryError('Add no more than 12 skills.');
  }
  const skills: string[] = [];
  for (const item of value) {
    const skill = boundedText(item, 'skill', 60, true);
    if (!skills.some((existing) => existing.toLocaleLowerCase('en-US') === skill.toLocaleLowerCase('en-US'))) {
      skills.push(skill);
    }
  }
  return skills;
}

function normalizeEvidenceUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const candidate = boundedText(value, 'evidence link', 2048, true);
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new AchievementLibraryError('Evidence links must be valid HTTPS URLs.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new AchievementLibraryError('Evidence links must use HTTPS and cannot contain embedded credentials.');
  }
  return parsed.toString();
}

export function normalizeAchievementInput(value: unknown): AchievementInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AchievementLibraryError('Provide a valid achievement.');
  }
  const input = value as Record<string, unknown>;
  if (!ACHIEVEMENT_CATEGORIES.includes(input.category as AchievementCategory)) {
    throw new AchievementLibraryError('Choose a valid achievement category.');
  }
  if (input.status !== 'draft' && input.status !== 'reviewed') {
    throw new AchievementLibraryError('Choose a valid review status.');
  }
  return {
    title: boundedText(input.title, 'title', 120, true),
    category: input.category as AchievementCategory,
    context: boundedText(input.context, 'context', 500, true),
    action: boundedText(input.action, 'action', 1600, true),
    result: boundedText(input.result, 'result', 1200, true),
    impact: boundedText(input.impact, 'measurable impact', 240),
    skills: normalizeSkills(input.skills),
    evidenceNotes: boundedText(input.evidenceNotes, 'evidence notes', 1500),
    evidenceUrl: normalizeEvidenceUrl(input.evidenceUrl),
    status: input.status
  };
}

function parseSkills(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string').slice(0, 12);
  } catch {
    return [];
  }
}

function toRecord(row: AchievementRow): AchievementRecord {
  const { skillsJson, ...record } = row;
  return { ...record, skills: parseSkills(skillsJson) };
}

export function listAchievementRecords(ownerId: number): AchievementRecord[] {
  validateOwner(ownerId);
  const rows = getDatabase().sqlite.prepare(
    'SELECT id,title,category,context,action,result,impact,skills_json AS skillsJson,' +
    'evidence_notes AS evidenceNotes,evidence_url AS evidenceUrl,status,' +
    'created_at AS createdAt,updated_at AS updatedAt ' +
    'FROM achievement_library WHERE owner_id=? ORDER BY updated_at DESC,created_at DESC,id LIMIT ?'
  ).all(ownerId, MAX_ACHIEVEMENT_RECORDS) as AchievementRow[];
  return rows.map(toRecord);
}

export function createAchievementRecord(ownerId: number, value: unknown): AchievementRecord {
  validateOwner(ownerId);
  const input = normalizeAchievementInput(value);
  const id = randomUUID();
  const now = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const count = (client.prepare(
      'SELECT COUNT(*) AS count FROM achievement_library WHERE owner_id=?'
    ).get(ownerId) as { count: number }).count;
    if (count >= MAX_ACHIEVEMENT_RECORDS) {
      throw new AchievementLibraryError('Your achievement library is full. Delete an older record before adding another.', 409);
    }
    client.prepare(
      'INSERT INTO achievement_library(' +
      'id,owner_id,title,category,context,action,result,impact,skills_json,evidence_notes,evidence_url,status,created_at,updated_at' +
      ') VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      id, ownerId, input.title, input.category, input.context, input.action, input.result,
      input.impact, JSON.stringify(input.skills), input.evidenceNotes, input.evidenceUrl,
      input.status, now, now
    );
  }).immediate();
  const created = listAchievementRecords(ownerId).find((item) => item.id === id);
  if (!created) throw new Error('The achievement could not be loaded after saving.');
  return created;
}

export function updateAchievementRecord(ownerId: number, id: string, value: unknown): AchievementRecord | null {
  validateOwner(ownerId);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AchievementLibraryError('Choose a valid achievement.');
  }
  const input = normalizeAchievementInput(value);
  const now = new Date().toISOString();
  const changed = getDatabase().sqlite.prepare(
    'UPDATE achievement_library SET title=?,category=?,context=?,action=?,result=?,impact=?,' +
    'skills_json=?,evidence_notes=?,evidence_url=?,status=?,updated_at=? WHERE id=? AND owner_id=?'
  ).run(
    input.title, input.category, input.context, input.action, input.result, input.impact,
    JSON.stringify(input.skills), input.evidenceNotes, input.evidenceUrl, input.status,
    now, id, ownerId
  ).changes;
  if (!changed) return null;
  return listAchievementRecords(ownerId).find((item) => item.id === id) ?? null;
}

export function deleteAchievementRecord(ownerId: number, id: string): boolean {
  validateOwner(ownerId);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AchievementLibraryError('Choose a valid achievement.');
  }
  return getDatabase().sqlite.prepare(
    'DELETE FROM achievement_library WHERE id=? AND owner_id=?'
  ).run(id, ownerId).changes === 1;
}
