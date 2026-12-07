<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import BulkApplicationActions from '#lib/components/ui/BulkApplicationActions.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';

  import { showToast } from '#lib/ui/toasts.js';
  import { emitPluginEvent, runPluginHook } from '#lib/ui/plugin-runtime.js';
  export let data: PageData;

  let errorMessage = '';
  let pendingCancelApplication: PageData['applications'][number] | null = null;
  let cancelDialogOpen = false;
  let applicationSearch = '';
  let applicationStatusFilter = 'all';
  let applicationSort = 'recent_activity';
  let appDecorations: Record<string, { badges: string[]; scoreAdjustment: number }> = {};
  let pluginApplicationSnapshot = '';
  let pluginDecorationRequest = 0;
  $: if (typeof window !== 'undefined') {
    const safeApplications = data.applications.map((application) => ({
      id: application.id, jobPostingId: application.jobPostingId, title: application.title,
      employerName: application.employerName, locationText: application.locationText,
      status: application.status, appliedAt: application.appliedAt,
      followUpAt: application.followUpAt, updatedAt: application.updatedAt
    }));
    const snapshot = JSON.stringify(safeApplications);
    if (snapshot !== pluginApplicationSnapshot) {
      pluginApplicationSnapshot = snapshot;
      emitPluginEvent('applications.loaded', safeApplications.slice(0, 50));
      void refreshApplicationDecorations(safeApplications.slice(0, 50));
    }
  }
  async function refreshApplicationDecorations<T extends { id: string }>(applications: T[]): Promise<void> {
    const request = ++pluginDecorationRequest;
    const decorated = await Promise.all(applications.map(async (application) => {
      const result = await runPluginHook('applications.decorate', application);
      return [String(application.id ?? ''), result] as const;
    }));
    if (request === pluginDecorationRequest) appDecorations = Object.fromEntries(decorated);
  }
  function emitApplicationStatus(id: string, status: string): void {
    const application = data.applications.find((item) => item.id === id);
    if (!application) return;
    emitPluginEvent('application.status.changed', {
      id: application.id, jobPostingId: application.jobPostingId, title: application.title,
      employerName: application.employerName, locationText: application.locationText,
      status, appliedAt: application.appliedAt, followUpAt: application.followUpAt,
      updatedAt: new Date().toISOString()
    });
  }
  function latestActivityAt(application: PageData['applications'][number]): string {
    const timestamps = [application.updatedAt, ...application.history.map((event) => event.occurredAt)]
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    return new Date(Math.max(0, ...timestamps)).toISOString();
  }
  function latestActivityLabel(application: PageData['applications'][number]): string {
    const latestEvent = application.history.at(-1);
    if (!latestEvent) return 'Added to tracker';
    return Date.parse(latestEvent.occurredAt) >= Date.parse(application.updatedAt)
      ? (latestEvent.fromStatus ? latestEvent.fromStatus.replace(/_/g, ' ') : 'Created') + ' → ' + latestEvent.toStatus.replace(/_/g, ' ')
      : 'Application details updated';
  }
  $: filteredApplications = data.applications.filter((application) => {
    const query = applicationSearch.trim().toLowerCase();
    const matchesQuery = !query || [application.title, application.employerName, application.locationText ?? ''].join(' ').toLowerCase().includes(query);
    const matchesStatus = applicationStatusFilter === 'all'
      || (applicationStatusFilter === 'active' && !['rejected', 'withdrawn', 'closed'].includes(application.status))
      || application.status === applicationStatusFilter;
    return matchesQuery && matchesStatus;
  }).toSorted((left, right) => {
    if (applicationSort === 'oldest_activity') return Date.parse(latestActivityAt(left)) - Date.parse(latestActivityAt(right));
    if (applicationSort === 'company_az') return left.employerName.localeCompare(right.employerName) || left.title.localeCompare(right.title);
    if (applicationSort === 'follow_up') {
      const leftTime = left.followUpAt ? Date.parse(left.followUpAt) : Number.POSITIVE_INFINITY;
      const rightTime = right.followUpAt ? Date.parse(right.followUpAt) : Number.POSITIVE_INFINITY;
      return leftTime - rightTime || Date.parse(latestActivityAt(right)) - Date.parse(latestActivityAt(left));
    }
    if (applicationSort === 'applied_newest') return Date.parse(right.appliedAt ?? '') - Date.parse(left.appliedAt ?? '');
    return Date.parse(latestActivityAt(right)) - Date.parse(latestActivityAt(left));
  });
  $: applicationSummary = [
    { label: 'Total tracked', count: data.applications.length, detail: 'All application stages' },
    { label: 'Active pipeline', count: data.applications.filter((application) => !['rejected', 'withdrawn', 'closed'].includes(application.status)).length, detail: 'Still in progress' },
    { label: 'Scheduled follow-ups', count: data.applications.filter((application) => Boolean(application.followUpAt)).length, detail: 'Have a follow-up date' },
    { label: 'Positive progress', count: data.applications.filter((application) => ['assessment', 'interview_requested', 'interview_scheduled', 'offer'].includes(application.status)).length, detail: 'Assessment, interview, or offer' }
  ];
  function clearApplicationFilters(): void {
    applicationSearch = '';
    applicationStatusFilter = 'all';
    applicationSort = 'recent_activity';
  }
  let savingId = '';
  let savingPreparationId = '';
  let browserAssistanceNotice = '';
  let applicationErrors: Record<string, string> = {};
  interface BrowserAutofillSummary {
    filledCount: number;
    fields: string[];
    skipped: Array<{ field: string; reason: string }>;
    verifiedAt: string;
  }
  let browserAutofillResults: Record<string, BrowserAutofillSummary> = {};
  let browserAssistanceBusyId = '';
  let browserUrlBusyId = '';
  let browserUrlNotice = '';
  let browserApplicationUrlInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, application.browserApplicationUrl ?? ''])
  );
  let activeBrowserAssistanceId = data.applications.find((application) => application.browserAssistanceActive)?.id ?? '';
  interface BrowserAttention {
    kind: string;
    message: string;
    detectedAt: string;
  }
  interface BrowserSessionState {
    status: 'running' | 'paused' | 'interrupted' | 'stopped';
    attention: BrowserAttention | null;
    recovered?: boolean;
  }
  let browserAssistanceSessions: Record<string, BrowserSessionState> = {};
  let browserAssistanceStatusBusyId = '';
  let browserAccountInputs: Record<string, string> = Object.fromEntries(data.applications.map((application) => {
    const matching = data.accounts.filter((account) => account.platformId === application.browserProvider && account.status !== 'disabled');
    return [application.id, matching.length === 1 ? matching[0]?.id ?? '' : ''];
  }));
  type AutoApplyState = NonNullable<PageData['applications'][number]['autoApplyState']>;
  let autoApplyStateOverrides: Record<string, AutoApplyState> = {};
  let duplicateOverridePending: Record<string, boolean> = {};
  let autoApplyBusyId = '';

  const preparationItems = [
    { key: 'jobDetailsVerified', label: 'Employer, job title, and location match the intended role', help: 'Compare the employer, exact role title, and work location with the original job posting. Stop if the posting and application page refer to different roles.' },
    { key: 'applicationUrlVerified', label: 'The employer application page and destination are verified', help: 'Confirm that the saved employer page is for this exact job. Auto Apply can follow one unambiguous Apply control on the same host; job-board listing links remain manual-only.' },
    { key: 'contactDetailsVerified', label: 'Name, email, phone, and other contact details are current', help: 'Open your local profile and check your name, email, phone, and location. Update and reconfirm the profile before autofill if anything is wrong.' },
    { key: 'resumeAccuracyVerified', label: 'The selected resume has accurate dates, experience, and claims', help: 'Open the selected resume and check employment dates, job titles, responsibilities, education, and achievements. Do not keep claims that are inaccurate.' },
    { key: 'qualificationsVerified', label: 'Skills and qualifications are truthful and not overstated', help: 'Compare the job requirements with your actual experience. Only keep skills, licenses, qualifications, and years of experience that you can support.' },
    { key: 'tailoredResumeReviewed', label: 'The single selected resume is correct', help: 'Select either one original resume or one confirmed tailored version. Review its dates, experience, and claims before continuing.' },
    { key: 'coverLetterReviewedOrNotRequired', label: 'The cover letter is reviewed, or confirmed as not required', help: 'Select and review a confirmed cover letter when the employer asks for one. Check this item without selecting a letter when the posting says it is optional or does not request one.' },
    { key: 'attachmentsPrepared', label: 'Required attachments are ready, or none are requested', help: 'Check the posting for portfolios, certifications, transcripts, references, or other files. Select the requested files above; confirm this item when none are required.' },
    { key: 'screeningAnswersVerified', label: 'Screening and eligibility answers are accurate, or none are asked', help: 'Review every employer question yourself. Maxer does not invent or autofill legal, eligibility, demographic, or screening answers. Confirm this item when the employer asks no such questions.' },
    { key: 'employerInstructionsReviewed', label: 'Employer instructions, requirements, pay, and schedule have been reviewed', help: 'Read the complete posting for schedule, compensation, location, travel, physical requirements, application instructions, and deadlines. Decide whether the conditions are acceptable.' }
  ] as const;

  type PreparationChecklist = Record<string, boolean>;
  let preparationInputs: Record<string, PreparationChecklist> = Object.fromEntries(
    data.applications.map((application) => [application.id, { ...application.preparationChecklist }])
  );

  const rememberedOriginalResumeId = data.workflowPreferences.lastResumeChoice;

  let materialInputs: Record<string, { resumeChoice: string; coverLetterId: string; attachmentIds: string[] }> = Object.fromEntries(
    data.applications.map((application) => [application.id, {
      resumeChoice: application.preparation.selection.tailoringId
        ? 'tailored:' + application.preparation.selection.tailoringId
        : application.preparation.selection.resumeId
          ? 'original:' + application.preparation.selection.resumeId
          : rememberedOriginalResumeId && application.preparation.resumes.some((resume) => resume.id === rememberedOriginalResumeId)
            ? 'original:' + rememberedOriginalResumeId
            : '',
      coverLetterId: application.preparation.selection.coverLetterId ?? '',
      attachmentIds: [...application.preparation.selection.attachmentIds]
    }])
  );

  async function saveApplicationMaterials(id: string): Promise<boolean> {
    savingPreparationId = id;
    errorMessage = '';
    try {
      const value = materialInputs[id];
      if (!value) throw new Error('Application document selections are unavailable.');
      const resumeId = value.resumeChoice.startsWith('original:') ? value.resumeChoice.slice('original:'.length) : null;
      const tailoringId = value.resumeChoice.startsWith('tailored:') ? value.resumeChoice.slice('tailored:'.length) : null;
      const response = await fetch('/api/applications/' + id + '/preparation', {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resumeId,
          tailoringId,
          coverLetterId: value.coverLetterId || null,
          attachmentIds: value.attachmentIds
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save selected documents.');
      await invalidateAll();
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to save selected documents.';
      errorMessage = reason;
      applicationErrors = { ...applicationErrors, [id]: 'Document selection could not be saved: ' + reason + ' Next step: choose documents that belong to this job, then save the selections again.' };
      return false;
    } finally {
      savingPreparationId = '';
    }
  }

  function updateResumeChoice(id: string, value: string) {
    const current = materialInputs[id];
    if (!current) return;
    materialInputs = { ...materialInputs, [id]: { ...current, resumeChoice: value } };
  }

  function updateMaterialField(id: string, field: 'coverLetterId', value: string) {
    const current = materialInputs[id];
    if (!current) return;
    materialInputs = { ...materialInputs, [id]: { ...current, [field]: value } };
  }

  function toggleMaterialAttachment(id: string, documentId: string, checked: boolean) {
    const current = materialInputs[id];
    if (!current) return;
    const attachmentIds = checked ? [...new Set([...current.attachmentIds, documentId])] : current.attachmentIds.filter((item) => item !== documentId);
    materialInputs = { ...materialInputs, [id]: { ...current, attachmentIds } };
  }

  async function performReviewAction(id: string, action: 'edit' | 'approve' | 'cancel'): Promise<boolean> {
    errorMessage = '';
    savingPreparationId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/review', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Application review action failed.');
      await invalidateAll();
      requestAnimationFrame(() => {
        const target = document.getElementById(action === 'edit' ? 'application-materials-' + id : 'application-browser-' + id);
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Application review action failed.';
      errorMessage = reason;
      applicationErrors = { ...applicationErrors, [id]: 'The application review could not be saved: ' + reason + ' Next step: correct the missing information shown in the review and try again.' };
      return false;
    } finally {
      savingPreparationId = '';
    }
  }

  async function editApplicationReview(id: string) {
    const updated = await performReviewAction(id, 'edit');
    if (updated) browserAssistanceNotice = 'Review reopened. Update the selected documents and preparation checklist below.';
  }

  async function runAutoApply(id: string, action: 'start' | 'continue' | 'visible' = 'start', duplicateOverrideConfirmed = false) {
    const application = data.applications.find((item) => item.id === id);
    if (!application) return;
    if (action === 'start') {
      const blockers = getAutoApplyBlockers(application);
      if (blockers.length) {
        applicationErrors = { ...applicationErrors, [id]: 'Auto Apply needs: ' + blockers.join(' ') };
        browserAssistanceNotice = 'Auto Apply needs: ' + blockers.join(' ');
        return;
      }
    }
    autoApplyBusyId = id;
    browserAssistanceNotice = '';
    try {
      const response = await fetch('/api/applications/' + id + '/auto-apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(browserAccountInputs[id] ? { accountId: browserAccountInputs[id] } : {}),
          ...(duplicateOverrideConfirmed ? { duplicateOverrideConfirmed: true } : {})
        })
      });
      const result = await response.json() as {
        error?: string;
        code?: string;
        status?: 'paused' | 'awaiting_approval' | 'needs_user' | 'submitted';
        sessionId?: string;
        itemId?: string;
        message?: string;
        profileAutofill?: {
          filledCount: number;
          fields: string[];
          skipped: Array<{ field: string; reason: string }>;
        };
      };
      if (!response.ok && result.code === 'DUPLICATE_APPLICATION_OVERRIDE_REQUIRED') {
        duplicateOverridePending = { ...duplicateOverridePending, [id]: true };
        applicationErrors = { ...applicationErrors, [id]: result.error ?? 'An exact duplicate posting is already tracked.' };
        return;
      }
      if (!response.ok || !result.status || !result.sessionId || !result.itemId) {
        throw new Error(result.error ?? 'Auto Apply could not continue.');
      }
      duplicateOverridePending = { ...duplicateOverridePending, [id]: false };
      applicationErrors = { ...applicationErrors, [id]: '' };
      if (result.profileAutofill) {
        browserAutofillResults = {
          ...browserAutofillResults,
          [id]: { ...result.profileAutofill, verifiedAt: new Date().toISOString() }
        };
      }
      if (result.status === 'submitted') {
        browserAssistanceNotice = result.message ?? 'The employer confirmed receipt of the application.';
        showToast(browserAssistanceNotice, { tone: 'success' });
        await invalidateAll();
        return;
      }
      if (result.status === 'needs_user') {
        browserAssistanceNotice = result.message ?? 'Verify the previous submission outcome in Application Sessions before retrying.';
        showToast(browserAssistanceNotice, { tone: 'error' });
        location.assign('/application-sessions');
        return;
      }
      if (result.status === 'awaiting_approval') {
        browserAssistanceNotice = result.message ?? 'The application is prepared. Resolve the remaining review item or enable automatic submission for this employer.';
        showToast(browserAssistanceNotice, { tone: 'warning' });
        await invalidateAll();
        return;
      }
      autoApplyStateOverrides = {
        ...autoApplyStateOverrides,
        [id]: {
          sessionId: result.sessionId,
          itemId: result.itemId,
          status: 'paused',
          accountId: browserAccountInputs[id] || null,
          sessionStatus: 'paused',
          lastError: result.message ?? 'Auto Apply is waiting for required information.'
        }
      };
      browserAssistanceNotice = result.message ?? 'Auto Apply paused and is waiting for your input.';
      showToast(browserAssistanceNotice, { tone: 'warning' });
      activeBrowserAssistanceId = id;
      await invalidateAll();
      await refreshBrowserAssistance(id);
      await reviewBrowserQuestions(id);
      await loadFinalApplicationReview(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Auto Apply could not continue.';
      applicationErrors = { ...applicationErrors, [id]: message };
      showToast(message, { tone: 'error' });
    } finally {
      autoApplyBusyId = '';
    }
  }

  async function cancelAutoApply(id: string) {
    applicationErrors = { ...applicationErrors, [id]: '' };
    try {
      const response = await fetch('/api/applications/' + id + '/auto-apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' })
      });
      const result = await response.json() as { cancelled?: boolean; message?: string; error?: string };
      if (!response.ok || !result.cancelled) throw new Error(result.message ?? result.error ?? 'This Auto Apply run cannot be cancelled safely.');
      browserAssistanceNotice = result.message ?? 'Auto Apply cancellation requested.';
      await invalidateAll();
    } catch (error) {
      applicationErrors = { ...applicationErrors, [id]: error instanceof Error ? error.message : 'Auto Apply cancellation failed.' };
    }
  }

  async function approveAndPrepareApplication(id: string) {
    await runAutoApply(id, 'start');
  }
  function runReviewAction(id: string, action: 'edit' | 'approve' | 'cancel') {
    if (action === 'cancel') {
      pendingCancelApplication = data.applications.find((application) => application.id === id) ?? null;
      cancelDialogOpen = pendingCancelApplication !== null;
      return;
    }
    void performReviewAction(id, action);
  }

  async function confirmCancelApplication() {
    const application = pendingCancelApplication;
    if (!application) return;
    cancelDialogOpen = false;
    pendingCancelApplication = null;
    await performReviewAction(application.id, 'cancel');
  }

  function completedPreparationCount(checklist: PreparationChecklist): number {
    return preparationItems.filter((item) => checklist[item.key] === true).length;
  }

  function getAutoApplyBlockers(application: PageData['applications'][number]): string[] {
    const blockers: string[] = [];
    if (!['saved', 'preparing', 'ready'].includes(application.status)) {
      blockers.push('This application is already submitted or has moved beyond the application stage.');
    }
    if (application.browserAssistanceSupported) {
      if (data.autoTailorApplications && !data.hasConfirmedResumeProfile) blockers.push('Automatic resume tailoring needs a confirmed resume profile. Open Resumes → Local profile and confirm it.');
      if (!application.browserPermissions.open.allowed && application.browserPermissions.open.reason) blockers.push(application.browserPermissions.open.reason);

    }
    return [...new Set(blockers)];
  }

  function toLocalDateTime(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  let followUpInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, toLocalDateTime(application.followUpAt)])
  );
  let notesInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, application.notes ?? ''])
  );
  let statusInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, application.status])
  );

  async function updateStatus(id: string, status: string) {
    const previous = statusInputs[id] ?? data.applications.find((application) => application.id === id)?.status ?? 'saved';
    statusInputs = { ...statusInputs, [id]: status };
    errorMessage = '';
    try {
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to update this application.');
      const updatedAt = new Date().toISOString();
      data = {
        ...data,
        applications: data.applications.map((application) => application.id !== id ? application : {
          ...application,
          status,
          updatedAt,
          appliedAt: status === 'applied' ? application.appliedAt ?? updatedAt : application.appliedAt,
          history: status === application.status ? application.history : [
            ...application.history,
            { fromStatus: application.status, toStatus: status, occurredAt: updatedAt }
          ]
        })
      };
      statusInputs = { ...statusInputs, [id]: status };
      emitApplicationStatus(id, status);
      void invalidateAll().catch(() => undefined);
      showToast('Application stage updated.', {
        tone: 'success',
        actionLabel: 'Undo',
        durationMs: 10000,
        onAction: async () => {
          const undoResponse = await fetch('/api/applications/' + id, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ status: previous })
          });
          const undoResult = await undoResponse.json() as { error?: string };
          if (!undoResponse.ok) throw new Error(undoResult.error ?? 'The previous stage could not be restored.');
          await invalidateAll();
          statusInputs = { ...statusInputs, [id]: previous };
          emitApplicationStatus(id, previous);
          showToast('Application stage restored.', { tone: 'success' });
        }
      });
    } catch (error) {
      statusInputs = { ...statusInputs, [id]: previous };
      errorMessage = error instanceof Error ? error.message : 'Unable to update this application.';
    }
  }

  function updatePreparationItem(applicationId: string, itemKey: string, checked: boolean): void {
    const current = preparationInputs[applicationId];
    if (!current) return;
    preparationInputs = {
      ...preparationInputs,
      [applicationId]: { ...current, [itemKey]: checked }
    };
    void savePreparation(applicationId);
  }

  async function savePreparation(id: string): Promise<boolean> {
    errorMessage = '';
    savingPreparationId = id;
    try {
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ preparationChecklist: preparationInputs[id] })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save the preparation checklist.');
      await invalidateAll();
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to save the preparation checklist.';
      errorMessage = reason;
      applicationErrors = { ...applicationErrors, [id]: 'The checklist could not be saved: ' + reason + ' Next step: check your local connection and try saving the checklist again.' };
      return false;
    } finally {
      savingPreparationId = '';
    }
  }

  async function saveBrowserApplicationUrl(id: string, event: SubmitEvent) {
    event.preventDefault();
    browserUrlNotice = '';
    browserUrlBusyId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance/url', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: browserApplicationUrlInputs[id] })
      });
      const result = await response.json() as { error?: string; url?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save the application page URL.');
      browserApplicationUrlInputs = { ...browserApplicationUrlInputs, [id]: result.url ?? browserApplicationUrlInputs[id] ?? '' };
      await invalidateAll();
    } catch (error) {
      browserUrlNotice = error instanceof Error ? error.message : 'Unable to save the application page URL.';
    } finally {
      browserUrlBusyId = '';
    }
  }

  async function refreshBrowserAssistance(id: string, showErrors = false) {
    browserAssistanceStatusBusyId = showErrors ? id : browserAssistanceStatusBusyId;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance');
      const result = await response.json() as { error?: string; session?: BrowserSessionState | null };
      if (!response.ok) throw new Error(result.error ?? 'Unable to check the browser session.');
      if (result.session) browserAssistanceSessions = { ...browserAssistanceSessions, [id]: result.session };
      else {
        const next = { ...browserAssistanceSessions };
        delete next[id];
        browserAssistanceSessions = next;
      }
      return result.session ?? null;
    } catch (error) {
      if (showErrors) browserAssistanceNotice = error instanceof Error ? error.message : 'Unable to check the browser session.';
      return null;
    } finally {
      if (showErrors) browserAssistanceStatusBusyId = '';
    }
  }

  async function changeBrowserAssistanceState(id: string, action: 'pause' | 'resume') {
    browserAssistanceNotice = '';
    browserAssistanceBusyId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance', {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string; session?: BrowserSessionState };
      if (!response.ok || !result.session) throw new Error(result.error ?? 'Unable to update the browser session.');
      browserAssistanceSessions = { ...browserAssistanceSessions, [id]: result.session };
      browserAssistanceNotice = action === 'pause'
        ? 'Maxer browser assistance is paused. The visible employer page remains available for manual use.'
        : 'Verification is clear. Maxer browser assistance has resumed; review the employer page before continuing.';
    } catch (error) {
      browserAssistanceNotice = error instanceof Error ? error.message : 'Unable to update the browser session.';
      await refreshBrowserAssistance(id);
    } finally {
      browserAssistanceBusyId = '';
    }
  }

  async function startBrowserAssistance(id: string): Promise<boolean> {
    browserAssistanceNotice = '';
    browserAssistanceBusyId = id;
    try {
      const accountId = browserAccountInputs[id];
      const response = await fetch('/api/applications/' + id + '/browser-assistance', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(accountId ? { accountId } : {})
      });
      const result = await response.json() as { error?: string; session?: { provider: string; employerName: string; title: string; status: BrowserSessionState['status']; attention: BrowserAttention | null; recovered?: boolean } };
      if (!response.ok || !result.session) throw new Error(result.error ?? 'Unable to open the assisted browser.');
      activeBrowserAssistanceId = id;
      browserAssistanceSessions = { ...browserAssistanceSessions, [id]: result.session };
      browserAssistanceNotice = result.session.recovered
        ? 'Restored the employer browser for ' + result.session.employerName + ' — ' + result.session.title + '. Review the live employer page; unsaved changes were not replayed.'
        : 'Opened a separate manual browser for ' + result.session.employerName + ' — ' + result.session.title + '. Use Auto Apply to run saved-profile preparation and same-run submission when the workspace and employer permit it.';
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to open the assisted browser.';
      applicationErrors = { ...applicationErrors, [id]: 'Auto Apply stopped before opening the employer page: ' + reason + ' Next step: check the readiness items below. If the error mentions employer permission, use manual preparation unless the employer has explicitly authorized the exact host and capability.' };
      browserAssistanceNotice = '';
      return false;
    } finally {
      browserAssistanceBusyId = '';
    }
  }


  async function autofillBrowserAssistance(id: string, repairFields: readonly NonNullable<BrowserQuestion['profileField']>[] = []): Promise<boolean> {
    browserAssistanceNotice = '';
    browserAssistanceBusyId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance/autofill', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(repairFields.length ? { repairFields } : {})
      });
      const result = await response.json() as {
        error?: string;
        filledCount?: number;
        fields?: string[];
        verifiedFields?: string[];
        skipped?: Array<{ field: string; reason: string }>;
      };
      if (!response.ok) throw new Error(result.error ?? 'Unable to autofill confirmed profile details.');
      const fields = result.verifiedFields ?? result.fields ?? [];
      const skipped = result.skipped ?? [];
      const filledCount = result.filledCount ?? fields.length;
      browserAutofillResults = {
        ...browserAutofillResults,
        [id]: { filledCount, fields, skipped, verifiedAt: new Date().toISOString() }
      };
      browserAssistanceNotice = filledCount
        ? 'Browser-verified ' + filledCount + ' profile field(s): ' + fields.join(', ') +
          '. See the field-by-field results on this application. Employer-side validation is checked separately.'
        : skipped.length
          ? 'No profile fields passed browser verification. See the field-by-field results on this application.'
          : 'No blank supported profile fields were found. Existing values were left unchanged.';
      showToast(browserAssistanceNotice, { tone: skipped.length || !filledCount ? 'warning' : 'success' });
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to autofill confirmed profile details.';
      applicationErrors = { ...applicationErrors, [id]: 'The assisted browser opened, but profile autofill failed: ' + reason + ' Next step: confirm your resume profile, check that the employer page is still on the supported application form, and try Autofill confirmed details again. You can complete the fields manually.' };
      browserAssistanceNotice = '';
      showToast(reason, { tone: 'error' });
      return false;
    } finally {
      browserAssistanceBusyId = '';
    }
  }


  async function attachApplicationDocuments(id: string) {
    browserAssistanceNotice = '';
    browserAssistanceBusyId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance/attachments', { method: 'POST' });
      const result = await response.json() as { error?: string; attachedCount?: number; attachedFiles?: string[]; notAttached?: string[] };
      if (!response.ok) throw new Error(result.error ?? 'Selected documents could not be attached.');
      const attached = result.attachedFiles?.join(', ') || 'no files';
      const skipped = result.notAttached?.length ? ' Not attached (use the visible employer form): ' + result.notAttached.join(', ') + '.' : '';
      browserAssistanceNotice = 'Attached ' + (result.attachedCount ?? 0) + ' selected document(s): ' + attached + '. Check the employer form to confirm each file appears before continuing.' + skipped;
      showToast(browserAssistanceNotice, { tone: result.notAttached?.length ? 'warning' : 'success' });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Selected documents could not be attached.';
      applicationErrors = { ...applicationErrors, [id]: 'Document attachment did not complete: ' + reason + ' Next step: verify the employer file field and upload the selected documents manually in the visible browser.' };
      browserAssistanceNotice = '';
      showToast(reason, { tone: 'error' });
    } finally {
      browserAssistanceBusyId = '';
    }
  }

  async function stopBrowserAssistance(id: string) {
    browserAssistanceNotice = '';
    browserAssistanceBusyId = id;
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance', { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to close the assisted browser.');
      activeBrowserAssistanceId = '';
      const remainingSessions = { ...browserAssistanceSessions };
      delete remainingSessions[id];
      browserAssistanceSessions = remainingSessions;
      const remainingReviews = { ...finalApplicationReviews };
      delete remainingReviews[id];
      finalApplicationReviews = remainingReviews;
      finalReviewAcknowledged = { ...finalReviewAcknowledged, [id]: false };
      browserQuestions = { ...browserQuestions, [id]: [] };
      questionDrafts = { ...questionDrafts, [id]: {} };
      questionNotice = '';
      browserAssistanceNotice = 'The assisted browser session was closed.';
    } catch (error) {
      browserAssistanceNotice = error instanceof Error ? error.message : 'Unable to close the assisted browser.';
    } finally {
      browserAssistanceBusyId = '';
    }
  }


  onMount(() => {
    const query = new URLSearchParams(window.location.search);
    const autoApplyId = query.get('autoApply');
    if (autoApplyId && data.applications.some((application) => application.id === autoApplyId)) {
      query.delete('autoApply');
      const url = new URL(window.location.href);
      url.searchParams.delete('autoApply');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      const application = data.applications.find((item) => item.id === autoApplyId);
      if (application?.browserAssistanceSupported) void runAutoApply(autoApplyId, 'start');
      else browserAssistanceNotice = 'This job link is not a direct employer application page. Open the employer Apply link and save its public HTTPS destination to use assisted Auto Apply.';
    }
    const refreshVisibleSession = () => {
      if (document.visibilityState === 'visible' && activeBrowserAssistanceId) {
        void refreshBrowserAssistance(activeBrowserAssistanceId);
      }
    };
    const timer = window.setInterval(refreshVisibleSession, 3000);
    document.addEventListener('visibilitychange', refreshVisibleSession);
    refreshVisibleSession();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisibleSession);
    };
  });

  interface BrowserQuestion {
    id: string;
    prompt: string;
    kind: string;
    answerFormat?: string;
    formatAmbiguous?: boolean;
    min?: string | number;
    max?: string | number;
    step?: string | number;
    constraintsAmbiguous?: boolean;
    required: boolean;
    options: string[];
    optionValues?: string[];
    answered?: boolean;
    invalid?: boolean;
    profileKey?: string;
    profileField?: 'fullName' | 'firstName' | 'middleName' | 'middleInitial' | 'lastName' | 'nameSuffix' | 'email' | 'phone' | 'phoneCountry' | 'location' | 'city' | 'cityState' | 'state' | 'postalCode' | 'country' | 'applicationSource';
    employerScoped?: boolean;
    voluntaryDisclosure?: true;
  }

  type QuestionDraft = { answer: string; reviewed: boolean };
  function browserQuestionInputType(question: BrowserQuestion): string {
    if (question.formatAmbiguous) return 'text';
    switch (question.answerFormat) {
      case 'date': return 'date';
      case 'date-month': return 'month';
      case 'date-week': return 'week';
      case 'time': return 'time';
      case 'datetime-local': return 'datetime-local';
      case 'number': return 'number';
      case 'email': return 'email';
      case 'url': return 'url';
      case 'telephone': return 'tel';
      default: return question.kind === 'number' ? 'number' : question.kind === 'date' ? 'date' : 'text';
    }
  }
  function stableQuestionKey(value: string): string {
    return value.replace(/-\d{1,3}$/, '');
  }
  let questionDialogOpen = false;
  let questionDialogApplicationId = '';
  let browserQuestions: Record<string, BrowserQuestion[]> = {};
  let questionDrafts: Record<string, Record<string, QuestionDraft>> = {};
  let savedAnswerFlags: Record<string, Record<string, boolean>> = {};
  let useSavedAnswers: Record<string, Record<string, boolean>> = {};
  let autofillAnswersBusyId = '';
  let questionNotice = '';
  let questionScanBusyId = '';
  let browserQuestionErrors: Record<string, string> = {};

  function openBrowserQuestionReview(id: string) {
    if (browserQuestions[id]) {
      questionDialogApplicationId = id;
      questionDialogOpen = true;
      return;
    }
    void reviewBrowserQuestions(id);
  }

  async function reviewBrowserQuestions(id: string) {
    questionNotice = '';
    questionScanBusyId = id;
    const currentDrafts = questionDrafts[id] ?? {};
    const currentSavedFlags = savedAnswerFlags[id] ?? {};
    const currentUseSavedAnswers = useSavedAnswers[id] ?? {};
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance/questions');
      const result = await response.json() as { error?: string; questions?: BrowserQuestion[] };
      if (!response.ok || !result.questions) throw new Error(result.error ?? 'Unable to read application questions.');
      browserQuestionErrors = { ...browserQuestionErrors, [id]: '' };
      browserQuestions = { ...browserQuestions, [id]: result.questions };
      let savedDrafts: Array<{ questionKey: string; answer: string; reviewedAt: string | null; reusable?: boolean }> = [];
      if (data.vaultUnlocked) {
        const savedResponse = await fetch('/api/applications/' + id + '/answers');
        if (savedResponse.ok) {
          const savedResult = await savedResponse.json() as { drafts?: typeof savedDrafts };
          savedDrafts = savedResult.drafts ?? [];
        }
      }
      const savedByKey = new Map(savedDrafts.map((draft) => [stableQuestionKey(draft.questionKey), draft]));
      const savedForQuestion = (question: BrowserQuestion) =>
        (question.profileKey ? savedByKey.get(question.profileKey) : undefined) ??
        savedByKey.get(stableQuestionKey(question.id));
      questionDrafts = {
        ...questionDrafts,
        [id]: Object.fromEntries(result.questions.map((question) => {
          const saved = savedForQuestion(question);
          const current = currentDrafts[question.id];
          return [question.id, current
            ? { ...current }
            : { answer: saved?.answer ?? '', reviewed: false }];
        }))
      };
      savedAnswerFlags = {
        ...savedAnswerFlags,
        [id]: Object.fromEntries(result.questions.map((question) => [
          question.id,
          currentSavedFlags[question.id] ?? Boolean(savedForQuestion(question)?.reviewedAt)
        ]))
      };
      useSavedAnswers = {
        ...useSavedAnswers,
        [id]: Object.fromEntries(result.questions.map((question) => [
          question.id,
          currentUseSavedAnswers[question.id] ?? false
        ]))
      };
      questionDialogApplicationId = id;
      questionDialogOpen = true;
      questionNotice = result.questions.length
        ? 'Loaded ' + result.questions.length + ' outstanding employer field(s). Voluntary self-identification answers are never inferred or reused across applications; review and approve each response yourself.'
        : 'No unanswered required fields or incomplete voluntary self-identification fields were found on the current employer form.';
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to read application questions.';
      browserQuestionErrors = { ...browserQuestionErrors, [id]: message };
      questionNotice = message;
      questionDialogApplicationId = id;
      questionDialogOpen = true;
      showToast(message, { tone: 'error' });
    } finally {
      questionScanBusyId = '';
    }
  }

  function resetQuestionReview(applicationId: string, questionId: string) {
    const drafts = questionDrafts[applicationId];
    const draft = drafts?.[questionId];
    if (!draft) return;
    questionDrafts = {
      ...questionDrafts,
      [applicationId]: {
        ...drafts,
        [questionId]: { ...draft, reviewed: false }
      }
    };
    savedAnswerFlags = { ...savedAnswerFlags, [applicationId]: { ...savedAnswerFlags[applicationId], [questionId]: false } };
    useSavedAnswers = { ...useSavedAnswers, [applicationId]: { ...useSavedAnswers[applicationId], [questionId]: false } };
  }

  function setQuestionAnswer(applicationId: string, questionId: string, answer: string) {
    const draft = questionDrafts[applicationId]?.[questionId];
    if (!draft) return;
    questionDrafts = {
      ...questionDrafts,
      [applicationId]: {
        ...questionDrafts[applicationId],
        [questionId]: { ...draft, answer, reviewed: false }
      }
    };
    savedAnswerFlags = { ...savedAnswerFlags, [applicationId]: { ...savedAnswerFlags[applicationId], [questionId]: false } };
    useSavedAnswers = { ...useSavedAnswers, [applicationId]: { ...useSavedAnswers[applicationId], [questionId]: false } };
  }

  function setUseSavedAnswer(applicationId: string, questionId: string, checked: boolean): void {
    const current = useSavedAnswers[applicationId] ?? {};
    useSavedAnswers = {
      ...useSavedAnswers,
      [applicationId]: { ...current, [questionId]: checked }
    };
  }

  function setQuestionReviewed(applicationId: string, questionId: string, reviewed: boolean): void {
    const current = questionDrafts[applicationId]?.[questionId];
    if (!current) return;
    questionDrafts = {
      ...questionDrafts,
      [applicationId]: {
        ...questionDrafts[applicationId],
        [questionId]: { ...current, reviewed }
      }
    };
  }

  function questionAnswerOptions(value: string): string[] {
    return value.split(/[\r\n;]+/).map((item) => item.trim()).filter(Boolean);
  }

  function setQuestionChoice(applicationId: string, questionId: string, option: string, checked: boolean) {
    const selected = questionAnswerOptions(questionDrafts[applicationId]?.[questionId]?.answer ?? '');
    const next = checked
      ? [...new Set([...selected, option])]
      : selected.filter((item) => item !== option);
    setQuestionAnswer(applicationId, questionId, next.join('\n'));
  }

  async function saveScreeningAnswer(applicationId: string, questionId: string, fillAfterSave = true): Promise<boolean> {
    const draft = questionDrafts[applicationId]?.[questionId];
    const question = browserQuestions[applicationId]?.find((item) => item.id === questionId);
    if (!draft?.reviewed || !draft.answer.trim() || !question) return false;
    questionNotice = '';
    try {
      const response = await fetch('/api/applications/' + applicationId + '/answers', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          questionKey: questionId,
          answer: draft.answer,
          reviewed: true,
          prompt: question.prompt,
          ...(question.profileField ? { profileField: question.profileField } : {})
        })
      });
      const result = await response.json() as {
        error?: string;
        profileFieldSaved?: boolean;
        profileFieldChanged?: boolean;
      };
      if (!response.ok) throw new Error(result.error ?? (question.profileField
        ? 'The confirmed profile field could not be saved.'
        : 'Encrypted answer draft could not be saved.'));
      savedAnswerFlags = { ...savedAnswerFlags, [applicationId]: { ...savedAnswerFlags[applicationId], [questionId]: true } };

      if (question.profileField) {
        questionNotice = result.profileFieldChanged
          ? 'Saved the reviewed value to your confirmed resume profile. Retrying employer autofill…'
          : 'The same value is already in your confirmed resume profile. Retrying employer autofill…';
        const autofilled = await autofillBrowserAssistance(applicationId, [question.profileField]);
        const autofillResult = browserAutofillResults[applicationId];
        const filledCount = autofillResult?.filledCount ?? 0;
        const skipped = autofillResult?.skipped ?? [];
        questionNotice = (result.profileFieldChanged ? 'Saved to your confirmed profile. ' : 'Confirmed against your existing profile. ') +
          (filledCount
            ? 'Filled ' + filledCount + ' employer field(s).'
            : 'No employer fields were verified as filled.') +
          (skipped.length ? ' Still needs attention: ' + skipped.map((item) => item.field + ' — ' + item.reason).join(' · ') : '') +
          (autofilled ? ' Review the employer form; nothing was submitted.' : ' Maxer could not complete the autofill retry. Use the visible employer form.');
        const profileOutcomeNotice = questionNotice;
        const profileNeedsAttention = skipped.length > 0 || !autofilled || filledCount === 0;
        showToast(
          profileNeedsAttention
            ? 'Profile value saved; employer autofill still needs attention.'
            : 'Profile value saved and employer autofill verified.',
          { tone: profileNeedsAttention ? 'warning' : 'success' }
        );
        await loadFinalApplicationReview(applicationId);
        const finalReviewError = questionNotice && questionNotice !== profileOutcomeNotice ? questionNotice : '';
        await reviewBrowserQuestions(applicationId);
        questionNotice = profileOutcomeNotice +
          (finalReviewError ? ' Final employer review: ' + finalReviewError : '') +
          (browserQuestionErrors[applicationId]
            ? ' The profile value was saved, but Maxer could not refresh the employer question list. Retry the question scan before continuing.'
            : (browserQuestions[applicationId]?.length ?? 0)
              ? ' ' + (browserQuestions[applicationId]?.length ?? 0) + ' outstanding employer field(s) remain.'
              : ' The refreshed form scan found no outstanding employer fields.');
        return true;
      }

      if (fillAfterSave && useSavedAnswers[applicationId]?.[questionId]) {
        questionNotice = 'Reviewed answer saved. Filling the employer field you explicitly approved…';
        showToast('Reviewed answer saved; filling the approved employer field.', { tone: 'success' });
        await fillReviewedApplicationAnswers(applicationId, [questionId]);
        return true;
      }
      questionNotice = 'Reviewed answer saved to your encrypted vault. Check “Allow Maxer to fill this answer for this application” to authorize filling it here.';
      showToast('Reviewed screening answer saved to the encrypted vault.', { tone: 'success' });
      return true;
    } catch (error) {
      questionNotice = error instanceof Error ? error.message : 'The reviewed answer could not be saved.';
      showToast(questionNotice, { tone: 'error' });
      return false;
    }
  }

  async function fillReviewedApplicationAnswers(applicationId: string, questionIds?: readonly string[]) {
    const requestedQuestionIds = questionIds ? new Set(questionIds) : null;
    const selected = browserQuestions[applicationId]?.filter((question) =>
      !question.profileField &&
      (!requestedQuestionIds || requestedQuestionIds.has(question.id)) &&
      useSavedAnswers[applicationId]?.[question.id] &&
      questionDrafts[applicationId]?.[question.id]?.reviewed &&
      Boolean(questionDrafts[applicationId]?.[question.id]?.answer.trim())
    ) ?? [];
    if (!selected.length) {
      questionNotice = 'Select and review at least one answer, then allow Maxer to fill it for this application.';
      showToast(questionNotice, { tone: 'warning' });
      return;
    }
    autofillAnswersBusyId = applicationId;
    questionNotice = '';
    try {
      for (const question of selected) {
        if (!savedAnswerFlags[applicationId]?.[question.id]) {
          const saved = await saveScreeningAnswer(applicationId, question.id, false);
          if (!saved) throw new Error('Save each approved answer to the encrypted vault before filling it.');
        }
      }
      const response = await fetch('/api/applications/' + applicationId + '/answers/autofill', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionKeys: selected.map((question) => question.id), approveThisApplication: true })
      });
      const result = await response.json() as { error?: string; filledCount?: number; filledQuestions?: string[]; skipped?: Array<{ prompt: string; reason: string }> };
      if (!response.ok) throw new Error(result.error ?? 'Reviewed answers could not be filled.');
      const skippedText = result.skipped?.length
        ? ' Not filled: ' + result.skipped.map((item) => item.prompt + ' — ' + item.reason).join(' · ')
        : '';
      const filledCount = result.filledCount ?? 0;
      const fillOutcomeNotice = 'Filled ' + filledCount + ' of ' + selected.length + ' explicitly approved answer(s) into matching blank employer fields. Review every filled value; nothing was submitted.' + skippedText;
      questionNotice = fillOutcomeNotice;
      showToast(
        filledCount === selected.length
          ? 'Filled all ' + filledCount + ' approved answer(s).'
          : filledCount
            ? 'Filled ' + filledCount + ' answer(s); ' + (selected.length - filledCount) + ' still need attention.'
            : 'No approved answers could be filled. Review the reasons shown below.',
        { tone: filledCount === selected.length ? 'success' : 'warning' }
      );
      await loadFinalApplicationReview(applicationId);
      const finalReviewError = questionNotice;
      await reviewBrowserQuestions(applicationId);
      questionNotice = fillOutcomeNotice +
        (finalReviewError ? ' Final employer review: ' + finalReviewError : '') +
        (browserQuestionErrors[applicationId]
          ? ' Maxer could not refresh the employer question list; retry the scan.'
          : (browserQuestions[applicationId]?.length ?? 0)
            ? ' ' + (browserQuestions[applicationId]?.length ?? 0) + ' outstanding employer field(s) remain.'
            : ' The refreshed form scan found no outstanding employer fields.');
    } catch (error) {
      questionNotice = error instanceof Error ? error.message : 'Reviewed answers could not be filled.';
      showToast(questionNotice, { tone: 'error' });
    } finally {
      autofillAnswersBusyId = '';
    }
  }

  async function copyReviewedAnswer(applicationId: string, questionId: string) {
    const draft = questionDrafts[applicationId]?.[questionId];
    if (!draft?.reviewed || !draft.answer.trim()) return;
    try {
      await navigator.clipboard.writeText(draft.answer.trim());
      questionNotice = 'Reviewed answer copied to the clipboard.';
    } catch {
      questionNotice = 'Clipboard access is unavailable. Enter the answer directly in the employer form.';
    }
  }


  interface FinalReviewField {
    label: string;
    type: string;
    required: boolean;
    status: 'populated' | 'empty' | 'manual-review';
    value?: string;
  }

  interface FinalReviewAttachmentField {
    label: string;
    required: boolean;
    files: Array<{ name: string; sizeBytes: number; contentType: string }>;
  }

  interface FinalApplicationReview {
    employerName: string;
    role: string;
    pageUrl: string;
    reviewedAt: string;
    fields: FinalReviewField[];
    additionalFieldCount: number;
    attachments: FinalReviewAttachmentField[];
  }

  let finalApplicationReviews: Record<string, FinalApplicationReview> = {};
  let finalReviewBusyId = '';
  let finalReviewAcknowledged: Record<string, boolean> = {};

  async function loadFinalApplicationReview(id: string) {
    finalReviewBusyId = id;
    questionNotice = '';
    try {
      const response = await fetch('/api/applications/' + id + '/browser-assistance/review');
      const result = await response.json() as { error?: string; review?: FinalApplicationReview };
      if (!response.ok || !result.review) throw new Error(result.error ?? 'Unable to review the employer application page.');
      finalApplicationReviews = { ...finalApplicationReviews, [id]: result.review };
      finalReviewAcknowledged = { ...finalReviewAcknowledged, [id]: false };
    } catch (error) {
      questionNotice = error instanceof Error ? error.message : 'Unable to review the employer application page.';
    } finally {
      finalReviewBusyId = '';
    }
  }

  function formatFileSize(sizeBytes: number): string {
    if (sizeBytes < 1024) return sizeBytes + ' B';
    if (sizeBytes < 1024 * 1024) return (sizeBytes / 1024).toFixed(1) + ' KB';
    return (sizeBytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  async function saveDetails(id: string) {
    errorMessage = '';
    savingId = id;
    try {
      const localDate = followUpInputs[id] ?? '';
      const followUpAt = localDate ? new Date(localDate).toISOString() : null;
      const notes = (notesInputs[id] ?? '').trim();
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ followUpAt, notes: notes || null })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save application details.');
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to save application details.';
    } finally {
      savingId = '';
    }
  }
