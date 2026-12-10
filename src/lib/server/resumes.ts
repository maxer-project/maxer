import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDataDirectory, getDatabase } from './db/index.js';
import { extractResumeText, type ExtractedResumeProfile, type ResumeTextExtraction } from './resume-parsing.js';
import { enqueueRecommendationTask } from './recommendation-platform.js';
import { buildStructuredResumeEntries, listStructuredResumeEntries, restoreStructuredResumeProfile, syncStructuredResumeProfile } from './structured-resume.js';

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const MAX_RESUME_STORAGE_BYTES = 50 * 1024 * 1024;
const MAX_RESUME_COUNT = 20;

const PDF_TYPE = 'application/pdf';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_DOCX_ENTRIES = 512;
const MAX_DOCX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;

interface ResumeRow {
  id: string;
  original_filename: string;
  media_type: string;
  size_bytes: number;
  sha256: string;
  storage_key: string;
  created_at: string;
}

export interface ResumeDocument {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export interface ResumeDownload {
  document: ResumeDocument;
  bytes: Buffer;
}

export interface ResumeExportFile extends ResumeDocument {
  contentBase64: string;
}

export class ResumeStorageError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumeStorageError';
  }
}

function toDocument(row: ResumeRow): ResumeDocument {
  return {
    id: row.id,
    filename: row.original_filename,
    contentType: row.media_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    createdAt: row.created_at
  };
}

function resumeDirectory(): string {
  return join(getDataDirectory(), 'resumes');
}

function ensureResumeDirectory(): string {
  const directory = resumeDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Resume storage directory is not a private directory.');
  try { chmodSync(directory, 0o700); } catch { /* POSIX permissions are unavailable on Windows. */ }
  return directory;
}

function safeFilename(value: string): string {
  const segment = value.replace(/\\/g, '/').split('/').pop() ?? '';
  return segment.normalize('NFKC')
    // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 180);
}

function hasPdfSignature(bytes: Buffer): boolean {
  return bytes.length >= 16 &&
    bytes.subarray(0, 5).toString('ascii') === '%PDF-' &&
    bytes.subarray(Math.max(0, bytes.length - 2048)).toString('latin1').includes('%%EOF');
}

function hasDocxSignature(bytes: Buffer): boolean {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return false;
  const searchFloor = Math.max(0, bytes.length - 65557);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchFloor; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) return false;

  const disk = bytes.readUInt16LE(endOffset + 4);
  const centralDisk = bytes.readUInt16LE(endOffset + 6);
  const diskEntries = bytes.readUInt16LE(endOffset + 8);
  const totalEntries = bytes.readUInt16LE(endOffset + 10);
  const centralSize = bytes.readUInt32LE(endOffset + 12);
  const centralOffset = bytes.readUInt32LE(endOffset + 16);
  const commentLength = bytes.readUInt16LE(endOffset + 20);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries ||
    totalEntries < 2 || totalEntries > MAX_DOCX_ENTRIES ||
    endOffset + 22 + commentLength !== bytes.length ||
    centralOffset + centralSize !== endOffset) return false;

  const names = new Set<string>();
  let cursor = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > endOffset || bytes.readUInt32LE(cursor) !== 0x02014b50) return false;
    const flags = bytes.readUInt16LE(cursor + 8);
    const compression = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const fileCommentLength = bytes.readUInt16LE(cursor + 32);
    const externalAttributes = bytes.readUInt32LE(cursor + 38);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const recordLength = 46 + nameLength + extraLength + fileCommentLength;
    if (nameLength === 0 || cursor + recordLength > endOffset ||
      (flags & 1) !== 0 || (compression !== 0 && compression !== 8) ||
      compressedSize === 0xffffffff || uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff || localOffset + 30 > centralOffset ||
      ((externalAttributes >>> 16) & 0xf000) === 0xa000) return false;

    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (name.includes('\\') || name.includes('\u0000') || name.startsWith('/') ||
      name.split('/').includes('..') || names.has(name)) return false;
    if (bytes.readUInt32LE(localOffset) !== 0x04034b50) return false;
    const localFlags = bytes.readUInt16LE(localOffset + 6);
    const localCompression = bytes.readUInt16LE(localOffset + 8);
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const localName = bytes.toString('utf8', localOffset + 30, localOffset + 30 + localNameLength);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (localName !== name || localFlags !== flags || localCompression !== compression ||
      dataOffset + compressedSize > centralOffset) return false;

    totalUncompressed += uncompressedSize;
    if (uncompressedSize > MAX_DOCX_UNCOMPRESSED_BYTES || totalUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) return false;
    names.add(name);
    cursor += recordLength;
  }
  return cursor === endOffset &&
    names.has('[Content_Types].xml') &&
    names.has('word/document.xml') &&
    !names.has('word/vbaProject.bin');
}

