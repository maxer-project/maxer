import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { uptime } from 'node:os';

const MARKER_NAME = '.maxer-guest-profile.json';
const BOOT_TIME_TOLERANCE_MS = 10_000;
const PRESERVED_FILES = new Set([
  '.database-bootstrap.lock',
  'database-key.enc',
  'database-encryption.json',
  'desktop-settings.json',
  'cli-config.json'
]);
const GUEST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

interface GuestProfileMarker {
  version: 1;
  tokenHash: string;
  bootEpochMs: number;
}

function getSystemBootEpochMs(now = Date.now(), uptimeSeconds = uptime()): number {
  return now - uptimeSeconds * 1000;
}

function readMarker(directory: string): GuestProfileMarker | null {
  const path = join(directory, MARKER_NAME);
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 2048) return null;
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<GuestProfileMarker>;
    if (value.version !== 1 || typeof value.tokenHash !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(value.tokenHash) ||
        typeof value.bootEpochMs !== 'number' || !Number.isFinite(value.bootEpochMs)) return null;
    return value as GuestProfileMarker;
  } catch {
    return null;
  }
}

function markerBelongsToCurrentBoot(marker: GuestProfileMarker, bootEpochMs = getSystemBootEpochMs()): boolean {
  return Math.abs(marker.bootEpochMs - bootEpochMs) <= BOOT_TIME_TOLERANCE_MS;
}

export function writeGuestProfileMarker(
  directory: string,
  token: string,
  bootEpochMs = getSystemBootEpochMs()
): void {
  if (!GUEST_TOKEN_PATTERN.test(token)) throw new Error('Invalid temporary profile token.');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, MARKER_NAME);
  const temporary = path + '.' + randomUUID() + '.tmp';
  const marker: GuestProfileMarker = {
    version: 1,
    tokenHash: createHash('sha256').update(token).digest('hex'),
    bootEpochMs
  };
  try {
    writeFileSync(temporary, JSON.stringify(marker) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    renameSync(temporary, path);
  } catch (error) {
    try { unlinkSync(temporary); } catch {}
    throw error;
  }
}

export function isGuestProfileToken(
  directory: string,
  token: string | undefined,
  bootEpochMs = getSystemBootEpochMs()
): boolean {
  if (!token || !GUEST_TOKEN_PATTERN.test(token)) return false;
  const marker = readMarker(directory);
  if (!marker || !markerBelongsToCurrentBoot(marker, bootEpochMs)) return false;
  const expected = Buffer.from(marker.tokenHash, 'hex');
  const actual = createHash('sha256').update(token).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function hasTemporaryGuestProfile(directory: string, bootEpochMs = getSystemBootEpochMs()): boolean {
  const marker = readMarker(directory);
  return marker !== null && markerBelongsToCurrentBoot(marker, bootEpochMs);
}

export function clearGuestProfileMarker(directory: string): void {
  const path = join(directory, MARKER_NAME);
  try {
    const info = lstatSync(path);
    if (info.isFile() && !info.isSymbolicLink()) unlinkSync(path);
  } catch {}
}

export function cleanupGuestProfileAfterRestart(
  directory: string,
  bootEpochMs = getSystemBootEpochMs()
): boolean {
  const marker = readMarker(directory);
  if (!marker || markerBelongsToCurrentBoot(marker, bootEpochMs)) return false;
  for (const name of readdirSync(directory)) {
    if (PRESERVED_FILES.has(name)) continue;
    rmSync(join(directory, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
  return true;
}