</script>

<svelte:head>
  <title>Applications · Maxer</title>
  <meta name="description" content="Track application stages, review follow-ups, and manage approved application preparation in Maxer." />
</svelte:head>
<main class="content standalone application-page">
  <PageHeader
    title="Applications"
    description="Track every application, see what needs attention, and keep the next step clear."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/">Find jobs</a>
    <a  class="quiet-button" href="/needs-you">Needs you</a>
    <a  class="quiet-button" href="/application-sessions">Queue & permissions</a>
    </svelte:fragment>
  </PageHeader>

  <section class="application-summary" aria-label="Application overview">
    {#each applicationSummary as metric}
      <article class="application-metric">
        <span>{metric.label}</span>
        <strong>{metric.count}</strong>
        <small>{metric.detail}</small>
      </article>
    {/each}
  </section>


  <section class="panel application-filters" aria-label="Filter applications">
    <div class="application-filter-heading">
      <div><p class="eyebrow">FIND A RECORD</p><h2>Filter applications</h2></div>
      {#if applicationSearch || applicationStatusFilter !== 'all' || applicationSort !== 'recent_activity'}
        <button class="quiet-button" type="button" onclick={clearApplicationFilters}>Clear filters</button>
      {/if}
    </div>
    <label for="application-search">Search<input id="application-search" type="search" bind:value={applicationSearch} placeholder="Job title, employer, or location…" /></label>
    <label for="application-status-filter">Application stage
      <select id="application-status-filter" bind:value={applicationStatusFilter}>
        <option value="all">Any stage</option><option value="active">Active</option><option value="saved">Saved</option><option value="preparing">Preparing</option><option value="ready">Ready to apply</option><option value="applied">Applied</option><option value="assessment">Assessment</option><option value="interview_requested">Interview requested</option><option value="interview_scheduled">Interview scheduled</option><option value="offer">Offer</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option><option value="closed">Closed</option>
      </select>
    </label>
    <label for="application-sort">Sort by
      <select id="application-sort" bind:value={applicationSort}>
        <option value="recent_activity">Most recent activity</option>
        <option value="oldest_activity">Oldest activity</option>
        <option value="follow_up">Upcoming follow-up</option>
        <option value="applied_newest">Recently applied</option>
        <option value="company_az">Employer A–Z</option>
      </select>
    </label>
    <div class="application-result-count" aria-live="polite">
      <Badge>{filteredApplications.length} of {data.applications.length}</Badge>
      <span>applications shown</span>
    </div>
  </section>
  {#if data.applications.length}
    <BulkApplicationActions applications={data.applications} />
  {/if}
  <DisclosureSection id="applications-auto-apply-guide" title="Auto Apply guide" summary="Permission safeguards, preparation, and submission behavior" tier="more">
<section class="panel application-preparation" aria-label="How to use Auto Apply">
    <aside class="automation-policy-note" aria-label="Application submission safeguards">
      <span><Icon name="verified_user" size={19} /></span>
      <p><strong>Submission remains permission-gated.</strong> Maxer may submit only when the exact employer host has documented submit permission and you separately approve that specific application. Unsupported or unapproved destinations remain manual.</p>
      <a href="/application-sessions#employer-adapter-permissions">Review controls</a>
    </aside>
    <h2>How Auto Apply works</h2>
    <ol class="preparation-list">
      <li><strong>Confirm your profile.</strong> In <a class="text-link" href="/preferences#local-profile">Preferences → Local profile</a>, check your name, email, phone, and location.</li>
      <li><strong>Use your defaults.</strong> Auto Apply selects the confirmed profile's source resume, or automatically tailors and selects a job-specific version when enabled in Preferences. Saved selected cover letters and attachments are retained.</li>
      <li><strong>Checklist is optional.</strong> It is a reminder only and never blocks Auto Apply. You do not need to check items before starting.</li>
      <li><strong>Open the employer page.</strong> Auto Apply opens a restricted browser for supported ATS pages and public employer career pages. A saved login profile is optional; a fresh browser works without unlocking the vault.</li>
      <li><strong>Use your saved information.</strong> Maxer selects your saved/default resume, generates a job-tailored resume when enabled, fills permitted confirmed profile fields, and attaches selected documents when the employer allows it.</li>
      <li><strong>Submit in the same run.</strong> When workspace and employer permissions enable Submit and all form checks pass, Maxer submits automatically. Otherwise it pauses only for missing required information, sensitive answers, verification, or a manual-only destination.</li>
    </ol>
    <p class="fine-print application-guide-note">Auto Apply recognizes 37 ATS adapter providers and public employer-hosted application pages using an exact-host browser. Six major ATSs have provider-specific form selectors; other registered providers use conservative generic form detection. Native forms and single-request API forms can submit automatically only when the exact payload is captured and approved. Unknown, multi-request, upload, background, and unsupported transports remain manual-only. Saved login profiles and the preparation checklist are optional. Known job-board pages remain manual-only; use an employer Apply link when the saved job URL belongs to a job board.</p>
  </section>
</DisclosureSection>
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if browserAssistanceNotice}<p class="notice" role="status">{browserAssistanceNotice}</p>{/if}
  {#if browserUrlNotice}<p class="error" role="alert">{browserUrlNotice}</p>{/if}
  {#if questionNotice}<p class="notice" role="status">{questionNotice}</p>{/if}
  {#if filteredApplications.length}
    <div class="job-list application-list">
      {#each filteredApplications as application (application.id)}
        {@const applicationDecoration = appDecorations[application.id]}
        {@const autoApplyState = autoApplyStateOverrides[application.id] ?? application.autoApplyState}
        <article id={'application-' + application.id} class="job-card application-card">
          <div class="job-main">
            <div class="application-card-heading">
              <div>
                <h3>{application.title}</h3>
                <p>{application.employerName} · {application.locationText ?? 'Location not disclosed'}</p>
              </div>
              <span class={'application-stage status-badge status-' + application.status}>{application.status.replace(/_/g, ' ')}</span>
            </div>
            {#if applicationDecoration?.badges.length}
              <div class="plugin-result-badges" aria-label="Plugin application labels">
                {#each applicationDecoration.badges as label}<span>{label}</span>{/each}
              </div>
            {/if}
            {#if !['rejected', 'withdrawn', 'closed'].includes(application.status)}
              <a class="quiet-button interview-prep-link" href={'/interview-prep/' + encodeURIComponent(application.id)}><Icon name="forum" size={16} />Interview workspace</a>
            {/if}
            {#if application.status === 'offer'}
              <a class="quiet-button offer-evaluation-link" href={'/offer-evaluation/' + encodeURIComponent(application.id)}><Icon name="balance" size={16} />Evaluate offer</a>
            {/if}
            <div class="application-activity">
              <span><strong>Last activity</strong> <time datetime={latestActivityAt(application)}>{new Date(latestActivityAt(application)).toLocaleString()}</time></span>
              <span>{latestActivityLabel(application)}</span>
              {#if application.followUpAt}<span><strong>Follow-up</strong> <time datetime={application.followUpAt}>{new Date(application.followUpAt).toLocaleString()}</time></span>{/if}
            </div>
              {#if applicationErrors[application.id]}
                <section class="application-preparation" role="alert" aria-label="Auto Apply error">
                  <div class="preparation-heading"><h5>Auto Apply could not continue</h5><button class="quiet-button" type="button" onclick={() => applicationErrors = { ...applicationErrors, [application.id]: '' }}>Dismiss</button></div>
                  <p class="error">{applicationErrors[application.id]}</p>
                  {#if duplicateOverridePending[application.id]}
                    <p class="fine-print">Only continue when this is an intentional reapplication to a posting you have already tracked.</p>
                    <button class="secondary" type="button" disabled={autoApplyBusyId === application.id} onclick={() => runAutoApply(application.id, 'start', true)}>{autoApplyBusyId === application.id ? 'Confirming…' : 'Confirm intentional reapplication and continue'}</button>
                  {/if}
                </section>
              {/if}
              {#if autoApplyState}
                <section class="application-preparation" aria-label="Auto Apply progress" aria-live="polite">
                  <div class="preparation-heading">
                    <h5>Auto Apply · {autoApplyState.status.replace(/_/g, ' ')}</h5>
                    {#if autoApplyState.status === 'paused'}<span>Waiting for input</span>{/if}
                    {#if autoApplyBusyId === application.id}
                      <button class="quiet-button" type="button" onclick={() => cancelAutoApply(application.id)}>Cancel Auto Apply</button>
                    {/if}
                  </div>
                  {#if autoApplyState.status === 'paused'}
                    <p class="fine-print">{application.browserAssistanceHeadless
                      ? 'This session is headless, so the employer browser window is hidden. Open it in visible mode to enter or review information.'
                      : 'Complete the requested items in the open employer browser, then continue Auto Apply.'}</p>
                    {#if autoApplyState.lastError}<p><strong>What needs your input:</strong> {autoApplyState.lastError}</p>{/if}
                  {:else if autoApplyState.lastError}
                    <p class="fine-print">{autoApplyState.lastError}</p>
                  {/if}
                  {#if autoApplyState.status === 'paused'}
                    <p><a class="text-link" href={'#application-materials-' + application.id}>Review default resume, cover letter, and attachments →</a></p>
                    <div class="account-card-actions">
                      <button class="primary" type="button" disabled={autoApplyBusyId === application.id} onclick={() => runAutoApply(application.id, 'continue')}>{autoApplyBusyId === application.id ? 'Continuing…' : 'Continue Auto Apply'}</button>
                      {#if application.browserAssistanceHeadless}
                        <button class="secondary" type="button" disabled={autoApplyBusyId === application.id} onclick={() => runAutoApply(application.id, 'visible')}>Open visible browser (headless off for this session)</button>
                      {/if}
                    </div>
                  {:else if autoApplyState.status === 'awaiting_approval'}
                    {#if application.browserPermissions.submit.allowed}
                      <button class="primary" type="button" disabled={autoApplyBusyId === application.id} onclick={() => runAutoApply(application.id, 'continue')}>{autoApplyBusyId === application.id ? 'Submitting…' : 'Run automatic submission'}</button>
                    {:else}
                      <p class="fine-print">Enable Submit in workspace and employer permissions to allow one-run automatic submission.</p>
                    {/if}
                    <p><a class="text-link" href="/application-sessions">Review this prepared application →</a></p>
                  {:else if autoApplyState.status === 'needs_user' || autoApplyState.status === 'submitting'}
                    <p><a class="text-link" href="/application-sessions">Verify submission status in Application Sessions →</a></p>
                  {:else}
                    <div class="account-card-actions">
                      <button class="primary" type="button" disabled={autoApplyBusyId === application.id} onclick={() => runAutoApply(application.id, 'continue')}>{autoApplyBusyId === application.id ? 'Continuing…' : 'Continue Auto Apply'}</button>
                    </div>
                  {/if}
                </section>
              {/if}
            {#if data.accounts.filter((account) => account.platformId === application.browserProvider && account.status !== 'disabled').length > 1}
              <label class="compact-form">Destination account
                <select bind:value={browserAccountInputs[application.id]} disabled={Boolean(autoApplyState) || autoApplyBusyId === application.id}>
                  <option value="">Choose account</option>
                  {#each data.accounts.filter((account) => account.platformId === application.browserProvider && account.status !== 'disabled') as account}
                    <option value={account.id}>{account.displayName} · {account.loginIdentifier ?? account.platformName}</option>
                  {/each}
                </select>
              </label>
            {/if}
            <div class="account-card-actions">
              <button class="primary" type="button" disabled={autoApplyBusyId === application.id || Boolean(autoApplyState) || !application.browserAssistanceSupported || getAutoApplyBlockers(application).length > 0} onclick={() => approveAndPrepareApplication(application.id)}><Icon iconKey="autoApply" name="task_alt" size={18}/>{autoApplyBusyId === application.id ? 'Starting…' : application.browserAssistanceSupported ? 'Auto Apply' : 'Manual application only'}</button>
              {#if autoApplyBusyId === application.id}
                <button class="quiet-button" type="button" onclick={() => cancelAutoApply(application.id)}>Cancel current run</button>
              {/if}
            </div>
            {#if getAutoApplyBlockers(application).length}
              <ul class="preparation-list">{#each getAutoApplyBlockers(application) as blocker}<li class="error">{blocker}</li>{/each}</ul>
            {/if}
            <details class="application-details">
              <summary>Notes, follow-up and status history</summary>
              <div class="compact-form">
                <label for={'follow-up-' + application.id}>Follow-up date and time</label>
                <input id={'follow-up-' + application.id} type="datetime-local" bind:value={followUpInputs[application.id]} />
                <label for={'notes-' + application.id}>Private notes</label>
                <textarea id={'notes-' + application.id} bind:value={notesInputs[application.id]} maxlength="5000" rows="4" placeholder="Contacts, interview details, next steps…"></textarea>
                <button class="secondary" type="button" disabled={savingId === application.id} onclick={() => saveDetails(application.id)}>{savingId === application.id ? 'Saving…' : 'Save details'}</button>
              </div>
              <div class="application-history">
                <p class="fine-print">Status history</p>
                {#if application.history.length}
                  <ol>
                    {#each application.history as entry}
                      <li><span>{entry.fromStatus ? entry.fromStatus.replace(/_/g, ' ') : 'Created'} → {entry.toStatus.replace(/_/g, ' ')}</span><time datetime={entry.occurredAt}>{new Date(entry.occurredAt).toLocaleString()}</time></li>
                    {/each}
                  </ol>
                {:else}
                  <p class="fine-print">No status changes recorded.</p>
                {/if}
              </div>
            </details>
            <DisclosureSection id={'applications-documents-' + application.id} title="More options" summary="Choose the resume and cover letter for this role" tier="more">
<section class="application-preparation" id={'application-materials-' + application.id} aria-label="Selected application documents">
              {#if materialInputs[application.id]}
                {@const materialInput = materialInputs[application.id] ?? { resumeChoice: '', coverLetterId: '', attachmentIds: [] }}
              <div class="preparation-heading">
                <h4>Documents and attachments</h4>
                <span>{application.preparation.selectedDocuments.attachments.length} attachment(s)</span>
              </div>
              <label>Resume to submit
                <select value={materialInput.resumeChoice} onchange={(event) => updateResumeChoice(application.id, event.currentTarget.value)} disabled={savingPreparationId === application.id}>
                  <option value="">Select one resume</option>
                  <optgroup label="Original resumes">
                    {#each application.preparation.resumes as resume (resume.id)}
                      <option value={'original:' + resume.id}>{resume.filename}</option>
                    {/each}
                  </optgroup>
                  <optgroup label="Tailored for this job">
                    {#each application.preparation.tailorings as tailoring (tailoring.id)}
                      <option value={'tailored:' + tailoring.id}>{tailoring.label}</option>
                    {/each}
                  </optgroup>
                </select>
              </label>
              <p class="fine-print">Only the selected resume is submitted. A tailored version replaces the original for this application.</p>
              {#if application.preparation.tailorings.length}
                <p class="fine-print"><a class="text-link" href={'/tailor/' + application.jobPostingId + '?tailoring=' + encodeURIComponent(application.preparation.selection.tailoringId ?? application.preparation.tailorings[0]?.id ?? '')}>Review a tailored resume</a></p>
              {/if}
              <label>Cover letter
                <select value={materialInput.coverLetterId} onchange={(event) => updateMaterialField(application.id, 'coverLetterId', event.currentTarget.value)} disabled={savingPreparationId === application.id}>
                  <option value="">No cover letter selected</option>
                  {#each application.preparation.coverLetters as letter (letter.id)}
                    <option value={letter.id}>{letter.label}</option>
                  {/each}
                </select>
              </label>
              <p class="fine-print">Select up to 10 additional PDF or DOCX files as attachments. Upload or manage stored files in <a class="text-link" href="/resumes">Resume documents</a>.</p>
              {#each application.preparation.resumes.filter((resume) => materialInput.resumeChoice !== 'original:' + resume.id) as resume (resume.id)}
                <label class="check-option">
                  <input type="checkbox" checked={materialInput.attachmentIds.includes(resume.id)} onchange={(event) => toggleMaterialAttachment(application.id, resume.id, event.currentTarget.checked)} disabled={savingPreparationId === application.id} />
                  <span>{resume.filename} · {formatFileSize(resume.sizeBytes)}</span>
                </label>
              {/each}
              <button class="secondary" type="button" onclick={() => saveApplicationMaterials(application.id)} disabled={savingPreparationId === application.id}>Save selected materials</button>
              {#if application.preparation.selectedDocuments.resume}
                <p class="fine-print">Resume to submit: {application.preparation.selectedDocuments.resume.filename}{#if application.preparation.selectedDocuments.tailoring} · Tailored version v{application.preparation.selectedDocuments.tailoring.version}{:else} · Original resume{/if}</p>
              {:else}
                <p class="fine-print">No resume selected. Auto Apply will only request one when the employer form requires it.</p>
              {/if}
              {:else}
                <p class="fine-print">Document selections are unavailable for this application. Reload the page before changing its materials.</p>
              {/if}
            </section>
</DisclosureSection>
            <DisclosureSection id={'applications-review-' + application.id} title="Advanced review" summary="Inspect readiness, profile values, and unresolved items" tier="advanced" description="Review every value and document before opening or preparing an employer application. Maxer never invents eligibility or screening answers.">
<section class="application-preparation" aria-label="Application review">
              <div class="preparation-heading">
                <h4>Application review</h4>
                <span>{application.preparation.missing.length ? application.preparation.missing.length + ' required item(s) missing' : 'Required information ready'}</span>
              </div>
              <p><strong>{application.preparation.employerName}</strong> · {application.preparation.jobTitle}</p>


              <section class="application-preparation" aria-label="Auto Apply readiness">
                <div class="preparation-heading">
                  <h5>Platform capability</h5>
                  <Badge tone={application.browserSupport.level === 'supported' ? 'success' : application.browserSupport.level === 'limited' ? 'warning' : application.browserSupport.level === 'manual' ? 'neutral' : 'danger'}>
                    {application.browserSupport.label}
                  </Badge>
                </div>
                <p class="fine-print">{application.browserSupport.description}</p>
                <h5>{application.browserAssistanceSupported ? 'Assisted browser readiness' : 'Manual application mode'}</h5>
                {#if application.browserAssistanceSupported}
                  <p class="fine-print">Employer application destination detected for {application.applicationPlatform}. This identifies the destination; employer-specific permission still controls which actions Maxer may take.</p>
                  <p><strong>Permission match:</strong> {application.browserPermissions.open.employerName} · {application.browserPermissions.open.host ?? 'Unsupported host'}</p>
                  <ul class="preparation-list">
                    <li class:success={application.browserPermissions.open.allowed} class:error={!application.browserPermissions.open.allowed}><strong>Open employer page:</strong> {application.browserPermissions.open.allowed ? 'Approved' : application.browserPermissions.open.reason}</li>
                    <li class:success={application.browserPermissions.autofill.allowed} class:error={!application.browserPermissions.autofill.allowed}><strong>Autofill contact fields:</strong> {application.browserPermissions.autofill.allowed ? 'Approved' : 'Not enabled; required fields are left for you to complete'}</li>
                    <li class:success={application.browserPermissions.screening.allowed} class:error={!application.browserPermissions.screening.allowed}><strong>Reuse reviewed screening answers:</strong> {application.browserPermissions.screening.allowed && application.browserPermissions.autofill.allowed ? 'Available when enabled in Preferences' : 'Not permitted; answer these questions yourself'}</li>
                    <li class:success={application.browserPermissions.attachDocuments.allowed} class:error={!application.browserPermissions.attachDocuments.allowed}><strong>Attach selected documents:</strong> {application.browserPermissions.attachDocuments.allowed ? 'Approved' : application.browserPermissions.attachDocuments.reason}</li>
                    <li class:success={application.browserPermissions.submit.allowed} class:error={!application.browserPermissions.submit.allowed}><strong>Submit application:</strong> {application.browserPermissions.submit.allowed ? 'Auto-submit is enabled when all required fields are complete and no sensitive review remains' : application.browserPermissions.submit.reason + ' Auto Apply will prepare the form; submit manually.'}</li>
                  </ul>
                  {#if !application.browserPermissions.open.allowed}
                    <p class="fine-print">To resolve browser access, <a class="text-link" href={'/application-sessions?platform=' + encodeURIComponent(application.browserPermissions.open.platformId ?? 'greenhouse') + '&employer=' + encodeURIComponent(application.browserPermissions.open.employerName) + '&host=' + encodeURIComponent(application.browserPermissions.open.host ?? '') + '#employer-adapter-permissions'}>open the permission form with this employer and exact host prefilled</a>. Cite the actual employer authorization and select only capabilities it explicitly permits. Do not mark permission approved based only on the fact that the job is publicly listed on Greenhouse.</p>
                  {/if}
                {:else}
                  <p class="fine-print">This saved URL does not identify a direct employer application page. Job-board listings remain manual-only. Save the employer's public HTTPS job or application page; supported employer career pages can be opened in a restricted, same-host browser.</p>
                {/if}
                {#if getAutoApplyBlockers(application).length}
                  <p><strong>Resolve these items before approval:</strong></p>
                  <ul class="preparation-list">{#each getAutoApplyBlockers(application) as blocker}<li class="error">{blocker}</li>{/each}</ul>
                {:else if application.browserAssistanceSupported}
                  <p class="notice" role="status">Ready for one-click Auto Apply. When Submit permission is enabled and the form passes required checks, Maxer submits automatically.</p>
                {:else}
                  <p class="fine-print">Auto Apply needs a direct employer application URL before it can open the restricted browser. The checklist is a reminder and does not need to be completed first.</p>
                {/if}
              </section>
              <h5>Confirmed profile values</h5>
              <ul class="preparation-list">
                {#each application.preparation.profileFields as field}
                  <li><strong>{field.label}:</strong> {field.value || 'Missing'}{#if field.required} · Required{/if}</li>
                {/each}
              </ul>
              <h5>Selected documents</h5>
              <ul class="preparation-list">
                <li>Resume: {application.preparation.selectedDocuments.resume?.filename ?? 'Missing'}{#if application.preparation.selectedDocuments.tailoring} · Tailored version {application.preparation.selectedDocuments.tailoring.version} ({application.preparation.selectedDocuments.tailoring.status}){:else} · Original{/if}</li>
                <li>Cover letter: {application.preparation.selectedDocuments.coverLetter ? 'Version ' + application.preparation.selectedDocuments.coverLetter.version + ' · ' + application.preparation.selectedDocuments.coverLetter.status : 'Not selected'}</li>
                {#each application.preparation.selectedDocuments.attachments as attachment}
                  <li>Attachment: {attachment.filename} · {formatFileSize(attachment.sizeBytes)}</li>
                {/each}
              </ul>
              <p class="fine-print">Screening drafts reviewed: {application.preparation.screening.reviewed} / {application.preparation.screening.total}. Unreviewed drafts are held back from approval.</p>
              {#if application.preparation.missing.length}
                <h5>Missing information</h5>
                <ul class="preparation-list">{#each application.preparation.missing as missing}<li class="error">{missing}</li>{/each}</ul>
              {/if}
              {#if !application.preparation.checklistComplete}
                <h5>Reminder items to review</h5>
                <ul class="preparation-list">{#each preparationItems.filter((item) => !preparationInputs[application.id]?.[item.key]) as item}<li>{item.label}</li>{/each}</ul>
              {/if}
              <p class="fine-print">Auto Apply uses your selected or default resume, can create a confirmed job-tailored version when enabled, and fills permitted blank fields from your confirmed profile. It submits automatically only when the exact employer permission enables Submit and the form has no unresolved required or legal review.</p>
              <div class="account-card-actions">
                <button class="secondary" type="button" disabled={savingPreparationId === application.id} onclick={() => editApplicationReview(application.id)}><Icon iconKey="edit" name="edit" size={17}/>Edit review</button>

                <button class="quiet-button" type="button" disabled={savingPreparationId === application.id || application.status === 'withdrawn'} onclick={() => runReviewAction(application.id, 'cancel')}>Cancel application</button>
              </div>
              {#if application.finalReviewedAt}
                <p class="fine-print" role="status">Preparation approved {new Date(application.finalReviewedAt).toLocaleString()}. Auto Apply can submit in the same run when workspace and employer permissions enable Submit and no required human review remains.</p>
              {/if}
            </section>
</DisclosureSection>
            <section class="application-preparation" aria-label="Application preparation checklist">
              <div class="preparation-heading">
                <h4>Preparation checklist</h4>
                <span>{completedPreparationCount(preparationInputs[application.id] ?? {})} of {preparationItems.length} complete</span>
              </div>
              <p class="fine-print">Reminder only. Check items as you verify them, but unchecked items never block approval or applying. Actual missing required information, unreviewed screening answers, and employer permissions remain separate readiness checks.</p>
              <div class="preparation-list">
                {#each preparationItems as item}
                  <label class="check-option">
                    <input
                      type="checkbox"
                      checked={preparationInputs[application.id]?.[item.key] ?? false}
                      disabled={savingPreparationId === application.id}
                      onchange={(event) => updatePreparationItem(application.id, item.key, event.currentTarget.checked)}
                    />
                    <span><strong>{item.label}</strong><small class="fine-print">{item.help}</small></span>
                  </label>
                {/each}
              </div>
              <div class="preparation-review">
                {#if application.finalReviewedAt}
                  <p class="fine-print" role="status">Final review confirmed {new Date(application.finalReviewedAt).toLocaleString()}.</p>
                {:else}
                  <p class="fine-print">Final review confirms that the employer, role, documents, and answers have been checked. Auto Apply submits in the same run only when Submit permission is enabled and the live form passes all validation checks.</p>
                {/if}
                <p class="fine-print">Use the Application review section below to edit, approve, or cancel this application.</p>
              </div>
            </section>
          <section class="application-preparation" id={'application-browser-' + application.id} aria-label="Assisted browser setup">
            {#if application.browserApplicationUrl}
              <p><a class="text-link" href={application.browserApplicationUrl} target="_blank" rel="noopener noreferrer">Open saved application page</a> · <span class="fine-print">{application.applicationPlatform}</span></p>
            {:else if application.postingUrl}
              <p><a class="text-link" href={application.postingUrl} target="_blank" rel="noopener noreferrer">Open original job posting</a></p>
            {/if}
            {#if !application.browserAssistanceSupported}
              <p class="fine-print">Manual mode is used for known job-board links and destinations that cannot be safely identified. Save a public HTTPS employer job or application page to enable Auto Apply. If its Apply link leaves the host, save the final ATS/application URL directly. Employer permissions still control autofill, attachments, screening answers, and submission.</p>
            {/if}
            {#if activeBrowserAssistanceId !== application.id}
              <form class="compact-form" onsubmit={(event) => saveBrowserApplicationUrl(application.id, event)}>
                <label for={'browser-application-url-' + application.id}>Direct employer application URL</label>
                <input
                  id={'browser-application-url-' + application.id}
                  type="url"
                  bind:value={browserApplicationUrlInputs[application.id]}
                  maxlength="2048"
                  required
                  placeholder="https://careers.company.com/jobs/role"
                />
                <button class="secondary" type="submit" disabled={browserUrlBusyId === application.id || browserAssistanceBusyId === application.id}>
                  {browserUrlBusyId === application.id ? 'Saving…' : application.browserAssistanceSupported ? 'Update application URL' : 'Save application URL'}
                </button>
              </form>
            {/if}
          </section>
          </div>
          {#if application.browserAssistanceSupported}
            <div class="job-actions">
              {#if activeBrowserAssistanceId === application.id && browserAssistanceSessions[application.id]?.status === 'interrupted'}
                <p class="fine-print" role="status">The previous browser process ended. Restore the browser session; a saved login profile is optional.</p>
                <button class="secondary" type="button" disabled={browserAssistanceBusyId === application.id} onclick={() => startBrowserAssistance(application.id)}>{browserAssistanceBusyId === application.id ? 'Restoring…' : 'Restore interrupted browser'}</button>
              {:else if activeBrowserAssistanceId === application.id}
                <button class="secondary" type="button" disabled={browserAssistanceBusyId === application.id || !data.hasConfirmedResumeProfile || browserAssistanceSessions[application.id]?.status === 'paused'} onclick={() => autofillBrowserAssistance(application.id)}>{browserAssistanceBusyId === application.id ? 'Working…' : 'Autofill confirmed details'}</button>
                <button class="secondary" type="button" disabled={browserAssistanceBusyId === application.id || !application.browserPermissions.attachDocuments.allowed || browserAssistanceSessions[application.id]?.status === 'paused'} onclick={() => attachApplicationDocuments(application.id)}>{browserAssistanceBusyId === application.id ? 'Attaching…' : 'Attach selected documents'}</button>
                <button class="secondary" type="button" disabled={questionScanBusyId === application.id} onclick={() => openBrowserQuestionReview(application.id)}>{questionScanBusyId === application.id ? 'Reading questions…' : 'Answer application questions'}</button>
                <button class="secondary" type="button" disabled={finalReviewBusyId === application.id} onclick={() => loadFinalApplicationReview(application.id)}>{finalReviewBusyId === application.id ? 'Reviewing…' : 'Final application review'}</button>
                <p class="fine-print">Maxer automatically uses your confirmed local profile for compatible blank contact, location, and profile-link fields on supported applications when Autofill is enabled for the employer. This does not require unlocking the credential vault. For work authorization, sponsorship, employer history, acknowledgements, consent, and other sensitive questions, provide and verify your own answer in Maxer; reviewed answers require the vault for secure reuse. Maxer never infers these answers or overwrites a populated employer field. CAPTCHA, MFA, and unsupported controls still require manual attention.</p>
                <button class="quiet-button" type="button" disabled={browserAssistanceBusyId === application.id} onclick={() => changeBrowserAssistanceState(application.id, 'pause')}>Pause for manual form entry / verification</button>
                <button class="secondary" type="button" disabled={browserAssistanceBusyId === application.id || browserAssistanceSessions[application.id]?.status !== 'paused'} onclick={() => changeBrowserAssistanceState(application.id, 'resume')}>Resume after verification</button>
                <button class="quiet-button" type="button" disabled={browserAssistanceBusyId === application.id} onclick={() => stopBrowserAssistance(application.id)}>{browserAssistanceBusyId === application.id ? 'Closing…' : 'Stop assisted browser'}</button>
                {#if !data.hasConfirmedResumeProfile}<a class="text-link" href="/resumes">Confirm your profile to enable autofill</a>{/if}
              {:else}
                {#if data.accounts.some((account) => account.platformId === application.browserProvider)}
                  <label class="compact-form">Saved login profile (optional)
                    <select bind:value={browserAccountInputs[application.id]}>
                      <option value="">Use a fresh browser</option>
                      {#each data.accounts.filter((account) => account.platformId === application.browserProvider && account.status !== 'disabled') as account}
                        <option value={account.id}>{account.displayName} · {account.loginIdentifier ?? account.platformName}</option>
                      {/each}
                    </select>
                  </label>
                {/if}
                <button class="secondary" type="button" disabled={Boolean(activeBrowserAssistanceId) || Boolean(browserAssistanceBusyId)} onclick={() => startBrowserAssistance(application.id)}>{browserAssistanceBusyId === application.id ? 'Opening…' : 'Open / restore assisted browser'}</button>
              {/if}
              {#if browserAutofillResults[application.id]}
                {@const autofillResult = browserAutofillResults[application.id]}
                {#if autofillResult}
                <section class="application-preparation" aria-label="Profile autofill results" role="status">
                  <div class="preparation-heading">
                    <h4>Profile autofill results</h4>
                    <span>{autofillResult.filledCount} browser-verified</span>
                  </div>
                  <p class="fine-print">
                    Verified means the employer control retained the confirmed profile value and passed available browser validity checks.
                    It does not guarantee employer-side acceptance or application submission.
                  </p>
                  {#if autofillResult.fields.length}
                    <ul class="preparation-list">
                      {#each autofillResult.fields as field}
                        <li><strong>{field}</strong><span class="fine-print">Verified in the employer form</span></li>
                      {/each}
                    </ul>
                  {:else}
                    <p class="fine-print">No profile fields were verified.</p>
                  {/if}
                  {#if autofillResult.skipped.length}
                    <h5>Needs attention</h5>
                    <ul class="preparation-list">
                      {#each autofillResult.skipped as item, index}
                        <li><strong>{item.field}</strong><span class="fine-print">{item.reason}</span></li>
                      {/each}
                    </ul>
                  {/if}
                  <p class="fine-print">Checked {new Date(autofillResult.verifiedAt).toLocaleString()}.</p>
                </section>
                {/if}
              {/if}
              {#if activeBrowserAssistanceId === application.id && browserAssistanceSessions[application.id]?.status === 'paused'}
                <section class="application-preparation" aria-label="Browser session manual attention" role="alert">
                  <div class="preparation-heading">
                    <h4>Manual attention required</h4>
                    <span>{browserAssistanceSessions[application.id]?.attention?.kind?.replace(/_/g, ' ') ?? 'Browser assistance paused'}</span>
                  </div>
                  <p>{browserAssistanceSessions[application.id]?.attention?.message ?? 'Browser assistance is paused. Complete any required steps in the visible employer browser before resuming.'}</p>
                  <p class="fine-print">The Chrome window remains available for manual interaction. Maxer will not solve challenges, retry denied requests, or continue its browser actions until the challenge is no longer detected and you select Resume.</p>
                  <button class="secondary" type="button" disabled={browserAssistanceBusyId === application.id} onclick={() => changeBrowserAssistanceState(application.id, 'resume')}>Check verification and resume</button>
                </section>
              {/if}
              {#if activeBrowserAssistanceId === application.id && browserAssistanceSessions[application.id]?.status === 'running'}
                <button class="quiet-button" type="button" disabled={browserAssistanceStatusBusyId === application.id} onclick={() => refreshBrowserAssistance(application.id, true)}>{browserAssistanceStatusBusyId === application.id ? 'Checking…' : 'Check browser status'}</button>
              {/if}
            </div>
          {/if}


          {#if finalApplicationReviews[application.id]}
            {@const finalReview = finalApplicationReviews[application.id]}
            {#if finalReview}
            <DisclosureSection id={'applications-final-review-' + application.id} title="Advanced" summary="Inspect visible employer fields and attachments" tier="advanced" description="Confirm the employer, role, answers, and documents yourself before taking action on the employer site.">
<section class="application-preparation" aria-label="Final employer application review">
              <div class="preparation-heading">
                <h4>Final application review</h4>
                <span>Read-only snapshot</span>
              </div>
              <p><strong>Employer:</strong> {finalReview.employerName}</p>
              <p><strong>Role:</strong> {finalReview.role}</p>
              <p class="fine-print"><strong>Employer page:</strong> {finalReview.pageUrl}</p>
              <p class="fine-print">Refreshed {new Date(finalReview.reviewedAt).toLocaleString()}. This is a snapshot of the current page; refresh it after changing fields or attachments.</p>
              <h5>Visible application fields</h5>
              <p class="fine-print">Maxer reports whether standard contact/profile fields are populated, but does not display their contents. Screening, eligibility, legal declarations, choice controls, and custom answers are marked for your manual review; Maxer does not inspect their values or selections.</p>
              {#if finalReview.fields.length}
                <ul class="preparation-list">
                  {#each finalReview.fields as field, index}
                    <li>
                      <strong>{field.label}</strong>
                      <span class="fine-print"> · {field.type}{field.required ? ' · Required' : ''} · {
                        field.status === 'populated' ? 'Populated' : field.status === 'empty' ? 'Empty' : 'Review manually (answer not inspected)'
                      }{#if field.value} · {field.value}{/if}</span>
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="fine-print">No visible enabled application fields were detected on this page.</p>
              {/if}
              {#if finalReview.additionalFieldCount > 0}
                <p class="fine-print">{finalReview.additionalFieldCount} additional visible field(s) were omitted from this summary. Review the employer page directly.</p>
              {/if}
              <h5>Attachments</h5>
              {#if finalReview.attachments.length}
                <ul class="preparation-list">
                  {#each finalReview.attachments as attachment}
                    <li>
                      <strong>{attachment.label}</strong>{#if attachment.required} <span class="fine-print">· Required</span>{/if}
                      {#if attachment.files.length}
                        <ul>
                          {#each attachment.files as file}
                            <li>{file.name} · {formatFileSize(file.sizeBytes)}{file.contentType ? ' · ' + file.contentType : ''}</li>
                          {/each}
                        </ul>
                      {:else}
                        <span class="fine-print"> · No file selected</span>
                      {/if}
                      {#if activeBrowserAssistanceId === application.id}
                        <p class="fine-print">Select required documents directly in the employer's file chooser. Maxer only displays the selected attachment status.</p>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="fine-print">No file attachment fields were detected. Check the employer page for any other upload requirements.</p>
              {/if}
              <label class="check-option">
                <input type="checkbox" bind:checked={finalReviewAcknowledged[application.id]} />
                <span>I reviewed the employer, role, fields, answer contents, and attachments on the employer page.</span>
              </label>
              {#if finalReviewAcknowledged[application.id]}
                <p class="fine-print" role="status">Review acknowledged in this tab. Maxer has not submitted or changed the employer application.</p>
              {/if}
              <button class="quiet-button" type="button" disabled={finalReviewBusyId === application.id} onclick={() => loadFinalApplicationReview(application.id)}>Refresh final review</button>
              <p class="fine-print">Maxer can activate the final Submit control only after you separately approve this reviewed application in Application Sessions and the exact employer host has approved submit permission. Otherwise, submit directly on the employer website and record the outcome here.</p>
            </section>
            </DisclosureSection>
            {/if}
          {/if}
          {#if browserQuestionErrors[application.id]}
            <p class="fine-print" role="alert">Maxer could not load the employer questions: {browserQuestionErrors[application.id]}</p>
            <button class="quiet-button" type="button" disabled={questionScanBusyId === application.id} onclick={() => reviewBrowserQuestions(application.id)}>{questionScanBusyId === application.id ? 'Retrying…' : 'Retry question scan'}</button>
          {/if}

          <label class="status-select">Status
            <select value={statusInputs[application.id] ?? application.status} onchange={(event) => updateStatus(application.id, event.currentTarget.value)}>
              <option value="saved">Saved</option><option value="preparing">Preparing</option><option value="ready" disabled={!application.finalReviewedAt}>Ready to apply</option><option value="applied">Applied</option><option value="assessment">Assessment</option><option value="interview_requested">Interview requested</option><option value="interview_scheduled">Interview scheduled</option><option value="offer">Offer</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option><option value="closed">Closed</option>
            </select>
          </label>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>{data.applications.length ? 'No applications match' : 'No applications tracked'}</h2><p>{data.applications.length ? 'Try a different search term or status.' : 'Use the Track action on a job to create an application record.'}</p><a class="text-link" href="/">Find jobs</a></div>
  {/if}
<Dialog bind:open={questionDialogOpen} wide title="Complete application questions" description="Review unresolved employer fields. Nothing is submitted from this dialog.">
    {#if questionDialogApplicationId}
      <div class="application-question-dialog">
        <p class="application-question-employer">Questions for <strong>{data.applications.find((application) => application.id === questionDialogApplicationId)?.employerName ?? 'this employer'}</strong></p>
        <div class="application-question-profile-note">
          <strong>Maxer tries confirmed-profile autofill first.</strong>
          Required contact or location fields that Maxer could not verify are shown here. Saving one adds the reviewed value to <a href="/preferences#local-profile">Preferences → Local profile</a> and immediately retries employer autofill. Screening and voluntary self-identification answers stay under your direct control. Voluntary responses are saved only for this application and are never reused by unattended Auto Apply.
        </div>
        {#if !data.vaultUnlocked && (browserQuestions[questionDialogApplicationId] ?? []).some((question) => !question.profileField)}
          <p class="application-question-vault-note" role="status">
            Unlock the <a href="/vault">credential vault</a> to view, save, and fill reviewed screening and voluntary self-identification answers. Those responses remain encrypted and application-specific. Missing contact and location profile fields can be saved without unlocking the vault.
          </p>
        {/if}
        {#if browserQuestionErrors[questionDialogApplicationId]}
          <p class="fine-print" role="alert">{browserQuestionErrors[questionDialogApplicationId]}</p>
          <button class="quiet-button" type="button" disabled={questionScanBusyId === questionDialogApplicationId} onclick={() => reviewBrowserQuestions(questionDialogApplicationId)}>Retry question scan</button>
        {:else if (browserQuestions[questionDialogApplicationId]?.length ?? 0) > 0}
          <div class="application-question-summary">
            <strong>{(browserQuestions[questionDialogApplicationId] ?? []).length} question(s) detected</strong>
            <span>{(browserQuestions[questionDialogApplicationId] ?? []).filter((question) => question.required).length} required · {(browserQuestions[questionDialogApplicationId] ?? []).filter((question) => question.voluntaryDisclosure === true).length} voluntary self-identification</span>
          </div>
          {#if questionNotice}<p class="fine-print" role="status">{questionNotice}</p>{/if}
          <div class="application-question-list">
            {#each (browserQuestions[questionDialogApplicationId] ?? []) as question (question.id)}
              {@const questionDraft = questionDrafts[questionDialogApplicationId]?.[question.id]}
              {#if questionDraft}
              <article class="application-question-card">
                <div class="application-question-heading">
                  <strong>{question.prompt}</strong>
                  {#if question.voluntaryDisclosure === true}<span class="application-question-manual">Voluntary · self-identification</span>{:else if question.required}<span class="application-question-required">Required</span>{:else if question.invalid}<span class="application-question-required">Employer flagged</span>{/if}
                  {#if savedAnswerFlags[questionDialogApplicationId]?.[question.id]}<span class="application-question-saved">{question.profileField ? 'Saved to profile' : 'Saved answer'}</span>{/if}
                </div>
                {#if question.voluntaryDisclosure === true}
                  <p class="fine-print">Optional self-identification. Choose your own response or leave it unanswered. Maxer does not infer these answers; saved responses are encrypted and kept only for this application.</p>
                {/if}
                {#if question.profileField && ['country', 'phoneCountry'].includes(question.profileField)}
                  <label class="application-question-field" for={'manual-answer-' + questionDialogApplicationId + '-' + question.id}>Country or country code</label>
                  <input
                    id={'manual-answer-' + questionDialogApplicationId + '-' + question.id}
                    type="text"
                    list={'country-options-' + questionDialogApplicationId + '-' + question.id}
                    value={questionDraft.answer}
                    oninput={(event) => setQuestionAnswer(questionDialogApplicationId, question.id, event.currentTarget.value)}
                    maxlength="100"
                    placeholder="Enter a country name or ISO code (for example, US)"
                  />
                  <datalist id={'country-options-' + questionDialogApplicationId + '-' + question.id}>
                    {#each question.options as option, optionIndex}
                      <option value={question.optionValues?.[optionIndex] ?? option}>{option}</option>
                    {/each}
                  </datalist>
                {:else if question.kind === 'single-choice'}
                  <label class="application-question-field" for={'manual-answer-' + questionDialogApplicationId + '-' + question.id}>Choose one answer</label>
                  <select
                    id={'manual-answer-' + questionDialogApplicationId + '-' + question.id}
                    value={questionDraft.answer}
                    disabled={!question.options.length}
                    onchange={(event) => setQuestionAnswer(questionDialogApplicationId, question.id, event.currentTarget.value)}
                  >
                    <option value="">{question.options.length ? 'Select an answer' : 'Employer choices unavailable; choose this on the employer page'}</option>
                    {#each question.options as option, optionIndex}
                      <option value={question.optionValues?.[optionIndex] ?? option}>{option}</option>
                    {/each}
                  </select>
                {:else if (question.kind === 'multi-select' || question.kind === 'checkbox') && question.options.length}
                  <fieldset class="application-question-options">
                    <legend>Select every answer that applies</legend>
                    {#each question.options as option}
                      <label class="application-question-option">
                        <input
                          type="checkbox"
                          checked={questionAnswerOptions(questionDraft.answer).includes(option)}
                          onchange={(event) => setQuestionChoice(questionDialogApplicationId, question.id, option, event.currentTarget.checked)}
                        />
                        <span>{option}</span>
                      </label>
                    {/each}
                  </fieldset>
                {:else if question.kind === 'long-text'}
                  <label class="application-question-field" for={'manual-answer-' + questionDialogApplicationId + '-' + question.id}>Your answer</label>
                  <textarea
                    id={'manual-answer-' + questionDialogApplicationId + '-' + question.id}
                    value={questionDraft.answer}
                    oninput={(event) => setQuestionAnswer(questionDialogApplicationId, question.id, event.currentTarget.value)}
                    maxlength="5000"
                    rows="3"
                    placeholder="Enter your answer…"
                  ></textarea>
                {:else}
                  <label class="application-question-field" for={'manual-answer-' + questionDialogApplicationId + '-' + question.id}>Your answer</label>
                  <input
                    id={'manual-answer-' + questionDialogApplicationId + '-' + question.id}
                    type={browserQuestionInputType(question)}
                    min={question.min}
                    max={question.max}
                    step={question.step}
                    value={questionDraft.answer}
                    oninput={(event) => setQuestionAnswer(questionDialogApplicationId, question.id, event.currentTarget.value)}
                    maxlength="5000"
                    placeholder="Enter your answer…"
                  />
                {/if}
                <div class="application-question-confirmations">
                  <label>
                    <input
                      type="checkbox"
                      checked={questionDraft.reviewed}
                      onchange={(event) => setQuestionReviewed(questionDialogApplicationId, question.id, event.currentTarget.checked)}
                    />
                    <span>{question.profileField
                      ? 'I confirm this is my correct profile information. Save it to my confirmed profile and retry autofill.'
                      : question.voluntaryDisclosure
                        ? 'I selected this voluntary response myself. Save it only for this application; do not reuse it elsewhere.'
                        : question.employerScoped
                        ? (question.profileKey
                          ? 'I verified this answer for this employer. Remember it only for this employer.'
                          : 'I verified this answer for this application. Keep it separate from other applications.')
                        : 'I verified this answer is accurate. Remember it in my encrypted vault.'}</span>
                  </label>
                  {#if !question.profileField}
                    <label>
                      <input
                        type="checkbox"
                        checked={useSavedAnswers[questionDialogApplicationId]?.[question.id] ?? false}
                        onchange={(event) => setUseSavedAnswer(questionDialogApplicationId, question.id, event.currentTarget.checked)}
                        disabled={!questionDraft.reviewed || !questionDraft.answer.trim() || !data.vaultUnlocked}
                      />
                      <span>Allow Maxer to fill this answer for this application</span>
                    </label>
                  {/if}
                </div>
                <div class="application-question-actions">
                  <button
                    class="quiet-button"
                    type="button"
                    disabled={!questionDraft.reviewed || !questionDraft.answer.trim()}
                    onclick={() => copyReviewedAnswer(questionDialogApplicationId, question.id)}
                  >Copy answer</button>
                  <button
                    class="secondary"
                    type="button"
                    disabled={(!question.profileField && !data.vaultUnlocked) || browserAssistanceBusyId === questionDialogApplicationId || !questionDraft.reviewed || !questionDraft.answer.trim()}
                    onclick={() => saveScreeningAnswer(questionDialogApplicationId, question.id)}
                  >{browserAssistanceBusyId === questionDialogApplicationId
                    ? 'Saving and autofilling…'
                    : question.profileField
                      ? 'Save to profile and fill'
                      : (useSavedAnswers[questionDialogApplicationId]?.[question.id] ?? false)
                        ? 'Save and fill approved answer'
                        : question.employerScoped ? (question.profileKey ? 'Save for this employer' : 'Save for this application') : 'Save answer'}</button>
                </div>
              </article>
              {/if}
            {/each}
          </div>
          <div class="application-question-fill">
            {#if (browserQuestions[questionDialogApplicationId] ?? []).some((question) => !question.profileField)}
              <button
                class="primary"
                type="button"
                disabled={!data.vaultUnlocked || autofillAnswersBusyId === questionDialogApplicationId || !(browserQuestions[questionDialogApplicationId] ?? []).some((question) => !question.profileField && useSavedAnswers[questionDialogApplicationId]?.[question.id] && questionDrafts[questionDialogApplicationId]?.[question.id]?.reviewed)}
                onclick={() => fillReviewedApplicationAnswers(questionDialogApplicationId)}
              >{autofillAnswersBusyId === questionDialogApplicationId ? 'Filling approved answers…' : 'Fill approved answers'}</button>
            {/if}
            <p class="fine-print">Valid existing employer values are never overwritten. A value marked invalid is replaced only after you review and approve a correction. Review the employer form; nothing is submitted here.</p>
          </div>
        {:else}
          <div class="application-question-empty">No unanswered required fields or incomplete voluntary self-identification fields were detected. Rescan after the employer page changes if the employer still shows a field that needs attention.</div>
        {/if}
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={cancelDialogOpen} title="Cancel application preparation?" description="This cancels the Maxer application tracker. It does not withdraw or change an application on the employer's website.">
    {#if pendingCancelApplication}
      <p>Cancel preparation for <strong>{pendingCancelApplication.title}</strong> at {pendingCancelApplication.employerName}?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmCancelApplication} disabled={savingPreparationId === pendingCancelApplication.id}>Cancel tracker</button><button class="secondary" type="button" onclick={() => { cancelDialogOpen=false; pendingCancelApplication=null; }}>Keep application</button></div>
    {/if}
  </Dialog>
</main>

<style>
  .application-page :global(.ui-page-header) { margin-bottom: 20px; }
  .application-page :global(.ui-page-description) { max-width: 680px; }
  .application-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 11px; margin-bottom: 17px; }
  .application-metric { display: grid; gap: 5px; min-width: 0; padding: 15px 16px; border: 1px solid var(--mx-border); border-radius: 15px; background: var(--mx-surface); box-shadow: none; }
  .application-metric span { color: var(--mx-muted); font-size: 10px; font-weight: 750; }
  .application-metric strong { color: var(--mx-text); font-size: 26px; font-weight: 820; letter-spacing: -.05em; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .application-metric small { color: var(--mx-muted); font-size: 10px; }
  .automation-policy-note { display: grid; grid-template-columns: 32px minmax(0,1fr) auto; align-items: center; gap: 11px; margin-bottom: 20px; padding: 12px 14px; border: 1px solid color-mix(in srgb,var(--mx-info) 25%,var(--mx-border)); border-radius: 13px; background: var(--mx-info-soft); }
  .automation-policy-note > span { display: grid; width: 31px; height: 31px; place-items: center; border-radius: 9px; background: color-mix(in srgb,var(--mx-info) 12%,var(--mx-surface)); color: var(--mx-info); }
  .automation-policy-note p { margin: 0; color: var(--mx-text); font-size: 11px; line-height: 1.5; }
  .automation-policy-note p strong { color: var(--mx-info); }
  .automation-policy-note a { color: var(--mx-info); font-size: 10px; font-weight: 800; white-space: nowrap; }
  .application-filter-heading { display: flex; grid-column: 1 / -1; align-items: center; justify-content: space-between; gap: 12px; }
  .application-filter-heading .eyebrow { margin: 0 0 4px; }
  .application-filter-heading h2 { margin: 0; font-size: 16px; }
  .application-result-count { display: flex; align-items: center; gap: 7px; color: var(--mx-muted); font-size: 10px; white-space: nowrap; }
  .application-filters {
    display: grid;
    grid-template-columns: minmax(220px, 1.5fr) repeat(2, minmax(170px, 1fr)) auto;
    align-items: end;
    gap: 0.9rem;
  }

  .application-list {
    display: grid;
    gap: 0.85rem;
  }

  .application-card {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
  }

  .application-card-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .application-card-heading h3 {
    margin: 0;
  }

  .application-stage {
    flex: 0 0 auto;
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0.25rem 0.65rem;
    font-size: 0.76rem;
    line-height: 1.3;
    text-transform: capitalize;
  }

  .application-activity {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 1rem;
    font-size: 0.84rem;
    opacity: 0.84;
  }

  .application-activity span {
    overflow-wrap: anywhere;
  }

  @media (max-width: 900px) {
    .application-summary { grid-template-columns: repeat(2, minmax(0,1fr)); }
    .application-filters { grid-template-columns: repeat(2, minmax(0,1fr)); }
  }

  @media (max-width: 760px) {
    .application-filters {
      grid-template-columns: 1fr;
    }

    .application-filter-heading { grid-column: 1; }
    .application-result-count { justify-content: flex-start; }

    .application-card-heading {
      flex-direction: column;
      gap: 0.45rem;
    }
  }

  .application-question-dialog {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .application-question-employer {
    margin: 0;
    font-size: 0.9rem;
  }

  .application-question-profile-note,
  .application-question-vault-note,
  .application-question-empty {
    padding: 0.85rem 1rem;
    border: 1px solid var(--mx-border);
    border-radius: var(--mx-radius-card);
    background: var(--mx-surface-muted);
    color: var(--mx-text);
    font-size: 0.88rem;
    line-height: 1.5;
  }

  .application-question-profile-note strong {
    display: block;
    margin-bottom: 0.2rem;
  }

  .application-question-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 1rem;
    font-size: 0.88rem;
  }

  .application-question-summary span {
    color: var(--mx-muted);
  }

  .application-question-list {
    display: grid;
    gap: 0.75rem;
  }

  .application-question-card {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.95rem 1rem;
    border: 1px solid var(--mx-border);
    border-radius: var(--mx-radius-card);
    background: var(--mx-surface);
  }

  .application-question-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.4rem 0.55rem;
    line-height: 1.4;
  }

  .application-question-heading strong {
    flex: 1 1 100%;
    overflow-wrap: anywhere;
  }

  .application-question-required,
  .application-question-manual,
  .application-question-saved {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    padding: 0.12rem 0.5rem;
    background: var(--mx-surface-muted);
    color: var(--mx-muted);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .application-question-manual {
    color: var(--mx-text);
  }

  .application-question-saved {
    color: var(--mx-accent-strong);
  }

  .application-question-field {
    margin: 0;
    font-size: 0.82rem;
    font-weight: 600;
  }

  .application-question-card select,
  .application-question-card input:not([type="checkbox"]),
  .application-question-card textarea {
    width: 100%;
    min-width: 0;
  }

  .application-question-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem 0.9rem;
    max-height: 220px;
    overflow: auto;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--mx-border);
    border-radius: var(--mx-radius-control);
  }

  .application-question-options legend {
    padding: 0 0.25rem;
    color: var(--mx-muted);
    font-size: 0.8rem;
  }

  .application-question-option,
  .application-question-confirmations label {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.4;
  }

  .application-question-option input,
  .application-question-confirmations input {
    flex: 0 0 auto;
    margin-top: 0.15rem;
  }

  .application-question-confirmations {
    display: grid;
    gap: 0.5rem;
    padding-top: 0.2rem;
  }

  .application-question-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .application-question-fill {
    position: sticky;
    bottom: -1px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1rem;
    padding: 0.85rem 0;
    border-top: 1px solid var(--mx-border);
    background: var(--mx-surface);
  }

  .application-question-fill p {
    flex: 1 1 260px;
    margin: 0;
  }

  .application-question-empty {
    text-align: center;
  }

  @media (max-width: 560px) {
    .application-page :global(.ui-page-actions) { width: 100%; }
    .application-page :global(.ui-page-actions a) { flex: 1 1 auto; }
    .application-summary { gap: 8px; }
    .application-metric { padding: 12px; }
    .application-metric strong { font-size: 23px; }
    .automation-policy-note { grid-template-columns: 28px minmax(0,1fr); align-items: start; }
    .automation-policy-note a { grid-column: 2; justify-self: start; }
  }

  @media (max-width: 600px) {
    .application-question-options {
      grid-template-columns: 1fr;
    }

    .application-question-fill {
      align-items: stretch;
    }

    .application-question-fill button {
      width: 100%;
    }
  }

  .application-page { display: grid; gap: 15px; }
  .application-page :global(.ui-page-header) { margin-bottom: 2px; }
  .application-summary { margin-bottom: 0; }
  .application-filters { gap: 12px; padding: clamp(14px, 2vw, 20px); }
  .application-page .application-list { gap: 12px; }
  .application-page .application-card { border-radius: 16px; padding: clamp(14px, 1.8vw, 20px); box-shadow: none; }
  .application-page .application-card-heading h3 { font-size: 1rem; line-height: 1.35; }
  .application-page .application-card-heading p { margin: 4px 0 0; font-size: .82rem; }
  .application-page .application-activity { gap: 6px 14px; font-size: .75rem; }
  .application-page .application-preparation { display: grid; gap: 12px; }
  .application-page .automation-policy-note { margin: 0 0 2px; }
  .application-guide-note { margin: 0; padding-top: 12px; border-top: 1px solid var(--mx-border); }
</style>
