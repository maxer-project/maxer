import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

const NETWORKING_RELATIONSHIPS = ['recruiter', 'hiring_manager', 'colleague', 'mentor', 'peer', 'referral', 'other'] as const;
const NETWORKING_STATUSES = ['prospect', 'contacted', 'connected', 'inactive'] as const;
const NETWORKING_INTERACTION_KINDS = ['email', 'call', 'meeting', 'message', 'event', 'note'] as const;

type NetworkingRelationship = typeof NETWORKING_RELATIONSHIPS[number];
export type NetworkingStatus = typeof NETWORKING_STATUSES[number];
type NetworkingInteractionKind = typeof NETWORKING_INTERACTION_KINDS[number];

export interface NetworkingContact {
  id: string;
  fullName: string;
  company: string;
  role: string;
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  relationshipType: NetworkingRelationship;
  status: NetworkingStatus;
  source: string;
  notes: string;
  nextFollowUpAt: string | null;
  lastContactedAt: string | null;
  interactionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkingInteraction {
  id: string;
  contactId: string;
  applicationId: string | null;
  kind: NetworkingInteractionKind;
  summary: string;
  occurredAt: string;
  nextFollowUpAt: string | null;
  createdAt: string;
}

export interface NetworkingContactInput {
  fullName: string;
  company?: string | undefined;
  role?: string | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  linkedinUrl?: string | null | undefined;
  relationshipType: NetworkingRelationship;
  status?: NetworkingStatus | undefined;
  source?: string | undefined;
  notes?: string | undefined;
  nextFollowUpAt?: string | null | undefined;
}

export interface NetworkingInteractionInput {
  kind: NetworkingInteractionKind;
  summary: string;
  occurredAt?: string | undefined;
  nextFollowUpAt?: string | null | undefined;
  applicationId?: string | null | undefined;
}

type ContactRow = Omit<NetworkingContact, 'relationshipType' | 'status'> & {
  relationshipType: string;
  status: string;
};

export class NetworkingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'NetworkingError';
  }
}

function requireOwner(ownerId: number): void {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new NetworkingError('Authentication required.', 401);
}

function cleanText(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string') throw new NetworkingError('Provide a valid ' + label + '.');
  const normalized = [...value].filter((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
  }).join('').trim();
  if (required && !normalized) throw new NetworkingError('Provide a ' + label + '.');
  if (normalized.length > max) throw new NetworkingError(label + ' cannot exceed ' + max + ' characters.');
  return normalized;
}

function cleanOptional(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  const normalized = cleanText(value, label, max);
  return normalized || null;
}

function cleanDate(value: unknown, label: string, allowNull = false): string | null {
  if ((value === undefined || value === null || value === '') && allowNull) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new NetworkingError('Choose a valid ' + label + ' date and time.');
  }
  return new Date(value).toISOString();
}

function cleanRelationship(value: unknown): NetworkingRelationship {
  if (typeof value !== 'string' || !(NETWORKING_RELATIONSHIPS as readonly string[]).includes(value)) {
    throw new NetworkingError('Choose a supported relationship type.');
  }
  return value as NetworkingRelationship;
}

function cleanStatus(value: unknown): NetworkingStatus {
  if (typeof value !== 'string' || !(NETWORKING_STATUSES as readonly string[]).includes(value)) {
    throw new NetworkingError('Choose a supported contact status.');
  }
  return value as NetworkingStatus;
}

function cleanInteractionKind(value: unknown): NetworkingInteractionKind {
  if (typeof value !== 'string' || !(NETWORKING_INTERACTION_KINDS as readonly string[]).includes(value)) {
    throw new NetworkingError('Choose a supported interaction type.');
  }
  return value as NetworkingInteractionKind;
}

