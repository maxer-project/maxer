// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getSearchPreferences, type StoredPreferences } from './jobs.js';

export interface SearchPreset {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}
export interface SearchPresetFilters {
  query?: string; location?: string; employmentType?: string; workArrangement?: string;
  sourceId?: string; postedWithinDays?: number | null; minScore?: number; hasDescription?: boolean; categoryIds?: string[]; sort?: 'relevance' | 'newest' | 'oldest' | 'company' | 'recently_seen'; pageSize?: number; savedOnly?: boolean;
}
export interface SearchPresetSnapshot { preferences: StoredPreferences; filters: SearchPresetFilters; }
export function listSearchPresets(): SearchPreset[] {
  return getDatabase().sqlite.prepare('SELECT id, name, created_at AS createdAt, updated_at AS updatedAt FROM search_presets ORDER BY name COLLATE NOCASE').all() as SearchPreset[];
}
export function createSearchPreset(name: string, filters: SearchPresetFilters = {}, preferences: StoredPreferences = getSearchPreferences()): SearchPreset {
  const normalized = name.trim();
  if (!normalized || normalized.length > 80) throw new Error('Preset names must be between 1 and 80 characters.');
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  try {
    getDatabase().sqlite.prepare('INSERT INTO search_presets (id, name, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, normalized, JSON.stringify({ preferences, filters }), timestamp, timestamp);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('A preset with that name already exists.', { cause: error });
    throw error;
  }
  return { id, name: normalized, createdAt: timestamp, updatedAt: timestamp };
}
export function loadSearchPreset(id: string): SearchPresetSnapshot {
  const row = getDatabase().sqlite.prepare('SELECT preferences_json FROM search_presets WHERE id = ?').get(id) as { preferences_json: string } | undefined;
  if (!row) throw new Error('Search preset was not found.');
  let parsed: unknown;
  try { parsed = JSON.parse(row.preferences_json); } catch { throw new Error('This preset contains invalid saved preferences.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('This preset contains invalid saved preferences.');
  const current = getSearchPreferences();
  const envelope = parsed as { preferences?: Partial<StoredPreferences>; filters?: SearchPresetFilters };
  const saved = envelope.preferences && typeof envelope.preferences === 'object' ? envelope.preferences : parsed as Partial<StoredPreferences>;
  // Older presets stored workspace preferences. Restore only search defaults for compatibility.
  const filters: SearchPresetFilters = envelope.filters && typeof envelope.filters === 'object'
    ? envelope.filters
    : {
        ...(typeof saved.searchQuery === 'string' ? { query: saved.searchQuery } : {}),
        ...(typeof saved.locationLabel === 'string' ? { location: saved.locationLabel } : {})
      };
  return { preferences: current, filters };
}
export function deleteSearchPreset(id: string): boolean {
  return getDatabase().sqlite.prepare('DELETE FROM search_presets WHERE id = ?').run(id).changes > 0;
}