function validateUpload(filename: string, mediaType: string, bytes: Buffer): { filename: string; mediaType: string; extension: string } {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new ResumeStorageError('Choose a non-empty PDF or DOCX resume.', 400);
  if (bytes.length > MAX_RESUME_BYTES) throw new ResumeStorageError('Resume files must be 10 MiB or smaller.', 413);

  const normalized = safeFilename(filename);
  const lower = normalized.toLowerCase();
  const extension = lower.endsWith('.pdf') ? '.pdf' : lower.endsWith('.docx') ? '.docx' : '';
  if (!normalized || !extension) throw new ResumeStorageError('Only PDF and DOCX resume files are supported.', 400);

  const expectedType = extension === '.pdf' ? PDF_TYPE : DOCX_TYPE;
  const declaredType = mediaType.trim().toLowerCase();
  const acceptedTypes = extension === '.pdf'
    ? new Set([PDF_TYPE, 'application/octet-stream'])
    : new Set([DOCX_TYPE, 'application/octet-stream', 'application/zip']);
  if (declaredType && !acceptedTypes.has(declaredType)) {
    throw new ResumeStorageError('The file type does not match its filename.', 400);
  }

  const validContent = extension === '.pdf' ? hasPdfSignature(bytes) : hasDocxSignature(bytes);
  if (!validContent) throw new ResumeStorageError('The file contents are not a valid PDF or DOCX container.', 400);
  return { filename: normalized, mediaType: expectedType, extension };
}

function safeStoragePath(row: ResumeRow): string {
  const expectedExtension = row.media_type === PDF_TYPE ? '.pdf' : row.media_type === DOCX_TYPE ? '.docx' : '';
  if (!expectedExtension || row.storage_key !== row.id + expectedExtension) {
    throw new Error('Resume storage metadata is invalid.');
  }
  return join(resumeDirectory(), row.storage_key);
}

function findResume(id: string): ResumeRow | undefined {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return getDatabase().sqlite.prepare('SELECT id, original_filename, media_type, size_bytes, sha256, storage_key, created_at FROM resume_documents WHERE id = ?').get(id) as ResumeRow | undefined;
}

function readVerifiedFile(row: ResumeRow): Buffer {
  const path = safeStoragePath(row);
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size !== row.size_bytes) throw new Error('Stored resume file failed integrity verification.');
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw new Error('Stored resume file failed integrity verification.');
  return bytes;
}

export function listResumeDocuments(): ResumeDocument[] {
  const rows = getDatabase().sqlite.prepare('SELECT id, original_filename, media_type, size_bytes, sha256, storage_key, created_at FROM resume_documents ORDER BY created_at DESC, id DESC').all() as ResumeRow[];
  return rows.map(toDocument);
}

