<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { invalidateAll } from '$app/navigation';
  import JobPagination from '#lib/components/ui/JobPagination.svelte';
  import { onMount } from 'svelte';
  import { loadInterfacePreferences } from '#lib/ui/preferences.js';
  import { parseJobRequirements } from '#lib/job-content.js';
  import JobDecisionBrief from '#lib/components/ui/JobDecisionBrief.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { emitPluginEvent, runPluginHook } from '#lib/ui/plugin-runtime.js';
  import { isPluginReadableJobSource } from '#lib/plugins/job-source-policy.js';
  import type { PageData } from './$types.js';
  export let data: PageData;
  let password = '';
  let confirmPassword = '';
  let showPassword = false;
  let authError = '';
  let working = false;
  let notice = '';
  let lastSearchRun: {
    sourceCount: number;
    successfulSourceCount: number;
    failedSourceCount: number;
    uniqueResultCount: number;
    status: string;
    sourceResults: Array<{ sourceName: string; status: 'success' | 'failed'; error: string | null }>;
  } | null = null;
  let shareDialogOpen = false;
  let shareUrl = '';
  let shareCopyNotice = '';
  let sourceKind: 'greenhouse' | 'lever' = 'greenhouse';
  let sourceName = '';
  let sourceIdentifier = '';
  let manualTitle = '';
  let manualEmployer = '';
  let manualLocation = '';
  let manualUrl = '';
  let bulkImportFormat: 'csv' | 'bookmarks' = 'csv';
  let bulkImporting = false;
  let bulkImportNotice = '';
  let bulkImportError = '';
  let filterQuery = data.searchFilters.query;
  let filterLocation = data.searchFilters.location;
  let filterEmploymentType = data.searchFilters.employmentType;
  let filterWorkArrangement = data.searchFilters.workArrangement;
  let filterSourceId = data.searchFilters.sourceId;
  let filterPostedDays = data.searchFilters.postedWithinDays?.toString() ?? '';
  let filterSort = data.searchFilters.sort;
  let filterPageSize = String(data.searchFilters.pageSize);
  let filterMinScore = String(data.searchFilters.minScore ?? 0);
  let filterDescription = data.searchFilters.hasDescription ? '1' : '';
  let filterCategoryIds: string[] = [...(data.searchFilters.categoryIds ?? [])];
  $: advancedFilterCount = [Boolean(filterSourceId), filterSort !== 'relevance', Number(filterMinScore) > 0, filterDescription === '1', filterCategoryIds.length > 0, Number(filterPageSize) !== Number(data.searchFilters.pageSize)].filter(Boolean).length;
  $: activeSearchFilterCount = [filterQuery.trim(), filterLocation.trim(), filterEmploymentType, filterWorkArrangement, filterPostedDays].filter(Boolean).length + advancedFilterCount;
  let presetName = '';
  let selectedPresetId = data.presets[0]?.id ?? '';
  let presetNotice = '';
  let suggestionsEnabled = true;
  let hiddenRecommendationIds: string[] = [];
  let recommendationPreferenceSuggestion: {
    kind: 'blocked-company' | 'excluded-keyword' | 'minimum-pay' | 'location-review';
    title: string;
    explanation: string;
    value?: string | number;
  } | null = null;
  let recommendationSessionId = '';
  const exposedRecommendationImpressions = new Set<string>();
  const recommendationImpressionIds = new Map<string, string>();
  let selectedJobId = data.jobs[0]?.id ?? '';
  let selectedBulkJobIds = new Set<string>();
  let bulkApplying = false;
  let bulkApplicationError = '';
  $: trackedJobIds = new Set(data.applications.map((application) => application.jobPostingId));
  $: selectableJobIds = data.jobs.filter((job) => !trackedJobIds.has(job.id)).map((job) => job.id);
  let mobileDetailOpen = false;
  let dismissDialogOpen = false;
  let deletePresetDialogOpen = false;
  let dismissJobId = '';
  let selectedCategoryIds: string[] = (data.jobs[0]?.categoryIds ?? []).filter((id) => data.categories.some((category) => category.id === id && !category.isBuiltin));
  let categoryOverrides: Record<string, string[]> = {};
  let categorySaving = false;
  let pluginDecorations: Record<string, { badges: string[]; scoreAdjustment: number }> = {};
  let pluginDecorationSnapshot = '';
  let pluginDecorationRequest = 0;
  $: selectedJob = data.jobs.find((job) => job.id === selectedJobId) ?? data.jobs[0] ?? null;
  $: if (typeof window !== 'undefined') {
    const snapshot = JSON.stringify(data.jobs.map((job) => [job.id, job.score, job.lastSeenAt]));
    if (snapshot !== pluginDecorationSnapshot) {
      pluginDecorationSnapshot = snapshot;
      void refreshPluginDecorations();
    }
  }

  function pluginSafeJob(job: PageData['jobs'][number]) {
    return {
      id: job.id, title: job.title, employerName: job.employerName,
      locationText: job.locationText, employmentType: job.employmentType,
      workArrangement: job.workArrangement, postedAt: job.postedAt, score: job.score,
      payMinCents: job.payMinCents, payMaxCents: job.payMaxCents,
      descriptionText: (job.descriptionText ?? '').slice(0, 2000)
    };
  }

  async function refreshPluginDecorations() {
    const request = ++pluginDecorationRequest;
    const jobs = data.jobs.filter((job) => isPluginReadableJobSource(job.sourceNames)).map(pluginSafeJob);
    emitPluginEvent('jobs.loaded', jobs.slice(0, 20));
    const decorated = await Promise.all(jobs.map(async (job) => [job.id, await runPluginHook('jobs.decorate', job)] as const));
    if (request === pluginDecorationRequest) pluginDecorations = Object.fromEntries(decorated);
  }

  onMount(() => {
    window.addEventListener('keydown', handleJobTriageKeydown);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    suggestionsEnabled = loadInterfacePreferences(window.localStorage, reducedMotion).suggestedSearches;
    if (!data.jobs.some((job) => job.id === selectedJobId)) selectedJobId = data.jobs[0]?.id ?? '';
    recommendationSessionId = window.crypto.randomUUID();
    return () => window.removeEventListener('keydown', handleJobTriageKeydown);
  });

  function recommendationExposureKey(section: string, jobId: string): string {
    return section + ':' + jobId;
  }

  function recommendationImpressionForJob(jobId: string): string | undefined {
    let found: string | undefined;
    for (const [key, impressionId] of recommendationImpressionIds) {
      if (key.endsWith(':' + jobId)) found = impressionId;
    }
    return found;
  }

  function trackSuggestionExposure(event: Event) {
    const details = event.currentTarget as HTMLDetailsElement;
    if (!details.open || !recommendationSessionId) return;
    const events = data.suggestions.sections.flatMap((section) => section.jobs.flatMap((item, index) => {
      const key = recommendationExposureKey(section.id, item.job.id);
      if (exposedRecommendationImpressions.has(key)) return [];
      exposedRecommendationImpressions.add(key);
      const impressionId = window.crypto.randomUUID();
      recommendationImpressionIds.set(key, impressionId);
      return [{
        jobId: item.job.id,
        eventType: 'impression' as const,
        section: section.id,
        position: index + 1,
        recommendationScore: item.recommendationScore,
        sessionId: recommendationSessionId,
        impressionId,
        ...(item.featureVector ? { featureVector: item.featureVector } : {})
      }];
    }));
    if (events.length) {
      void fetch('/api/recommendations/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events })
      }).catch(() => undefined);
    }
  }

  function trackRecommendationClick(jobId: string, section: string, score: number, position: number) {
    const impressionId = recommendationImpressionIds.get(recommendationExposureKey(section, jobId));
    void fetch('/api/recommendations/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        events: [{
          jobId, eventType: 'click', section, position, recommendationScore: score,
          ...(recommendationSessionId ? { sessionId: recommendationSessionId } : {}),
          ...(impressionId ? { impressionId } : {})
        }]
      }),
      keepalive: true
    }).catch(() => undefined);
  }

  async function sendRecommendationFeedback(
    jobId: string,
    reason: 'not_interested' | 'pay_too_low' | 'too_far' | 'too_senior' | 'wrong_industry' | 'wrong_company' | 'low_quality'
  ) {
    const response = await fetch('/api/recommendations/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, reason, ...(recommendationSessionId ? { sessionId: recommendationSessionId } : {}), ...(recommendationImpressionForJob(jobId) ? { impressionId: recommendationImpressionForJob(jobId) } : {}) })
    });
    const result = await response.json() as { error?: string; suggestion?: typeof recommendationPreferenceSuggestion };
    if (!response.ok) {
      notice = result.error ?? 'Recommendation feedback could not be saved.';
      return;
    }
    hiddenRecommendationIds = [...hiddenRecommendationIds, jobId];
    recommendationPreferenceSuggestion = result.suggestion ?? null;
    notice = 'Recommendation updated using your feedback.';
  }

  async function handleJobTriageKeydown(event: KeyboardEvent) {
    const target = event.target;
    const typing = target instanceof HTMLElement &&
      (target.isContentEditable || Boolean(target.closest('input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]')));
    if (typing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (!['j','k','s','h','a'].includes(key)) return;
    if (key === 's' || key === 'h' || key === 'a') {
      if (!selectedJob || trackedJobIds.has(selectedJob.id)) return;
      event.preventDefault();
      if (key === 's') await setDisposition(selectedJob.id, 'saved');
      else if (key === 'h') await setDisposition(selectedJob.id, 'hidden');
      else await trackApplication(selectedJob.id);
      return;
    }
    const candidates = selectableJobIds.length ? selectableJobIds : data.jobs.map((job) => job.id);
    if (!candidates.length) return;
    event.preventDefault();
    const currentIndex = candidates.indexOf(selectedJobId);
    const nextIndex = currentIndex < 0
      ? (key === 'j' ? 0 : candidates.length - 1)
      : key === 'j'
        ? (currentIndex + 1) % candidates.length
        : (currentIndex - 1 + candidates.length) % candidates.length;
    const nextJobId = candidates[nextIndex];
    if (nextJobId) selectJob(nextJobId);
  }

  function selectJob(id: string) {
    selectedJobId = id;
    const job = data.jobs.find((item) => item.id === id);
    if (job && isPluginReadableJobSource(job.sourceNames)) {
      emitPluginEvent('job.selected', pluginSafeJob(job));
    }
    selectedCategoryIds = categoryOverrides[id] ?? (job?.categoryIds ?? []).filter((categoryId) => data.categories.some((category) => category.id === categoryId && !category.isBuiltin));
    mobileDetailOpen = true;
    void fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'job_view', jobId: id, origin: 'jobs-list' }) }).catch(() => undefined);
  }

  function selectJobFromCard(node: HTMLElement, jobId: string) {
    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('button, a, input, select, textarea, label, summary, [role="button"]')) return;
      selectJob(jobId);
    };
    node.addEventListener('click', handleClick);
    return { destroy: () => node.removeEventListener('click', handleClick) };
  }

  async function saveSelectedJobCategories() {
    if (!selectedJob) return;
    categorySaving = true;
    try {
      const response = await fetch('/api/jobs/' + selectedJob.id + '/categories', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ categoryIds: selectedCategoryIds })
      });
      const result = await response.json() as { error?: string; categoryIds?: string[] };
      if (!response.ok) throw new Error(result.error ?? 'Categories could not be saved.');
      selectedCategoryIds = result.categoryIds ?? selectedCategoryIds;
      categoryOverrides[selectedJob.id] = [...selectedCategoryIds];
      notice = 'Job categories saved.';
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Categories could not be saved.';
    } finally { categorySaving = false; }
  }

  function pluginBadges(reasons: string[]): string[] {
    const matched = reasons.find((reason) => reason.startsWith('Plugin labels: '));
    if (!matched) return [];
    return matched.slice('Plugin labels: '.length).split(',').map((item) => item.trim()).filter(Boolean).slice(0, 5);
  }

  function qualificationChips(reasons: string[]): string[] {
    const matched = reasons.find((reason) => reason.startsWith('Resume skills match: '));
    if (!matched) return [];
    return matched.slice('Resume skills match: '.length).split(',').map((item) => item.trim()).filter(Boolean).slice(0, 5);
  }

  async function copySharedJobUrl() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(shareUrl);
      shareCopyNotice = 'Job link copied to clipboard.';
    } catch {
      shareCopyNotice = 'Clipboard access is blocked. Select the link below and copy it manually.';
    }
  }

  function trackApplyOpen(jobId: string) {
    void fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'job_apply_opened', jobId, origin: 'external-apply-link' }) }).catch(() => undefined);
  }

  async function shareJob(job: PageData['jobs'][number]) {
    const url = job.sourceUrl || job.applyUrl || window.location.href;
    const title = job.title + ' · ' + job.employerName;
    const text = [job.title, job.employerName, job.locationText].filter(Boolean).join(' · ');
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url });
        notice = 'Job shared.';
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        notice = 'Job link copied to clipboard.';
      } else {
        shareUrl = url;
        shareCopyNotice = 'Select the link below and copy it. Clipboard access is unavailable in this browser context.';
        shareDialogOpen = true;
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      notice = 'Unable to share this job from the current browser.';
    }
  }

  $: filterQuery = data.searchFilters.query;
  $: filterLocation = data.searchFilters.location;
  $: filterEmploymentType = data.searchFilters.employmentType;
  $: filterWorkArrangement = data.searchFilters.workArrangement;
  $: filterSourceId = data.searchFilters.sourceId;
  $: filterPostedDays = data.searchFilters.postedWithinDays?.toString() ?? '';
  $: filterSort = data.searchFilters.sort;
  $: filterPageSize = String(data.searchFilters.pageSize);
  $: filterMinScore = String(data.searchFilters.minScore ?? 0);
  $: filterDescription = data.searchFilters.hasDescription ? '1' : '';
  $: filterCategoryIds = [...(data.searchFilters.categoryIds ?? [])];

  function suggestionHref(query: string): string {
    const params = new URLSearchParams();
    params.set('q', query);
    if (filterLocation) params.set('location', filterLocation);
    return '/?' + params.toString();
  }

  async function saveSearchPreset() {
    presetNotice = '';
    if (!presetName.trim()) { presetNotice = 'Enter a name for this preset.'; return; }
    try {
      const response = await fetch('/api/search-presets', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: presetName,
          filters: {
            query: filterQuery, location: filterLocation, employmentType: filterEmploymentType,
            workArrangement: filterWorkArrangement, sourceId: filterSourceId,
            postedWithinDays: filterPostedDays ? Number(filterPostedDays) : null,
            sort: filterSort, pageSize: Number(filterPageSize), minScore: Number(filterMinScore), hasDescription: filterDescription === '1', categoryIds: filterCategoryIds,
            savedOnly: data.searchFilters.savedOnly === true
          }
        })
      });
      const result = await response.json() as { preset?: { id: string; name: string }; error?: string };
      if (!response.ok || !result.preset) throw new Error(result.error ?? 'Preset could not be saved.');
      presetName = '';
      presetNotice = 'Preset saved.';
      await invalidateAll();
      selectedPresetId = result.preset.id;
    } catch (error) {
      presetNotice = error instanceof Error ? error.message : 'Preset could not be saved.';
    }
  }

  async function loadSearchPreset() {
    if (!selectedPresetId) return;
    presetNotice = '';
    try {
      const response = await fetch('/api/search-presets/' + encodeURIComponent(selectedPresetId), { method: 'POST', headers: { 'accept': 'application/json' } });
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) throw new Error(response.status === 404 ? 'Preset load endpoint was not found. Refresh Maxer and try again.' : 'The server returned an unexpected response while loading this preset.');
      const result = await response.json() as { preferences?: { filters?: Record<string, unknown> }; error?: string };
      const filters = result.preferences?.filters;
      if (!response.ok || !filters) throw new Error(result.error ?? 'Preset could not be loaded.');
      const params = new URLSearchParams();
      if (typeof filters.query === 'string' && filters.query) params.set('q', filters.query);
      if (typeof filters.location === 'string' && filters.location) params.set('location', filters.location);
      if (typeof filters.employmentType === 'string' && filters.employmentType) params.set('type', filters.employmentType);
      if (typeof filters.workArrangement === 'string' && filters.workArrangement) params.set('work', filters.workArrangement);
      if (typeof filters.sourceId === 'string' && filters.sourceId) params.set('source', filters.sourceId);
      if (typeof filters.postedWithinDays === 'number') params.set('posted', String(filters.postedWithinDays));
      if (typeof filters.sort === 'string' && filters.sort !== 'relevance') params.set('sort', filters.sort);
      if (typeof filters.pageSize === 'number') params.set('pageSize', String(filters.pageSize));
      if (typeof filters.minScore === 'number' && filters.minScore > 0) params.set('score', String(filters.minScore));
      if (filters.hasDescription === true) params.set('description', '1');
      if (filters.savedOnly === true) params.set('saved', '1');
      if (Array.isArray(filters.categoryIds)) for (const id of filters.categoryIds) if (typeof id === 'string') params.append('category', id);
      location.assign(params.size ? '/?' + params.toString() : '/');
    } catch (error) {
      presetNotice = error instanceof Error ? error.message : 'Preset could not be loaded.';
    }
  }

  function deleteSearchPreset() {
    if (!selectedPresetId) return;
    deletePresetDialogOpen = true;
  }

  async function confirmDeleteSearchPreset() {
    const deletedId = selectedPresetId;
    if (!deletedId) return;
    deletePresetDialogOpen = false;
    presetNotice = '';
    try {
      const response = await fetch('/api/search-presets/' + encodeURIComponent(deletedId), { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Preset could not be deleted.');
      await invalidateAll();
      selectedPresetId = data.presets.find((preset) => preset.id !== deletedId)?.id ?? '';
      presetNotice = 'Preset deleted.';
    } catch (error) {
      presetNotice = error instanceof Error ? error.message : 'Preset could not be deleted.';
    }
  }

  function externalJobSearch(provider: 'indeed' | 'linkedin' | 'ziprecruiter'): string {
    const preferences = data.preferences;
    const query = filterQuery || preferences?.searchQuery || preferences?.targetTitles.join(' OR ') || '';
    const location = filterLocation || preferences?.locationLabel || '';
    if (provider === 'indeed') {
      const url = new URL('https://www.indeed.com/jobs');
      if (query) url.searchParams.set('q', query);
      if (location) url.searchParams.set('l', location);
      return url.toString();
    }
    if (provider === 'linkedin') {
      const url = new URL('https://www.linkedin.com/jobs/search/');
      if (query) url.searchParams.set('keywords', query);
      if (location) url.searchParams.set('location', location);
      return url.toString();
    }
    const url = new URL('https://www.ziprecruiter.com/jobs-search');
    if (query) url.searchParams.set('search', query);
    if (location) url.searchParams.set('location', location);
    return url.toString();
  }

  function formatHourlyPay(job: PageData['jobs'][number]): string | null {
    if (job.payPeriod !== 'hour' || job.currency !== 'USD'
      || !Number.isSafeInteger(job.payMinCents) || !Number.isSafeInteger(job.payMaxCents)
      || job.payMinCents === null || job.payMaxCents === null
      || job.payMinCents < 0 || job.payMaxCents < job.payMinCents) return null;

    const format = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
    return format.format(job.payMinCents / 100) + '–' + format.format(job.payMaxCents / 100) + ' per hour';
  }


  function descriptionSections(value: string): Array<{
    heading: string;
    blocks: Array<{ type: 'paragraph'; text: string } | { type: 'list'; items: string[] }>;
  }> {
    type DescriptionBlock = { type: 'paragraph'; text: string } | { type: 'list'; items: string[] };
    type DescriptionSection = { heading: string; blocks: DescriptionBlock[] };

    const normalized = value
      .replace(/\\(?=<|>)/g, '')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&rsquo;|&lsquo;/gi, "'")
      .replace(/&rdquo;|&ldquo;/gi, '"')
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&bull;/gi, '•')
      .replace(/&#(x[0-9a-f]+|\d+);/gi, (_match, entity: string) => {
        const codePoint = entity.charAt(0).toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(1), 16)
          : Number(entity);
        return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : ' ';
      })
      .replace(/&amp;/gi, '&')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, '\n@@HEADING@@$2\n')
      .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, '**$2**')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<\/li\s*>/gi, '\n')
      .replace(/<(?:br|hr)\b[^>]*\/?>/gi, '\n')
      .replace(/<(?:p|div|section|article|header|footer|blockquote|ul|ol|table|tr)\b[^>]*>/gi, '\n')
      .replace(/<\/(?:p|div|section|article|header|footer|blockquote|ul|ol|table|tr)\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\r/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const headingPattern = /^(?:overview|executive summary|company overview|role overview|position overview|job overview|job summary|position summary|who we are|about(?: us| the (?:company|role|job|position|team))?|see yourself at .+|hiring and how we work|the (?:role|job|position|team|company|opportunity|ideal candidate)|responsibilities|key responsibilities|what you(?:'|’)ll do|what you will do|what you(?:'|’)ll be doing|duties|day.to.day|requirements|job requirements|qualifications|required qualifications|minimum qualifications|basic qualifications|desired qualifications|preferred qualifications|what you bring|what we(?:'|’)re looking for|what we are looking for|what you(?:'|’)re looking for|what you are looking for|who you are|who you(?:'|’)ll be|nice to have|preferred|desired|skills|technical skills|experience|education|certifications|benefits|employee benefits|perks|what we offer|our offer|compensation|salary|pay|bonus|location|work location|work arrangement|schedule|work hours|travel|physical requirements|equal opportunity(?: employer)?|stay alert to recruitment fraud|how to apply|application process|application deadline|next steps|about the team|about the department|why join us)$/i;

    const sections: DescriptionSection[] = [];
    let current: DescriptionSection = { heading: 'Overview', blocks: [] };
    let paragraphLines: string[] = [];
    let listItems: string[] = [];
    let recognizedHeading = false;

    const flushParagraph = () => {
      const text = paragraphLines.join(' ').replace(/\s+/g, ' ').trim();
      if (text) current.blocks.push({
        type: 'paragraph',
        text: text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1').replace(/\x60([^\x60]+)\x60/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      });
      paragraphLines = [];
    };
    const flushList = () => {
      if (listItems.length) current.blocks.push({ type: 'list', items: listItems });
      listItems = [];
    };
    const flushContent = () => {
      flushParagraph();
      flushList();
    };
    const pushSection = () => {
      flushContent();
      if (current.blocks.length) sections.push(current);
    };

    for (const rawLine of normalized.split('\n')) {
      const line = rawLine.trim();
      if (!line) {
        flushContent();
        continue;
      }

      const htmlHeading = line.match(/^@@HEADING@@\s*(.+)$/i);
      const markdownHeading = line.match(/^#{1,6}\s+(.+)$/);
      const boldHeading = line.match(/^\*\*(.{2,100}?)\*\*:?\s*$/);
      const headingText = (htmlHeading?.[1] ?? markdownHeading?.[1] ?? boldHeading?.[1] ?? '')
        .replace(/\*\*/g, '')
        .replace(/:$/, '')
        .trim();
      const plainHeading = line.replace(/^#{1,6}\s*/, '').replace(/^\*\*(.*?)\*\*:?$/, '$1').replace(/:$/, '').trim();
      const uppercaseHeading = plainHeading.length <= 64
        && /[A-Z]/.test(plainHeading)
        && plainHeading === plainHeading.toLocaleUpperCase()
        && plainHeading.split(/\s+/).length <= 9;
      const simpleSectionLabel = plainHeading.length <= 64
        && plainHeading.split(/\s+/).length <= 8
        && /^[A-Z]/.test(plainHeading)
        && !/[.!?;]/.test(plainHeading);
      const genericDescriptionHeading = /^(?:job description|full job description|position description|description)$/i.test(headingText || plainHeading);
      if (genericDescriptionHeading) continue;
      const isHeading = Boolean(headingText)
        || headingPattern.test(plainHeading)
        || uppercaseHeading
        || (line.endsWith(':') && simpleSectionLabel);

      if (isHeading) {
        pushSection();
        current = { heading: (headingText || plainHeading).replace(/\s+/g, ' '), blocks: [] };
        recognizedHeading = true;
        continue;
      }

      const inlineHeading = line.match(/^([^:]{2,64}):\s+(.+)$/);
      const inlineHeadingTitle = inlineHeading?.[1]?.trim();
      const inlineHeadingBody = inlineHeading?.[2]?.trim();
      if (inlineHeadingTitle && inlineHeadingBody && (headingPattern.test(inlineHeadingTitle) || (
        inlineHeadingTitle.length <= 64
        && inlineHeadingTitle.split(/\s+/).length <= 8
        && /^[A-Z]/.test(inlineHeadingTitle)
        && !/[.!?;]/.test(inlineHeadingTitle)
      ))) {
        pushSection();
        current = { heading: inlineHeadingTitle, blocks: [] };
        recognizedHeading = true;
        paragraphLines.push(inlineHeadingBody);
        continue;
      }

      const bullet = line.match(/^(?:[-*•▪‣]|\d+[.)])\s+(.+)$/);
      const bulletText = bullet?.[1]?.trim();
      if (bulletText) {
        flushParagraph();
        listItems.push(bulletText);
        continue;
      }

      if (listItems.length) flushList();
      paragraphLines.push(line.replace(/^@@HEADING@@\s*/, '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1').replace(/\x60([^\x60]+)\x60/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'));
    }

    pushSection();
    const firstSection = sections[0];
    if (!recognizedHeading && firstSection) firstSection.heading = '';
    return sections;
  }
  const MATCH_SIGNAL_LABELS: Record<string, string> = {
    qualification: 'Qualification fit',
    experience: 'Relevant work experience',
    education: 'Education requirements',
    skills: 'Required skills',
    certifications: 'Certifications and licenses',
    role: 'Role relevance',
    location: 'Location fit',
    compensation: 'Compensation',
    employment: 'Employment fit',
    freshness: 'Posting freshness',
    keywords: 'Keywords',
    employer: 'Employer preference',
    industry: 'Industry preference',
    schedule: 'Schedule preference',
    behavior: 'Job-search history',
    semantic: 'Local semantic relevance',
    plugins: 'Plugin adjustment'
  };

  function matchReasons(value: string | null): string[] {
    try {
      const parsed: unknown = JSON.parse(value ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
    } catch { return []; }
  }

  type RequirementMatchView = {
    requirement: string;
    category: string;
    importance: 'must' | 'should' | 'nice';
    status: 'matched' | 'not_matched' | 'unknown';
    confidence: number;
    hardKnockout?: boolean;
  };

  function matchRequirementResults(value: string | null): RequirementMatchView[] {
    try {
      const parsed: unknown = JSON.parse(value ?? '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap((item): RequirementMatchView[] => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
        const record = item as Record<string, unknown>;
        if (typeof record.requirement !== 'string' || !record.requirement.trim() ||
          !['matched', 'not_matched', 'unknown'].includes(String(record.status)) ||
          !['must', 'should', 'nice'].includes(String(record.importance)) ||
          typeof record.confidence !== 'number' || !Number.isFinite(record.confidence)) return [];
        return [{
          requirement: record.requirement.slice(0, 120),
          category: typeof record.category === 'string' ? record.category : 'skills',
          importance: record.importance as RequirementMatchView['importance'],
          status: record.status as RequirementMatchView['status'],
          confidence: Math.max(0, Math.min(1, record.confidence)),
          hardKnockout: record.hardKnockout === true
        }];
      }).slice(0, 80);
    } catch { return []; }
  }

  function matchFactors(value: string | null): Array<{ label: string; score: number; max: number }> {
    try {
      const parsed: unknown = JSON.parse(value ?? '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
      const scores = parsed as Record<string, unknown>;
      const standard = Object.entries(scores).flatMap(([key, score]) => {
        const signalId = key.startsWith('signal:') ? key.slice(7) : '';
        const label = MATCH_SIGNAL_LABELS[signalId];
        return label && typeof score === 'number' && Number.isFinite(score)
          ? [{ label, score: Math.max(0, Math.min(100, score)), max: 100 }]
          : [];
      });
      const custom = Object.entries(scores).flatMap(([key, score]) =>
        key.startsWith('custom:') && typeof score === 'number' && Number.isFinite(score)
          ? [{ label: key.slice(7), score: Math.max(0, Math.min(100, score)), max: 100 }]
          : []
      );
      const confidence = typeof scores.confidence === 'number' && Number.isFinite(scores.confidence)
        ? [{ label: 'Match confidence', score: Math.max(0, Math.min(100, scores.confidence)), max: 100 }]
        : [];
      return [...standard, ...custom, ...confidence];
    } catch { return []; }
  }

  function formatDateTime(value: string | null): string {
    if (!value) return 'Not provided';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function freshnessLabel(value: string | null): string {
    if (!value) return 'Not verified yet';
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return 'Unknown';
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + ' min ago';
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return hours + ' hr ago';
    const days = Math.floor(hours / 24);
    if (days < 30) return days + ' days ago';
    return new Date(time).toLocaleDateString();
  }

  async function applyFirstRunSetup() {
    let raw: string | null = null;
    try { raw = window.localStorage.getItem('maxer-first-run-setup-v1'); } catch { return; }
    if (!raw) return;
    let draft: {
      modelPath?: string; runtimePath?: string; enableLocalAi?: boolean; autoUpdatesEnabled?: boolean;
      sources?: Array<{ kind: 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters'; displayName: string; identifier: string }>;
    };
    try { draft = JSON.parse(raw) as typeof draft; } catch { return; }
    const failures: string[] = [];
    if (Array.isArray(draft.sources)) {
      for (const source of draft.sources.slice(0, 30)) {
        try {
          const response = await fetch('/api/sources', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(source)
          });
          if (!response.ok) {
            const result = await response.json() as { error?: string };
            throw new Error(result.error ?? 'Source rejected');
          }
        } catch { failures.push(source.displayName); }
      }
    }
    if (draft.enableLocalAi && draft.modelPath && draft.runtimePath) {
      try {
        const response = await fetch('/api/local-ai/discover', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ modelPath: draft.modelPath, runtimePath: draft.runtimePath })
        });
        if (!response.ok) {
          const result = await response.json() as { error?: string };
          throw new Error(result.error ?? 'Local AI files could not be adopted');
        }
      } catch { failures.push('local AI files'); }
    }
    if (typeof draft.autoUpdatesEnabled === 'boolean') {
      try {
        const response = await fetch('/api/desktop/preferences', {
          method: 'PUT', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ autoUpdatesEnabled: draft.autoUpdatesEnabled })
        });
        if (!response.ok) failures.push('automatic updates');
      } catch { failures.push('automatic updates'); }
    }
    try { window.localStorage.removeItem('maxer-first-run-setup-v1'); } catch {}
    if (failures.length) notice = 'Account created. Some setup items need attention: ' + failures.join(', ') + '. Finish them later in Preferences and Sources.';
    else notice = 'Account created. Your first-run workspace choices have been applied.';
  }

  async function startGuest() {
    authError = '';
    working = true;
    try {
      const response = await fetch('/api/auth/guest', { method: 'POST', credentials: 'same-origin' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Guest mode could not be started.');
      location.assign('/');
    } catch (error) {
      authError = error instanceof Error ? error.message : 'Guest mode could not be started.';
    } finally { working = false; }
  }

  async function submitAuth(event: SubmitEvent) {
    event.preventDefault();
    authError = '';
    const creatingAccount = !data.initialized || data.claimingGuest;
    if (creatingAccount && password !== confirmPassword) { authError = 'Passwords do not match.'; return; }
    working = true;
    try {
      const response = await fetch(creatingAccount ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password, ...(creatingAccount ? { confirmPassword } : {}) })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Authentication failed.');

      const sessionResponse = await fetch('/api/auth/status', { credentials: 'same-origin', cache: 'no-store' });
      const session = await sessionResponse.json() as { authenticated?: boolean };
      if (!sessionResponse.ok || session.authenticated !== true) {
        throw new Error('The password was accepted, but Maxer could not confirm the session. Check the local session cookie and try again.');
      }

      password = '';
      confirmPassword = '';
      if (!data.initialized && !data.claimingGuest) await applyFirstRunSetup();
      await invalidateAll();
      if (!data.authenticated) throw new Error('The session was created, but the workspace did not unlock. Refresh Maxer and try again.');
    } catch (error) {
      authError = error instanceof Error ? error.message : 'Authentication failed.';
    } finally { working = false; }
  }

  async function runSearch() {
    notice = 'Searching all enabled job sources…';
    working = true;
    try {
      const response = await fetch('/api/searches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          searchQuery: filterQuery,
          locationLabel: filterLocation,
          ...(filterSourceId ? { sourceIds: [filterSourceId] } : {})
        })
      });
      const result = await response.json() as {
        sourceCount: number;
        successfulSourceCount: number;
        failedSourceCount: number;
        resultCount: number;
        uniqueResultCount: number;
        status: string;
        sourceResults: Array<{ sourceName: string; status: 'success' | 'failed'; error: string | null }>;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? 'Search failed.');
      lastSearchRun = result;
      if (result.sourceCount === 0) {
        notice = data.sources.length === 0
          ? 'No job sources are configured yet. Add supported employer boards or enable a public feed.'
          : 'All configured job sources are disabled. Enable at least one source before searching.';
      } else if (result.status === 'cancelled') {
        notice = 'Search stopped because the local account changed. No results from this run were saved.';
      } else if (result.status === 'failed') {
        const failures = result.sourceResults.filter((source) => source.status === 'failed');
        notice = 'All ' + result.sourceCount + ' enabled sources failed. ' + failures.map((source) => source.sourceName).join(', ') + '. Check source permissions and health details.';
      } else if (result.failedSourceCount > 0) {
        const failedNames = result.sourceResults
          .filter((source) => source.status === 'failed')
          .map((source) => source.sourceName);
        notice = 'Partial results: ' + result.uniqueResultCount.toLocaleString() + ' unique postings kept from '
          + result.successfulSourceCount + ' of ' + result.sourceCount + ' sources. Failed: '
          + failedNames.slice(0, 4).join(', ') + (failedNames.length > 4 ? ', and ' + (failedNames.length - 4) + ' more' : '')
          + '. Successful source results were retained.';
      } else {
        notice = 'Search complete: ' + result.uniqueResultCount.toLocaleString() + ' unique postings from '
          + result.successfulSourceCount + ' enabled sources.';
      }
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Search failed.';
    } finally { working = false; }
  }

  async function addSource(event: SubmitEvent) {
    event.preventDefault();
    working = true;
    try {
      const response = await fetch('/api/sources', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: sourceKind, displayName: sourceName, identifier: sourceIdentifier })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not add source.');
      sourceName = '';
      sourceIdentifier = '';
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Could not add source.';
    } finally { working = false; }
  }

  async function addManualJob(event: SubmitEvent) {
    event.preventDefault();
    working = true;
    try {
      const response = await fetch('/api/jobs', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: manualTitle, employerName: manualEmployer, locationText: manualLocation, url: manualUrl })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save job.');
      manualTitle = '';
      manualEmployer = '';
      manualLocation = '';
      manualUrl = '';
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Could not save job.';
    } finally { working = false; }
  }


  async function importBulkJobs(event: SubmitEvent) {
    event.preventDefault();
    bulkImportNotice = '';
    bulkImportError = '';
    const input = document.getElementById('bulk-job-import-file') as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      bulkImportError = 'Choose a CSV file or browser bookmarks export.';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      bulkImportError = 'Import files cannot exceed 2 MiB.';
      return;
    }
    bulkImporting = true;
    try {
      const response = await fetch('/api/jobs/import/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format: bulkImportFormat, content: await file.text() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not import these jobs.');
      bulkImportNotice = result.imported + ' jobs imported; ' + result.rejected + ' rows skipped.';
      if (input) input.value = '';
      if (result.imported > 0) await invalidateAll();
    } catch (error) {
      bulkImportError = error instanceof Error ? error.message : 'Could not import these jobs.';
    } finally {
      bulkImporting = false;
    }
  }

  function searchHref(overrides: Partial<PageData['searchFilters']> = {}): string {
    const filters = { ...data.searchFilters, ...overrides };
    const params = new URLSearchParams();
    if (filters.query) params.set('q', filters.query);
    if (filters.location) params.set('location', filters.location);
    if (filters.employmentType) params.set('type', filters.employmentType);
    if (filters.workArrangement) params.set('work', filters.workArrangement);
    if (filters.sourceId) params.set('source', filters.sourceId);
    if (filters.postedWithinDays !== null) params.set('posted', String(filters.postedWithinDays));
    if (filters.sort !== 'relevance') params.set('sort', filters.sort);
    if (filters.minScore && filters.minScore > 0) params.set('score', String(filters.minScore));
    if (filters.hasDescription) params.set('description', '1');
    if (filters.savedOnly) params.set('saved', '1');
    for (const categoryId of filters.categoryIds ?? []) params.append('category', categoryId);
    if (filters.page > 1) params.set('page', String(filters.page));
    if (filters.pageSize !== 10) params.set('pageSize', String(filters.pageSize));
    return params.size ? '/?' + params.toString() : '/';
  }

  function paginationHref(page: number): string {
    return searchHref({ page }) + '#job-results';
  }

  async function setDisposition(id: string, state: 'saved' | 'hidden' | 'seen') {
    try {
      const response = await fetch('/api/jobs/' + id + '/disposition', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not update this job.');
      notice = state === 'saved' ? 'Job saved.' : state === 'hidden' ? 'Job dismissed.' : 'Job restored.';
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Could not update this job.';
    }
  }

  function confirmDismissJob() {
    const id = dismissJobId;
    dismissDialogOpen = false;
    dismissJobId = '';
    if (id) void setDisposition(id, 'hidden');
  }

  async function trackApplication(id: string) {
    const response = await fetch('/api/applications', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobId: id })
    });
    const result = await response.json() as { id?: string; error?: string };
    if (response.ok && result.id) {
      location.href = '/applications?autoApply=' + encodeURIComponent(result.id) + '#application-' + encodeURIComponent(result.id);
    } else notice = result.error ?? 'Could not create application tracker.';
  }

  function toggleBulkJob(id: string, checked: boolean) {
    const next = new Set(selectedBulkJobIds);
    if (checked) {
      if (next.size >= 25) {
        bulkApplicationError = 'Select up to 25 jobs in one batch.';
        return;
      }
      next.add(id);
    } else next.delete(id);
    selectedBulkJobIds = next;
    bulkApplicationError = '';
  }

  function selectBulkJobs() {
    selectedBulkJobIds = new Set([...selectedBulkJobIds, ...selectableJobIds].slice(0, 25));
    bulkApplicationError = '';
  }

  async function createBulkApplications() {
    const jobIds = [...selectedBulkJobIds];
    if (!jobIds.length || bulkApplying) return;
    bulkApplying = true;
    bulkApplicationError = '';
    try {
      const response = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jobIds })
      });
      const result = await response.json() as { applications?: Array<{ id: string; autoTailoringError?: string }>; error?: string };
      if (!response.ok || !result.applications?.length) throw new Error(result.error ?? 'The selected applications could not be created.');
      const ids = result.applications.map((application) => application.id);
      const tailoringFailures = result.applications.filter((application) => application.autoTailoringError).length;
      const query = encodeURIComponent(ids.join(','));
      const tailoringNotice = tailoringFailures ? '&tailoringFailures=' + tailoringFailures : '';
      location.assign('/application-sessions?applicationIds=' + query + tailoringNotice + '#queue');
    } catch (error) {
      bulkApplicationError = error instanceof Error ? error.message : 'The selected applications could not be created.';
    } finally {
      bulkApplying = false;
    }
  }

  async function relaxSearchFilters(mode: 'radius' | 'keywords') {
    const current = data.preferences;
    if (!current) return;
    const next = mode === 'radius'
      ? { ...current, radiusMiles: Math.min(150, current.radiusMiles + 10) }
      : {
          ...current,
          requiredKeywords: [],
          softRequiredKeywords: [...new Set([...(current.softRequiredKeywords ?? []), ...current.requiredKeywords])]
        };
    try {
      const response = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next)
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Search preferences could not be updated.');
      notice = mode === 'radius'
        ? 'Search radius widened to ' + next.radiusMiles + ' miles.'
        : 'Required keywords are now soft preferences.';
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Search preferences could not be updated.';
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.reload();
  }
