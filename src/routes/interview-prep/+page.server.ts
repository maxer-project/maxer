import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { listInterviewPreparationWorkspaces } from '#lib/server/interview-preparation.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { workspaces: listInterviewPreparationWorkspaces() };
};