export function saveResumeDocument(filename: string, mediaType: string, bytes: Buffer): ResumeDocument {
  const upload = validateUpload(filename, mediaType, bytes);
  const sqlite = getDatabase().sqlite;
  const id = randomUUID();
  const storageKey = id + upload.extension;
  const directory = ensureResumeDirectory();
  const target = join(directory, storageKey);
  const temporary = join(directory, '.' + id + '.tmp');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const createdAt = new Date().toISOString();

  try {
    writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
    try { chmodSync(temporary, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
    renameSync(temporary, target);
    try {
      sqlite.transaction(() => {
        const totals = sqlite.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM resume_documents').get() as { count: number; bytes: number };
        if (totals.count >= MAX_RESUME_COUNT) throw new ResumeStorageError('Maxer can store up to 20 resume files. Delete an older version before uploading another.', 409);
        if (totals.bytes + bytes.length > MAX_RESUME_STORAGE_BYTES) throw new ResumeStorageError('Resume storage is limited to 50 MiB. Delete older versions to free space.', 413);
        sqlite.prepare('INSERT INTO resume_documents (id, original_filename, media_type, size_bytes, sha256, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(id, upload.filename, upload.mediaType, bytes.length, sha256, storageKey, createdAt);
      }).immediate();
    } catch (error) {
      unlinkSync(target);
      throw error;
    }
  } catch (error) {
    if (existsSync(temporary)) unlinkSync(temporary);
    throw error;
  }

  return { id, filename: upload.filename, contentType: upload.mediaType, sizeBytes: bytes.length, sha256, createdAt };
}

export function getResumeDocument(id: string): ResumeDownload | null {
  const row = findResume(id);
  if (!row) return null;
  return { document: toDocument(row), bytes: readVerifiedFile(row) };
}

export function deleteResumeDocument(id: string): boolean {
  const row = findResume(id);
  if (!row) return false;
  const path = safeStoragePath(row);
  try {
    unlinkSync(path);
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  getDatabase().sqlite.prepare('DELETE FROM resume_documents WHERE id = ?').run(id);
  return true;
}


export function exportResumeFiles(): ResumeExportFile[] {
  const rows = getDatabase().sqlite.prepare('SELECT id, original_filename, media_type, size_bytes, sha256, storage_key, created_at FROM resume_documents ORDER BY created_at, id').all() as ResumeRow[];
  return rows.map((row) => ({
    ...toDocument(row),
    contentBase64: readVerifiedFile(row).toString('base64')
  }));
}


export function getConfirmedResumeSourceDocumentId(): string | null {
  const row = getDatabase().sqlite.prepare('SELECT source_resume_id FROM resume_profiles WHERE id = 1').get() as { source_resume_id: string | null } | undefined;
  if (!row?.source_resume_id) return null;
  return getDatabase().sqlite.prepare('SELECT 1 FROM resume_documents WHERE id = ?').get(row.source_resume_id) ? row.source_resume_id : null;
}

export function getConfirmedResumeProfile(): ExtractedResumeProfile | null {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT profile_json, source_resume_id FROM resume_profiles WHERE id = 1')
    .get() as { profile_json: string; source_resume_id: string | null } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.profile_json) as Partial<ExtractedResumeProfile>;
    const profile = {
      ...parsed,
      certifications: parsed.certifications ?? '',
      city: parsed.city ?? '',
      state: parsed.state ?? '',
      postalCode: parsed.postalCode ?? '',
      country: parsed.country ?? '',
      phoneCountry: parsed.phoneCountry ?? '',
      linkedinUrl: parsed.linkedinUrl ?? '',
      portfolioUrl: parsed.portfolioUrl ?? '',
      githubUrl: parsed.githubUrl ?? '',
      otherLinks: parsed.otherLinks ?? '',
      projects: parsed.projects ?? '',
      volunteerExperience: parsed.volunteerExperience ?? '',
      awards: parsed.awards ?? '',
      languages: parsed.languages ?? '',
      applicationSource: parsed.applicationSource ?? ''
    } as ExtractedResumeProfile;
    let entries = listStructuredResumeEntries(client);
    const expectedEntries = buildStructuredResumeEntries(profile, row.source_resume_id);
    const collectionSections = ['projects', 'volunteer', 'awards'] as const;
    const collectionIndexOutdated = collectionSections.some((section) =>
      entries.filter((entry) => entry.section === section).length !==
      expectedEntries.filter((entry) => entry.section === section).length
    );
    if (!entries.length || collectionIndexOutdated) {
      client.transaction(() => syncStructuredResumeProfile(client, profile, row.source_resume_id))();
      entries = listStructuredResumeEntries(client);
    }
    return restoreStructuredResumeProfile(profile, entries);
  } catch {
    throw new Error('The confirmed resume profile could not be read.');
  }
}

export async function extractResumeProfile(id: string): Promise<ResumeTextExtraction> {
  const result = getResumeDocument(id);
  if (!result) throw new ResumeStorageError('Resume not found.', 404);
  return extractResumeText(result.document.contentType, result.bytes);
}

export function confirmResumeProfile(id: string, profile: ExtractedResumeProfile): ExtractedResumeProfile {
  if (!findResume(id)) throw new ResumeStorageError('Resume not found.', 404);
  const client = getDatabase().sqlite;
  const confirmedAt = new Date().toISOString();
  client.transaction(() => {
    client.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET source_resume_id = excluded.source_resume_id, profile_json = excluded.profile_json, confirmed_at = excluded.confirmed_at'
    ).run(id, JSON.stringify(profile), confirmedAt);
    syncStructuredResumeProfile(client, profile, id, 'import');
    client.prepare('UPDATE job_matches SET scoring_version = 0').run();
  })();
  // The confirmed profile is durable before embedding work is scheduled.
  try {
    enqueueRecommendationTask('profile_embedding', 'resume-profile:' + randomUUID(), {}, 8);
  } catch {
    // Index refresh is recoverable and must not report the profile save as failed.
  }
  return profile;
}

export function updateConfirmedResumeProfile(profile: ExtractedResumeProfile): ExtractedResumeProfile {
  const client = getDatabase().sqlite;
  const existing = client.prepare('SELECT source_resume_id FROM resume_profiles WHERE id = 1').get() as { source_resume_id: string | null } | undefined;
  const confirmedAt = new Date().toISOString();
  client.transaction(() => {
    client.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET profile_json = excluded.profile_json, confirmed_at = excluded.confirmed_at'
    ).run(existing?.source_resume_id ?? null, JSON.stringify(profile), confirmedAt);
    syncStructuredResumeProfile(client, profile, existing?.source_resume_id ?? null, 'update');
    client.prepare('UPDATE job_matches SET scoring_version = 0').run();
  })();
  // The profile and structured evidence are committed already. Index refresh is
  // secondary work and must not make a successful profile save look like a failure.
  try {
    enqueueRecommendationTask('profile_embedding', 'resume-profile:' + randomUUID(), {}, 8);
  } catch {
    // The index can be rebuilt later; preserve the durable profile write.
  }
  return profile;
}