function cleanLinkedInUrl(value: unknown): string | null {
  const candidate = cleanOptional(value, 'LinkedIn URL', 2048);
  if (!candidate) return null;
  let url: URL;
  try { url = new URL(candidate); } catch { throw new NetworkingError('Enter a valid LinkedIn profile or company URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/(^|\.)linkedin\.com$/i.test(url.hostname) || !/^\/(in|company|school)\//i.test(url.pathname)) {
    throw new NetworkingError('Use an HTTPS LinkedIn profile, company, or school URL.');
  }
  return url.origin + url.pathname.replace(/\/$/, '');
}

export function normalizeNetworkingContactInput(input: NetworkingContactInput): Omit<NetworkingContactInput, 'status'> & { status: NetworkingStatus } {
  const email = cleanOptional(input.email, 'email address', 320);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new NetworkingError('Enter a valid email address.');
  const status = input.status === undefined ? 'prospect' : cleanStatus(input.status);
  return {
    fullName: cleanText(input.fullName, 'contact name', 120, true),
    company: cleanText(input.company ?? '', 'company', 160),
    role: cleanText(input.role ?? '', 'role', 160),
    email: email?.toLowerCase() ?? null,
    phone: cleanOptional(input.phone, 'phone number', 80),
    linkedinUrl: cleanLinkedInUrl(input.linkedinUrl),
    relationshipType: cleanRelationship(input.relationshipType),
    status,
    source: cleanText(input.source ?? '', 'source', 160),
    notes: cleanText(input.notes ?? '', 'notes', 4000),
    nextFollowUpAt: cleanDate(input.nextFollowUpAt, 'follow-up', true)
  };
}

function contactSelect(): string {
  return `SELECT c.id, c.full_name AS fullName, c.company, c.role, c.email, c.phone,
    c.linkedin_url AS linkedinUrl, c.relationship_type AS relationshipType, c.status,
    c.source, c.notes, c.next_follow_up_at AS nextFollowUpAt,
    c.last_contacted_at AS lastContactedAt, c.created_at AS createdAt, c.updated_at AS updatedAt,
    (SELECT COUNT(*) FROM networking_interactions i WHERE i.contact_id = c.id AND i.owner_id = c.owner_id) AS interactionCount
    FROM networking_contacts c`;
}

function mapContact(row: ContactRow): NetworkingContact {
  return {
    ...row,
    relationshipType: cleanRelationship(row.relationshipType),
    status: cleanStatus(row.status)
  };
}

export function listNetworkingContacts(ownerId: number): NetworkingContact[] {
  requireOwner(ownerId);
  return (getDatabase().sqlite.prepare(contactSelect() + ' WHERE c.owner_id = ? ORDER BY CASE WHEN c.next_follow_up_at IS NULL THEN 1 ELSE 0 END, c.next_follow_up_at, c.full_name COLLATE NOCASE')
    .all(ownerId) as ContactRow[]).map(mapContact);
}

export interface NetworkingContactSummary {
  id: string;
  fullName: string;
  company: string;
  role: string;
  relationshipType: NetworkingRelationship;
  status: NetworkingStatus;
  nextFollowUpAt: string | null;
  lastContactedAt: string | null;
  updatedAt: string;
}

export function listNetworkingContactSummaries(ownerId: number): NetworkingContactSummary[] {
  requireOwner(ownerId);
  return getDatabase().sqlite.prepare(
    'SELECT id, full_name AS fullName, company, role, relationship_type AS relationshipType, status, ' +
    'next_follow_up_at AS nextFollowUpAt, last_contacted_at AS lastContactedAt, updated_at AS updatedAt ' +
    'FROM networking_contacts WHERE owner_id = ? ' +
    'ORDER BY CASE WHEN next_follow_up_at IS NULL THEN 1 ELSE 0 END, next_follow_up_at, full_name COLLATE NOCASE LIMIT 100'
  ).all(ownerId) as NetworkingContactSummary[];
}

export function getNetworkingContact(ownerId: number, id: string): NetworkingContact | null {
  requireOwner(ownerId);
  const row = getDatabase().sqlite.prepare(contactSelect() + ' WHERE c.owner_id = ? AND c.id = ?')
    .get(ownerId, id) as ContactRow | undefined;
  return row ? mapContact(row) : null;
}

export function createNetworkingContact(ownerId: number, input: NetworkingContactInput): NetworkingContact {
  requireOwner(ownerId);
  const normalized = normalizeNetworkingContactInput(input);
  const client = getDatabase().sqlite;
  const id = randomUUID();
  const now = new Date().toISOString();
  client.transaction(() => {
    const count = (client.prepare('SELECT COUNT(*) AS count FROM networking_contacts WHERE owner_id = ?').get(ownerId) as { count: number }).count;
    if (count >= 1000) throw new NetworkingError('You can keep up to 1,000 networking contacts. Remove an older record before adding another.', 409);
    client.prepare(`INSERT INTO networking_contacts
      (id, owner_id, full_name, company, role, email, phone, linkedin_url, relationship_type, status, source, notes, next_follow_up_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, ownerId, normalized.fullName, normalized.company, normalized.role, normalized.email, normalized.phone,
      normalized.linkedinUrl, normalized.relationshipType, normalized.status, normalized.source, normalized.notes,
      normalized.nextFollowUpAt, now, now
    );
  }).immediate();
  const created = getNetworkingContact(ownerId, id);
  if (!created) throw new Error('The networking contact could not be loaded after saving.');
  return created;
}

export function updateNetworkingContact(ownerId: number, id: string, input: NetworkingContactInput): NetworkingContact | null {
  requireOwner(ownerId);
  const normalized = normalizeNetworkingContactInput(input);
  const result = getDatabase().sqlite.prepare(`UPDATE networking_contacts SET
    full_name = ?, company = ?, role = ?, email = ?, phone = ?, linkedin_url = ?,
    relationship_type = ?, status = ?, source = ?, notes = ?, next_follow_up_at = ?, updated_at = ?
    WHERE owner_id = ? AND id = ?`).run(
    normalized.fullName, normalized.company, normalized.role, normalized.email, normalized.phone,
    normalized.linkedinUrl, normalized.relationshipType, normalized.status, normalized.source,
    normalized.notes, normalized.nextFollowUpAt, new Date().toISOString(), ownerId, id
  );
  return result.changes ? getNetworkingContact(ownerId, id) : null;
}

export function deleteNetworkingContact(ownerId: number, id: string): boolean {
  requireOwner(ownerId);
  return getDatabase().sqlite.prepare('DELETE FROM networking_contacts WHERE owner_id = ? AND id = ?').run(ownerId, id).changes > 0;
}

export function listNetworkingInteractions(ownerId: number, contactId: string): NetworkingInteraction[] {
  requireOwner(ownerId);
  if (!getNetworkingContact(ownerId, contactId)) throw new NetworkingError('Contact was not found.', 404);
  return getDatabase().sqlite.prepare(`SELECT id, contact_id AS contactId, application_id AS applicationId,
    kind, summary, occurred_at AS occurredAt, next_follow_up_at AS nextFollowUpAt, created_at AS createdAt
    FROM networking_interactions WHERE owner_id = ? AND contact_id = ? ORDER BY occurred_at DESC, created_at DESC`)
    .all(ownerId, contactId) as NetworkingInteraction[];
}

export function createNetworkingInteraction(ownerId: number, contactId: string, input: NetworkingInteractionInput): NetworkingInteraction {
  requireOwner(ownerId);
  const kind = cleanInteractionKind(input.kind);
  const summary = cleanText(input.summary, 'interaction summary', 2000, true);
  const occurredAt = cleanDate(input.occurredAt ?? new Date().toISOString(), 'interaction') as string;
  const nextFollowUpAt = cleanDate(input.nextFollowUpAt, 'follow-up', true);
  const applicationId = cleanOptional(input.applicationId, 'application identifier', 64);
  const client = getDatabase().sqlite;
  const id = randomUUID();
  const now = new Date().toISOString();
  const save = client.transaction(() => {
    if (!client.prepare('SELECT 1 FROM networking_contacts WHERE owner_id = ? AND id = ?').get(ownerId, contactId)) {
      throw new NetworkingError('Contact was not found.', 404);
    }
    if (applicationId && !client.prepare('SELECT 1 FROM applications WHERE id = ?').get(applicationId)) {
      throw new NetworkingError('The selected application was not found.', 404);
    }
    const count = (client.prepare('SELECT COUNT(*) AS count FROM networking_interactions WHERE owner_id = ? AND contact_id = ?').get(ownerId, contactId) as { count: number }).count;
    if (count >= 500) throw new NetworkingError('This contact already has 500 interaction records.', 409);
    client.prepare(`INSERT INTO networking_interactions
      (id, owner_id, contact_id, application_id, kind, summary, occurred_at, next_follow_up_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, ownerId, contactId, applicationId, kind, summary, occurredAt, nextFollowUpAt, now);
    if (kind !== 'note') {
      client.prepare(`UPDATE networking_contacts SET
        last_contacted_at = CASE WHEN last_contacted_at IS NULL OR last_contacted_at < ? THEN ? ELSE last_contacted_at END,
        status = CASE WHEN status = 'prospect' THEN 'contacted' ELSE status END,
        next_follow_up_at = COALESCE(?, next_follow_up_at), updated_at = ?
        WHERE owner_id = ? AND id = ?`).run(occurredAt, occurredAt, nextFollowUpAt, now, ownerId, contactId);
    } else if (nextFollowUpAt) {
      client.prepare('UPDATE networking_contacts SET next_follow_up_at = ?, updated_at = ? WHERE owner_id = ? AND id = ?')
        .run(nextFollowUpAt, now, ownerId, contactId);
    }
  });
  save.immediate();
  const created = client.prepare(`SELECT id, contact_id AS contactId, application_id AS applicationId,
    kind, summary, occurred_at AS occurredAt, next_follow_up_at AS nextFollowUpAt, created_at AS createdAt
    FROM networking_interactions WHERE id = ? AND owner_id = ?`).get(id, ownerId) as NetworkingInteraction | undefined;
  if (!created) throw new Error('The interaction could not be loaded after saving.');
  return created;
}
