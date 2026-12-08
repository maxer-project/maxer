<svelte:head><title>Job decisions · Maxer</title></svelte:head>

<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import JobDecisionBrief from '#lib/components/ui/JobDecisionBrief.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { PageData } from './$types.js';
  type JobDecision = 'interested' | 'apply' | 'pass' | 'revisit';

  export let data: PageData;

  type DecisionFilter = 'all' | 'unreviewed' | JobDecision | 'tracked';
  type DecisionSort = 'priority' | 'match' | 'newest' | 'recently_seen' | 'employer';
  const filters: Array<{ value: DecisionFilter; label: string }> = [
    { value: 'all', label: 'All jobs' },
    { value: 'unreviewed', label: 'Unreviewed' },
    { value: 'interested', label: 'Interested' },
    { value: 'apply', label: 'Apply next' },
    { value: 'revisit', label: 'Revisit' },
    { value: 'pass', label: 'Passed' },
    { value: 'tracked', label: 'Tracked' }
  ];

  let activeFilter: DecisionFilter = 'all';
  let sortOrder: DecisionSort = 'priority';
  let searchQuery = '';
  let selectedJobId = data.items[0]?.id ?? '';
  let decisionReason = data.items.find((job) => job.id === selectedJobId)?.decisionReason ?? '';
  let lastDecisionReasonJobId = selectedJobId;
  let saving = false;
  let confirmingPass = false;
  let notice = '';
  let errorMessage = '';
  let compareIds: string[] = [];

  $: filteredItems = data.items.filter((job) => {
    const query = searchQuery.trim().toLocaleLowerCase('en-US');
    const matchesQuery = !query || [job.title, job.employerName, job.locationText ?? '']
      .join(' ').toLocaleLowerCase('en-US').includes(query);
    const matchesFilter = activeFilter === 'all'
      || (activeFilter === 'unreviewed' && job.decision === null)
      || (activeFilter === 'tracked' && Boolean(job.applicationId))
      || job.decision === activeFilter;
    return matchesQuery && matchesFilter;
  }).toSorted((left, right) => {
    const timestamp = (value: string | null): number => {
      if (!value) return Number.NEGATIVE_INFINITY;
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
    };
    const newestFirst = (a: string | null, b: string | null): number => {
      const aTime = timestamp(a);
      const bTime = timestamp(b);
      if (aTime === bTime) return 0;
      return bTime > aTime ? 1 : -1;
    };
    if (sortOrder === 'match') {
      return (right.score ?? -1) - (left.score ?? -1) ||
        newestFirst(left.lastSeenAt, right.lastSeenAt);
    }
    if (sortOrder === 'newest') {
      return newestFirst(left.postedAt, right.postedAt) ||
        newestFirst(left.lastSeenAt, right.lastSeenAt);
    }
    if (sortOrder === 'recently_seen') return newestFirst(left.lastSeenAt, right.lastSeenAt);
    if (sortOrder === 'employer') {
      return left.employerName.localeCompare(right.employerName) ||
        left.title.localeCompare(right.title);
    }
    const priority: Record<string, number> = {
      undecided: 0,
      apply: 1,
      interested: 2,
      revisit: 3,
      pass: 4
    };
    return (priority[left.decision ?? 'undecided'] ?? 5) -
      (priority[right.decision ?? 'undecided'] ?? 5) ||
      (right.score ?? -1) - (left.score ?? -1) ||
      newestFirst(left.lastSeenAt, right.lastSeenAt);
  });
  $: selectedJob = filteredItems.find((job) => job.id === selectedJobId) ?? filteredItems[0] ?? null;
  $: syncDecisionReason(selectedJob);
  $: comparisonJobs = compareIds
    .map((id) => data.items.find((job) => job.id === id))
    .filter((job): job is PageData['items'][number] => Boolean(job));
  $: interestedCount = data.items.filter((job) => job.decision === 'interested').length;
  $: applyCount = data.items.filter((job) => job.decision === 'apply').length;
  $: unreviewedCount = data.items.filter((job) => job.decision === null).length;
  $: trackedCount = data.items.filter((job) => Boolean(job.applicationId)).length;

  function filterCount(filter: DecisionFilter): number {
    if (filter === 'all') return data.items.length;
    if (filter === 'unreviewed') return unreviewedCount;
    if (filter === 'tracked') return trackedCount;
    return data.items.filter((job) => job.decision === filter).length;
  }

  function changeFilter(filter: DecisionFilter): void {
    activeFilter = filter;
    confirmingPass = false;
    errorMessage = '';
  }

  function syncDecisionReason(job: PageData['items'][number] | null): void {
    if (!job) {
      lastDecisionReasonJobId = '';
      decisionReason = '';
      confirmingPass = false;
      return;
    }
    if (job.id === lastDecisionReasonJobId) return;
    lastDecisionReasonJobId = job.id;
    decisionReason = job.decisionReason ?? '';
    confirmingPass = false;
  }

  function selectJob(id: string): void {
    selectedJobId = id;
    lastDecisionReasonJobId = id;
    decisionReason = data.items.find((job) => job.id === id)?.decisionReason ?? '';
    confirmingPass = false;
    notice = '';
    errorMessage = '';
  }

  function decisionLabel(decision: JobDecision | null): string {
    if (decision === 'interested') return 'Interested';
    if (decision === 'apply') return 'Apply next';
    if (decision === 'pass') return 'Passed';
    if (decision === 'revisit') return 'Revisit';
    return 'To review';
  }

  function listingLabel(status: PageData['items'][number]['status']): string {
    if (status === 'active') return 'Active';
    if (status === 'stale') return 'Possibly stale';
    if (status === 'closed') return 'Closed';
    return 'Not verified';
  }

  function listingClass(status: PageData['items'][number]['status']): string {
    return 'listing-pill listing-pill--' + status;
  }

  function formatDateOnly(value: string | null): string {
    if (!value) return 'Not listed';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Date unavailable'
      : date.toLocaleDateString(undefined, { dateStyle: 'medium' });
  }

  function decisionClass(decision: JobDecision | null): string {
    return decision ? 'decision-pill decision-pill--' + decision : 'decision-pill decision-pill--none';
  }

  function formatDate(value: string | null): string {
    if (!value) return 'Not recorded';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Date unavailable'
      : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function payLabel(job: PageData['items'][number]): string {
    const min = job.payMinCents;
    const max = job.payMaxCents;
    if (min === null && max === null) return 'Not listed';
    const currency = job.currency && /^[A-Z]{3}$/i.test(job.currency) ? job.currency.toUpperCase() : null;
    const format = (value: number): string => {
      if (currency) {
        try {
          return new Intl.NumberFormat(undefined, {
            style: 'currency',
            currency,
            maximumFractionDigits: 0
          }).format(value / 100);
        } catch { /* Use a numeric label when the stored currency is invalid. */ }
      }
      return (value / 100).toLocaleString(undefined, { maximumFractionDigits: 0 }) +
        (currency ? ' ' + currency : '');
    };
    let range = '';
    if (min !== null && max !== null) range = min === max ? format(min) : format(min) + '–' + format(max);
    else if (min !== null) range = 'From ' + format(min);
    else if (max !== null) range = 'Up to ' + format(max);
    return range + (job.payPeriod ? ' per ' + job.payPeriod : '');
  }

  function toggleCompare(id: string, checked: boolean): void {
    if (checked) {
      if (compareIds.length >= 4) {
        errorMessage = 'Compare up to four jobs at a time.';
        return;
      }
      compareIds = [...compareIds, id];
    } else {
      compareIds = compareIds.filter((item) => item !== id);
    }
    errorMessage = '';
  }

  async function saveDecision(decision: JobDecision): Promise<void> {
    if (!selectedJob || saving) return;
    saving = true;
    confirmingPass = false;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/jobs/' + encodeURIComponent(selectedJob.id) + '/decision', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision, reason: decisionReason })
      });
      const result = await response.json() as { error?: string; applicationId?: string | null };
      if (!response.ok) throw new Error(result.error ?? 'The decision could not be saved.');
      notice = decision === 'apply'
        ? 'Application tracker created or reused. Nothing was submitted to the employer.'
        : 'Decision saved.';
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The decision could not be saved.';
    } finally {
      saving = false;
    }
  }
