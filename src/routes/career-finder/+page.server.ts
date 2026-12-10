import { redirect } from '@sveltejs/kit';
import { CAREER_CATEGORIES, getCareerAssessmentHistory, getCareerActivityOptions, getCareerKnowledgeOptions, getCareerWorkContextOptions, getCareerDataStatus, searchCareerCatalog, type CareerCatalogFilters } from '#lib/server/career-discovery.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import { listCareerWorkspaces } from '#lib/server/career-workspace.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  await getNationalLaborMarketData();
  const rawPay = Number(url.searchParams.get('pay') ?? 0);
  const rawGrowth = url.searchParams.get('growth')?.trim() ?? '';
  const rawEducation = url.searchParams.get('education');
  const rawPage = Number(url.searchParams.get('page') ?? 1);
  const sort = url.searchParams.get('sort') ?? 'title';
  const filters: CareerCatalogFilters = {
    query: (url.searchParams.get('q') ?? '').trim().slice(0, 100),
    category: CAREER_CATEGORIES.some((item) => item.value === url.searchParams.get('group')) ? url.searchParams.get('group') ?? '' : '',
    profileType: ['core','specialty'].includes(url.searchParams.get('profile') ?? '') ? url.searchParams.get('profile') as 'core' | 'specialty' : 'all',
    minimumAnnualPay: Number.isFinite(rawPay) ? Math.max(0, Math.min(500000, rawPay)) : 0,
    minimumGrowth: rawGrowth.length > 0 && Number.isFinite(Number(rawGrowth)) ? Math.max(-100, Math.min(500, Number(rawGrowth))) : null,
    maximumEducation: rawEducation !== null && /^\d$/.test(rawEducation) ? Number(rawEducation) : null,
    sort: ['title','pay','growth','openings'].includes(sort) ? sort as CareerCatalogFilters['sort'] : 'title',
    page: Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1,
    pageSize: 12
  };
  return {
    assessment: getCareerAssessmentHistory(1)[0] ?? null,
    assessments: getCareerAssessmentHistory(100),
    dataStatus: getCareerDataStatus(),
    careerActivityOptions: getCareerActivityOptions(),
    careerKnowledgeOptions: getCareerKnowledgeOptions(),
    careerContextOptions: getCareerWorkContextOptions(),
    catalog: searchCareerCatalog(filters),
    catalogFilters: filters,
    careerCategories: CAREER_CATEGORIES,
    savedCareers: listCareerWorkspaces(locals.ownerId)
  };
};
