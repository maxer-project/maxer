import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createSearchPreset, listSearchPresets, type SearchPresetFilters } from '#lib/server/search-presets.js';
import { getSearchPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ presets: listSearchPresets(), preferences: getSearchPreferences() });
};
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid preset request.' }, { status: 400 }); }
  const parsed = z.object({
    name: z.string().trim().min(1).max(80),
    filters: z.object({
      query: z.string().max(120).optional(), location: z.string().max(100).optional(),
      employmentType: z.string().max(40).optional(), workArrangement: z.string().max(40).optional(),
      sourceId: z.string().max(80).optional(), postedWithinDays: z.number().int().min(1).max(90).nullable().optional(),
      sort: z.enum(['relevance','newest','oldest','company','recently_seen']).optional(),
      pageSize: z.number().int().min(10).max(50).optional(),
      minScore: z.number().int().refine((value) => [0, 40, 60, 75, 90].includes(value)).optional(),
      hasDescription: z.boolean().optional(),
      categoryIds: z.array(z.uuid()).max(12).optional(),
      savedOnly: z.boolean().optional()
    }).strict().optional()
  }).strict().safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a preset name between 1 and 80 characters.' }, { status: 400 });
  try { return json({ ok: true, preset: createSearchPreset(parsed.data.name, parsed.data.filters as SearchPresetFilters | undefined) }, { status: 201 }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Preset could not be saved.' }, { status: 409 }); }
};