</script>

<main class="content job-decisions-page">
  <PageHeader
    title="Job decisions"
    description="Review the evidence, compare promising roles, and keep a record of why you chose to pursue or pass on each opening."
  >
    <svelte:fragment slot="actions">
      <a class="quiet-button" href="/"><Icon name="search" size={16} />Back to job search</a>
    </svelte:fragment>
  </PageHeader>

  <section class="decision-summary" aria-label="Decision overview">
    <button type="button" class:active={activeFilter === 'unreviewed'} aria-pressed={activeFilter === 'unreviewed'} onclick={() => changeFilter('unreviewed')}>
      <span>To review</span><strong>{unreviewedCount}</strong><small>Need an initial decision</small>
    </button>
    <button type="button" class:active={activeFilter === 'apply'} aria-pressed={activeFilter === 'apply'} onclick={() => changeFilter('apply')}>
      <span>Apply next</span><strong>{applyCount}</strong><small>Marked to pursue</small>
    </button>
    <button type="button" class:active={activeFilter === 'interested'} aria-pressed={activeFilter === 'interested'} onclick={() => changeFilter('interested')}>
      <span>Interested</span><strong>{interestedCount}</strong><small>Saved for consideration</small>
    </button>
    <button type="button" class:active={activeFilter === 'tracked'} aria-pressed={activeFilter === 'tracked'} onclick={() => changeFilter('tracked')}>
      <span>Tracked</span><strong>{trackedCount}</strong><small>Have an application record</small>
    </button>
  </section>

  {#if notice}<p class="decision-feedback decision-feedback--success" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="decision-feedback decision-feedback--error" role="alert">{errorMessage}</p>{/if}

  <section class="decision-workspace" aria-label="Job decision workspace">
    <aside class="decision-queue panel">
      <div class="decision-queue-heading">
        <div>
          <p class="eyebrow">YOUR JOBS</p>
          <h2>Review queue</h2>
          <p>{filteredItems.length} of {data.items.length} current postings</p>
        </div>
        <a href="/" aria-label="Find more jobs" title="Find more jobs"><Icon name="plus" size={18} /></a>
      </div>

      <label class="decision-search">
        <span class="sr-only">Search reviewed jobs</span>
        <Icon name="search" size={17} />
        <input bind:value={searchQuery} placeholder="Search title, employer, location" />
      </label>

      <nav class="decision-filters" aria-label="Filter job decisions">
        {#each filters as filter}
          <button
            type="button"
            class:active={activeFilter === filter.value}
            aria-pressed={activeFilter === filter.value}
            onclick={() => changeFilter(filter.value)}
          ><span>{filter.label}</span><strong>{filterCount(filter.value)}</strong></button>
        {/each}
      </nav>

      <div class="decision-queue-controls">
        <label for="decision-sort">Sort by</label>
        <select id="decision-sort" bind:value={sortOrder}>
          <option value="priority">Decision priority</option>
          <option value="match">Existing match score</option>
          <option value="newest">Posting date</option>
          <option value="recently_seen">Recently seen</option>
          <option value="employer">Employer A–Z</option>
        </select>
      </div>
      <div class="decision-queue-results" aria-live="polite">
        <span>{filteredItems.length} {filteredItems.length === 1 ? 'result' : 'results'}</span>
        <span>Compare up to four</span>
      </div>

      <div class="decision-job-list">
        {#if filteredItems.length === 0}
          <div class="decision-empty">
            <Icon name="inbox" size={26} />
            <strong>{data.items.length === 0 ? 'No saved opportunities yet' : 'No jobs in this view'}</strong>
            <p>{data.items.length === 0 ? 'Add jobs from the Jobs workspace to review their evidence and record decisions here.' : 'Change the filter or search terms to find another posting.'}</p>
            {#if data.items.length === 0}
              <a class="secondary" href="/">Open job search</a>
            {:else}
              <button type="button" class="quiet-button" onclick={() => { searchQuery = ''; changeFilter('all'); }}>Clear filters</button>
            {/if}
          </div>
        {:else}
          {#each filteredItems as job (job.id)}
            <article class:active={selectedJob?.id === job.id} class="decision-job-card">
              <div class="decision-job-card-top">
                <button
                  type="button"
                  class="decision-job-select"
                  aria-pressed={selectedJob?.id === job.id}
                  onclick={() => selectJob(job.id)}
                >
                  <strong>{job.title}</strong>
                  <span>{job.employerName}</span>
                  <small>{job.locationText ?? 'Location not listed'}</small>
                </button>
                <label class="decision-compare-check" title="Add to comparison">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(job.id)}
                    disabled={!compareIds.includes(job.id) && compareIds.length >= 4}
                    onchange={(event) => toggleCompare(job.id, (event.currentTarget as HTMLInputElement).checked)}
                  />
                  <span class="sr-only">Compare {job.title} at {job.employerName}</span>
                </label>
              </div>
              <div class="decision-job-card-meta">
                <span class={decisionClass(job.decision)}>{decisionLabel(job.decision)}</span>
                <span class={listingClass(job.status)}>{listingLabel(job.status)}</span>
                {#if job.applicationId}<span class="decision-tracked">Tracked</span>{/if}
              </div>
              <div class="decision-job-card-match">
                <span>Existing match</span>
                <strong>{job.score === null ? 'Unavailable' : Math.round(job.score) + '/100'}</strong>
              </div>
              <div class="decision-job-card-foot">
                <span>{payLabel(job)}</span>
                <span>Seen {formatDateOnly(job.lastSeenAt)}</span>
              </div>
            </article>
          {/each}
        {/if}
      </div>
    </aside>

    <section class="decision-detail panel" aria-label="Selected job decision">
      {#if selectedJob}
        <div class="decision-detail-heading">
          <div>
            <p class="eyebrow">DECISION REVIEW</p>
            <h2>{selectedJob.title}</h2>
            <p>{selectedJob.employerName} · {selectedJob.locationText ?? 'Location not listed'}</p>
          </div>
          <div class="decision-detail-status">
            <span class={decisionClass(selectedJob.decision)}>{decisionLabel(selectedJob.decision)}</span>
            <span class={listingClass(selectedJob.status)}>{listingLabel(selectedJob.status)}</span>
          </div>
        </div>

        <dl class="decision-fact-grid" aria-label="Opportunity facts">
          <div><dt>Existing match</dt><dd>{selectedJob.score === null ? 'Unavailable' : Math.round(selectedJob.score) + '/100'}</dd></div>
          <div><dt>Compensation</dt><dd>{payLabel(selectedJob)}</dd></div>
          <div><dt>Work arrangement</dt><dd>{selectedJob.workArrangement ?? 'Not specified'}</dd></div>
          <div><dt>Employment type</dt><dd>{selectedJob.employmentType ?? 'Not specified'}</dd></div>
          <div><dt>Posted</dt><dd>{formatDateOnly(selectedJob.postedAt)}</dd></div>
          <div><dt>Last verified</dt><dd>{formatDate(selectedJob.lastVerifiedAt)}</dd></div>
        </dl>

        {#if selectedJob.applicationId}
          <p class="decision-tracker-link">
            <Icon name="assignment" size={17} />
            Application tracker: {selectedJob.applicationStatus ?? 'saved'}
            <a href={'/applications#application-' + encodeURIComponent(selectedJob.applicationId)}>Open application</a>
          </p>
        {/if}

        <JobDecisionBrief
          job={selectedJob}
          marketBenchmark={selectedJob.marketBenchmark}
          marketDataAvailable={selectedJob.marketDataAvailable}
        />

        <section class="decision-action-panel" aria-labelledby="record-decision-title">
          <div>
            <p class="eyebrow">YOUR CALL</p>
            <h3 id="record-decision-title">What should happen next?</h3>
            <p>Record a reason so you can understand this choice when you review the role later.</p>
          </div>
          <label for="decision-reason">Reason or follow-up note <span>(optional, 500 characters)</span></label>
          <textarea
            id="decision-reason"
            bind:value={decisionReason}
            maxlength="500"
            rows="3"
            placeholder="For example: strong experience match, pay needs confirmation, or check the schedule later."
          ></textarea>
          <div class="decision-actions">
            <button type="button" class="primary" onclick={() => void saveDecision('interested')} disabled={saving}>
              <Icon name="bookmark" size={16} />Interested
            </button>
            {#if !selectedJob.applicationId}
              <button type="button" class="secondary" onclick={() => void saveDecision('apply')} disabled={saving}>
                <Icon name="arrow-right" size={16} />Apply next
              </button>
            {/if}
            <button type="button" class="secondary" onclick={() => void saveDecision('revisit')} disabled={saving}>
              <Icon name="history" size={16} />Revisit
            </button>
            {#if !confirmingPass}
              <button type="button" class="quiet-button decision-pass-button" onclick={() => confirmingPass = true} disabled={saving}>
                <Icon name="x" size={16} />Pass
              </button>
            {/if}
            {#if saving}<span class="decision-saving" role="status">Saving…</span>{/if}
          </div>
          {#if confirmingPass}
            <div class="decision-pass-confirm" role="group" aria-label="Confirm pass decision">
              <div>
                <strong>Pass on this opportunity?</strong>
                <p>It will be hidden from ordinary job search but remain in this decision workspace and its history.</p>
              </div>
              <div>
                <button type="button" class="secondary" onclick={() => confirmingPass = false} disabled={saving}>Cancel</button>
                <button type="button" class="danger" onclick={() => void saveDecision('pass')} disabled={saving}>Confirm pass</button>
              </div>
            </div>
          {/if}
          {#if selectedJob.decisionUpdatedAt}
            <p class="decision-last-updated">Last decision: {formatDate(selectedJob.decisionUpdatedAt)}</p>
          {/if}
        </section>

        <section class="decision-history" aria-labelledby="decision-history-title">
          <div class="decision-history-heading">
            <div><p class="eyebrow">AUDIT TRAIL</p><h3 id="decision-history-title">Decision history</h3></div>
            <span>{selectedJob.history.length} recorded {selectedJob.history.length === 1 ? 'decision' : 'decisions'}</span>
          </div>
          {#if selectedJob.history.length}
            <ol>
              {#each selectedJob.history as item (item.id)}
                <li>
                  <div><strong>{decisionLabel(item.decision)}</strong><time datetime={item.createdAt}>{formatDate(item.createdAt)}</time></div>
                  {#if item.reason}<p>{item.reason}</p>{:else}<p class="decision-history-empty">No reason was added.</p>{/if}
                </li>
              {/each}
            </ol>
          {:else if selectedJob.decision}
            <p class="decision-history-empty">This posting has an older saved disposition. New decisions will appear here with their reasons and timestamps.</p>
          {:else}
            <p class="decision-history-empty">No decision recorded yet.</p>
          {/if}
        </section>

        {#if selectedJob.sourceUrl || selectedJob.applyUrl || selectedJob.manualUrl}
          <p class="decision-original-link">
            <a href={selectedJob.sourceUrl ?? selectedJob.applyUrl ?? selectedJob.manualUrl ?? ''} target="_blank" rel="noopener noreferrer">
              Verify the original posting <Icon name="open_in_new" size={15} />
            </a>
          </p>
        {/if}
      {:else}
        <div class="decision-empty decision-empty--detail">
          <Icon name="work_outline" size={30} />
          <strong>Select a job to review its decision brief</strong>
          <p>Your saved postings and current candidates will appear in the review queue.</p>
        </div>
      {/if}
    </section>
  </section>

  {#if comparisonJobs.length >= 2}
    <section class="panel decision-comparison" aria-labelledby="decision-comparison-title">
      <div class="decision-history-heading">
        <div><p class="eyebrow">SIDE-BY-SIDE</p><h2 id="decision-comparison-title">Compare selected jobs</h2></div>
        <button type="button" class="quiet-button" onclick={() => compareIds = []}>Clear comparison</button>
      </div>
      <div class="decision-comparison-scroll">
        <table>
          <thead><tr><th scope="col">Factor</th>{#each comparisonJobs as job (job.id)}<th scope="col">{job.title}<small>{job.employerName}</small></th>{/each}</tr></thead>
          <tbody>
            <tr><th scope="row">Existing match</th>{#each comparisonJobs as job (job.id)}<td>{job.score === null ? 'Unavailable' : job.score + '/100'}</td>{/each}</tr>
            <tr><th scope="row">Compensation</th>{#each comparisonJobs as job (job.id)}<td>{payLabel(job)}</td>{/each}</tr>
            <tr><th scope="row">Location</th>{#each comparisonJobs as job (job.id)}<td>{job.locationText ?? 'Not listed'}</td>{/each}</tr>
            <tr><th scope="row">Work arrangement</th>{#each comparisonJobs as job (job.id)}<td>{job.workArrangement ?? 'Not specified'}</td>{/each}</tr>
            <tr><th scope="row">Employment type</th>{#each comparisonJobs as job (job.id)}<td>{job.employmentType ?? 'Not specified'}</td>{/each}</tr>
            <tr><th scope="row">Listing status</th>{#each comparisonJobs as job (job.id)}<td>{listingLabel(job.status)}</td>{/each}</tr>
            <tr><th scope="row">Decision</th>{#each comparisonJobs as job (job.id)}<td>{decisionLabel(job.decision)}</td>{/each}</tr>
            <tr><th scope="row">Application tracker</th>{#each comparisonJobs as job (job.id)}<td>{job.applicationStatus ?? 'Not started'}</td>{/each}</tr>
            <tr><th scope="row">Last verified</th>{#each comparisonJobs as job (job.id)}<td>{formatDate(job.lastVerifiedAt)}</td>{/each}</tr>
          </tbody>
        </table>
      </div>
    </section>
  {:else if comparisonJobs.length === 1}
    <p class="decision-compare-hint">Select one more job to compare. You can compare up to four postings at once.</p>
  {/if}
</main>

<style>
  .job-decisions-page { display: grid; gap: 18px; }
  .decision-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .decision-summary article { display: grid; gap: 4px; padding: 14px 16px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card, 14px); background: var(--mx-surface); }
  .decision-summary span { color: var(--mx-muted); font-size: .78rem; font-weight: 650; }
  .decision-summary strong { font-size: 1.7rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .decision-summary small { color: var(--mx-muted); font-size: .75rem; }
  .decision-feedback { padding: 10px 12px; border-radius: 10px; margin: 0; }
  .decision-feedback--success { color: var(--mx-success, var(--mx-text)); background: var(--mx-success-soft, var(--mx-surface)); border: 1px solid var(--mx-border); }
  .decision-feedback--error { color: var(--mx-danger, var(--mx-text)); background: var(--mx-surface); border: 1px solid var(--mx-danger, var(--mx-border)); }
  .decision-workspace { display: grid; grid-template-columns: minmax(280px, .85fr) minmax(0, 1.65fr); gap: 16px; align-items: start; }
  .decision-queue, .decision-detail { min-width: 0; padding: 16px; }
  .decision-queue { position: sticky; top: 16px; max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; }
  .decision-queue-heading, .decision-detail-heading, .decision-history-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .decision-queue-heading h2, .decision-detail-heading h2, .decision-history-heading h2 { margin: 0; }
  .decision-queue-heading p:not(.eyebrow), .decision-detail-heading p:not(.eyebrow) { margin: 4px 0 0; color: var(--mx-muted); font-size: .84rem; }
  .decision-queue-heading > a { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid var(--mx-border); border-radius: 10px; color: var(--mx-text); }
  .decision-search { display: flex; align-items: center; gap: 8px; margin: 14px 0 10px; padding: 0 10px; border: 1px solid var(--mx-border); border-radius: 10px; color: var(--mx-muted); }
  .decision-search input { width: 100%; min-width: 0; padding: 10px 0; border: 0; outline: 0; background: transparent; color: var(--mx-text); }
  .decision-filters { display: flex; gap: 6px; overflow-x: auto; padding: 2px 0 10px; }
  .decision-filters button { flex: 0 0 auto; padding: 6px 9px; border: 1px solid var(--mx-border); border-radius: 999px; background: transparent; color: var(--mx-muted); font-size: .77rem; }
  .decision-filters button.active { border-color: var(--mx-accent); background: var(--mx-accent-soft, var(--mx-surface)); color: var(--mx-text); font-weight: 700; }
  .decision-job-list { display: grid; gap: 8px; overflow-y: auto; min-height: 140px; padding-right: 2px; }
  .decision-job-card { display: grid; gap: 8px; padding: 11px; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface); }
  .decision-job-card.active { border-color: var(--mx-accent); box-shadow: inset 3px 0 0 var(--mx-accent); }
  .decision-job-card-top { display: flex; justify-content: space-between; gap: 10px; }
  .decision-job-select { display: grid; gap: 3px; text-align: left; min-width: 0; border: 0; padding: 0; background: transparent; color: var(--mx-text); cursor: pointer; }
  .decision-job-select strong { font-size: .9rem; line-height: 1.35; }
  .decision-job-select span { font-size: .82rem; }
  .decision-job-select small { color: var(--mx-muted); font-size: .75rem; }
  .decision-compare-check { display: flex; align-items: flex-start; padding: 2px; cursor: pointer; }
  .decision-compare-check input { accent-color: var(--mx-accent); }
  .decision-job-card-meta, .decision-job-card-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
  .decision-job-card-foot { justify-content: space-between; color: var(--mx-muted); font-size: .72rem; }
  .decision-job-score { margin-left: auto; color: var(--mx-muted); font-size: .73rem; }
  .decision-pill, .decision-tracked { display: inline-flex; align-items: center; padding: 3px 7px; border: 1px solid var(--mx-border); border-radius: 999px; font-size: .69rem; font-weight: 700; line-height: 1.3; white-space: nowrap; }
  .decision-pill--none { color: var(--mx-muted); background: var(--mx-surface); }
  .decision-pill--interested { color: var(--mx-success, var(--mx-text)); }
  .decision-pill--apply { color: var(--mx-accent); }
  .decision-pill--pass { color: var(--mx-muted); }
  .decision-pill--revisit { color: var(--mx-text); }
  .decision-tracked { color: var(--mx-muted); }
  .decision-detail { display: grid; gap: 15px; }
  .decision-detail-heading { align-items: center; }
  .decision-detail-heading .decision-pill { flex: 0 0 auto; }
  .decision-fact-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .decision-fact-grid article { display: grid; align-content: start; gap: 5px; min-width: 0; padding: 10px; border-radius: 10px; background: var(--mx-surface); border: 1px solid var(--mx-border); }
  .decision-fact-grid span { color: var(--mx-muted); font-size: .69rem; }
  .decision-fact-grid strong { font-size: .82rem; overflow-wrap: anywhere; }
  .decision-tracker-link { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0; padding: 9px 11px; border: 1px solid var(--mx-border); border-radius: 10px; font-size: .82rem; }
  .decision-tracker-link a, .decision-original-link a { color: var(--mx-accent); font-weight: 700; }
  .decision-action-panel { display: grid; gap: 9px; padding: 14px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .decision-action-panel h3, .decision-history h3 { margin: 0; font-size: 1.05rem; }
  .decision-action-panel p:not(.eyebrow) { margin: 4px 0 0; color: var(--mx-muted); font-size: .82rem; }
  .decision-action-panel label { display: grid; gap: 4px; font-size: .8rem; font-weight: 700; }
  .decision-action-panel label span { color: var(--mx-muted); font-weight: 400; }
  .decision-action-panel textarea { width: 100%; min-height: 72px; resize: vertical; padding: 9px 10px; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-background, var(--mx-surface)); color: var(--mx-text); font: inherit; font-size: .85rem; }
  .decision-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  .decision-actions button { display: inline-flex; align-items: center; gap: 6px; }
  .decision-pass-button { margin-left: auto; }
  .decision-saving, .decision-last-updated { color: var(--mx-muted); font-size: .75rem; }
  .decision-history { display: grid; gap: 10px; }
  .decision-history-heading { align-items: center; }
  .decision-history-heading > span { color: var(--mx-muted); font-size: .75rem; }
  .decision-history ol { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .decision-history li { padding: 10px 11px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .decision-history li > div { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .decision-history li strong { font-size: .82rem; }
  .decision-history time { color: var(--mx-muted); font-size: .72rem; }
  .decision-history li p { margin: 5px 0 0; font-size: .83rem; overflow-wrap: anywhere; }
  .decision-history-empty { margin: 0; color: var(--mx-muted); font-size: .82rem; }
  .decision-original-link { margin: 0; font-size: .82rem; }
  .decision-original-link a { display: inline-flex; align-items: center; gap: 5px; }
  .decision-comparison { display: grid; gap: 12px; padding: 16px; }
  .decision-comparison-scroll { overflow-x: auto; }
  .decision-comparison table { width: 100%; min-width: 560px; border-collapse: collapse; text-align: left; font-size: .82rem; }
  .decision-comparison th, .decision-comparison td { padding: 10px; border-bottom: 1px solid var(--mx-border); vertical-align: top; }
  .decision-comparison th { font-weight: 700; }
  .decision-comparison thead th { min-width: 150px; }
  .decision-comparison thead th:first-child { min-width: 120px; }
  .decision-comparison thead small { display: block; margin-top: 3px; color: var(--mx-muted); font-weight: 400; }
  .decision-compare-hint { margin: 0; color: var(--mx-muted); font-size: .8rem; text-align: right; }
  .decision-empty { display: grid; justify-items: center; gap: 7px; padding: 28px 14px; text-align: center; color: var(--mx-muted); }
  .decision-empty strong { color: var(--mx-text); }
  .decision-empty p { max-width: 300px; margin: 0; font-size: .8rem; }
  .decision-empty--detail { min-height: 220px; align-content: center; }
  @media (max-width: 1050px) {
    .decision-workspace { grid-template-columns: minmax(250px, .8fr) minmax(0, 1.2fr); }
    .decision-summary, .decision-fact-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 760px) {
    .decision-workspace { grid-template-columns: 1fr; }
    .decision-queue { position: static; max-height: 620px; }
    .decision-detail-heading { align-items: flex-start; flex-direction: column; }
    .decision-job-list { max-height: 470px; }
  }
  @media (max-width: 480px) {
    .decision-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .decision-fact-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .decision-detail, .decision-queue { padding: 12px; }
    .decision-history li > div { align-items: flex-start; flex-direction: column; gap: 3px; }
    .decision-pass-button { margin-left: 0; }
  }

  .decision-summary button { display: grid; justify-items: start; gap: 4px; min-width: 0; min-height: 96px; padding: 13px 15px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); color: var(--mx-text); text-align: left; cursor: pointer; }
  .decision-summary button.active { border-color: var(--mx-accent); background: var(--mx-accent-soft); }
  .decision-summary button span { color: var(--mx-muted); font-size: .78rem; font-weight: 650; }
  .decision-summary button strong { font-size: 1.65rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .decision-summary button small { color: var(--mx-muted); font-size: .75rem; }
  .decision-filters button { display: inline-flex; align-items: center; gap: 6px; }
  .decision-filters button strong { font-size: .72rem; font-variant-numeric: tabular-nums; }
  .decision-queue-controls { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 0; border-top: 1px solid var(--mx-border); }
  .decision-queue-controls label { color: var(--mx-muted); font-size: .75rem; font-weight: 650; }
  .decision-queue-controls select { max-width: 68%; min-height: 36px; padding: 5px 8px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface); color: var(--mx-text); font: inherit; font-size: .76rem; }
  .decision-queue-results { display: flex; justify-content: space-between; gap: 10px; padding: 0 0 8px; color: var(--mx-muted); font-size: .72rem; }
  .decision-job-card-match { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: var(--mx-muted); font-size: .73rem; }
  .decision-job-card-match strong { color: var(--mx-text); font-variant-numeric: tabular-nums; }
  .listing-pill { display: inline-flex; align-items: center; padding: 3px 7px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-xs); font-size: .69rem; font-weight: 700; line-height: 1.3; white-space: nowrap; }
  .listing-pill--active { color: var(--mx-success); background: var(--mx-success-soft); }
  .listing-pill--stale, .listing-pill--unknown { color: var(--mx-warning); background: var(--mx-warning-soft); }
  .listing-pill--closed { color: var(--mx-danger); background: var(--mx-danger-soft); }
  .decision-detail-status { display: flex; flex-wrap: wrap; gap: 6px; }
  .decision-fact-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; margin: 0; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); overflow: hidden; }
  .decision-fact-grid div { display: grid; gap: 5px; min-width: 0; padding: 10px 11px; border-right: 1px solid var(--mx-border); border-bottom: 1px solid var(--mx-border); }
  .decision-fact-grid div:nth-child(3n) { border-right: 0; }
  .decision-fact-grid div:nth-last-child(-n+3) { border-bottom: 0; }
  .decision-fact-grid dt { color: var(--mx-muted); font-size: .72rem; }
  .decision-fact-grid dd { margin: 0; font-size: .82rem; font-weight: 650; overflow-wrap: anywhere; }
  .decision-pass-confirm { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px; border: 1px solid var(--mx-danger); border-radius: var(--mx-radius-control); background: var(--mx-danger-soft); }
  .decision-pass-confirm strong { font-size: .83rem; }
  .decision-pass-confirm p { margin: 3px 0 0; color: var(--mx-muted); font-size: .78rem; }
  .decision-pass-confirm > div:last-child { display: flex; flex-wrap: wrap; gap: 7px; }
  @media (max-width: 1050px) {
    .decision-fact-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .decision-fact-grid div:nth-child(3n) { border-right: 1px solid var(--mx-border); }
    .decision-fact-grid div:nth-child(2n) { border-right: 0; }
    .decision-fact-grid div:nth-last-child(-n+3) { border-bottom: 1px solid var(--mx-border); }
    .decision-fact-grid div:nth-last-child(-n+2) { border-bottom: 0; }
  }
  @media (max-width: 560px) {
    .decision-fact-grid { grid-template-columns: minmax(0, 1fr); }
    .decision-fact-grid div, .decision-fact-grid div:nth-child(2n), .decision-fact-grid div:nth-child(3n),
    .decision-fact-grid div:nth-last-child(-n+2), .decision-fact-grid div:nth-last-child(-n+3) { border-right: 0; border-bottom: 1px solid var(--mx-border); }
    .decision-fact-grid div:last-child { border-bottom: 0; }
    .decision-pass-confirm { flex-direction: column; align-items: stretch; }
    .decision-pass-confirm > div:last-child { justify-content: flex-end; }
  }
  @media (prefers-reduced-motion: reduce) {
    .decision-summary button { transition: none; }
  }
</style>