</script>

<svelte:head>
  <title>Jobs · Maxer</title>
  <meta name="description" content="Discover relevant jobs, review fit and requirements, and organize your search in Maxer." />
</svelte:head>

<Dialog bind:open={deletePresetDialogOpen} title="Delete saved search preset?" description="This permanently removes the saved filter preset. It does not delete jobs or change your search preferences.">
  {#snippet footer()}
    <div class="dialog-actions">
      <button type="button" class="quiet-button" onclick={() => deletePresetDialogOpen = false}>Cancel</button>
      <button type="button" class="danger-button" onclick={confirmDeleteSearchPreset}>Delete preset</button>
    </div>
  {/snippet}
</Dialog>

<Dialog bind:open={dismissDialogOpen} title="Dismiss this job?" description="This job will be hidden from your active results.">
  {#snippet footer()}
    <div class="dialog-actions">
      <button type="button" class="quiet-button" onclick={() => dismissDialogOpen = false}>Cancel</button>
      <button type="button" class="danger-button" onclick={confirmDismissJob}>Dismiss job</button>
    </div>
  {/snippet}
</Dialog>

{#if !data.authenticated || data.claimingGuest}
  <main class="auth-shell" class:guest-mode={data.guest}>
    <section class="auth-card">
      <div class="brand-mark">M</div>
      <p class="eyebrow">{data.claimingGuest ? 'TEMPORARY LOCAL PROFILE' : 'PRIVATE JOB SEARCH WORKSPACE'}</p>
      <h1>{data.claimingGuest ? 'Keep this profile' : data.initialized ? 'Welcome back' : 'Set up Maxer'}</h1>
      <p class="muted">
        {data.claimingGuest
          ? 'Set a password to keep this workspace after restarting your computer. Until then, Maxer will clear this profile when Windows restarts.'
          : data.initialized
            ? 'Unlock your local job-search workspace.'
            : 'Create the local owner password. Maxer does not create an online account.'}
      </p>
      <form onsubmit={submitAuth}>
        <label for="password">{data.initialized && !data.claimingGuest ? 'Password' : 'Create a password'}</label>
        <div class="password-input-row">
          <input id="password" type={showPassword ? 'text' : 'password'} bind:value={password} minlength={data.initialized && !data.claimingGuest ? 1 : 12} maxlength="1024" autocomplete={data.initialized && !data.claimingGuest ? 'current-password' : 'new-password'} required />
          <button class="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onclick={() => showPassword = !showPassword}><Icon name={showPassword ? 'visibility_off' : 'visibility'} size={18} /><span class="sr-only">{showPassword ? 'Hide password' : 'Show password'}</span></button>
        </div>
        {#if !data.initialized || data.claimingGuest}
          <label for="confirm-password">Confirm password</label>
          <div class="password-input-row">
            <input id="confirm-password" type={showPassword ? 'text' : 'password'} bind:value={confirmPassword} minlength="12" maxlength="1024" autocomplete="new-password" required />
            <button class="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onclick={() => showPassword = !showPassword}><Icon name={showPassword ? 'visibility_off' : 'visibility'} size={18} /><span class="sr-only">{showPassword ? 'Hide password' : 'Show password'}</span></button>
          </div>
          <small>Use at least 12 characters. The confirmation is checked before account creation.</small>
        {/if}
        {#if authError}<p class="error" role="alert">{authError}</p>{/if}
        {#if notice}<p class="notice" role="status">{notice}</p>{/if}
        <button class="primary full" type="submit" disabled={working}>{working ? 'Please wait…' : data.claimingGuest ? 'Keep this profile' : data.initialized ? 'Unlock Maxer' : 'Create local account'}</button>
      </form>
      {#if !data.initialized}
        <a class="setup-link" href="/welcome">Run optional workspace setup first</a>
        <button class="secondary full" type="button" onclick={startGuest} disabled={working}>Continue as guest</button>
      {/if}
      <p class="fine-print">Your data stays in your local Maxer data directory unless you explicitly use an external service.</p>
    </section>
  </main>
{:else}
  <div class="app-shell">
      <main class="content job-search-page">
      <PageHeader
        title="Discover jobs"
        description="Search your collected opportunities, compare evidence-based fit, and move promising roles into a deliberate application workflow."
      >
        <svelte:fragment slot="actions">
          <button class="primary" type="button" onclick={runSearch} disabled={working}>
            <Icon name="travel_explore" size={17} />{working ? 'Searching sources…' : 'Search sources'}
          </button>
          <a class="quiet-button" href="/needs-you">Needs you</a>
        </svelte:fragment>
      </PageHeader>
      <nav class="workspace-shortcuts" aria-label="Job search workspace shortcuts">
        <a href="#search-filters"><Icon name="tune" size={16} />Search filters</a>
        <a href="#job-results"><Icon name="work" size={16} />Job results</a>
        <a href="/job-decisions"><Icon name="checklist" size={16} />Job decisions</a>
        <a href="/applications"><Icon name="assignment" size={16} />Applications</a>
        <a href="/sources"><Icon name="travel_explore" size={16} />Job sources</a>
        <Badge>{activeSearchFilterCount} active {activeSearchFilterCount === 1 ? 'filter' : 'filters'}</Badge>
      </nav>
      {#if notice}<p class="notice" role="status">{notice}</p>{/if}
      {#if lastSearchRun}
        <details class="search-run-report">
          <summary><strong>Last source refresh</strong><span>{lastSearchRun.uniqueResultCount.toLocaleString()} unique postings · {lastSearchRun.successfulSourceCount}/{lastSearchRun.sourceCount} sources successful</span></summary>
          <div class="search-run-report-list">
            {#each lastSearchRun.sourceResults as source}
              <div><span>{source.sourceName}</span><strong class:search-run-failed={source.status === 'failed'}>{source.status === 'success' ? 'Updated' : 'Failed'}</strong></div>
            {/each}
          </div>
        </details>
      {/if}
      <section class="panel job-search-controls" id="search-filters">
        <div class="section-heading">
          <div>
            <p class="eyebrow">SEARCH YOUR JOB LIBRARY</p>
            <h2>Find roles across your collected postings</h2>
            <p class="muted">Filters search jobs already stored in Maxer, including connected feeds, imports, and manual entries. Use <strong>Search sources</strong> to refresh approved feeds; applying filters does not contact external providers.</p>
          </div>
        </div>
        <form method="GET" action="/" class="search-toolbar-form">
          <div class="search-basic-grid">
            <label for="search-query">Search keywords
              <input id="search-query" name="q" bind:value={filterQuery} maxlength="120" placeholder="Customer service, IT support, warehouse…" />
            </label>
            <label for="search-location">Search area
              <input id="search-location" name="location" bind:value={filterLocation} maxlength="100" placeholder={data.preferences?.locationLabel ? 'Default: ' + data.preferences.locationLabel + ' · leave blank for any location' : 'City, state or ZIP · leave blank for any location'} />
            </label>
            <label for="search-type">Job type
              <select id="search-type" name="type" bind:value={filterEmploymentType}>
                <option value="">All types</option><option value="fulltime">Full-time</option><option value="parttime">Part-time</option><option value="internship">Internship</option><option value="contract">Contract</option><option value="temporary">Temporary</option>
              </select>
            </label>
            <label for="search-work">Work arrangement
              <select id="search-work" name="work" bind:value={filterWorkArrangement}>
                <option value="">All arrangements</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option>
              </select>
            </label>
            <label for="search-posted">Date posted
              <select id="search-posted" name="posted" bind:value={filterPostedDays}>
                <option value="">Any time</option><option value="7">Past 7 days</option><option value="14">Past 14 days</option><option value="30">Past 30 days</option><option value="90">Past 90 days</option>
              </select>
            </label>
          </div>
          <DisclosureSection id="jobs-advanced-filters" title="Advanced filters" summary={advancedFilterCount ? advancedFilterCount + ' filters active' : 'Source, score, description, categories, sorting, and page size'} tier="advanced">
            <div class="search-advanced-grid">
              <label for="search-source">Source
                <select id="search-source" name="source" bind:value={filterSourceId}>
                  <option value="">All sources</option>
                  {#each data.searchSources as source}<option value={source.id}>{source.displayName}{source.enabled ? '' : ' (disabled)'}</option>{/each}
                </select>
              </label>
              <label for="search-sort">Sort by
                <select id="search-sort" name="sort" bind:value={filterSort}>
                  <option value="relevance">Best match</option><option value="newest">Newest postings</option><option value="oldest">Oldest postings</option><option value="company">Company name</option><option value="recently_seen">Recently retrieved</option>
                </select>
              </label>
              <label for="search-min-score">Minimum match score
                <select id="search-min-score" name="score" bind:value={filterMinScore}>
                  <option value="0">Any match</option><option value="40">40+ match</option><option value="60">60+ match</option><option value="75">75+ match</option><option value="90">90+ match</option>
                </select>
              </label>
              <label for="search-description">Description
                <select id="search-description" name="description" bind:value={filterDescription}>
                  <option value="">Any description</option><option value="1">Description required</option>
                </select>
              </label>
              <fieldset class="search-category-filter">
                <legend>Job categories</legend>
                <p class="fine-print">Show jobs assigned to any selected category.</p>
                <div class="job-category-options">
                  {#each data.categories as category (category.id)}
                    <label class="job-category-option"><input type="checkbox" name="category" value={category.id} bind:group={filterCategoryIds} /><span class="category-color" style={'--category-color:' + category.color}></span>{category.name}<small>{category.jobCount}</small></label>
                  {/each}
                </div>
              </fieldset>
              <label for="search-page-size">Results per page
                <select id="search-page-size" name="pageSize" bind:value={filterPageSize}>
                  <option value="10">10 jobs</option><option value="20">20 jobs</option><option value="50">50 jobs</option>
                </select>
              </label>
            </div>
          </DisclosureSection>
          <input type="hidden" name="page" value="1" />
          {#if data.searchFilters.savedOnly}<input type="hidden" name="saved" value="1" />{/if}
          <div class="search-toolbar-actions">
            <button class="primary" type="submit"><Icon name="tune" size={16} />Apply filters</button>
            <a class="text-link" href="/">Clear all</a>

          </div>
        </form>

        <DisclosureSection id="jobs-saved-presets" title="Saved search presets" summary={data.presets.length ? data.presets.length + ' saved presets' : 'Save and reuse common search settings'} tier="more">
          <div class="saved-presets-grid">
            <div class="preset-save-row">
              <label>Save current filters as a preset
                <input bind:value={presetName} maxlength="80" placeholder="Entry-level remote support" />
              </label>
              <div class="job-actions"><button class="secondary" type="button" onclick={saveSearchPreset} disabled={!presetName.trim()}>Save preset</button></div>
            </div>
            {#if data.presets.length}
              <div class="preset-load-row">
                <label>Load a saved preset
                  <select bind:value={selectedPresetId}>{#each data.presets as preset}<option value={preset.id}>{preset.name}</option>{/each}</select>
                </label>
                <div class="job-actions"><button class="secondary" type="button" onclick={loadSearchPreset} disabled={!selectedPresetId}>Load preset</button><button class="quiet-button" type="button" onclick={deleteSearchPreset} disabled={!selectedPresetId}>Delete</button></div>
              </div>
            {/if}
          </div>
          <p class="fine-print">Presets save search filters only. They do not change your profile, matching preferences, or source permissions.</p>
          {#if presetNotice}<p class="fine-print" role="status">{presetNotice}</p>{/if}
        </DisclosureSection>

      </section>
      <DisclosureSection id="jobs-board-setup" title="External job boards" summary="Search Indeed, LinkedIn, and ZipRecruiter using your current terms" tier="more">
<section class="panel">
        <div class="section-heading"><div><p class="eyebrow">SEARCH THE WIDER MARKET</p><h2>External job boards</h2><p class="muted">Use the same search terms and location on Indeed, LinkedIn, or ZipRecruiter. These searches open the provider directly; their listings are not scraped into Maxer.</p></div></div>
        <div class="job-actions">
          <a href={externalJobSearch('indeed')} target="_blank" rel="noopener noreferrer">Search Indeed</a>
          <a href={externalJobSearch('linkedin')} target="_blank" rel="noopener noreferrer">Search LinkedIn</a>
          <a href={externalJobSearch('ziprecruiter')} target="_blank" rel="noopener noreferrer">Search ZipRecruiter</a>
        </div>
      </section>
</DisclosureSection>
      <section class="metrics job-search-metrics" id="workspace-metrics" aria-label="Job search workspace metrics">
        <article><span>Configured sources</span><strong>{data.searchSources.length}</strong></article>
        <article><span>Postings retrieved</span><strong>{data.matchSummary.totalPostings.toLocaleString()}</strong></article>
        <article><span>Eligible matches</span><strong>{data.matchSummary.matchedPostings.toLocaleString()}</strong></article>
        <article><span>Tracked applications</span><strong>{data.applications.length}</strong></article>
      </section>
      {#if data.matchSummary.excludedPostings > 0 || data.matchSummary.unscoredPostings > 0}
        <details class="panel ingestion-diagnostics">
          <summary>
            <strong>Why aren't there more jobs?</strong>
            <span class="muted">{data.matchSummary.visiblePostings.toLocaleString()} visible · {data.matchSummary.excludedPostings.toLocaleString()} excluded · {data.matchSummary.unscoredPostings.toLocaleString()} unscored</span>
          </summary>
          <div class="diagnostics-content">
            <p class="muted">These postings are already stored. Some are hidden by hard filters or still need matching.</p>
            {#if data.matchSummary.exclusionReasons.length}
              <ul>
                {#each data.matchSummary.exclusionReasons as item}
                  <li><span>{item.reason}</span><strong>{item.count.toLocaleString()}</strong></li>
                {/each}
              </ul>
            {:else}
              <p class="fine-print">No current scoring exclusions were recorded.</p>
            {/if}
            <div class="job-actions">
              {#if data.preferences && data.preferences.radiusMiles < 150}
                <button type="button" class="secondary" onclick={() => relaxSearchFilters('radius')}>Widen radius by 10 miles</button>
              {/if}
              {#if data.preferences?.requiredKeywords.length}
                <button type="button" class="secondary" onclick={() => relaxSearchFilters('keywords')}>Treat required keywords as soft</button>
              {/if}
            </div>
          </div>
        </details>
      {/if}
      <section class="section job-results-section" id="job-results-section">
        <div class="section-heading">
          <div><p class="eyebrow">YOUR JOB LIBRARY</p><h2 id="job-results">{data.searchFilters.savedOnly ? 'Saved jobs' : 'Search results'}</h2><p class="muted">{data.searchResults.total.toLocaleString()} {data.searchFilters.savedOnly ? 'saved' : 'matching'} openings · sorted by {data.searchFilters.sort === 'relevance' ? 'best match' : data.searchFilters.sort.replace('_', ' ')}</p></div>
          <a href="/applications">View applications</a>
        </div>
        <nav class="job-result-views" aria-label="Job result views"><a href={searchHref({ savedOnly: false, page: 1 })} class:active={!data.searchFilters.savedOnly} aria-current={!data.searchFilters.savedOnly ? 'page' : undefined}>All jobs</a><a href={searchHref({ savedOnly: true, page: 1 })} class:active={data.searchFilters.savedOnly} aria-current={data.searchFilters.savedOnly ? 'page' : undefined}>Saved jobs</a></nav>
        {#if data.searchFilters.query || data.searchFilters.location || data.searchFilters.employmentType || data.searchFilters.workArrangement || data.searchFilters.postedWithinDays || data.searchFilters.minScore || data.searchFilters.hasDescription || data.searchFilters.sourceId || data.searchFilters.categoryIds?.length || data.searchFilters.savedOnly}
          <div class="active-filter-row" aria-label="Active search filters">
            {#if data.searchFilters.query}<span class="active-filter-chip">Keywords: {data.searchFilters.query}</span>{/if}
            {#if data.searchFilters.location}<span class="active-filter-chip">Location: {data.searchFilters.location}</span>{/if}
            {#if data.searchFilters.employmentType}<span class="active-filter-chip">{data.searchFilters.employmentType}</span>{/if}
            {#if data.searchFilters.workArrangement}<span class="active-filter-chip">{data.searchFilters.workArrangement}</span>{/if}
            {#if data.searchFilters.postedWithinDays}<span class="active-filter-chip">Past {data.searchFilters.postedWithinDays} days</span>{/if}
            {#if data.searchFilters.minScore}<span class="active-filter-chip">{data.searchFilters.minScore}+ match</span>{/if}
            {#if data.searchFilters.hasDescription}<a class="active-filter-chip" href={searchHref({ hasDescription: false, page: 1 })}>Description required <Icon name="close" size={13} /></a>{/if}
            {#if data.searchFilters.sourceId}<a class="active-filter-chip" href={searchHref({ sourceId: '', page: 1 })}>Source: {data.searchSources.find((source) => source.id === data.searchFilters.sourceId)?.displayName ?? 'Selected'} <Icon name="close" size={13} /></a>{/if}
            {#each data.searchFilters.categoryIds ?? [] as categoryId}
              {@const category = data.categories.find((item) => item.id === categoryId)}
              {#if category}<a class="active-filter-chip" href={searchHref({ categoryIds: (data.searchFilters.categoryIds ?? []).filter((id) => id !== categoryId), page: 1 })}>{category.name} <Icon name="close" size={13} /></a>{/if}
            {/each}
            {#if data.searchFilters.savedOnly}<span class="active-filter-chip">Saved only</span>{/if}
            <a class="text-link" href="/">Clear filters</a>
          </div>
        {/if}
        {#if data.newStrongMatches.jobs.length}
          <section class="section new-discovery-digest" aria-labelledby="new-strong-matches-heading">
            <div class="section-heading">
              <div>
                <p class="eyebrow">SINCE YOUR LAST VISIT</p>
                <h2 id="new-strong-matches-heading">New strong matches</h2>
                <p class="muted">{data.newStrongMatches.jobs.length} new active roles scored 75 or higher. Your saved search filters have not changed.</p>
              </div>
            </div>
            <div class="suggested-job-list">
              {#each data.newStrongMatches.jobs as item}
                <article class="suggested-job">
                  <div class="suggested-job-copy">
                    <strong>{item.title}</strong>
                    <span>{item.employerName} · {item.locationText ?? 'Location not disclosed'}</span>
                    <small>Match score: {item.score}/100</small>
                  </div>
                  <div class="suggested-job-actions">
                    {#if item.applyUrl || item.sourceUrl}
                      <a class="secondary suggested-job-search" href={item.applyUrl ?? item.sourceUrl ?? undefined} target="_blank" rel="noopener noreferrer">Open posting</a>
                    {/if}
                  </div>
                </article>
              {/each}
            </div>
          </section>
        {/if}
            {#if suggestionsEnabled && data.suggestions.searches.length + data.suggestions.sections.reduce((total, section) => total + section.jobs.length, 0) > 0}
              <details class="suggestions-dropdown" ontoggle={trackSuggestionExposure}>
                <summary>
                  <span class="suggestions-summary-copy">
                    <strong>Suggested for you</strong>
                    <small>Based on your recent searches and saved jobs</small>
                  </span>
                  <span class="suggestions-count">{data.suggestions.searches.length + data.suggestions.sections.reduce((total, section) => total + section.jobs.length, 0)} ideas</span>
                </summary>
                <div class="suggestions-content">
                  {#if recommendationPreferenceSuggestion}
                    <section class="requirement-review" role="status" aria-live="polite">
                      <div class="job-actions">
                        <h3>{recommendationPreferenceSuggestion.title}</h3>
                        <button type="button" class="quiet-button" onclick={() => recommendationPreferenceSuggestion = null}>Dismiss</button>
                      </div>
                      <p>{recommendationPreferenceSuggestion.explanation}</p>
                      <a class="secondary" href="/preferences">Review preferences</a>
                      <p class="fine-print">No search preference was changed. Apply any suggested adjustment yourself in Preferences.</p>
                    </section>
                  {/if}
                  {#if data.suggestions.searches.length}
                    <section class="suggestions-group" aria-labelledby="suggested-searches-heading">
                      <div class="suggestions-group-heading">
                        <div><p class="eyebrow">SEARCH HISTORY</p><h3 id="suggested-searches-heading">Pick up where you left off</h3></div>
                        <span>{data.suggestions.searches.length} searches</span>
                      </div>
                      <div class="suggestion-links">
                        {#each data.suggestions.searches as suggestion}
                          <a class="suggestion-link-card" href={suggestionHref(suggestion.query)}>
                            <strong>{suggestion.query}</strong>
                            <small>{suggestion.reason}</small>
                            <span>Search again <Icon name="arrow_forward" size={15} /></span>
                          </a>
                        {/each}
                      </div>
                    </section>
                  {/if}
                  {#each data.suggestions.sections as section (section.id)}
                    {#if section.jobs.some((item) => !hiddenRecommendationIds.includes(item.job.id))}
                      <section class="suggestions-group" aria-labelledby={'suggestion-' + section.id + '-heading'}>
                        <div class="suggestions-group-heading">
                          <div><p class="eyebrow">PERSONALIZED DISCOVERY</p><h3 id={'suggestion-' + section.id + '-heading'}>{section.title}</h3><small>{section.description}</small></div>
                          <span>{section.jobs.filter((item) => !hiddenRecommendationIds.includes(item.job.id)).length} roles</span>
                        </div>
                        <div class="suggested-job-list">
                          {#each section.jobs as suggestion, index (suggestion.job.id)}
                            {#if !hiddenRecommendationIds.includes(suggestion.job.id)}
                              <article class="suggested-job">
                                <div class="suggested-job-copy">
                                  <strong>{suggestion.job.title}</strong>
                                  <span>{suggestion.job.employerName} · {suggestion.job.locationText ?? 'Location not disclosed'}</span>
                                  <small>{suggestion.reason}</small>
                                  {#if suggestion.reasons.length > 1}
                                    <small>{suggestion.reasons.slice(1, 3).join(' · ')}</small>
                                  {/if}
                                  <small>{suggestion.fitLabel} · {suggestion.recommendationScore}/100 recommendation score</small>
                                  <small>Relevance: {suggestion.relevanceScore === null ? 'Not enough evidence' : suggestion.relevanceScore + '/100'} · Qualification: {suggestion.qualificationScore === null ? 'Not enough evidence' : suggestion.qualificationScore + '/100'}</small>
                                </div>
                                <div class="suggested-job-actions">
                                  {#if suggestion.job.sourceUrl || suggestion.job.applyUrl}
                                    <a class="secondary suggested-job-search" href={suggestion.job.applyUrl ?? suggestion.job.sourceUrl ?? undefined} target="_blank" rel="noopener noreferrer" onclick={() => trackRecommendationClick(suggestion.job.id, section.id, suggestion.recommendationScore, index + 1)}>Open posting</a>
                                  {/if}
                                  <a class="secondary suggested-job-search" href={suggestionHref(suggestion.job.title)} onclick={() => trackRecommendationClick(suggestion.job.id, section.id, suggestion.recommendationScore, index + 1)}>Search role</a>
                                  <button type="button" class="quiet-button" onclick={() => { void setDisposition(suggestion.job.id, 'saved'); }}>Save job</button>
                                  <div class="suggestion-feedback">
                                    <span class="fine-print">Why hide this role?</span>
                                    <div class="suggestion-feedback-options">
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'not_interested')}>Less like this</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'pay_too_low')}>Pay too low</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'too_far')}>Too far</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'too_senior')}>Too senior</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'wrong_industry')}>Wrong industry</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'wrong_company')}>Wrong company</button>
                                      <button type="button" onclick={() => sendRecommendationFeedback(suggestion.job.id, 'low_quality')}>Low quality</button>
                                    </div>
                                  </div>
                                </div>
                              </article>
                            {/if}
                          {/each}
                        </div>
                      </section>
                    {/if}
                  {/each}
                </div>
              </details>
            {/if}
        <div class="job-browser">
          <aside class="job-browser-list" aria-label="Job search results">
            <p class="job-keyboard-hint">Keyboard: <kbd>J</kbd>/<kbd>K</kbd> next/previous · <kbd>S</kbd> save · <kbd>H</kbd> dismiss · <kbd>A</kbd> prepare</p>
            {#if data.jobs.length === 0}
              <div class="empty-state">
                {#if data.searchFilters.savedOnly}
                  <h3>No saved jobs match this search</h3>
                  <p>Save an opening from the All jobs view, or clear the current filters to see every saved role.</p>
                  <a class="text-link" href={searchHref({ savedOnly: true, query: '', location: '', employmentType: '', workArrangement: '', sourceId: '', postedWithinDays: null, minScore: 0, hasDescription: false, categoryIds: [], page: 1 })}>Show all saved jobs</a>
                {:else if data.matchSummary.totalPostings === 0}
                  <h3>No jobs collected yet</h3>
                  <p>Refresh approved sources, import saved postings, or configure an employer board to start building your job library.</p>
                  <a class="text-link" href="/sources">Configure job sources</a>
                {:else}
                  <h3>No jobs match these filters</h3>
                  <p>Broaden your keywords or location, or remove one or more filters. Existing postings remain saved.</p>
                  <a class="text-link" href="/">Clear search filters</a>
                {/if}
              </div>
            {:else}
              {#if data.authenticated}
                <section class="panel bulk-application-toolbar" aria-label="Apply to multiple jobs">
                  <div><strong>{selectedBulkJobIds.size} selected</strong><p class="fine-print">Select up to 25 openings across search pages to create their application trackers and prepare them together in one review queue. Maxer will not submit employer forms in bulk.</p></div>
                  <div class="job-actions">
                    <button class="secondary" type="button" onclick={selectBulkJobs} disabled={bulkApplying || selectableJobIds.length === 0}>Select eligible on this page</button>
                    <button class="quiet-button" type="button" onclick={() => { selectedBulkJobIds = new Set(); bulkApplicationError = ''; }} disabled={bulkApplying || selectedBulkJobIds.size === 0}>Clear selection</button>
                    <button class="primary" type="button" onclick={createBulkApplications} disabled={bulkApplying || selectedBulkJobIds.size === 0}>{bulkApplying ? 'Building batch…' : 'Prepare selected jobs'}</button>
                  </div>
                  {#if bulkApplicationError}<p class="error" role="alert">{bulkApplicationError}</p>{/if}
                </section>
              {/if}
              <div class="job-cards-list">
                {#each data.jobs as job, index (job.id)}
                  {@const alreadyTracked = trackedJobIds.has(job.id)}
                  {@const reasons = matchReasons(job.reasonsJson)}
                  {@const skills = qualificationChips(reasons)}
                  {@const decoration = pluginDecorations[job.id]}
                  {@const displayScore = job.score === null ? null : Math.max(0, Math.min(100, job.score))}
                  {@const displayBadges = [...new Set([...pluginBadges(reasons), ...(decoration?.badges ?? [])])].slice(0, 5)}
                  <article class="job-card job-select-card" class:selected={selectedJob?.id === job.id} style={'--page-card-index:' + Math.min(index, 8)} use:selectJobFromCard={job.id}>
                    {#if data.authenticated}
                      <label class="check-option bulk-job-select"><input type="checkbox" checked={selectedBulkJobIds.has(job.id)} disabled={alreadyTracked || bulkApplying || (!selectedBulkJobIds.has(job.id) && selectedBulkJobIds.size >= 25)} onchange={(event) => toggleBulkJob(job.id, event.currentTarget.checked)} /><span>{alreadyTracked ? 'Already tracked' : 'Add to batch'}</span></label>
                    {/if}
                    <button type="button" class="job-select-button" aria-pressed={selectedJob?.id === job.id} onclick={() => selectJob(job.id)}>
                      <div class="job-select-heading">
                        <div class="job-select-copy"><h3>{job.title}</h3><p>{job.employerName}</p></div>
                        {#if displayScore !== null}
                          <span class="job-match-score" aria-label={'Core profile match score: ' + displayScore + ' out of 100'}><strong>{displayScore}</strong><small>/100</small></span>
                        {:else}
                          <span class="job-match-pending">Match pending</span>
                        {/if}
                      </div>
                      <div class="job-select-meta">
                        <span class="job-select-location">{job.locationText ?? 'Location not disclosed'}</span>
                        {#if job.employmentType}<span class="job-select-meta-chip">{job.employmentType}</span>{/if}
                        {#if job.likelyStale}<span class="job-risk-chip" title="Older or repeatedly reposted listing; availability may have changed">Likely stale</span>{/if}
                        {#if formatHourlyPay(job)}<span class="job-select-pay">{formatHourlyPay(job)}</span>{/if}
                        {#if job.qualitySignals?.length}
                          <span class="job-risk-chip">Listing signals · {job.qualitySignals.length}</span>
                        {/if}
                      </div>
                      {#if job.categoryIds.length}
                        <div class="job-card-categories" aria-label="Job categories">
                          {#each job.categoryIds as categoryId}
                            {@const category = data.categories.find((item) => item.id === categoryId)}
                            {#if category}<span class="job-category-chip" title={category.name}>{category.name}</span>{/if}
                          {/each}
                        </div>
                      {/if}
                      <p class="job-select-snippet">{(job.descriptionText ?? 'The employer did not provide a description.').replace(/\s+/g, ' ').slice(0, 150)}{(job.descriptionText ?? '').length > 150 ? '…' : ''}</p>
                      {#if skills.length}
                        <div class="qualification-chips" aria-label="Matched resume qualifications">
                          {#each skills as skill}<span><Icon name="check" size={13} />{skill}</span>{/each}
                        </div>
                      {/if}
                      {#if displayBadges.length}
                        <div class="plugin-result-badges" aria-label="Plugin labels">
                          {#each displayBadges as pluginBadge}<span>{pluginBadge}</span>{/each}
                        </div>
                      {/if}
                      {#if decoration && decoration.scoreAdjustment !== 0}<small class="job-plugin-adjustment">Plugin signal {decoration.scoreAdjustment > 0 ? '+' : ''}{decoration.scoreAdjustment} · does not change core match score or ordering</small>{/if}
                    </button>
                    {#if (job.sourceNames ?? '').toLowerCase().includes('himalayas')}
                      <p class="fine-print">Listing source: <a href="https://himalayas.app" target="_blank" rel="noopener noreferrer">Himalayas</a></p>
                    {:else if (job.sourceNames ?? '').toLowerCase().includes('remotive')}
                      <p class="fine-print">Listing source: <a href={job.sourceUrl ?? 'https://remotive.com/remote-jobs'} target="_blank" rel="noopener noreferrer">Remotive</a></p>
                    {/if}
                    <div class="job-select-actions">
                      <button type="button" class="quiet-button icon-only-action" aria-label="Save job" title="Save job" onclick={() => setDisposition(job.id, 'saved')}><Icon iconKey="save" name="bookmark_add" size={17}/></button>
{#if alreadyTracked}<a class="secondary" href="/applications">Open tracker</a>{:else}<button type="button" class="primary auto-apply-button" onclick={() => trackApplication(job.id)}><Icon name="assignment_turned_in" size={18}/>Prepare application</button>{/if}
                    </div>
                  </article>
                {/each}
              </div>
              {#if data.searchResults.total > 0}
                <JobPagination
                  total={data.searchResults.total}
                  pageSize={data.searchResults.pageSize}
                  pageCount={data.searchResults.pageCount}
                  hrefForPage={paginationHref}
                />
              {/if}
            {/if}
          </aside>
          {#if selectedJob}
            {@const activeJob = selectedJob}
            {@const selectedReasons = matchReasons(selectedJob.reasonsJson)}
            {@const selectedFactors = matchFactors(selectedJob.breakdownJson)}
            {@const selectedRequirementMatches = matchRequirementResults(selectedJob.requirementMatchesJson)}
            {@const jobRequirements = parseJobRequirements(selectedJob.descriptionText)}
            <section class="job-detail-panel" class:mobile-open={mobileDetailOpen} aria-label="Selected job details">
              <button type="button" class="mobile-detail-back" onclick={() => mobileDetailOpen = false}><Icon name="arrow_back" size={17} />Back to results</button>
              <div class="job-detail-summary">
                <div class="job-detail-title-row">
                  <div><p class="eyebrow">JOB DETAILS</p><h2 aria-label="Selected job details" aria-describedby="selected-job-title-description">{selectedJob.title}</h2>
                  <span class="sr-only" id="selected-job-title-description">{selectedJob.title}</span><p>{selectedJob.employerName}</p></div>
                  <span class="score">{selectedJob.score ?? '—'}<small>{selectedJob.score === null ? 'match pending' : '/100 match'}</small></span>
                </div>
                <div class="job-meta">
                  {#each selectedJob.categoryIds as categoryId}
                    {@const category = data.categories.find((item) => item.id === categoryId)}
                    {#if category}<span class="job-category-meta">{category.name}</span>{/if}
                  {/each}
                  <span>{selectedJob.locationText ?? 'Location not disclosed'}</span>
                  <span>{selectedJob.employmentType ?? 'Type not specified'}</span>
                  <span>{selectedJob.workArrangement ?? 'Arrangement not specified'}</span>
                  {#if formatHourlyPay(selectedJob)}<span>{formatHourlyPay(selectedJob)}</span>{/if}
                  <span class={'job-status status-' + selectedJob.status}>{selectedJob.status}</span>
                </div>
                <section class="job-safety-check" aria-labelledby="job-safety-heading">
                  <div class="job-safety-heading">
                    <h3 id="job-safety-heading">Listing signals</h3>
                    <strong>{selectedJob.qualitySignals?.length ? selectedJob.qualitySignals.length + ' indicators to review' : 'No specific indicators detected'}</strong>
                  </div>
                  <p>Local pattern checks review listing phrases, contact addresses, and link domains. These are signals with reasons, not a scam verdict or employer verification; legitimate employers may use third-party platforms and personal recruiting addresses. Confirm the opening through the employer’s official careers site before sharing sensitive information.</p>
                  {#if selectedJob.qualitySignals?.length}
                    <ul>
                      {#each selectedJob.qualitySignals as signal}
                        <li><span class={'job-safety-severity job-safety-severity--' + signal.severity}>{signal.severity === 'critical' ? 'strong signal' : signal.severity === 'high' ? 'important signal' : signal.severity}</span>{signal.message}</li>
                      {/each}
                    </ul>
                  {:else}
                    <p class="fine-print">No phrase, contact, or link-pattern indicators were detected in the available listing data. This does not establish that the job or employer is legitimate.</p>
                  {/if}
                  <small>{selectedJob.sourceAssurance === 'platform_host' ? 'The application or source link uses a recognized hiring platform; this does not verify the employer.' : selectedJob.sourceAssurance === 'domain_consistent' ? 'The posting and application links use a consistent domain; employer identity is not independently verified.' : selectedJob.sourceAssurance === 'domain_mismatch' ? 'The posting and application links use different domains. Verify that the destination is linked from the employer’s official careers site.' : 'The employer domain could not be independently confirmed from the supplied links.'}</small>
                </section>
                <JobDecisionBrief job={selectedJob} matchFactors={selectedFactors} />
                <div class="job-detail-actions">
                  {#if trackedJobIds.has(activeJob.id)}<a class="primary" href="/applications"><Icon name="assignment" size={17}/>Open application tracker</a>{:else}<button type="button" class="primary auto-apply-button" onclick={() => trackApplication(activeJob.id)}><Icon name="assignment_turned_in" size={18}/>Prepare application</button>{/if}
                  <a class="quiet-button" href={'/tailor/' + selectedJob.id}>Tailor resume</a>
                  <a class="quiet-button" href={'/cover-letters/' + selectedJob.id}>Create cover letter</a>
                  {#if selectedJob.applyUrl || selectedJob.sourceUrl}
                    <a class="quiet-button" href={selectedJob.applyUrl ?? selectedJob.sourceUrl ?? '#'} target="_blank" rel="noopener noreferrer" onclick={() => trackApplyOpen(activeJob.id)}>Open employer application</a>
                  {/if}
                  <button type="button" class="quiet-button" onclick={() => setDisposition(activeJob.id, 'saved')}>Save</button>
                  <button type="button" class="quiet-button" onclick={() => shareJob(activeJob)}>Share</button>
                </div>
                <p class="fine-print">Preparing an application creates or opens your tracker and may prepare documents. Maxer never submits an employer form without a separate, fresh review and your approval.</p>
              </div>
              <div class="job-detail-body">
                <DisclosureSection id={ 'job-requirements-' + selectedJob.id } title="Requirements summary" summary={jobRequirements.required.length + ' required · ' + jobRequirements.preferred.length + ' preferred · ' + (jobRequirements.experience.length + jobRequirements.education.length + jobRequirements.skills.length + jobRequirements.certifications.length) + ' other requirements'} tier="more">
<section class="job-requirements-section" aria-label="Job requirements summary">
                  <div class="job-requirements-intro">
                    <span class="job-requirements-heading-icon"><Icon iconKey="requirements" name="fact_check" size={21}/></span>
                    <div>
                      <h3>Requirements at a glance</h3>
                      <p>Extracted from the employer’s description. Review the original posting for definitive eligibility requirements.</p>
                    </div>
                  </div>
                  <div class="job-requirements-grid">
                    <article class="requirement-card requirement-card--required">
                      <div class="requirement-card-heading"><h4>Required qualifications</h4><span class="requirement-count">{jobRequirements.required.length}</span></div>
                      {#if jobRequirements.required.length}<ul>{#each jobRequirements.required as requirement}<li>{requirement}</li>{/each}</ul>{:else}<p class="requirement-empty">No clearly labeled required qualifications were detected.</p>{/if}
                    </article>
                    <article class="requirement-card requirement-card--preferred">
                      <div class="requirement-card-heading"><h4>Preferred qualifications</h4><span class="requirement-count">{jobRequirements.preferred.length}</span></div>
                      {#if jobRequirements.preferred.length}<ul>{#each jobRequirements.preferred as requirement}<li>{requirement}</li>{/each}</ul>{:else}<p class="requirement-empty">No preferred qualifications were detected.</p>{/if}
                    </article>
                    <article class="requirement-card requirement-card--experience">
                      <div class="requirement-card-heading"><h4>Experience and education</h4><span class="requirement-count">{jobRequirements.experience.length + jobRequirements.education.length}</span></div>
                      {#if jobRequirements.experience.length || jobRequirements.education.length}<ul>{#each [...jobRequirements.experience, ...jobRequirements.education] as requirement}<li>{requirement}</li>{/each}</ul>{:else}<p class="requirement-empty">No experience or education threshold was identified.</p>{/if}
                    </article>
                    <article class="requirement-card requirement-card--skills">
                      <div class="requirement-card-heading"><h4>Skills and credentials</h4><span class="requirement-count">{jobRequirements.skills.length + jobRequirements.certifications.length}</span></div>
                      {#if jobRequirements.skills.length || jobRequirements.certifications.length}<ul>{#each [...jobRequirements.skills, ...jobRequirements.certifications] as requirement}<li>{requirement}</li>{/each}</ul>{:else}<p class="requirement-empty">No specific skills or credentials were identified.</p>{/if}
                    </article>
                  </div>
                  <div class="job-requirements-extras" aria-label="Additional job information">
                    {#if jobRequirements.responsibilities.length}
                      <details class="requirement-accordion">
                        <summary><span class="requirement-accordion-copy"><strong>Responsibilities</strong><small>Key duties and expectations</small></span><span class="requirement-accordion-meta">{jobRequirements.responsibilities.length}</span><span class="requirement-accordion-chevron" aria-hidden="true"><Icon name="expand_more" size={20} /></span></summary>
                        <div class="requirement-accordion-content"><ul>{#each jobRequirements.responsibilities as requirement}<li>{requirement}</li>{/each}</ul></div>
                      </details>
                    {/if}
                    {#if jobRequirements.compensation.length}
                      <details class="requirement-accordion" open>
                        <summary><span class="requirement-accordion-copy"><strong>Compensation</strong><small>Pay, bonuses, and other rewards</small></span><span class="requirement-accordion-meta">{jobRequirements.compensation.length}</span><span class="requirement-accordion-chevron" aria-hidden="true"><Icon name="expand_more" size={20} /></span></summary>
                        <div class="requirement-accordion-content"><ul>{#each jobRequirements.compensation as value}<li>{value}</li>{/each}</ul></div>
                      </details>
                    {/if}
                    {#if jobRequirements.benefits.length}
                      <details class="requirement-accordion">
                        <summary><span class="requirement-accordion-copy"><strong>Benefits</strong><small>Perks and employee benefits</small></span><span class="requirement-accordion-meta">{jobRequirements.benefits.length}</span><span class="requirement-accordion-chevron" aria-hidden="true"><Icon name="expand_more" size={20} /></span></summary>
                        <div class="requirement-accordion-content"><ul>{#each jobRequirements.benefits as benefit}<li>{benefit}</li>{/each}</ul></div>
                      </details>
                    {/if}
                  </div>
                </section>
</DisclosureSection>
                <DisclosureSection id={ 'job-description-' + selectedJob.id } title="Full job description" summary={selectedJob.descriptionText ? 'Read the complete employer-provided description' : 'No description was provided by the employer'} tier="more">
<div class="job-description-sections">
                  {#if selectedJob.descriptionText}
                    {#each descriptionSections(selectedJob.descriptionText) as section,index}
                      {#if section.heading}
                        <details class="detail-description-section" open={index === 0}>
                          <summary>{section.heading}</summary>
                          <div class="job-description-full">
                            {#each section.blocks as block}
                              {#if block.type === 'paragraph'}
                                <p>{block.text}</p>
                              {:else}
                                <ul>{#each block.items as item}<li>{item}</li>{/each}</ul>
                              {/if}
                            {/each}
                          </div>
                        </details>
                      {:else}
                        <div class="job-description-full job-description-overview">
                          {#each section.blocks as block}
                            {#if block.type === 'paragraph'}
                              <p>{block.text}</p>
                            {:else}
                              <ul>{#each block.items as item}<li>{item}</li>{/each}</ul>
                            {/if}
                          {/each}
                        </div>
                      {/if}
                    {/each}
                  {:else}
                    <p class="muted">The employer did not provide a job description.</p>
                  {/if}
                </div>
</DisclosureSection>
                <section>
                  <h3>Your match</h3>
                  {#if qualificationChips(selectedReasons).length}
                    <div class="qualification-chips detail-qualifications">{#each qualificationChips(selectedReasons) as skill}<span><Icon name="check" size={13} />{skill}</span>{/each}</div>
                  {/if}
                  {#if [...new Set([...pluginBadges(selectedReasons), ...(pluginDecorations[selectedJob?.id ?? '']?.badges ?? [])])].length}
                    <div class="plugin-result-badges" aria-label="Plugin labels">
                      {#each [...new Set([...pluginBadges(selectedReasons), ...(pluginDecorations[selectedJob?.id ?? '']?.badges ?? [])])].slice(0, 5) as pluginBadge}<span>{pluginBadge}</span>{/each}
                    </div>
                  {/if}
                  {#if selectedReasons.length}
                    <ul class="match-reasons">{#each selectedReasons as reason}<li>{reason}</li>{/each}</ul>
                  {/if}
                  {#if selectedRequirementMatches.length}
                    <div class="match-requirements">
                      <h4>Qualification alignment</h4>
                      <ul class="match-reasons">
                        {#each selectedRequirementMatches as requirement}
                          <li>
                            {#if requirement.status === 'matched'}<Icon name="check_circle" size={15} />{:else if requirement.status === 'not_matched'}<Icon name="cancel" size={15} />{:else}<Icon name="help_outline" size={15} />{/if}
                            {requirement.requirement}
                            <small> · {requirement.importance === 'must' ? 'Required' : requirement.importance === 'should' ? 'Preferred' : 'Nice to have'}
                            · {requirement.status === 'matched' ? 'Found in confirmed resume' : requirement.status === 'not_matched' ? 'Not found in confirmed resume' : 'Not enough resume data'}
                            {#if requirement.hardKnockout} · Critical requirement{/if}
                            · {Math.round(requirement.confidence * 100)}% extraction confidence</small>
                          </li>
                        {/each}
                      </ul>
                    </div>
                  {/if}
                  {#if selectedFactors.length}
                    <details class="match-details">
                      <summary>
                        <span class="match-summary-copy"><strong>Score breakdown</strong><small>See how your experience compares to this role</small></span>
                        <span class="match-summary-score"><strong>{selectedJob.score ?? 0}</strong><span>/100</span><span class="match-summary-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></span>
                      </summary>
                      <div class="match-details-content">
                        <div class="match-overview">
                          <div class="match-score-indicator" style={'--match-score-angle:' + (Math.max(0, Math.min(100, selectedJob.score ?? 0)) * 3.6) + 'deg'} aria-label={'Overall match score: ' + (selectedJob.score ?? 0) + ' out of 100'}>
                            <div><strong>{selectedJob.score ?? 0}</strong><small>match</small></div>
                          </div>
                          <div class="match-overview-copy"><strong>How your profile aligns</strong><p>Each factor contributes to the overall score. The bars show how closely your profile matches the requirements in that area.</p></div>
                        </div>
                        <div class="match-factors">
                          {#each selectedFactors as factor}
                            <div class={'match-factor ' + (factor.score / factor.max >= 0.75 ? 'match-factor--strong' : factor.score / factor.max >= 0.45 ? 'match-factor--moderate' : 'match-factor--weak')}>
                              <div class="match-factor-heading"><span>{factor.label}</span><strong>{factor.score}<small>/{factor.max}</small></strong></div>
                              <div class="match-factor-track" role="progressbar" aria-label={factor.label} aria-valuemin="0" aria-valuemax={factor.max} aria-valuenow={factor.score}><span style={'--factor-fill:' + Math.round(factor.score / factor.max * 100) + '%'}></span></div>
                            </div>
                          {/each}
                        </div>
                      </div>
                    </details>
                  {/if}
                </section>
                <DisclosureSection id={ 'job-listing-information-' + selectedJob.id } title="Listing details" summary="Original source, posting freshness, and categories" tier="more">
<section class="job-detail-meta">
                  <h3>Listing information</h3>
                  <p>Posted {formatDateTime(selectedJob.postedAt)}</p>
                  <p>Last seen {freshnessLabel(selectedJob.lastSeenAt)} · {formatDateTime(selectedJob.lastSeenAt)}</p>
                  {#if selectedJob.sourceDetails.length}
                    <h4>Sources</h4>
                    {#each selectedJob.sourceDetails as source}
                      <p><strong>{source.name}</strong>{#if source.url} · <a href={source.url} target="_blank" rel="noopener noreferrer">Original listing</a>{/if}</p>
                    {/each}
                  {/if}
                </section>
</DisclosureSection>
                <section class="job-category-editor">
                  <div><h3>Your categories</h3><p class="fine-print">Built-in categories are suggested automatically. Choose custom labels for your own organization.</p></div>
                  {#if data.categories.some((item) => !item.isBuiltin)}
                    <div class="job-category-options">
                      {#each data.categories.filter((item) => !item.isBuiltin) as category (category.id)}
                        <label class="job-category-option"><input type="checkbox" checked={selectedCategoryIds.includes(category.id)} onchange={(event) => selectedCategoryIds = event.currentTarget.checked ? [...selectedCategoryIds, category.id] : selectedCategoryIds.filter((id) => id !== category.id)} /><span class="category-color" style={'--category-color:'+category.color}></span>{category.name}</label>
                      {/each}
                    </div>
                    <button type="button" class="secondary" onclick={saveSelectedJobCategories} disabled={categorySaving}>{categorySaving ? 'Saving…' : 'Save categories'}</button>
                  {:else}
                    <p class="fine-print">Create a custom category before assigning labels to this job.</p>
                    <a class="text-link" href="/categories">Create custom category</a>
                  {/if}
                </section>
                <div class="job-detail-secondary-actions">
                  <button type="button" class="quiet-button dismiss-job-button" onclick={() => { dismissJobId = activeJob.id; dismissDialogOpen = true; }}>Dismiss job</button>
                </div>
              </div>
            </section>
          {:else}
            <section class="job-detail-panel job-detail-placeholder"><div><p class="eyebrow">SELECT A JOB</p><h2>Your next opportunity, at a glance.</h2><p class="muted">Choose a job from the list to review the description, qualifications, and application actions.</p></div></section>
          {/if}
        </div>
      </section>
      {#if data.hiddenJobs.length > 0}
        <DisclosureSection id="jobs-dismissed" title="Dismissed jobs" summary={data.hiddenJobs.length + ' dismissed listings · restore jobs to your results'} tier="more">
<section class="section">
          <div class="section-heading">
            <div><p class="eyebrow">RECOVERABLE LISTINGS</p><h2>Dismissed jobs</h2></div>
          </div>
          <div class="job-list">
            {#each data.hiddenJobs as job (job.id)}
              <article class="job-card">
                <div class="job-main">
                  <h3>{job.title}</h3>
                  <p>{job.employerName} · {job.locationText ?? 'Location not disclosed'}</p>
                  {#if job.distanceMiles !== null}<p class="fine-print">~{Math.round(job.distanceMiles)} mi straight-line</p>{/if}
                  {#if formatHourlyPay(job)}<p class="fine-print">{formatHourlyPay(job)}</p>{/if}
                  <p class="fine-print">Last seen {new Date(job.lastSeenAt).toLocaleString()}</p>
                </div>
                <div class="job-actions">
                  {#if job.sourceUrl}<a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
                  <button type="button" class="secondary" onclick={() => setDisposition(job.id, 'seen')}>Restore job</button>
                </div>
              </article>
            {/each}
          </div>
        </section>
</DisclosureSection>
      {/if}
      <div class="two-column">
        <DisclosureSection id="jobs-feed-setup" title="Advanced source setup" summary="Manage permitted feeds and source-specific settings" tier="advanced" description="Feed configuration can trigger external requests. Only add sources whose terms and permissions allow the intended use.">
<section class="panel">
          <div class="section-heading"><div><p class="eyebrow">CONNECTORS</p><h2>Connected job feeds</h2></div><a href="/sources">Manage</a></div>
          {#if data.sources.length}
            <p class="fine-print">{data.sources.filter((source) => source.enabled).length} of {data.sources.length} sources enabled</p>
          {:else}
            <p class="muted">No employer boards configured.</p>
          {/if}
          <form class="compact-form" onsubmit={addSource}>
            <label for="source-kind">Source type</label><select id="source-kind" bind:value={sourceKind}><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option></select>
            <label for="source-name">Employer name</label><input id="source-name" bind:value={sourceName} maxlength="100" required placeholder="Employer" />
            <label for="source-id">Board identifier</label><input id="source-id" bind:value={sourceIdentifier} maxlength="80" required placeholder="employer-board-id" />
            <button type="submit" class="secondary" disabled={working}>Add employer board</button>
          </form>
        </section>
</DisclosureSection>
        <DisclosureSection id="jobs-manual-save" title="Manual job entry" summary="Save a job from a public HTTPS posting URL" tier="more" description="Manual imports are validated and treated as untrusted external job content.">
<section class="panel">
          <div class="section-heading"><div><p class="eyebrow">MANUAL CAPTURE</p><h2>Save a job</h2></div></div>
          <form class="compact-form" onsubmit={addManualJob}>
            <label for="manual-title">Job title</label><input id="manual-title" bind:value={manualTitle} required maxlength="250" />
            <label for="manual-employer">Employer</label><input id="manual-employer" bind:value={manualEmployer} required maxlength="200" />
            <label for="manual-location">Location</label><input id="manual-location" bind:value={manualLocation} maxlength="250" />
            <label for="manual-url">Posting URL (HTTPS)</label><input id="manual-url" type="url" bind:value={manualUrl} required placeholder="https://" />
            <button type="submit" class="secondary" disabled={working}>Save job</button>
          </form>
        </section>
</DisclosureSection>

        <DisclosureSection id="jobs-bulk-import" title="Bulk import jobs" summary="Import a CSV file or browser bookmarks export" tier="more" description="Imports only the job details and URLs in your file. Maxer does not crawl those websites as part of a bulk import.">
          <section class="panel">
            <div class="section-heading"><div><p class="eyebrow">USER-SUPPLIED IMPORT</p><h2>Import saved postings</h2></div></div>
            <form class="compact-form" onsubmit={importBulkJobs}>
              <label for="bulk-job-import-format">Import format</label>
              <select id="bulk-job-import-format" bind:value={bulkImportFormat}>
                <option value="csv">CSV spreadsheet</option>
                <option value="bookmarks">Netscape browser bookmarks HTML</option>
              </select>
              <label for="bulk-job-import-file">Import file</label>
              <input id="bulk-job-import-file" type="file" accept={bulkImportFormat === 'csv' ? '.csv,text/csv' : '.html,text/html'} required />
              <p class="muted">CSV columns: title, url, company, location, description. Up to 500 jobs and 2 MiB per file.</p>
              <button type="submit" class="secondary" disabled={bulkImporting}>{bulkImporting ? 'Importing…' : 'Import jobs'}</button>
              {#if bulkImportNotice}<p class="notice" role="status">{bulkImportNotice}</p>{/if}
              {#if bulkImportError}<p class="error" role="alert">{bulkImportError}</p>{/if}
            </form>
          </section>
        </DisclosureSection>

      </div>
      <Dialog bind:open={shareDialogOpen} title="Share this job" description="Copy the public job link to share it with someone.">
    <label class="share-link-field">Job link
      <input value={shareUrl} readonly onfocus={(event) => event.currentTarget.select()} />
    </label>
    <p class="fine-print" role="status">{shareCopyNotice}</p>
    <div class="job-actions">
      <button class="primary" type="button" onclick={copySharedJobUrl}>Copy link</button>
      <button class="secondary" type="button" onclick={() => shareDialogOpen = false}>Close</button>
    </div>
  </Dialog>
</main>
    <footer class="footer">Maxer · Local-first job discovery · Phase 1 foundation</footer>
  </div>
{/if}



<style>
  .job-search-page { display: grid; gap: 1.1rem; }
  .job-search-page > :global(.ui-page-header) { margin: 0; padding-bottom: 1rem; border-bottom: 1px solid var(--mx-border); }
  .job-search-page > :global(.ui-page-header .ui-page-description) { max-width: 760px; }
  .job-search-page .workspace-shortcuts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 0; padding: 5px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .job-search-page .workspace-shortcuts a { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 6px 10px; border-radius: 8px; color: var(--mx-muted); font-size: 11px; font-weight: 700; text-decoration: none; }
  .job-search-page .workspace-shortcuts a:hover { background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .job-search-page .workspace-shortcuts :global(.ui-badge) { margin-left: auto; font-variant-numeric: tabular-nums; }
  .job-search-controls { display: grid; gap: 1rem; border-radius: 14px; }
  .job-search-controls .section-heading { margin: 0; }
  .job-search-controls .section-heading h2 { margin: .2rem 0 .4rem; font-size: 1.15rem; }
  .job-search-controls .section-heading .muted { max-width: 72ch; font-size: .8rem; line-height: 1.55; }
  .job-search-controls .search-toolbar-form { gap: 1rem; padding: 0; }
  .job-search-controls .search-basic-grid { grid-template-columns: minmax(220px,1.8fr) minmax(180px,1.2fr) repeat(3,minmax(125px,.8fr)); gap: .75rem; }
  .job-search-controls .search-basic-grid label { gap: .4rem; font-size: .75rem; font-weight: 650; }
  .job-search-controls .search-basic-grid input, .job-search-controls .search-basic-grid select { min-height: 44px; border-radius: 9px; }
  .job-search-controls .search-toolbar-actions { padding-top: .15rem; }
  .job-search-controls .search-toolbar-actions button { min-height: 42px; }
  .job-search-controls .saved-presets-grid { padding-top: .75rem; }
  .job-search-controls .preset-save-row, .job-search-controls .preset-load-row { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; }
  .job-search-controls .preset-save-row label, .job-search-controls .preset-load-row label { flex: 1 1 240px; }
  .job-search-page .job-search-metrics { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 0; margin: 0; overflow: hidden; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .job-search-page .job-search-metrics article { display: grid; gap: .2rem; padding: .85rem 1rem; border: 0; border-right: 1px solid var(--mx-border); }
  .job-search-page .job-search-metrics article:last-child { border-right: 0; }
  .job-search-page .job-search-metrics span { margin: 0; font-size: .72rem; }
  .job-search-page .job-search-metrics strong { font-size: 1.35rem; }
  .job-search-page .job-results-section { display: grid; gap: .9rem; margin-top: .25rem; }
  .job-search-page .job-results-section > .section-heading { align-items: end; margin: 0; }
  .job-search-page .job-results-section h2 { margin: .15rem 0 .2rem; font-size: 1.35rem; }
  .job-search-page .job-result-views { display: flex; align-items: center; gap: .25rem; width: fit-content; padding: .25rem; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface-muted); }
  .job-search-page .job-result-views a { display: inline-flex; min-height: 38px; align-items: center; padding: .4rem .8rem; border-radius: 7px; color: var(--mx-muted); font-size: .78rem; font-weight: 700; text-decoration: none; }
  .job-search-page .job-result-views a.active { background: var(--mx-surface); color: var(--mx-text); box-shadow: 0 1px 3px color-mix(in srgb,var(--mx-text) 9%,transparent); }
  .job-search-page .active-filter-chip { display: inline-flex; align-items: center; gap: .3rem; min-height: 30px; text-decoration: none; }
  .job-search-page .job-browser { grid-template-columns: minmax(320px,.92fr) minmax(0,1.08fr); align-items: start; gap: 1rem; }
  .job-search-page .job-browser-list { max-height: calc(100vh - 126px); gap: .6rem; padding: 0 .25rem .25rem 0; }
  .job-search-page .job-cards-list { gap: .6rem; }
  .job-search-page .job-select-card { border-radius: 12px; }
  .job-search-page .job-select-card.selected { border-color: var(--mx-accent); box-shadow: 0 0 0 1px var(--mx-accent); }
  .job-search-page .job-select-button { padding: 1rem; }
  .job-search-page .job-select-heading h3 { font-size: .9rem; }
  .job-search-page .job-select-heading p { margin: .2rem 0 0; font-size: .76rem; }
  .job-search-page .job-match-score { min-width: 50px; }
  .job-search-page .job-match-score strong { font-size: 1.05rem; }
  .job-search-page .job-match-pending { padding: .3rem .45rem; border: 1px solid var(--mx-border); border-radius: 7px; color: var(--mx-muted); font-size: .66rem; font-weight: 650; white-space: nowrap; }
  .job-search-page .job-plugin-adjustment { display: block; padding: 0 1rem .5rem; color: var(--mx-muted); font-size: .66rem; }
  .job-search-page .job-select-meta { gap: .35rem; }
  .job-search-page .job-select-snippet { margin-top: .65rem; font-size: .74rem; line-height: 1.55; }
  .job-search-page .job-detail-panel { top: 80px; max-height: calc(100vh - 94px); border-radius: 14px; }
  .job-search-page .job-detail-summary { padding: 1.15rem; }
  .job-search-page .job-detail-title-row h2 { font-size: 1.35rem; }
  .job-search-page .job-detail-body { gap: 1.2rem; padding: 1.15rem; }
  .job-search-page .search-run-report { display: grid; gap: .55rem; padding: .75rem 1rem; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface); }
  .job-search-page .search-run-report summary { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; cursor: pointer; font-size: .75rem; }
  .job-search-page .search-run-report summary span { color: var(--mx-muted); font-weight: 500; }
  .job-search-page .search-run-report-list { display: grid; grid-template-columns: repeat(auto-fit,minmax(180px,1fr)); gap: .35rem .75rem; padding-top: .5rem; border-top: 1px solid var(--mx-border); }
  .job-search-page .search-run-report-list > div { display: flex; align-items: center; justify-content: space-between; gap: .5rem; font-size: .7rem; }
  .job-search-page .search-run-report-list strong { color: var(--mx-success); }
  .job-search-page .search-run-report-list strong.search-run-failed { color: var(--mx-danger); }
  .job-search-page .job-keyboard-hint { margin: 0; color: var(--mx-muted); font-size: .68rem; }
  .job-search-page .job-keyboard-hint kbd { display: inline-block; min-width: 1.25rem; margin: 0 .08rem; padding: .08rem .25rem; border: 1px solid var(--mx-border); border-radius: 4px; background: var(--mx-surface); color: var(--mx-text); font: inherit; font-weight: 700; text-align: center; }
  @media (max-width: 1050px) {
    .job-search-controls .search-basic-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .job-search-controls .search-basic-grid label:first-child { grid-column: 1 / -1; }
    .job-search-page .job-browser { grid-template-columns: minmax(0,1fr); }
    .job-search-page .job-detail-panel { position: relative; top: auto; max-height: none; }
  }
  @media (max-width: 680px) {
    .job-search-page > :global(.ui-page-header .ui-page-actions) { width: 100%; }
    .job-search-page > :global(.ui-page-header .ui-page-actions button), .job-search-page > :global(.ui-page-header .ui-page-actions a) { flex: 1; }
    .job-search-page .workspace-shortcuts { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .job-search-page .workspace-shortcuts a { flex: 0 0 auto; }
    .job-search-page .workspace-shortcuts :global(.ui-badge) { margin-left: 0; }
    .job-search-page .job-search-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .job-search-page .job-search-metrics article:nth-child(2) { border-right: 0; }
    .job-search-page .job-search-metrics article:nth-child(-n+2) { border-bottom: 1px solid var(--mx-border); }
    .job-search-controls .search-basic-grid { grid-template-columns: minmax(0,1fr); }
    .job-search-controls .search-basic-grid label:first-child { grid-column: auto; }
    .job-search-page .job-results-section > .section-heading { align-items: flex-start; }
    .job-search-page .job-keyboard-hint { display: none; }
    .job-search-page .job-detail-panel.mobile-open { position: fixed; inset: 0; z-index: 80; max-height: 100dvh; overflow: auto; border-radius: 0; }
  }
</style>