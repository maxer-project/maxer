<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;
  let newKind: 'personal_event' | 'learning_task' = 'personal_event';
  let newTitle = '';
  let newDescription = '';
  let newScheduledAt = defaultDateTimeInput();
  let newEndsAt = '';
  let scheduleDates: Record<string, string> = {};
  let editDates: Record<string, string> = {};
  let editEndDates: Record<string, string> = {};
  let busyId = '';
  let savingNewItem = false;
  let notice = '';
  let errorMessage = '';

  function defaultDateTimeInput(): string {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Date unavailable'
      : date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function kindLabel(kind: string): string {
    const labels: Record<string, string> = {
      application_follow_up: 'Application follow-up',
      networking_follow_up: 'Networking follow-up',
      interview: 'Interview',
      offer_deadline: 'Offer deadline',
      progress_goal: 'Progress goal',
      learning_task: 'Learning task',
      personal_event: 'Personal event'
    };
    return labels[kind] ?? 'Scheduled item';
  }

  function relativeLabel(value: string): string {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return 'Date unavailable';
    const dayFormatter = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
    const dateKey = (date: Date) => {
      const parts = dayFormatter.formatToParts(date);
      const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      return values.year + '-' + values.month + '-' + values.day;
    };
    const today = dateKey(new Date());
    const target = dateKey(new Date(time));
    const days = Math.round((Date.parse(target + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
    if (days < 0) return 'Overdue';
    if (days === 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    if (days <= 7) return 'This week';
    return 'Upcoming';
  }

  async function refresh() {
    await invalidateAll();
  }

  async function scheduleCareerTask(task: PageData['snapshot']['unscheduledCareerTasks'][number]) {
    const scheduledAt = scheduleDates[task.key];
    if (!scheduledAt) {
      errorMessage = 'Choose a date and time for this career task.';
      return;
    }
    busyId = task.key;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/coming-up', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'career_task',
          occupationCode: task.occupationCode,
          taskId: task.taskId,
          scheduledAt: new Date(scheduledAt).toISOString()
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Career task could not be scheduled.');
      await refresh();
      notice = 'Career task added to Coming Up.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Career task could not be scheduled.';
    } finally {
      busyId = '';
    }
  }

  async function addItem(event: SubmitEvent) {
    event.preventDefault();
    if (savingNewItem) return;
    savingNewItem = true;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/coming-up', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'custom',
          kind: newKind,
          title: newTitle,
          description: newDescription,
          scheduledAt: new Date(newScheduledAt).toISOString(),
          endsAt: newEndsAt ? new Date(newEndsAt).toISOString() : null
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Planner item could not be added.');
      newTitle = '';
      newDescription = '';
      newEndsAt = '';
      newScheduledAt = defaultDateTimeInput();
      await refresh();
      notice = 'Added to Coming Up.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Planner item could not be added.';
    } finally {
      savingNewItem = false;
    }
  }

  function toDateTimeInput(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  async function rescheduleItem(id: string) {
    const scheduledAt = editDates[id];
    if (!scheduledAt || busyId) return;
    busyId = id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/coming-up/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scheduledAt: new Date(scheduledAt).toISOString(),
          endsAt: editEndDates[id] ? new Date(editEndDates[id]).toISOString() : null
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Planner item could not be rescheduled.');
      await refresh();
      notice = 'Planner item rescheduled.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Planner item could not be rescheduled.';
    } finally {
      busyId = '';
    }
  }

  async function setCompleted(id: string, completed: boolean) {
    if (busyId) return;
    busyId = id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/coming-up/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ completed })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Planner item could not be updated.');
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Planner item could not be updated.';
    } finally {
      busyId = '';
    }
  }

  async function removeItem(id: string) {
    if (busyId) return;
    busyId = id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/coming-up/' + encodeURIComponent(id), { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Planner item could not be removed.');
      await refresh();
      notice = 'Planner item removed.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Planner item could not be removed.';
    } finally {
      busyId = '';
    }
  }
</script>

<svelte:head>
  <title>Coming Up · Maxer</title>
  <meta name="description" content="See upcoming interviews, application follow-ups, offer deadlines, career tasks, and personal events in one local planner." />
</svelte:head>

