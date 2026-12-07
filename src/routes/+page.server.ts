import { ownerExists } from '#lib/server/auth.js';
import { syncFederatedJobs } from '#lib/server/cluster-federation.js';
import { listCategories } from '#lib/server/categories.js';
import { listCustomFeeds } from '#lib/server/custom-feeds.js';
import { listSearchPresets } from '#lib/server/search-presets.js';
import {
  getJobMatchSummary,
  getNewStrongMatchesSinceLastVisit,
  getSearchPreferences,
  getSearchSuggestions,
  listApplications,
  listHiddenJobs,
  listSources,
  searchJobs,
  type JobSearchFilters
} from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, url }) => {
  const authenticated = locals.ownerId !== null;
  const categories = authenticated ? listCategories() : [];
  const requestedCategoryIds = [...new Set(url.searchParams.getAll('category').filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 12);
  const requestedPostedDays = Number(url.searchParams.get('posted') ?? '');
  const requestedPageSize = Number(url.searchParams.get('pageSize') ?? '10');
  const requestedPage = Number(url.searchParams.get('page') ?? '1');
  const sortValue = url.searchParams.get('sort') ?? 'relevance';
  const requestedMinScore = Number(url.searchParams.get('score') ?? '0');
  const hasDescriptionValue = url.searchParams.get('description') === '1';
  const savedOnly = url.searchParams.get('saved') === '1';
  const searchFilters: JobSearchFilters = {
    query: (url.searchParams.get('q') ?? '').trim().slice(0, 120),
    location: (url.searchParams.get('location') ?? '').trim().slice(0, 100),
    employmentType: url.searchParams.get('type') ?? '',
    workArrangement: url.searchParams.get('work') ?? '',
    sourceId: url.searchParams.get('source') ?? '',
    postedWithinDays: [7, 14, 30, 90].includes(requestedPostedDays) ? requestedPostedDays : null,
    sort: ['relevance', 'newest', 'oldest', 'company', 'recently_seen'].includes(sortValue)
      ? sortValue as JobSearchFilters['sort'] : 'relevance',
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
    pageSize: [10, 20, 50].includes(requestedPageSize) ? requestedPageSize : 10,
    minScore: [0, 40, 60, 75, 90].includes(requestedMinScore) ? requestedMinScore : 0,
    hasDescription: hasDescriptionValue,
    categoryIds: requestedCategoryIds,
    savedOnly
  };
  if (authenticated) void syncFederatedJobs(searchFilters).catch(() => undefined);
  const preferences = authenticated ? getSearchPreferences() : null;
  const newStrongMatches = authenticated ? getNewStrongMatchesSinceLastVisit(8) : { since: null, checkedAt: new Date().toISOString(), jobs: [] };
  const sources = authenticated ? listSources() : [];
  const customFeeds = authenticated ? listCustomFeeds() : [];
  const searchSources = [
    ...sources,
    ...customFeeds.map((feed) => ({
      id: feed.id,
      kind: 'custom_feed',
      displayName: feed.displayName,
      identifier: feed.feedUrl,
      enabled: feed.enabled,
      lastSuccessAt: feed.lastCheckedAt,
      lastErrorAt: feed.lastError ? feed.lastCheckedAt : null,
      lastErrorCode: feed.lastError ? 'CUSTOM_FEED_FAILED' : null
    }))
  ];
  const searchResults = authenticated ? searchJobs(searchFilters, false) : {
    jobs: [],
    total: 0,
    page: 1,
    pageSize: searchFilters.pageSize,
    pageCount: 1
  };

  return {
    initialized: ownerExists(),
    authenticated,
    guest: locals.guest,
    claimingGuest: Boolean(locals.guest && url.searchParams.get('setup') === 'account'),
    sources,
    searchSources,
    preferences,
    newStrongMatches,
    categories,
    presets: authenticated ? listSearchPresets() : [],
    suggestions: authenticated ? getSearchSuggestions({ allowCompute: false }) : { searches: [], jobs: [], sections: [] },
    jobs: searchResults.jobs,
    searchResults: {
      total: searchResults.total,
      page: searchResults.page,
      pageSize: searchResults.pageSize,
      pageCount: searchResults.pageCount
    },
    searchFilters,
    matchSummary: authenticated ? getJobMatchSummary() : {
      totalPostings: 0,
      matchedPostings: 0,
      visiblePostings: 0,
      dismissedPostings: 0,
      excludedPostings: 0,
      unscoredPostings: 0,
      exclusionReasons: []
    },
    hiddenJobs: authenticated ? listHiddenJobs(100, false) : [],
    applications: authenticated ? listApplications() : []
  };
};
