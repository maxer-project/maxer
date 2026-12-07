<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;
  let search = '';
  let filter: 'all' | 'interview-stage' | 'scheduled' | 'not-started' = 'all';

  $: upcomingRounds = data.workspaces.flatMap((workspace) => workspace.rounds.flatMap((round) => {
    if (!round.scheduledAt || Date.parse(round.scheduledAt) < Date.now()) return [];
    return [{
      applicationId: workspace.application.id,
      title: workspace.application.title,
      employerName: workspace.application.employerName,
      round
    }];
  })).toSorted((left, right) => Date.parse(left.round.scheduledAt ?? '') - Date.parse(right.round.scheduledAt ?? ''));
  $: interviewStageCount = data.workspaces.filter((item) =>
    ['interview_requested', 'interview_scheduled'].includes(item.application.status)
  ).length;
  $: preparingCount = data.workspaces.filter((item) => item.hasPreparation).length;
  $: checklistCompleteCount = data.workspaces.filter((item) =>
    item.checklistCompleted === item.checklistTotal && item.checklistTotal > 0
  ).length;
  $: filteredWorkspaces = data.workspaces.filter((item) => {
    const query = search.trim().toLocaleLowerCase('en-US');
    const matchesSearch = !query || [item.application.title, item.application.employerName, item.application.locationText ?? '']
      .join(' ').toLocaleLowerCase('en-US').includes(query);
    const matchesFilter = filter === 'all' ||
      (filter === 'interview-stage' && ['interview_requested', 'interview_scheduled'].includes(item.application.status)) ||
      (filter === 'scheduled' && Boolean(item.nextRound)) ||
      (filter === 'not-started' && !item.hasPreparation);
    return matchesSearch && matchesFilter;
  });

  function statusLabel(status: string): string {
    return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function formatDate(value: string | null): string {
    if (!value) return 'Not scheduled';
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
      : 'Date unavailable';
  }

  function formatRoundFormat(value: string): string {
    return value === 'unspecified' ? 'Format not confirmed' : value.replaceAll('_', ' ');
  }
</script>

<svelte:head>
  <title>Interview Workspace · Maxer</title>
  <meta name="description" content="Manage interview preparation, practice answers, STAR examples, upcoming rounds, and post-interview notes across your applications." />
</svelte:head>

<main class="content standalone interview-workspace-page">
  <PageHeader
    title="Interview Workspace"
    description="Prepare for interviews across your application pipeline. Keep schedules, practice answers, real examples, and follow-up notes connected to each role."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/coming-up"><Icon name="calendar_month" size={16} />Coming Up</a>
      <a class="quiet-button" href="/achievements"><Icon name="workspace_premium" size={16} />Achievement library</a>
    </svelte:fragment>
  </PageHeader>

  <section class="interview-workspace-metrics" aria-label="Interview workspace summary">
    <article class="metric-card"><span>Open applications</span><strong>{data.workspaces.length}</strong><small>Available to prepare</small></article>
    <article class="metric-card"><span>Interview stage</span><strong>{interviewStageCount}</strong><small>Requested or scheduled</small></article>
    <article class="metric-card"><span>Preparation started</span><strong>{preparingCount}</strong><small>Saved work in the studio</small></article>
    <article class="metric-card"><span>Checklist complete</span><strong>{checklistCompleteCount}</strong><small>All preparation checks marked</small></article>
  </section>

  {#if upcomingRounds.length}
    <section class="panel interview-upcoming-panel" aria-labelledby="interview-upcoming-title">
      <div class="interview-workspace-section-heading">
        <div><p class="eyebrow">YOUR SCHEDULE</p><h2 id="interview-upcoming-title">Upcoming interview rounds</h2></div>
        <a class="text-link" href="/coming-up">See full schedule</a>
      </div>
      <div class="interview-upcoming-list">
        {#each upcomingRounds.slice(0, 5) as item (item.applicationId + ':' + item.round.id)}
          <a class="interview-upcoming-item" href={'/interview-prep/' + encodeURIComponent(item.applicationId)}>
            <span class="interview-upcoming-icon"><Icon name="groups" size={18} /></span>
            <span class="interview-upcoming-copy">
              <strong>{item.round.name} · {item.title}</strong>
              <small>{item.employerName} · {formatRoundFormat(item.round.format)}</small>
            </span>
            <time datetime={item.round.scheduledAt ?? undefined}>{formatDate(item.round.scheduledAt)}</time>
            <Icon name="chevron_right" size={17} />
          </a>
        {/each}
      </div>
      {#if upcomingRounds.length > 5}<p class="fine-print">Showing the next five of {upcomingRounds.length} scheduled rounds.</p>{/if}
    </section>
  {/if}

  <section class="panel interview-workspace-list-panel" aria-labelledby="interview-applications-title">
    <div class="interview-workspace-section-heading">
      <div><p class="eyebrow">APPLICATION PIPELINE</p><h2 id="interview-applications-title">Preparation workspaces</h2><p>Open a workspace for any active application, including roles where an interview has not yet been requested.</p></div>
      <a class="secondary" href="/applications"><Icon name="assignment" size={16} />Applications</a>
    </div>
    <div class="interview-workspace-filters">
      <label class="interview-workspace-search">
        <span class="sr-only">Search applications</span>
        <Icon name="search" size={17} />
        <input bind:value={search} type="search" placeholder="Search role, employer, or location" />
      </label>
      <label class="interview-workspace-filter">
        <span class="sr-only">Filter interview workspaces</span>
        <select bind:value={filter}>
          <option value="all">All open applications</option>
          <option value="interview-stage">Interview stage</option>
          <option value="scheduled">Has a scheduled round</option>
          <option value="not-started">Preparation not started</option>
        </select>
      </label>
    </div>

    {#if filteredWorkspaces.length}
      <div class="interview-workspace-cards">
        {#each filteredWorkspaces as item (item.application.id)}
          <article class="interview-workspace-card">
            <div class="interview-workspace-card-heading">
              <div class="interview-workspace-role">
                <div class="interview-workspace-role-meta"><Badge tone={item.application.status === 'interview_scheduled' ? 'success' : item.application.status === 'interview_requested' ? 'info' : 'neutral'}>{statusLabel(item.application.status)}</Badge>{#if item.hasPreparation}<span class="interview-workspace-prepared-label">Preparation started</span>{:else}<span class="interview-workspace-empty-label">Not started</span>{/if}</div>
                <h3>{item.application.title}</h3>
                <p>{item.application.employerName}{item.application.locationText ? ' · ' + item.application.locationText : ''}</p>
              </div>
              <a class="primary" href={'/interview-prep/' + encodeURIComponent(item.application.id)}>Open studio <Icon name="arrow_forward" size={16} /></a>
            </div>
            {#if item.nextRound}
              <div class="interview-workspace-next-round">
                <Icon name="event" size={17} />
                <span><strong>Next: {item.nextRound.name}</strong><small>{formatDate(item.nextRound.scheduledAt)} · {formatRoundFormat(item.nextRound.format)}</small></span>
              </div>
            {:else}
              <p class="interview-workspace-no-round">No upcoming round recorded. Add a confirmed date and format in the studio when the employer provides them.</p>
            {/if}
            <div class="interview-workspace-progress-grid">
              <div>
                <span>Preparation checklist</span>
                <strong>{item.checklistCompleted}/{item.checklistTotal}</strong>
                <div class="interview-workspace-progress-track" role="progressbar" aria-label="Preparation checklist" aria-valuemin="0" aria-valuemax={item.checklistTotal} aria-valuenow={item.checklistCompleted}><span style={'width:' + (item.checklistCompleted / item.checklistTotal * 100) + '%'}></span></div>
              </div>
              <div><span>Answers drafted</span><strong>{item.answeredCount}/{item.questionCount}</strong><small>{item.practicedCount} practiced · {item.selfReviewedCount} self-reviewed</small></div>
              <div><span>Complete STAR stories</span><strong>{item.completedStoryCount}</strong><small>Evidence-backed examples</small></div>
              <div><span>Interview rounds</span><strong>{item.rounds.length}</strong><small>{item.rounds.filter((round) => Boolean(round.scheduledAt)).length} with dates</small></div>
              <div><span>Questions to ask</span><strong>{item.questionsToAskCount}</strong><small>Employer questions prepared</small></div>
            </div>
            <div class="interview-workspace-card-footer">
              <span>Updated {new Date(item.application.updatedAt).toLocaleDateString()}</span>
              {#if item.application.postingUrl}<a class="text-link" href={item.application.postingUrl} target="_blank" rel="noopener noreferrer">Original job posting <Icon name="open_in_new" size={13} /></a>{/if}
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <div class="interview-workspace-empty-state">
        <Icon name="forum" size={30} />
        <h3>{data.workspaces.length ? 'No applications match these filters' : 'No open applications yet'}</h3>
        <p>{data.workspaces.length ? 'Change the search or filter to see another preparation workspace.' : 'Save a job and add it to Applications. You can prepare for a possible interview before an employer requests one.'}</p>
        {#if !data.workspaces.length}<a class="primary" href="/applications">Open applications</a>{/if}
      </div>
    {/if}
    <p class="fine-print">Interview dates and logistics are entered manually from employer-confirmed details. Scheduled rounds also appear in Coming Up and the Maxer calendar export. Preparation scores are self-reviews, not an assessment of interview performance.</p>
  </section>
</main>

<style>
  .interview-workspace-page { display: grid; gap: 1rem; }
  .interview-workspace-metrics { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: .75rem; }
  .interview-workspace-metrics .metric-card { display: grid; gap: .2rem; }
  .interview-workspace-metrics strong { font-size: 1.55rem; font-variant-numeric: tabular-nums; }
  .interview-workspace-metrics small, .interview-workspace-metrics span { color: var(--mx-muted); font-size: .8rem; }
  .interview-upcoming-panel, .interview-workspace-list-panel { display: grid; gap: 1rem; padding: 1.15rem; }
  .interview-workspace-section-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
  .interview-workspace-section-heading h2 { margin: .25rem 0; font-size: 1.1rem; }
  .interview-workspace-section-heading p:not(.eyebrow) { margin: .35rem 0 0; color: var(--mx-muted); font-size: .85rem; }
  .interview-upcoming-list { display: grid; }
  .interview-upcoming-item { display: grid; grid-template-columns: 2.25rem minmax(0,1fr) minmax(12rem,auto) 1rem; align-items: center; gap: .8rem; padding: .8rem 0; border-bottom: 1px solid var(--mx-border); color: var(--mx-text); text-decoration: none; }
  .interview-upcoming-item:last-child { border-bottom: 0; }
  .interview-upcoming-icon { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: .65rem; background: var(--mx-surface-muted); }
  .interview-upcoming-copy { display: grid; gap: .2rem; min-width: 0; }
  .interview-upcoming-copy strong { overflow-wrap: anywhere; font-size: .9rem; }
  .interview-upcoming-copy small, .interview-upcoming-item time { color: var(--mx-muted); font-size: .78rem; }
  .interview-workspace-filters { display: grid; grid-template-columns: minmax(0,1fr) minmax(13rem,auto); gap: .7rem; }
  .interview-workspace-search { display: flex; align-items: center; gap: .5rem; padding: 0 .75rem; border: 1px solid var(--mx-border); border-radius: .65rem; color: var(--mx-muted); }
  .interview-workspace-search input { width: 100%; min-width: 0; padding: .7rem 0; border: 0; outline: 0; background: transparent; color: var(--mx-text); }
  .interview-workspace-filter select { width: 100%; padding: .7rem; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); color: var(--mx-text); }
  .interview-workspace-cards { display: grid; gap: .75rem; }
  .interview-workspace-card { display: grid; gap: .9rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; background: var(--mx-surface); }
  .interview-workspace-card-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
  .interview-workspace-role { display: grid; gap: .35rem; min-width: 0; }
  .interview-workspace-role h3 { margin: 0; font-size: 1rem; }
  .interview-workspace-role p { margin: 0; color: var(--mx-muted); font-size: .83rem; }
  .interview-workspace-role-meta { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  .interview-workspace-prepared-label, .interview-workspace-empty-label { color: var(--mx-muted); font-size: .75rem; }
  .interview-workspace-next-round { display: flex; align-items: center; gap: .65rem; padding: .7rem .8rem; border-radius: .65rem; background: var(--mx-surface-muted); }
  .interview-workspace-next-round > span { display: grid; gap: .15rem; }
  .interview-workspace-next-round strong { font-size: .84rem; }
  .interview-workspace-next-round small { color: var(--mx-muted); font-size: .76rem; }
  .interview-workspace-no-round { margin: 0; color: var(--mx-muted); font-size: .8rem; }
  .interview-workspace-progress-grid { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: .7rem; }
  .interview-workspace-progress-grid > div { display: grid; align-content: start; gap: .25rem; min-width: 0; }
  .interview-workspace-progress-grid > div > span { color: var(--mx-muted); font-size: .74rem; }
  .interview-workspace-progress-grid strong { font-size: .95rem; font-variant-numeric: tabular-nums; }
  .interview-workspace-progress-grid small { color: var(--mx-muted); font-size: .7rem; }
  .interview-workspace-progress-track { height: .35rem; overflow: hidden; border-radius: 999px; background: var(--mx-surface-muted); }
  .interview-workspace-progress-track > span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent); }
  .interview-workspace-card-footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem; padding-top: .7rem; border-top: 1px solid var(--mx-border); color: var(--mx-muted); font-size: .75rem; }
  .interview-workspace-empty-state { display: grid; justify-items: center; gap: .55rem; padding: 2rem 1rem; text-align: center; }
  .interview-workspace-empty-state h3, .interview-workspace-empty-state p { margin: 0; }
  .interview-workspace-empty-state p { max-width: 36rem; color: var(--mx-muted); font-size: .85rem; }
  .interview-workspace-empty-state > :global(svg) { color: var(--mx-muted); }
  @media (max-width: 850px) {
    .interview-workspace-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .interview-workspace-progress-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  }
  @media (max-width: 600px) {
    .interview-workspace-section-heading, .interview-workspace-card-heading { flex-direction: column; align-items: stretch; }
    .interview-workspace-card-heading > a { justify-content: center; }
    .interview-workspace-filters { grid-template-columns: 1fr; }
    .interview-upcoming-item { grid-template-columns: 2.25rem minmax(0,1fr) 1rem; }
    .interview-upcoming-item time { grid-column: 2; grid-row: 2; }
    .interview-upcoming-item > :last-child { grid-column: 3; grid-row: 1 / span 2; }
  }
</style>