<main class="content standalone coming-up-page">
  <PageHeader
    title="Coming Up"
    description="A single view of application dates, interview rounds, offer deadlines, career tasks, goals, and your own events."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/interview-prep"><Icon name="forum" size={16} />Interview workspace</a>
      <a class="secondary" href="/api/coming-up/calendar" aria-label="Export Coming Up calendar">
        <Icon name="calendar_month" size={16} />Export .ics
      </a>
    </svelte:fragment>
  </PageHeader>

  <section class="coming-up-metrics" aria-label="Upcoming planner summary">
    <article class="metric-card"><span>Overdue</span><strong>{data.snapshot.summary.overdue}</strong><small>Needs attention</small></article>
    <article class="metric-card"><span>Today</span><strong>{data.snapshot.summary.today}</strong><small>Scheduled for today</small></article>
    <article class="metric-card"><span>Next 7 days</span><strong>{data.snapshot.summary.nextSevenDays}</strong><small>Coming due</small></article>
    <article class="metric-card"><span>Career tasks</span><strong>{data.snapshot.summary.unscheduledTasks}</strong><small>Ready to schedule</small></article>
  </section>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="coming-up-layout">
    <div class="coming-up-main">
      <section class="coming-up-section" aria-labelledby="schedule-heading">
        <div class="section-heading">
          <div><p class="eyebrow">YOUR SCHEDULE</p><h2 id="schedule-heading">Upcoming items</h2></div>
          <span class="muted">{data.snapshot.items.filter((item) => !item.completed).length} active</span>
        </div>
        {#if data.snapshot.items.length}
          <div class="coming-up-list">
            {#each data.snapshot.items as item (item.id)}
              <article class:completed={item.completed} class="coming-up-item" id={'item-' + item.id}>
                <div class="event-marker" aria-hidden="true">
                  {#if item.kind === 'interview'}<Icon name="groups" size={19} />
                  {:else if item.kind === 'offer_deadline'}<Icon name="description" size={19} />
                  {:else if item.kind === 'application_follow_up'}<Icon name="mail" size={19} />
                  {:else if item.kind === 'networking_follow_up'}<Icon name="groups" size={19} />
                  {:else if item.kind === 'progress_goal'}<Icon name="flag" size={19} />
                  {:else if item.kind === 'learning_task'}<Icon name="school" size={19} />
                  {:else}<Icon name="event" size={19} />{/if}
                </div>
                <div class="event-copy">
                  <div class="event-meta"><span>{kindLabel(item.kind)}</span><span class="event-relative">{relativeLabel(item.startsAt)}</span></div>
                  <h3>{item.title}</h3>
                  <p class="event-description">{item.description || item.source}</p>
                  <div class="event-details"><time datetime={item.startsAt}>{formatDate(item.startsAt)}</time>{#if item.endsAt}<span>to {formatDate(item.endsAt)}</span>{/if}<span>{item.source}</span></div>
                  {#if item.href}<a class="event-link" href={item.href}>Open details <Icon name="arrow_forward" size={14} /></a>{/if}
                </div>
                {#if item.editable}
                  <div class="event-actions">
                    <details class="reschedule-control">
                      <summary onclick={() => {
                        if (editDates[item.id] === undefined) editDates[item.id] = toDateTimeInput(item.startsAt);
                        if (editEndDates[item.id] === undefined) editEndDates[item.id] = toDateTimeInput(item.endsAt);
                      }}>Reschedule</summary>
                      <div class="reschedule-fields">
                        <label>Starts <input type="datetime-local" bind:value={editDates[item.id]} /></label>
                        <label>Ends <input type="datetime-local" bind:value={editEndDates[item.id]} /></label>
                        <button class="quiet-button" type="button" disabled={busyId === item.id || !editDates[item.id]} onclick={() => rescheduleItem(item.id)}>Save date</button>
                      </div>
                    </details>
                    <button class="quiet-button" type="button" disabled={busyId === item.id} onclick={() => setCompleted(item.id, !item.completed)}>{item.completed ? 'Reopen' : 'Complete'}</button>
                    <button class="icon-button" type="button" aria-label={'Remove ' + item.title} disabled={busyId === item.id} onclick={() => removeItem(item.id)}><Icon name="delete" size={17} /></button>
                  </div>
                {/if}
              </article>
            {/each}
          </div>
        {:else}
          <div class="empty-state"><Icon name="event_available" size={28} /><h3>No dates on your schedule</h3><p>Interview rounds, application follow-ups, offer deadlines, and items you schedule will appear here.</p></div>
        {/if}
      </section>

      <section class="coming-up-section" aria-labelledby="career-tasks-heading">
        <div class="section-heading">
          <div><p class="eyebrow">CAREER PLANS</p><h2 id="career-tasks-heading">Unscheduled learning tasks</h2></div>
          <a href="/career-finder">Open Find My Career <Icon name="arrow_forward" size={14} /></a>
        </div>
        {#if data.snapshot.unscheduledCareerTasks.length}
          <div class="career-task-list">
            {#each data.snapshot.unscheduledCareerTasks as task (task.key)}
              <article class="career-task-card">
                <div><span class="task-career">{task.careerTitle}</span><h3>{task.title}</h3><p>{task.description}</p></div>
                <div class="task-schedule">
                  <label>
                    <span>Schedule date and time</span>
                    <input type="datetime-local" bind:value={scheduleDates[task.key]} />
                  </label>
                  <button class="primary" type="button" disabled={busyId === task.key || !scheduleDates[task.key]} onclick={() => scheduleCareerTask(task)}>
                    {busyId === task.key ? 'Scheduling…' : 'Schedule task'}
                  </button>
                </div>
              </article>
            {/each}
          </div>
        {:else}
          <div class="empty-state compact"><p>All saved career-plan tasks are either scheduled or complete. Save a career in Find My Career to build a plan.</p></div>
        {/if}
      </section>
    </div>

    <aside class="coming-up-side">
      <section class="side-panel">
        <p class="eyebrow">ADD TO YOUR CALENDAR</p>
        <h2>Create an event or learning task</h2>
        <form class="add-event-form" onsubmit={addItem}>
          <label>Type
            <select bind:value={newKind}>
              <option value="personal_event">Personal event</option>
              <option value="learning_task">Learning task</option>
            </select>
          </label>
          <label>Title
            <input bind:value={newTitle} maxlength="160" required placeholder="e.g. Call career counselor" />
          </label>
          <label>Description
            <textarea bind:value={newDescription} rows="3" maxlength="1200" placeholder="Optional details or preparation notes"></textarea>
          </label>
          <label>Starts
            <input type="datetime-local" bind:value={newScheduledAt} required />
          </label>
          <label>Ends (optional)
            <input type="datetime-local" bind:value={newEndsAt} />
          </label>
          <button class="primary" type="submit" disabled={savingNewItem || !newTitle.trim() || !newScheduledAt}>
            {savingNewItem ? 'Adding…' : 'Add to Coming Up'}
          </button>
        </form>
      </section>

      <section class="side-panel reminder-panel">
        <p class="eyebrow">EXISTING REMINDERS</p>
        <h2>Notification settings</h2>
        {#if data.snapshot.reminders.enabled}
          <p>Progress check-ins are enabled {data.snapshot.reminders.frequency}, at {data.snapshot.reminders.time} ({data.snapshot.reminders.timezone}).</p>
        {:else}
          <p>Progress check-ins are currently off. Application follow-up notifications continue to use your existing application workflow settings.</p>
        {/if}
        <a href="/progress#reminders">Manage progress reminders <Icon name="arrow_forward" size={14} /></a>
        <a href="/preferences">Manage notification delivery <Icon name="arrow_forward" size={14} /></a>
      </section>
      <p class="coming-up-privacy">Coming Up reads your local application and career records. Calendar export creates a file for you to import; it does not invite other people or sync data to a cloud service.</p>
    </aside>
  </section>
</main>

<style>
  .coming-up-page { display: grid; gap: 22px; }
  .coming-up-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .metric-card, .side-panel, .coming-up-item, .career-task-card { border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); }
  .metric-card { display: grid; gap: 3px; padding: 16px; }
  .metric-card span { color: var(--mx-muted); font-size: 12px; font-weight: 700; }
  .metric-card strong { font-size: 26px; font-variant-numeric: tabular-nums; }
  .metric-card small { color: var(--mx-muted); font-size: 11px; }
  .coming-up-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 350px); align-items: start; gap: 18px; }
  .coming-up-main { display: grid; gap: 24px; min-width: 0; }
  .coming-up-section { display: grid; gap: 12px; }
  .section-heading { display: flex; align-items: end; justify-content: space-between; gap: 12px; }
  .section-heading h2, .side-panel h2 { margin: 0; font-size: 19px; }
  .section-heading .eyebrow, .side-panel .eyebrow { margin: 0 0 5px; }
  .section-heading > a, .side-panel > a, .event-link { display: inline-flex; align-items: center; gap: 5px; color: var(--mx-accent-strong); font-size: 12px; font-weight: 750; text-decoration: none; }
  .coming-up-list, .career-task-list { display: grid; gap: 10px; }
  .coming-up-item { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 15px; scroll-margin-top: 24px; }
  .coming-up-item.completed { opacity: .65; }
  .event-marker { display: grid; width: 40px; height: 40px; place-items: center; border-radius: 12px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .event-copy { min-width: 0; }
  .event-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--mx-muted); font-size: 10px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
  .event-relative { color: var(--mx-accent-strong); }
  .event-copy h3, .career-task-card h3 { margin: 4px 0; font-size: 14px; line-height: 1.35; }
  .event-description, .career-task-card p { margin: 4px 0 7px; color: var(--mx-muted); font-size: 12px; line-height: 1.5; }
  .event-details { display: flex; flex-wrap: wrap; gap: 8px 12px; margin: 7px 0; color: var(--mx-muted); font-size: 11px; }
  .event-actions { display: flex; align-items: center; gap: 4px; }
  .event-actions button { white-space: nowrap; }
  .reschedule-control { position: relative; }
  .reschedule-control summary { cursor: pointer; color: var(--mx-accent-strong); font-size: 11px; font-weight: 750; list-style: none; }
  .reschedule-fields { position: absolute; z-index: 2; right: 0; top: 24px; display: grid; width: 230px; gap: 8px; padding: 12px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); box-shadow: 0 8px 24px rgb(0 0 0 / 12%); }
  .reschedule-fields label { display: grid; gap: 4px; color: var(--mx-muted); font-size: 10px; font-weight: 700; }
  .reschedule-fields input { width: 100%; min-width: 0; }
  .coming-up-side { display: grid; gap: 12px; }
  .side-panel { display: grid; gap: 12px; padding: 18px; }
  .add-event-form { display: grid; gap: 10px; }
  .add-event-form label, .task-schedule label { display: grid; gap: 5px; font-size: 12px; font-weight: 700; }
  .add-event-form input, .add-event-form select, .add-event-form textarea, .task-schedule input { width: 100%; min-width: 0; }
  .add-event-form textarea { resize: vertical; }
  .add-event-form button { width: 100%; }
  .reminder-panel p, .coming-up-privacy { color: var(--mx-muted); font-size: 12px; line-height: 1.55; }
  .reminder-panel > a { margin-top: 2px; }
  .coming-up-privacy { margin: 0; padding: 0 4px; }
  .career-task-card { display: grid; grid-template-columns: minmax(0, 1fr) 210px; gap: 14px; padding: 15px; }
  .task-career { color: var(--mx-accent-strong); font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; }
  .task-schedule { display: grid; align-content: center; gap: 8px; }
  .task-schedule button { width: 100%; }
  .task-schedule label span { color: var(--mx-muted); }
  .empty-state { display: grid; justify-items: center; gap: 8px; padding: 30px; border: 1px dashed var(--mx-border); border-radius: var(--mx-radius-card); color: var(--mx-muted); text-align: center; }
  .empty-state h3 { margin: 0; color: var(--mx-text); font-size: 15px; }
  .empty-state p { max-width: 440px; margin: 0; font-size: 12px; line-height: 1.5; }
  .empty-state.compact { padding: 18px; }
  .empty-state.compact p { max-width: none; }
  @media (max-width: 960px) {
    .coming-up-layout { grid-template-columns: minmax(0, 1fr); }
    .coming-up-side { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .coming-up-privacy { grid-column: 1 / -1; }
  }
  @media (max-width: 700px) {
    .coming-up-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .coming-up-side { grid-template-columns: minmax(0, 1fr); }
    .coming-up-item { grid-template-columns: 36px minmax(0, 1fr); }
    .event-marker { width: 34px; height: 34px; }
    .event-actions { grid-column: 2; }
    .career-task-card { grid-template-columns: minmax(0, 1fr); }
    .task-schedule { grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
    .task-schedule button { width: auto; }
  }
</style>
