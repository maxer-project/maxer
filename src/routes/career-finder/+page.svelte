<script lang="ts">
  // oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
  import { onMount } from 'svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import CareerExplorationQuestions from '#lib/components/career/CareerExplorationQuestions.svelte';
  import CareerExplorationSummary from '#lib/components/career/CareerExplorationSummary.svelte';
  import { DEFAULT_CAREER_EXPLORATION_PROFILE, CAREER_EXPLORATION_OPTIONS, type CareerExplorationProfile } from '#lib/career-exploration.js';
  import { CAREER_ASSESSMENT_DRAFT_STORAGE_KEY, parseCareerAssessmentDraft } from '#lib/career-assessment-draft.js';
  import {
    CAREER_EDUCATION_OPTIONS,
    CAREER_INTERESTS,
    CAREER_ASSESSMENT_INSTRUMENT_VERSION,
    CAREER_RANKING_FACTORS,
    CAREER_RANKING_IMPORTANCE_LABELS,
    DEFAULT_CAREER_RANKING_WEIGHTS,
    normalizeCareerRankingWeights,
    CAREER_QUESTION_COUNT,
    CAREER_TOTAL_QUESTION_COUNT,
    CAREER_QUESTION_GROUPS,
    CAREER_VALUE_QUESTIONS,
    CAREER_WORK_VALUES,
    CAREER_RATING_LABELS,
    CAREER_IMPORTANCE_LABELS,
    CAREER_TRAINING_OPTIONS,
    type CareerAssessmentAnswers,
    type CareerEducationLevel,
    type CareerRankingFactor,
    type CareerRankingWeights,
    type CareerTrainingCommitment
  } from '#lib/career-assessment.js';
  import type { PageData } from './$types.js';
  import { CAREER_PLAN_TASK_IDS, summarizeCareerTaskRatings, type CareerTaskRatings } from '#lib/career-workspace.js';

  export let data: PageData;

  let assessment = data.assessment;
  let careerMatchLimit = 20;
  let savedCareers = data.savedCareers;
  let careerWorkspaceSavingCodes: string[] = [];
  let careerWorkspaceNotice = '';
  type PendingCareerDelete =
    | { kind: 'assessment'; id: string; label: string }
    | { kind: 'comparison'; occupationCode: string; label: string };
  let pendingCareerDelete: PendingCareerDelete | null = null;
  let careerDeleteDialogOpen = false;
  let careerDeleteBusy = false;

  let assessments = data.assessments;
  let started = false;
  let assessmentDraftActive = false;
  let assessmentDraftStorageReady = false;
  let assessmentDraftStorageAvailable = true;
  let assessmentExitDialogOpen = false;
  let replaceAssessmentDraftDialogOpen = false;
  let pendingAssessmentStart: { source: typeof assessment; editing: boolean } | null = null;
  let step = 0;
  let editingAssessmentId: string | null = null;
  let ratings: Record<string, number> = {};
  let workValueRatings: Record<string, number> = {};
  let historyNotice = '';
  let descriptionPrompt = '';
  let describeLoading = false;
  let describeError = '';
  let describeMethod = 'local-keyword-and-task-matching';
  let describedMatches: Array<{
    soc: string; onetCode: string; title: string; matchScore: number; description: string;
    matchedTerms: string[]; reasons: string[]; avoidConflicts: string[]; aiReason?: string; medianAnnualWage: number | null;
    annualMeanWage: number | null; growthPercent: number | null; annualOpenings: number | null;
    typicalEducation: string | null; sampleTask: string | null;
  }> = [];
  let educationLevel: CareerEducationLevel = 'high-school';
  let trainingCommitment: CareerTrainingCommitment = 'open';
  let minimumAnnualPay = 0;
  let rankingWeights: CareerRankingWeights = { ...DEFAULT_CAREER_RANKING_WEIGHTS };
  let explorationProfile: CareerExplorationProfile = { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: [], priorities: [], dealbreakers: [] };
  let saving = false;
  let errorMessage = '';

  onMount(() => {
    let storedDraft: string | null = null;
    try {
      storedDraft = window.sessionStorage.getItem(CAREER_ASSESSMENT_DRAFT_STORAGE_KEY);
    } catch {
      assessmentDraftStorageAvailable = false;
    }
    if (storedDraft) {
      const draft = parseCareerAssessmentDraft(storedDraft);
      const assessmentStillExists = !draft?.assessmentId || assessments.some((item) => item.id === draft.assessmentId);
      if (draft && assessmentStillExists) {
        step = draft.step;
        editingAssessmentId = draft.assessmentId;
        ratings = { ...draft.ratings };
        workValueRatings = { ...draft.workValueRatings };
        educationLevel = draft.educationLevel;
        trainingCommitment = draft.trainingCommitment;
        minimumAnnualPay = draft.minimumAnnualPay;
        rankingWeights = { ...draft.rankingWeights };
        explorationProfile = draft.explorationProfile
          ? { ...DEFAULT_CAREER_EXPLORATION_PROFILE, ...draft.explorationProfile, activityRatings: draft.explorationProfile.activityRatings ?? {} }
          : { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: [], priorities: [], dealbreakers: [], activityRatings: {} };
        assessmentDraftActive = true;
        historyNotice = 'An unfinished assessment was restored from this browser tab.';
      } else {
        try {
          window.sessionStorage.removeItem(CAREER_ASSESSMENT_DRAFT_STORAGE_KEY);
        } catch {
          assessmentDraftStorageAvailable = false;
        }
      }
    }
    assessmentDraftStorageReady = true;
  });

  $: if (assessmentDraftStorageReady) {
    try {
      if (assessmentDraftActive) {
        window.sessionStorage.setItem(CAREER_ASSESSMENT_DRAFT_STORAGE_KEY, JSON.stringify({
          version: 1,
          instrumentVersion: CAREER_ASSESSMENT_INSTRUMENT_VERSION,
          updatedAt: Date.now(),
          assessmentId: editingAssessmentId,
          step,
          ratings,
          workValueRatings,
          educationLevel,
          trainingCommitment,
          minimumAnnualPay: Math.max(0, Math.min(400000, Math.round(Number(minimumAnnualPay) || 0))),
          rankingWeights,
          explorationProfile
        }));
      } else {
        window.sessionStorage.removeItem(CAREER_ASSESSMENT_DRAFT_STORAGE_KEY);
      }
    } catch {
      assessmentDraftStorageAvailable = false;
    }
  }
  $: assessmentStepCount = CAREER_QUESTION_GROUPS.length + 2;
  const firstCareerQuestionGroup = CAREER_QUESTION_GROUPS[0];
  if (!firstCareerQuestionGroup) throw new Error('Career assessment question groups are not configured.');
  $: currentGroup = CAREER_QUESTION_GROUPS[Math.min(step, CAREER_QUESTION_GROUPS.length - 1)] ?? firstCareerQuestionGroup;
  $: answeredCount = Object.keys(ratings).length;
  $: answeredValueCount = Object.keys(workValueRatings).length;
  $: answeredTotal = answeredCount + answeredValueCount;
  $: currentSectionAnswered = step < CAREER_QUESTION_GROUPS.length
    ? currentGroup.questions.filter((question) => ratings[question.id] !== undefined).length
    : step === CAREER_QUESTION_GROUPS.length
      ? CAREER_WORK_VALUES.filter((value) => workValueRatings[value.code] !== undefined).length
      : CAREER_QUESTION_COUNT + CAREER_WORK_VALUES.length;
  $: currentSectionTotal = step < CAREER_QUESTION_GROUPS.length
    ? currentGroup.questions.length
    : step === CAREER_QUESTION_GROUPS.length
      ? CAREER_WORK_VALUES.length
      : CAREER_QUESTION_COUNT + CAREER_WORK_VALUES.length;
  $: interestScaleMax = assessment?.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 40 : 5;
  $: leadingInterests = assessment
    ? CAREER_INTERESTS.map((interest) => ({ ...interest, score: assessment?.interests[interest.code] ?? 0 }))
      .toSorted((left, right) => right.score - left.score)
      .filter((interest, index, ranked) => index < 3 || interest.score === ranked[2]?.score)
    : [];
  $: rankingWeightTotal = CAREER_RANKING_FACTORS.reduce((total, factor) => total + rankingWeights[factor.code], 0);
  $: currentStepComplete = step < CAREER_QUESTION_GROUPS.length
    ? currentGroup.questions.every((question) => ratings[question.id] !== undefined)
    : step === CAREER_QUESTION_GROUPS.length
      ? CAREER_WORK_VALUES.every((value) => workValueRatings[value.code] !== undefined)
      : answeredCount === CAREER_QUESTION_COUNT && answeredValueCount === CAREER_WORK_VALUES.length;

  function chooseRating(questionId: string, rating: number) {
    ratings = { ...ratings, [questionId]: rating };
  }

  function chooseWorkValue(code: string, rating: number) {
    workValueRatings = { ...workValueRatings, [code]: rating };
  }

  function setRankingWeight(code: CareerRankingFactor, value: number) {
    rankingWeights = { ...rankingWeights, [code]: Math.max(0, Math.min(5, Math.round(value))) };
  }

  function rankingPriorityText(answers: CareerAssessmentAnswers | undefined) {
    if (!answers) return '';
    const weights = normalizeCareerRankingWeights(answers.rankingWeights, answers.priority ?? 'interest');
    const highest = Math.max(...Object.values(weights));
    return CAREER_RANKING_FACTORS.filter((factor) => weights[factor.code] === highest && highest > 0)
      .map((factor) => factor.label.toLowerCase())
      .join(' and ');
  }

  function rankingWeightsText(answers: CareerAssessmentAnswers) {
    const weights = normalizeCareerRankingWeights(answers.rankingWeights, answers.priority ?? 'interest');
    return CAREER_RANKING_FACTORS.filter((factor) => weights[factor.code] > 0)
      .map((factor) => factor.label + ' ' + weights[factor.code] + '/5')
      .join(' · ');
  }

  function editRankingPreferences(source: typeof assessment = assessment) {
    if (!source) return;
    if (source.answers.instrumentVersion !== CAREER_ASSESSMENT_INSTRUMENT_VERSION) {
      requestAssessmentStart(source, false);
      return;
    }
    ratings = { ...source.answers.ratings };
    workValueRatings = { ...source.answers.workValues };
    educationLevel = source.answers.educationLevel;
    trainingCommitment = source.answers.trainingCommitment;
    minimumAnnualPay = source.answers.minimumAnnualPay;
    rankingWeights = normalizeCareerRankingWeights(source.answers.rankingWeights, source.answers.priority ?? 'interest');
    explorationProfile = source.answers.explorationProfile ?? { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: [], priorities: [], dealbreakers: [] };
    editingAssessmentId = source.id;
    step = CAREER_QUESTION_GROUPS.length + 1;
    assessmentDraftActive = true;
    started = true;
    errorMessage = '';
    historyNotice = 'Adjust your recommendation priorities without changing your O*NET interest or workplace-preference answers.';
  }

  function beginAssessment(source: typeof assessment = assessment, editing = false) {
    const hasCurrentInstrument = source?.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION;
    careerMatchLimit = 20;
    ratings = source && hasCurrentInstrument ? { ...source.answers.ratings } : {};
    workValueRatings = source?.answers.workValues ? { ...source.answers.workValues } : {};
    if (source) {
      educationLevel = source.answers.educationLevel;
      trainingCommitment = source.answers.trainingCommitment;
      minimumAnnualPay = source.answers.minimumAnnualPay;
      rankingWeights = normalizeCareerRankingWeights(source.answers.rankingWeights, source.answers.priority ?? 'interest');
      explorationProfile = source.answers.explorationProfile
        ? { ...DEFAULT_CAREER_EXPLORATION_PROFILE, ...source.answers.explorationProfile, activityRatings: source.answers.explorationProfile.activityRatings ?? {} }
        : { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: [], priorities: [], dealbreakers: [], activityRatings: {} };
    } else {
      educationLevel = 'high-school';
      trainingCommitment = 'open';
      minimumAnnualPay = 0;
      const previousAssessment = assessments[0];
      rankingWeights = previousAssessment
        ? normalizeCareerRankingWeights(previousAssessment.answers.rankingWeights, previousAssessment.answers.priority ?? 'interest')
        : { ...DEFAULT_CAREER_RANKING_WEIGHTS };
      explorationProfile = { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: [], priorities: [], dealbreakers: [], activityRatings: {} };
    }
    editingAssessmentId = editing && source && hasCurrentInstrument ? source.id : null;
    if (source && !hasCurrentInstrument) historyNotice = 'This result used the earlier Maxer survey. Its history is preserved; retaking now starts the 60-item O*NET Short Form as a new entry.';
    step = 0;
    assessmentDraftActive = true;
    started = true;
    errorMessage = '';
  }

  function viewAssessment(item: typeof assessment) {
    if (!item) return;
    assessment = item;
    careerMatchLimit = 20;
    started = false;
    if (!assessmentDraftActive) editingAssessmentId = null;
    historyNotice = 'Viewing assessment from ' + new Date(item.createdAt).toLocaleString() + '.';
  }

  function deleteAssessment(id: string) {
    pendingCareerDelete = { kind: 'assessment', id, label: 'this career assessment and its saved results' };
    careerDeleteDialogOpen = true;
  }

  async function removeAssessment(id: string) {
    historyNotice = '';
    careerDeleteBusy = true;
    try {
      const response = await fetch('/api/career-assessments/' + encodeURIComponent(id), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Assessment could not be deleted.');
      assessments = assessments.filter((item) => item.id !== id);
      if (assessment?.id === id) assessment = assessments[0] ?? null;
      if (editingAssessmentId === id) {
        editingAssessmentId = null;
        assessmentDraftActive = false;
        started = false;
      }
      historyNotice = 'Assessment deleted.';
      careerDeleteDialogOpen = false;
      pendingCareerDelete = null;
    } catch (error) {
      historyNotice = error instanceof Error ? error.message : 'Assessment could not be deleted.';
    } finally {
      careerDeleteBusy = false;
    }
  }

  function catalogPageUrl(page: number) {
    const params = new URLSearchParams();
    const filters = data.catalogFilters;
    if (filters.query) params.set('q', filters.query);
    if (filters.category) params.set('group', filters.category);
    if (filters.minimumAnnualPay) params.set('pay', String(filters.minimumAnnualPay));
    if (filters.minimumGrowth !== null) params.set('growth', String(filters.minimumGrowth));
    if (filters.maximumEducation !== null) params.set('education', String(filters.maximumEducation));
    if (filters.sort !== 'title') params.set('sort', filters.sort);
    if (filters.profileType && filters.profileType !== 'all') params.set('profile', filters.profileType);
    params.set('page', String(page));
    return '/career-finder?' + params.toString();
  }

  async function runDescribeSearch() {
    if (descriptionPrompt.trim().length < 20 || describeLoading) return;
    describeLoading = true;
    describeError = '';
    describedMatches = [];
    try {
      const response = await fetch('/api/career-search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: descriptionPrompt.trim() })
      });
      const payload = await response.json() as { matches?: typeof describedMatches; method?: string; error?: string };
      if (!response.ok || !payload.matches) throw new Error(payload.error ?? 'Career matching failed.');
      describedMatches = payload.matches;
      describeMethod = payload.method ?? 'local-keyword-and-task-matching';
      if (!describedMatches.length) describeError = 'No strong matches were found. Try describing the tasks, environment, and impact you want in different words.';
    } catch (error) {
      describeError = error instanceof Error ? error.message : 'Career matching failed.';
    } finally {
      describeLoading = false;
    }
  }

  function startOrResumeAssessment() {
    if (assessmentDraftActive) {
      started = true;
      assessmentExitDialogOpen = false;
      return;
    }
    beginAssessment(null, false);
  }

  function requestAssessmentExit() {
    assessmentExitDialogOpen = true;
  }

  function requestAssessmentStart(source: typeof assessment = assessment, editing = false) {
    if (!data.dataStatus.ready) return;
    if (assessmentDraftActive) {
      pendingAssessmentStart = { source, editing };
      replaceAssessmentDraftDialogOpen = true;
      return;
    }
    beginAssessment(source, editing);
  }

  function confirmReplaceAssessmentDraft() {
    const pending = pendingAssessmentStart;
    if (!pending) return;
    pendingAssessmentStart = null;
    replaceAssessmentDraftDialogOpen = false;
    assessmentDraftActive = false;
    beginAssessment(pending.source, pending.editing);
  }

  function cancelReplaceAssessmentDraft() {
    pendingAssessmentStart = null;
    replaceAssessmentDraftDialogOpen = false;
  }

  function leaveAssessmentForNow() {
    assessmentExitDialogOpen = false;
    started = false;
  }

  function nextStep() {
    if (!currentStepComplete) return;
    step = Math.min(CAREER_QUESTION_GROUPS.length + 1, step + 1);
    errorMessage = '';
  }

  function previousStep() {
    step = Math.max(0, step - 1);
    errorMessage = '';
  }

  async function submitAssessment() {
    if (answeredCount !== CAREER_QUESTION_COUNT || answeredValueCount !== CAREER_WORK_VALUES.length || rankingWeightTotal === 0 || saving) return;
    if (Object.values(ratings).length === CAREER_QUESTION_COUNT && Object.values(ratings).every((rating) => rating === 1)) {
      errorMessage = 'O*NET guidance flags a profile with every activity marked Strongly dislike as potentially invalid. Review your answers before continuing.';
      return;
    }
    const workValueEntries = CAREER_WORK_VALUES.flatMap(({ code }) => {
      const rating = workValueRatings[code];
      return typeof rating === 'number' && Number.isFinite(rating) ? [[code, rating] as const] : [];
    });
    if (workValueEntries.length !== CAREER_WORK_VALUES.length) {
      errorMessage = 'Answer every work-values question before saving your assessment.';
      return;
    }
    const answers: CareerAssessmentAnswers = {
      instrumentVersion: CAREER_ASSESSMENT_INSTRUMENT_VERSION,
      ratings,
      workValues: Object.fromEntries(workValueEntries) as NonNullable<CareerAssessmentAnswers['workValues']>,
      educationLevel,
      trainingCommitment,
      minimumAnnualPay: Math.max(0, Math.min(400000, Math.round(Number(minimumAnnualPay) || 0))),
      rankingWeights: { ...rankingWeights },
      explorationProfile: { ...explorationProfile, workModes: [...explorationProfile.workModes], priorities: [...explorationProfile.priorities], dealbreakers: [...explorationProfile.dealbreakers], activityRatings: { ...(explorationProfile.activityRatings ?? {}) }, knowledgeRatings: { ...(explorationProfile.knowledgeRatings ?? {}) }, contextRatings: { ...(explorationProfile.contextRatings ?? {}) } }
    };
    saving = true;
    errorMessage = '';
    try {
      const response = await fetch(editingAssessmentId
        ? '/api/career-assessments/' + encodeURIComponent(editingAssessmentId)
        : '/api/career-assessments', {
        method: editingAssessmentId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(answers)
      });
      const payload = await response.json() as { assessment?: typeof assessment; error?: string };
      const savedAssessment = payload.assessment;
      if (!response.ok || !savedAssessment) throw new Error(payload.error ?? 'Your assessment could not be saved.');
      assessment = savedAssessment;
      careerMatchLimit = 20;
      assessments = [savedAssessment, ...assessments.filter((item) => item.id !== savedAssessment.id)]
        .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt));
      editingAssessmentId = null;
      assessmentDraftActive = false;
      assessmentExitDialogOpen = false;
      started = false;
      step = 0;
      historyNotice = 'Assessment saved to your history.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Your assessment could not be saved.';
    } finally {
      saving = false;
    }
  }

  function loadMoreCareerMatches() {
    careerMatchLimit = Math.min(assessment?.matches.length ?? 0, careerMatchLimit + 20);
  }

  function formatPay(value: number | null) {
    return value === null ? 'Not available' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }

  function taskReactionText(taskRatings: CareerTaskRatings) {
    const summary = summarizeCareerTaskRatings(taskRatings);
    return summary.rated
      ? summary.appealing + ' appealing · ' + summary.unsure + ' unsure · ' + summary.notForMe + ' not for me (' + summary.rated + ' rated)'
      : 'Not rated yet';
  }

  async function saveCareerToCompare(occupationCode: string) {
    if (careerWorkspaceSavingCodes.includes(occupationCode) || savedCareers.some((item) => item.occupationCode === occupationCode)) return;
    careerWorkspaceSavingCodes = [...careerWorkspaceSavingCodes, occupationCode];
    careerWorkspaceNotice = '';
    try {
      const response = await fetch('/api/career-workspace', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ occupationCode })
      });
      const payload = await response.json() as { workspace?: typeof savedCareers[number]; error?: string };
      if (!response.ok || !payload.workspace) throw new Error(payload.error ?? 'Career could not be saved.');
      savedCareers = [payload.workspace, ...savedCareers.filter((item) => item.occupationCode !== occupationCode)];
      careerWorkspaceNotice = 'Career saved to your comparison list.';
    } catch (error) {
      careerWorkspaceNotice = error instanceof Error ? error.message : 'Career could not be saved.';
    } finally {
      careerWorkspaceSavingCodes = careerWorkspaceSavingCodes.filter((code) => code !== occupationCode);
    }
  }

  function removeCareerFromCompare(occupationCode: string) {
    const saved = savedCareers.find((item) => item.occupationCode === occupationCode);
    if (!saved || careerWorkspaceSavingCodes.includes(occupationCode)) return;
    pendingCareerDelete = { kind: 'comparison', occupationCode, label: saved.career.title };
    careerDeleteDialogOpen = true;
  }

  async function confirmCareerDelete() {
    const pending = pendingCareerDelete;
    if (!pending || careerDeleteBusy) return;
    if (pending.kind === 'assessment') {
      await removeAssessment(pending.id);
      return;
    }
    const occupationCode = pending.occupationCode;
    careerWorkspaceSavingCodes = [...careerWorkspaceSavingCodes, occupationCode];
    careerWorkspaceNotice = '';
    careerDeleteBusy = true;
    try {
      const response = await fetch('/api/career-workspace/' + encodeURIComponent(occupationCode), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Career could not be removed.');
      savedCareers = savedCareers.filter((item) => item.occupationCode !== occupationCode);
      careerWorkspaceNotice = 'Career and its saved plan were removed.';
      careerDeleteDialogOpen = false;
      pendingCareerDelete = null;
    } catch (error) {
      careerWorkspaceNotice = error instanceof Error ? error.message : 'Career could not be removed.';
    } finally {
      careerDeleteBusy = false;
      careerWorkspaceSavingCodes = careerWorkspaceSavingCodes.filter((code) => code !== occupationCode);
    }
  }

</script>

<svelte:head>
  <title>Find My Career · Maxer</title>
  <meta name="description" content="Not sure what career to choose? Explore work that fits your interests, priorities, constraints, and realistic education investment." />
</svelte:head>

<main class="content standalone career-finder-page">
  <PageHeader title="Find My Career" description="A structured way to find career directions worth investigating before you invest years, tuition, and effort." />
  <section class="career-hero" aria-labelledby="career-hero-title">
    <div class="career-hero-copy">
      <h2 id="career-hero-title">Not sure what career to choose? Find a direction worth testing.</h2>
      <p>You do not need a job title or a five-year plan. Map the work that engages you, the life you need, and the training you can realistically invest in. Then compare real occupations, pay, preparation, and outlook before making a commitment.</p>
      <p class="career-hero-flow">Interest patterns · Real tasks · Training routes · Low-cost experiments</p>
      <div class="career-hero-actions">
        {#if started}
          <a class="primary" href="#career-assessment">Continue assessment</a>
        {:else if assessmentDraftActive}
          <button class="primary" type="button" onclick={startOrResumeAssessment}>Resume unfinished assessment</button>
        {:else}
          <button class="primary" type="button" disabled={!data.dataStatus.ready} onclick={startOrResumeAssessment}>Explore career directions</button>
        {/if}
        <a class="secondary" href="#career-describe">Describe preferred work</a>
        <a class="secondary" href="#career-catalog">Browse occupations</a>
      </div>
      {#if !data.dataStatus.ready}
        <p class="career-hero-status" role="status">Career assessment data is still syncing. You can explore the occupation library and describe preferred work while the O*NET profiles finish importing.</p>
      {:else if started || assessmentDraftActive}
        <p class="career-hero-status">Unfinished assessment: {answeredTotal} of {CAREER_TOTAL_QUESTION_COUNT} required responses completed. {assessmentDraftStorageAvailable ? 'Answers are saved automatically in this browser tab.' : 'This browser blocks tab storage, so answers are only held while this page remains open.'}</p>
      {:else if assessment}
        <p class="career-hero-status">Latest assessment: {assessment.matches.length} career directions · {new Date(assessment.createdAt).toLocaleDateString()}</p>
      {:else}
        <p class="career-hero-status">No assessment saved yet. Your first completed assessment will appear in your private history.</p>
      {/if}
    </div>
  </section>
  <nav class="career-section-nav" aria-label="Find My Career sections">
    <a href="#career-assessment">Assessment</a>
    <a href="#career-describe">Describe work</a>
    <a href="#career-catalog">Occupation library</a>
    <a href="#career-comparison">Compare careers</a>
    <a href="#career-history">Assessment history</a>
  </nav>
  <section id="career-assessment" class="career-assessment-workspace" aria-label="Career assessment and results">
  {#if !data.dataStatus.ready}
    <Card padding="lg">
      <div class="career-status">
        <div>
          <Badge tone="warning">Career data syncing</Badge>
          <h2>Preparing career profiles</h2>
          <p>Maxer is importing official occupation-interest profiles and task descriptions. Start the Maxer worker and return when the data sync is complete.</p>
          <p class="fine-print">{data.dataStatus.occupations.toLocaleString()} occupations · {data.dataStatus.interestProfiles.toLocaleString()} interest ratings · {data.dataStatus.tasks.toLocaleString()} task statements · {data.dataStatus.workValueRows.toLocaleString()} work-value ratings</p>
        </div>
      </div>
    </Card>
  {:else if started}
    <Card padding="lg">
      <div class="career-assessment-heading">
        <div>
          <p class="eyebrow">STEP {step + 1} OF {assessmentStepCount}</p>
          <h2>{step < CAREER_QUESTION_GROUPS.length ? currentGroup.title : step === CAREER_QUESTION_GROUPS.length ? 'Your workplace preferences' : 'Your career decision profile'}</h2>
          <p>{step < CAREER_QUESTION_GROUPS.length ? 'Use the official response scale to show how you would feel about doing each activity. Do not rate your ability, experience, education, or pay.' : step === CAREER_QUESTION_GROUPS.length ? 'These separate Maxer preferences do not change your O*NET interest scores or fit categories.' : 'These planning details help you compare real-world trade-offs. They do not change the official O*NET interest score.'}</p>
        </div>
        <strong class="career-progress-count">{Math.min(answeredTotal, CAREER_TOTAL_QUESTION_COUNT)}/{CAREER_TOTAL_QUESTION_COUNT} responses</strong>
      </div>
      <div class="career-progress-track" role="progressbar" aria-label="Assessment response completion" aria-valuemin="0" aria-valuemax={CAREER_TOTAL_QUESTION_COUNT} aria-valuenow={Math.min(answeredTotal, CAREER_TOTAL_QUESTION_COUNT)}>
        <span style={'width:' + (answeredTotal / CAREER_TOTAL_QUESTION_COUNT * 100) + '%'}></span>
      </div>
      <p class="career-assessment-draft-status" role="status">{assessmentDraftStorageAvailable ? 'Draft saved automatically in this browser tab. You can refresh or leave this page and resume later.' : 'Tab storage is unavailable. Keep this page open until you submit to avoid losing your answers.'}</p>

      {#if step < CAREER_QUESTION_GROUPS.length}
        <p class="career-scale-hint">1 = Strongly dislike · 2 = Dislike · 3 = Unsure · 4 = Like · 5 = Strongly like</p>
        <div class="career-question-list">
          {#each currentGroup.questions as question (question.id)}
            <fieldset class="career-question">
              <legend>{question.text}</legend>
              <div class="career-rating-options">
                {#each CAREER_RATING_LABELS as label, index (label)}
                  <button type="button" class:chosen={ratings[question.id] === index + 1} aria-pressed={ratings[question.id] === index + 1} aria-label={label + ', ' + (index + 1) + ' out of 5'} onclick={() => chooseRating(question.id, index + 1)}>
                    <span class="rating-value">{index + 1}</span>
                    <span>{label}</span>
                  </button>
                {/each}
              </div>
            </fieldset>
          {/each}
        </div>
      {:else if step === CAREER_QUESTION_GROUPS.length}
        <p class="career-scale-hint">1 = Not important · 3 = Moderately important · 5 = Essential to me</p>
        <div class="career-question-list">
          {#each CAREER_VALUE_QUESTIONS as question (question.id)}
            <fieldset class="career-question">
              <legend>{CAREER_WORK_VALUES.find((value) => value.code === question.code)?.label}: {question.text}</legend>
              <div class="career-rating-options">
                {#each CAREER_IMPORTANCE_LABELS as label, index (label)}
                  <button type="button" class:chosen={workValueRatings[question.id] === index + 1} aria-pressed={workValueRatings[question.id] === index + 1} aria-label={label + ', ' + (index + 1) + ' out of 5'} onclick={() => chooseWorkValue(question.id, index + 1)}>
                    <span class="rating-value">{index + 1}</span><span>{label}</span>
                  </button>
                {/each}
              </div>
            </fieldset>
          {/each}
        </div>
      {:else}
        <div class="career-context-grid">
          <label>
            <strong>What is your highest completed education?</strong>
            <select bind:value={educationLevel}>
              {#each CAREER_EDUCATION_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
          <label>
            <strong>How much additional training would you consider?</strong>
            <select bind:value={trainingCommitment}>
              {#each CAREER_TRAINING_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
          <label>
            <strong>What annual pay would you ideally like to reach?</strong>
            <span class="career-input-prefix"><span>$</span><input type="number" min="0" max="400000" step="1000" bind:value={minimumAnnualPay} /></span>
            <small>Optional target used when earning potential has a nonzero ranking weight. Without a target, Maxer uses relative national median-wage position.</small>
          </label>
        </div>
        <CareerExplorationQuestions bind:value={explorationProfile} activityOptions={data.careerActivityOptions} knowledgeOptions={data.careerKnowledgeOptions} contextOptions={data.careerContextOptions} />
        <section class="career-ranking-controls" aria-labelledby="career-ranking-heading">
          <div>
            <h3 id="career-ranking-heading">Control how Maxer ranks your suggestions</h3>
            <p>Set each factor’s importance from Ignore to Top priority. Maxer converts your choices into relative weights; the selected factors are normalized automatically. A factor is left out when its source data is unavailable. These controls rank careers within each official O*NET fit band; they never change the underlying fit bands.</p>
          </div>
          <div class="career-ranking-list">
            {#each CAREER_RANKING_FACTORS as factor (factor.code)}
              <label class="career-ranking-row">
                <span><strong>{factor.label}</strong><small>{factor.description}</small></span>
                <span class="career-ranking-control">
                  <input type="range" min="0" max="5" step="1" value={rankingWeights[factor.code]} aria-label={factor.label + ' priority'} oninput={(event) => setRankingWeight(factor.code, Number(event.currentTarget.value))} />
                  <strong>{CAREER_RANKING_IMPORTANCE_LABELS[rankingWeights[factor.code]]}</strong>
                </span>
              </label>
            {/each}
          </div>
          <div class="career-ranking-footer">
            <span>{rankingWeightTotal > 0 ? 'Top priorities: ' + rankingPriorityText({ rankingWeights, educationLevel, trainingCommitment, minimumAnnualPay, ratings, priority: 'interest' } as CareerAssessmentAnswers) : 'Choose at least one factor to rank your careers.'}</span>
            <button class="secondary" type="button" onclick={() => rankingWeights = { ...DEFAULT_CAREER_RANKING_WEIGHTS }}>Reset recommended defaults</button>
          </div>
        </section>
      {/if}

      {#if errorMessage}<p class="career-error" role="alert">{errorMessage}</p>{/if}
      {#if step < assessmentStepCount - 1}
        <p class="career-step-coverage">This section: {currentSectionAnswered} of {currentSectionTotal} responses completed. Overall: {answeredTotal} of {CAREER_TOTAL_QUESTION_COUNT} required responses.</p>
      {:else}
        <p class="career-step-coverage">All {CAREER_TOTAL_QUESTION_COUNT} required responses are complete. Review your education and ranking priorities; add any optional work-style, investment, or dealbreaker details that would help narrow your research.</p>
      {/if}
      <div class="career-step-actions">
        {#if step === 0}
          <button class="secondary" type="button" onclick={requestAssessmentExit}>Exit for now</button>
        {:else}
          <button class="secondary" type="button" onclick={previousStep}>Back</button>
        {/if}
        {#if step < assessmentStepCount - 1}
          <button class="primary" type="button" disabled={!currentStepComplete} onclick={nextStep}>Continue</button>
        {:else}
          <button class="primary" type="button" disabled={answeredCount !== CAREER_QUESTION_COUNT || answeredValueCount !== CAREER_WORK_VALUES.length || rankingWeightTotal === 0 || saving} onclick={submitAssessment}>{saving ? 'Finding career matches…' : editingAssessmentId ? 'Update saved assessment' : 'Find my careers'}</button>
        {/if}
      </div>
      <p class="fine-print career-privacy-note">Your completed assessment is saved to this local Maxer database when you submit it. Incomplete answers remain in this page only and are not added to history until submission. This assessment includes the 60-item O*NET Interest Profiler Short Form. The O*NET Career Exploration Tools are sponsored by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), and developed by the National Center for O*NET Development. Maxer’s extended workflow is used under the <a href="https://www.onetcenter.org/license_tools.html" target="_blank" rel="noopener noreferrer">O*NET Tools Developer License</a>. O*NET® is a trademark of USDOL/ETA. USDOL/ETA has not approved, endorsed, or tested Maxer’s additional planning questions or presentation.</p>
      <p class="fine-print">{editingAssessmentId ? 'Saving updates this history entry without changing its original date.' : 'Each completed assessment is saved as a separate history entry.'}</p>
    </Card>
  {:else if assessment}
    <section class="career-results-heading">
      <div>
        <Badge tone="success">Assessment complete</Badge>
        <h2>Your career matches</h2>
        <p>{assessment.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 'Uses the verbatim 60-item O*NET Interest Profiler Short Form plus your selected Maxer ranking priorities. Official O*NET fit bands remain separate from the personalized recommendation score.' : 'This saved result was produced by an earlier Maxer RIASEC survey and is retained for history.'}</p>
        <p class="fine-print">Completed {new Date(assessment.createdAt).toLocaleString()}</p>
        {#if assessment.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION}
          <p class="fine-print">Your ranking weights: {rankingWeightsText(assessment.answers)} · {assessment.answers.educationLevel.replaceAll('-', ' ')} · training: {assessment.answers.trainingCommitment.replaceAll('-', ' ')} · {assessment.answers.minimumAnnualPay > 0 ? formatPay(assessment.answers.minimumAnnualPay) + ' target pay' : 'No pay target'}. Careers are grouped from strongest to weakest official O*NET fit; your selected weights rank careers within each group.</p>
        {:else}
          <p class="fine-print">Earlier Maxer priority: {assessment.answers.priority?.replace('-', ' ') ?? 'not specified'}. This historical result uses the earlier Maxer scoring method; retake using the current assessment to apply personalized ranking weights.</p>
        {/if}
      </div>
      <div class="career-results-actions">
        <button class="secondary" type="button" onclick={() => editRankingPreferences(assessment)} disabled={!data.dataStatus.ready}>Adjust recommendation priorities</button>
        <button class="secondary" type="button" onclick={() => requestAssessmentStart(assessment, false)} disabled={!data.dataStatus.ready}>Retake as a new assessment</button>
      </div>
    </section>

    <Card padding="lg">
      <div class="career-results-profile-heading"><div><p class="eyebrow">YOUR PROFILE</p><h3>Your interest profile</h3></div><span class="career-profile-version">{assessment.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 'O*NET Short Form · 60 activities' : 'Earlier Maxer survey'}</span></div>
      <p class="fine-print">{assessment.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 'Official O*NET Short Form raw scores: the ten activity responses in each area are converted to 0–4 and summed for a 0–40 score.' : 'Average ratings from the earlier Maxer RIASEC survey.'}</p>
      <p class="fine-print"><strong>Leading interest areas:</strong> {leadingInterests.map((interest) => interest.label + ' (' + interest.score + '/' + interestScaleMax + ')').join(' · ')}. Tied areas at the third position are all shown.</p>
      <div class="career-interest-bars">
        {#each CAREER_INTERESTS as interest (interest.code)}
          <div class="career-interest-row">
            <div><strong>{interest.label}</strong><span>{assessment.interests[interest.code].toFixed(interestScaleMax === 40 ? 0 : 1)} / {interestScaleMax}</span></div>
            <div class="career-interest-track"><span style={'width:' + (assessment.interests[interest.code] / interestScaleMax * 100) + '%'}></span></div>
            <small>{interest.description}</small>
          </div>
        {/each}
      </div>
      <div class="career-value-profile">
        <h3>Your work-value priorities</h3>
        <p class="fine-print">These six Maxer preferences do not change the official O*NET interest score or fit bands. When Workplace values has a nonzero ranking weight, the preferences also contribute to Maxer’s separate recommendation score through an archived O*NET dataset from 2008–2020; treat that comparison only as historical context, not a current measure of an employer or a prediction of satisfaction. A dash means this assessment predates work-value questions.</p>
        {#each CAREER_WORK_VALUES as value (value.code)}
          <div class="career-value-row"><span>{value.label}</span><div class="career-interest-track"><span style={'width:' + ((assessment.answers.workValues?.[value.code] ?? 0) / 5 * 100) + '%'}></span></div><strong>{assessment.answers.workValues?.[value.code] ?? '—'}</strong></div>
        {/each}
      </div>
    </Card>
    <CareerExplorationSummary profile={assessment.answers.explorationProfile} activityOptions={data.careerActivityOptions} knowledgeOptions={data.careerKnowledgeOptions} />

    {#if !data.dataStatus.marketDataAvailable}<p class="fine-print">National BLS labor-market data is not available in the current data cache. Interest-based matches are still available; pay and outlook details will appear after the BLS data refresh.</p>{:else if data.dataStatus.marketDataStale}<p class="fine-print">The cached BLS wage and employment projections are marked stale. Pay, growth, and annual-opening scores may lag the latest estimates; treat those factors as provisional until the data refresh completes.</p>{/if}
    {#if !data.dataStatus.workValueDataAvailable}<p class="fine-print">O*NET work-value data is still syncing. Your work preferences are saved, and work-value match scores will appear after the Maxer worker finishes importing that dataset.</p>{/if}
    {#if (assessment.answers.rankingWeights?.taskPreferences ?? 0) > 0 && !assessment.matches.some((match) => match.rankingFactors?.taskPreferences !== null && match.rankingFactors?.taskPreferences !== undefined)}
      <p class="fine-print">Task-preference ranking is enabled but not active yet. Rate at least three real O*NET responsibilities as appealing or not for me across your saved career guides. Maxer will then use those reactions in future recommendations.</p>
    {/if}
    {#if !data.dataStatus.careerSkillDataAvailable}
      <p class="fine-print">O*NET transferable and software skill data is still syncing. Resume-skill overlap will become available when the Maxer worker finishes importing those datasets.</p>
    {:else if (assessment.answers.rankingWeights?.resumeSkills ?? 0) > 0 && data.dataStatus.confirmedResumeSkillCount === 0}
      <p class="fine-print">Resume-skill overlap is enabled, but Maxer has no confirmed resume skills to compare. Add and confirm your skills in the resume profile to use this factor.</p>
    {:else if (assessment.answers.rankingWeights?.resumeSkills ?? 0) > 0 && !assessment.matches.some((match) => match.rankingFactors?.resumeSkills !== null && match.rankingFactors?.resumeSkills !== undefined)}
      <p class="fine-print">No confirmed resume skill labels matched the current O*NET skill taxonomy. Check the skills listed in your confirmed resume profile; no missing skill or proficiency is inferred.</p>
    {/if}
    <div class="career-match-section-heading">
      <div>
        <h3>Recommended career paths</h3>
        <p class="fine-print">Results include every detailed O*NET occupation that has the evidence required by your selected ranking factors. Official O*NET interest-fit bands remain separate from Maxer’s personalized score; occupations with mismatches or unavailable correlations are still visible when other selected evidence supports them.</p>
      </div>
      <Badge>{assessment.matches.length} matches</Badge>
    </div>
    <div class="career-match-list">
      {#if !assessment.matches.length}<p class="career-empty">No occupations could be scored from your selected priorities and the currently available data. Check the data availability notes above, enable another ranking factor, or review your interest responses.</p>{/if}
      {#each assessment.matches.slice(0, careerMatchLimit) as match, index (match.onetCode)}
        <article class="career-match-card">
          <div class="career-match-rank">{String(index + 1).padStart(2, '0')}</div>
          <div class="career-match-main">
            <div class="career-match-title-row">
              <h4><a class="career-match-title" href={'/career-finder/' + match.onetCode}>{match.title}</a></h4>
              <Badge tone={match.interestFit === 'Best Fit' ? 'success' : 'info'}>{match.interestFit ?? (match.interestCorrelation !== undefined && match.interestCorrelation !== null ? 'Interest mismatch' : match.interestCorrelation === null ? 'No interest correlation' : 'Earlier Maxer result')}</Badge>
            </div>
            {#if match.interestCorrelation !== undefined && match.interestCorrelation !== null}
              <p class="fine-print">Maxer priority score: {match.matchScore}/100 · O*NET profile correlation: r = {match.interestCorrelation.toFixed(2)} · {match.jobZone === null || match.jobZone === undefined ? 'Preparation data unavailable' : match.jobZone === 2 ? 'Job Zone 1–2' : 'Job Zone ' + match.jobZone}</p>
            {:else}
              <p class="fine-print">{match.interestCorrelation !== undefined ? 'Maxer priority score: ' + match.matchScore + '/100 · interest correlation unavailable · ' + (match.jobZone === 2 ? 'Job Zone 1–2' : 'Job Zone ' + match.jobZone) : 'Earlier Maxer alignment index: ' + match.matchScore + '/100 · not comparable with the current O*NET fit bands'}</p>
            {/if}
            <div class="career-match-factor-list">
              {#if match.rankingCoverage !== undefined}<span>Evidence coverage: {match.rankingCoverage}%</span>{/if}
              {#each CAREER_RANKING_FACTORS as factor (factor.code)}
                {@const factorScore = match.rankingFactors?.[factor.code]}
                {#if (assessment.answers.rankingWeights?.[factor.code] ?? 0) > 0 && typeof factorScore === 'number' && Number.isFinite(factorScore)}
                  <span>{factor.label}: {Math.round(factorScore)}/100</span>
                {/if}
              {/each}
            </div>
            <div class="career-match-metrics">
              <span>{formatPay(match.medianAnnualWage)} median pay</span>
              <span>{match.growthPercent === null ? 'Outlook unavailable' : (match.growthPercent > 0 ? '+' : '') + match.growthPercent.toFixed(1) + '% projected growth'}</span>
              <span>{match.annualMeanWage === null ? 'Average pay unavailable' : formatPay(match.annualMeanWage) + ' average'}</span>
              <span>{match.annualOpenings === null ? 'Openings unavailable' : match.annualOpenings.toLocaleString() + ' annual openings'}</span>
              <span>{match.typicalEducation ?? 'Education data unavailable'}</span>
              <span>{match.typicalOnTheJobTraining ?? match.relatedWorkExperience ?? 'Training detail unavailable'}</span>
              <span>Education-path planning estimate: {match.educationFit}/100</span>
              {#if match.workValueFit !== null}<span>Historical work-value similarity: {match.workValueFit}/100</span>{/if}
            </div>
            <p>{match.highlights[0] ?? 'Explore this occupation profile to learn what the work involves and how to enter the field.'}</p>
            {#if match.workStyleEvidence?.length}
              <div class="career-work-style-evidence">
                <strong>Example tasks related to your selected work styles</strong>
                <ul>{#each match.workStyleEvidence as evidence (evidence.mode)}<li><span>{CAREER_EXPLORATION_OPTIONS.workModes.find((item) => item.value === evidence.mode)?.label ?? evidence.mode}:</span> {evidence.task}</li>{/each}</ul>
                <small>Keyword overlap with O*NET task statements only; this is not a validated fit score.</small>
              </div>
            {/if}
          </div>
          <div class="career-match-actions">
            <a class="career-match-guide" href={'/career-finder/' + match.onetCode}>Career guide <Icon name="arrow_forward" size={17} /></a>
            <a class="career-match-openings" href={'/?q=' + encodeURIComponent(match.title)}>Find openings</a>
            <button type="button" class="secondary" disabled={careerWorkspaceSavingCodes.includes(match.onetCode) || savedCareers.some((item) => item.occupationCode === match.onetCode)} onclick={() => saveCareerToCompare(match.onetCode)} aria-label={'Save ' + match.title + ' to career comparison'}>{savedCareers.some((item) => item.occupationCode === match.onetCode) ? 'Saved to compare' : careerWorkspaceSavingCodes.includes(match.onetCode) ? 'Saving…' : 'Save to compare'}</button>
          </div>
        </article>
      {/each}
    </div>
    {#if assessment.matches.length > careerMatchLimit}
      <div class="career-match-pagination">
        <p class="fine-print">Showing {careerMatchLimit.toLocaleString()} of {assessment.matches.length.toLocaleString()} detailed occupation profiles.</p>
        <button class="secondary" type="button" onclick={loadMoreCareerMatches}>Load next 20 occupations</button>
      </div>
    {:else}
      <p class="fine-print">Showing all {assessment.matches.length.toLocaleString()} detailed occupation profiles backed by the selected evidence.</p>
    {/if}

    <Card padding="lg">
      <h3>How to interpret your matches</h3>
      <p>The O*NET Interest Profiler Short Form compares the shape of your six-area interest profile with O*NET occupation-interest profiles using Pearson correlation. Its published bands are Best Fit (r ≥ 0.729), Great Fit (0.608 ≤ r &lt; 0.729), and Good Fit (0 ≤ r &lt; 0.608). Negative correlations are not labelled as an O*NET fit. When you prioritize other factors, an occupation with a negative interest correlation can still appear, clearly marked as an interest mismatch.</p>
      <p class="fine-print">Maxer combines your selected weights for interest similarity, pay, projected growth, annual openings, preparation-path fit, workplace values, task preferences, and resume-skill overlap into a separate 0–100 recommendation score. Missing data is excluded from the calculation rather than treated as a low score. Each result also shows evidence coverage: the share of your selected ranking weight backed by available data. A score with lower coverage relies on fewer of your selected factors. Resume-skill overlap compares only labels in your confirmed resume with O*NET transferable and software skill records; a skill not listed in the resume is not treated as proof that you lack it, and this score does not verify proficiency. Task preferences are text-similarity signals from your explicit reactions to real O*NET tasks, not job-satisfaction predictions. Work-activity similarity compares activities you rated with O*NET's occupational importance scores for those activities; it requires at least three matched activities and is not an aptitude test or validated job-satisfaction measure. Changing your weights reorders careers within each official fit band, never the underlying O*NET correlation or fit band. The education-path estimate is a heuristic. Any work-value comparison uses archived O*NET data from 2008–2020. BLS wages and projections are national occupation-level estimates, not starting pay or guaranteed outcomes.</p>
    </Card>
  {:else}
    <div class="career-intro-grid">
      <Card padding="lg">
        <Badge tone="info">O*NET Interest Profiler Short Form · 60 activities</Badge>
        <h2>Explore careers through your work interests</h2>
        <p>Complete the official interest instrument, then build a decision profile around work style, work environment, collaboration, priorities, training investment, timeline, and dealbreakers. You can start without knowing a single occupation.</p>
        <ul class="career-feature-list">
          <li>Start with no career idea and uncover directions you may not have considered.</li>
          <li>Separate what interests you from the lifestyle, constraints, and investment you can realistically accept.</li>
          <li>Choose which factors matter most and control how Maxer ranks your suggestions.</li>
          <li>See official O*NET profile-fit bands separately from Maxer’s personalized ranking score.</li>
          <li>Review real occupation tasks, entry requirements, national pay, projected growth, and annual openings.</li>
          <li>Use sample tasks and practical experiments to test a direction before paying for training.</li>
          <li>Save multiple assessments, revisit older results, or edit a previous answer set.</li>
        </ul>
        <button class="primary" type="button" disabled={!data.dataStatus.ready} onclick={startOrResumeAssessment}>{assessmentDraftActive ? 'Resume unfinished assessment' : 'Start career assessment'}</button>
        <p class="fine-print">No career knowledge required · Assessment history is saved locally</p>
      </Card>
      <Card padding="lg">
        <h3>What Maxer evaluates</h3>
        <div class="career-interest-preview">
          {#each CAREER_INTERESTS as interest (interest.code)}
            <div><span class="career-interest-code">{interest.code}</span><div><strong>{interest.label}</strong><small>{interest.description}</small></div></div>
          {/each}
        </div>
      </Card>
    </div>
    <Card padding="lg">
      <h3>What happens after the assessment?</h3>
      <p>Your results turn your interests and decision profile into a shortlist to investigate. Each direction includes real work examples, typical entry education, related experience and on-the-job training, national pay, projected growth, and average annual openings. Use your own program costs and income figures to examine a training investment, then test the work through projects, job shadowing, informational interviews, or entry-level experience before committing.</p>
      <p class="fine-print">The O*NET Interest Profiler Short Form is a published vocational-interest instrument. Maxer’s additional work-style and career-decision questions are exploratory prompts, not validated psychometric scales. Keyword task overlap is evidence for further investigation, not proof of aptitude, fit, or future satisfaction. Maxer’s surrounding planning experience has not been independently psychometrically validated or endorsed by USDOL/ETA. Results are for exploration, not an aptitude test, clinical assessment, or prediction of hiring or job satisfaction.</p>
    </Card>
  {/if}
  </section>

  <section id="career-describe" class="career-hub-panel career-describe-panel" aria-labelledby="career-describe-title">
    <div class="career-hub-heading"><div><Badge tone="info">Describe mode · built in</Badge><h2 id="career-describe-title">Describe the work you want</h2><p>Explain the tasks, environment, people, and outcomes you want, including work you prefer to avoid. Maxer compares your description with O*NET occupation titles, summaries, and task statements, and flags detected conflicts. Matching runs locally without a cloud AI service.</p></div></div>
    <label class="career-describe-input"><span>What would a good workday look like for you?</span><textarea bind:value={descriptionPrompt} maxlength="1200" rows="4" placeholder="Example: I want hands-on technical work where I solve problems, repair or configure equipment, work with a small team, and keep learning. I would rather not spend all day selling or doing repetitive paperwork."></textarea></label>
    <div class="career-describe-actions"><span class="fine-print">{descriptionPrompt.length}/1,200 characters · Use at least 20 characters</span><button class="primary" type="button" disabled={descriptionPrompt.trim().length < 20 || describeLoading} onclick={runDescribeSearch}>{describeLoading ? 'Matching occupations…' : 'Find careers from my description'}</button></div>
    {#if describeError}<p class="career-error" role="status">{describeError}</p>{/if}
    {#if describedMatches.length}
      <p class="fine-print">{describeMethod === 'local-ai-reranking' ? 'Local AI reranking · Your description stays on this device. Scores are model relevance estimates, not probabilities of job satisfaction or success.' : 'Built-in O*NET title, description, synonym, and task matching · Scores show text overlap, not a probability of job satisfaction or success.'}</p>
      <div class="career-description-results">
        {#each describedMatches as match (match.onetCode)}
          <article class="career-description-card">
            <div class="career-description-title"><a href={'/career-finder/' + match.onetCode}>{match.title}</a><Badge>{match.matchScore}% text match</Badge></div>
            <p>{match.aiReason ?? match.description}</p>
            {#if match.sampleTask}<p><strong>Example task:</strong> {match.sampleTask}</p>{/if}
            <div class="career-description-meta"><span>{formatPay(match.medianAnnualWage)} median</span><span>{match.annualMeanWage === null ? 'Average unavailable' : formatPay(match.annualMeanWage) + ' average'}</span><span>{match.growthPercent === null ? 'Outlook unavailable' : (match.growthPercent > 0 ? '+' : '') + match.growthPercent.toFixed(1) + '% growth'}</span><span>{match.annualOpenings === null ? 'Openings unavailable' : match.annualOpenings.toLocaleString() + ' annual openings'}</span><span>{match.typicalEducation ?? 'Education unavailable'}</span></div>
            {#if match.reasons.length}<ul class="career-description-reasons">{#each match.reasons as reason (reason)}<li>{reason}</li>{/each}</ul>{/if}
            {#if match.avoidConflicts.length}<p class="career-avoid-conflict"><strong>Possible mismatch:</strong> {match.avoidConflicts.join('; ')}</p>{/if}
            <div class="career-evidence-tags">{#each match.matchedTerms as term (term)}<span>{term}</span>{/each}</div>
            <div class="career-catalog-links"><a class="text-link" href={'/?q=' + encodeURIComponent(match.title)}>Search current openings</a><button type="button" class="secondary" disabled={careerWorkspaceSavingCodes.includes(match.onetCode) || savedCareers.some((item) => item.occupationCode === match.onetCode)} onclick={() => saveCareerToCompare(match.onetCode)}>{savedCareers.some((item) => item.occupationCode === match.onetCode) ? 'Saved to compare' : careerWorkspaceSavingCodes.includes(match.onetCode) ? 'Saving…' : 'Save to compare'}</button></div>
          </article>
        {/each}
      </div>
    {/if}
  </section>

  <section id="career-catalog" class="career-hub-panel career-library-panel" aria-labelledby="career-catalog-title">
    <div class="career-hub-heading">
      <div><Badge tone="info">Career library</Badge><h2 id="career-catalog-title">Explore occupations</h2><p>Search the occupation database and compare real work, national pay, education, training, and projected demand.</p></div>
      <span class="career-hub-count">{data.catalog.total.toLocaleString()} occupations</span>
    </div>
    <form class="career-catalog-filters" method="GET" action="/career-finder">
      <label class="career-catalog-query"><span>Search job titles and duties</span><input name="q" value={data.catalogFilters.query} maxlength="100" placeholder="e.g. repair equipment, analyze data, help patients" /></label>
      <label><span>Career area</span><select name="group" value={data.catalogFilters.category}><option value="">All career areas</option>{#each data.careerCategories as category (category.value)}<option value={category.value}>{category.label}</option>{/each}</select></label>
      <label><span>Occupation profile</span><select name="profile" value={data.catalogFilters.profileType ?? 'all'}><option value="all">All O*NET profiles</option><option value="core">Main occupation profiles</option><option value="specialty">Specialty and niche profiles</option></select></label>
      <label><span>Minimum median pay</span><select name="pay" value={String(data.catalogFilters.minimumAnnualPay)}><option value="0">Any pay</option><option value="30000">$30,000+</option><option value="40000">$40,000+</option><option value="50000">$50,000+</option><option value="60000">$60,000+</option><option value="75000">$75,000+</option><option value="100000">$100,000+</option></select></label>
      <label><span>Minimum projected growth</span><select name="growth" value={data.catalogFilters.minimumGrowth === null ? '' : String(data.catalogFilters.minimumGrowth)}><option value="">Any outlook</option><option value="0">0% or higher</option><option value="5">5% or higher</option><option value="10">10% or higher</option><option value="20">20% or higher</option></select></label>
      <label><span>Typical education</span><select name="education" value={data.catalogFilters.maximumEducation === null ? '' : String(data.catalogFilters.maximumEducation)}><option value="">Any education level</option><option value="0">No formal credential</option><option value="1">High school / GED or below</option><option value="2">Certificate / nondegree or below</option><option value="3">Associate degree or below</option><option value="4">Bachelor’s degree or below</option><option value="5">Master’s degree or below</option><option value="6">Doctoral / professional degree</option></select></label>
      <label><span>Sort by</span><select name="sort" value={data.catalogFilters.sort}><option value="title">Occupation name</option><option value="pay">Highest median pay</option><option value="growth">Highest projected growth</option><option value="openings">Most annual openings</option></select></label>
      <div class="career-catalog-actions"><button class="primary" type="submit">Search careers</button><a class="text-link" href="/career-finder">Clear filters</a></div>
    </form>
    <div class="career-catalog-results">
      {#each data.catalog.careers as career (career.onetCode)}
        <article class="career-catalog-card">
          <div class="career-catalog-card-top"><Badge>{career.category}</Badge><span class="career-soc">{career.soc}</span></div>
          <p class="career-profile-coverage">{career.profileCoverage === 'detailed' ? 'Detailed O*NET occupation data' : 'Taxonomy entry only · individual ratings unavailable'}</p>
          <a class="career-catalog-title" href={'/career-finder/' + career.onetCode}>{career.title}</a>
          <p>{career.description || 'Explore the occupation guide for typical duties and entry paths.'}</p>
          {#if career.sampleTask}<p class="career-sample-task"><strong>Example work:</strong> {career.sampleTask}</p>{/if}
          <div class="career-catalog-metrics">
            <span><strong>{formatPay(career.medianAnnualWage)}</strong><small>Median annual pay</small></span>
            <span><strong>{career.annualMeanWage === null ? '—' : formatPay(career.annualMeanWage)}</strong><small>Average annual pay</small></span>
            <span><strong>{career.growthPercent === null ? '—' : (career.growthPercent > 0 ? '+' : '') + career.growthPercent.toFixed(1) + '%'}</strong><small>Projected growth</small></span>
            <span><strong>{career.annualOpenings === null ? '—' : career.annualOpenings.toLocaleString()}</strong><small>Annual openings</small></span>
            <span class="career-catalog-education"><strong>{career.typicalEducation ?? 'Not available'}</strong><small>Typical entry education</small></span>
          </div>
          <div class="career-catalog-links"><a href={'/career-finder/' + career.soc}>Career guide</a><a href={'/?q=' + encodeURIComponent(career.title)}>Search current jobs</a><button type="button" class="secondary" disabled={careerWorkspaceSavingCodes.includes(career.onetCode) || savedCareers.some((item) => item.occupationCode === career.onetCode)} onclick={() => saveCareerToCompare(career.onetCode)}>{savedCareers.some((item) => item.occupationCode === career.onetCode) ? 'Saved to compare' : careerWorkspaceSavingCodes.includes(career.onetCode) ? 'Saving…' : 'Save to compare'}</button></div>
        </article>
      {/each}
      {#if !data.catalog.careers.length}<p class="career-empty">No occupations match these filters. Broaden the pay, growth, or education requirements.</p>{/if}
    </div>
    <div class="career-catalog-pagination"><span>Page {data.catalog.page} of {data.catalog.pageCount} · {data.catalog.total.toLocaleString()} results</span><div>{#if data.catalog.page > 1}<a href={catalogPageUrl(data.catalog.page - 1)}>Previous</a>{/if}{#if data.catalog.page < data.catalog.pageCount}<a href={catalogPageUrl(data.catalog.page + 1)}>Next</a>{/if}</div></div>
  </section>



  <section id="career-comparison" class="career-hub-panel career-shortlist-panel" aria-labelledby="career-comparison-title">
    <div class="career-hub-heading">
      <div><Badge tone="info">Your career workspace</Badge><h2 id="career-comparison-title">Saved careers and comparison</h2><p>Keep up to 12 options in one private shortlist. Compare pay, outlook, entry education, and your assessment match before choosing a path.</p></div>
      <span class="career-hub-count">{savedCareers.length}/12 saved</span>
    </div>
    {#if careerWorkspaceNotice}<p class="career-history-notice" role="status">{careerWorkspaceNotice}</p>{/if}
    {#if savedCareers.length}
      <div class="career-compare-scroll">
        <table class="career-compare-table">
          <caption class="sr-only">Compare saved careers across assessment fit, earnings, job projections, and training.</caption>
          <thead>
            <tr>
              <th scope="col">Compare</th>
              {#each savedCareers as item (item.occupationCode)}
                <th scope="col">
                  <a href={'/career-finder/' + item.career.onetCode}>{item.career.title}</a>
                  <small>{item.completedTaskIds.length}/{CAREER_PLAN_TASK_IDS.length} plan steps complete</small>
                  <button type="button" class="danger-quiet" disabled={careerWorkspaceSavingCodes.includes(item.occupationCode)} onclick={() => removeCareerFromCompare(item.occupationCode)}>Remove</button>
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">Interest-profile fit</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.assessmentMatch?.interestFit ?? (item.career.assessmentMatch ? 'Earlier Maxer result' : 'Not assessed')}</td>{/each}</tr>
            <tr><th scope="row">O*NET Job Zone</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.jobZone ? (item.career.jobZone === 2 ? 'Job Zone 1–2' : 'Job Zone ' + item.career.jobZone) : 'Not available'}</td>{/each}</tr>
            <tr><th scope="row">Median annual pay</th>{#each savedCareers as item (item.occupationCode)}<td>{formatPay(item.career.medianAnnualWage)}</td>{/each}</tr>
            <tr><th scope="row">Mean annual pay</th>{#each savedCareers as item (item.occupationCode)}<td>{formatPay(item.career.annualMeanWage)}</td>{/each}</tr>
            <tr><th scope="row">Projected growth</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.growthPercent === null ? 'Not available' : (item.career.growthPercent > 0 ? '+' : '') + item.career.growthPercent.toFixed(1) + '%'}</td>{/each}</tr>
            <tr><th scope="row">Annual openings</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.annualOpenings === null ? 'Not available' : item.career.annualOpenings.toLocaleString()}</td>{/each}</tr>
            <tr><th scope="row">Typical entry education</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.typicalEducation ?? 'Not available'}</td>{/each}</tr>
            <tr><th scope="row">Related experience</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.relatedWorkExperience ?? 'Not available'}</td>{/each}</tr>
            <tr><th scope="row">On-the-job training</th>{#each savedCareers as item (item.occupationCode)}<td>{item.career.typicalOnTheJobTraining ?? 'Not available'}</td>{/each}</tr>
            <tr><th scope="row">Your reaction to sample tasks</th>{#each savedCareers as item (item.occupationCode)}<td>{taskReactionText(item.taskRatings)}</td>{/each}</tr>
          </tbody>
        </table>
      </div>
    {:else}
      <p class="career-empty">Save careers from the occupation library or description matches to compare them here. Your shortlist and action-plan progress sync with your Maxer workspace.</p>
    {/if}
  </section>


  <section id="career-history" class="career-history-panel" aria-labelledby="career-history-title">
    <div class="career-hub-heading"><div><h2 id="career-history-title">Assessment history</h2><p>Each completed test is saved separately. Open older results, edit current-version answers, retake earlier versions with the upgraded instrument, or delete an entry.</p></div><div class="career-history-heading-actions"><span class="career-hub-count">{assessments.length} saved</span><button type="button" class="secondary" onclick={() => requestAssessmentStart(null, false)} disabled={!data.dataStatus.ready}>New assessment</button></div></div>
    {#if historyNotice}<p class="career-history-notice" role="status">{historyNotice}</p>{/if}
    {#if assessments.length}
      <div class="career-history-list">
        {#each assessments as item (item.id)}
          <article class:active={assessment?.id === item.id} class="career-history-item">
            <div><strong>{new Date(item.createdAt).toLocaleString()}</strong><small>{item.matches.length} ranked careers · {item.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 'top priority: ' + (rankingPriorityText(item.answers) || 'not set') : 'earlier priority: ' + (item.answers.priority?.replace('-', ' ') ?? 'not set')}{item.updatedAt !== item.createdAt ? ' · edited ' + new Date(item.updatedAt).toLocaleDateString() : ''}</small></div>
            <div class="career-history-actions"><button type="button" class="secondary" onclick={() => viewAssessment(item)}>View</button><button type="button" class="secondary" onclick={() => requestAssessmentStart(item, true)} disabled={!data.dataStatus.ready}>{item.answers.instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? 'Edit answers' : 'Retake upgraded assessment'}</button><button type="button" class="danger-quiet" onclick={() => deleteAssessment(item.id)}>Delete</button></div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="career-empty">No assessments saved yet. Take the questionnaire to create your first result.</p>
    {/if}
  </section>

  <Dialog bind:open={assessmentExitDialogOpen} title="Leave this assessment for now?" description={assessmentDraftStorageAvailable ? "Your unfinished answers are saved in this browser tab, but are not added to assessment history until you submit." : "This browser does not allow Maxer to save a tab draft. Leaving or refreshing this page will discard the unfinished answers."}>
    <p>{assessmentDraftStorageAvailable ? "You can leave this page or refresh and resume while this browser tab remains open. Closing the tab or clearing site data generally removes the draft." : "Keep this page open until you submit if you need to preserve these answers."}</p>
    <div class="job-actions">
      <button class="primary" type="button" onclick={() => assessmentExitDialogOpen = false}>Continue assessment</button>
      <button class="secondary" type="button" onclick={leaveAssessmentForNow}>{assessmentDraftStorageAvailable ? 'Exit for now' : 'Exit and discard answers'}</button>
    </div>
  </Dialog>
  <Dialog bind:open={replaceAssessmentDraftDialogOpen} title="Replace unfinished assessment?" description="Starting a different assessment replaces the unfinished answers currently held in this page or browser tab.">
    <p>The new assessment will begin with its own answers. The previous unfinished responses cannot be restored after replacement.</p>
    <div class="job-actions">
      <button class="primary" type="button" onclick={confirmReplaceAssessmentDraft}>Discard draft and continue</button>
      <button class="secondary" type="button" onclick={cancelReplaceAssessmentDraft}>Keep current draft</button>
    </div>
  </Dialog>

  <Dialog bind:open={careerDeleteDialogOpen} title={pendingCareerDelete?.kind === 'assessment' ? 'Delete career assessment?' : 'Remove career from comparison?'} description={pendingCareerDelete?.kind === 'assessment' ? 'This permanently deletes the assessment and its saved results.' : 'This also deletes the saved action-plan progress and notes for this career.'}>
    {#if pendingCareerDelete}
      <p>{pendingCareerDelete.kind === 'assessment' ? 'Delete ' : 'Remove '}<strong>{pendingCareerDelete.label}</strong>?</p>
      <div class="job-actions">
        <button class="danger-button" type="button" onclick={confirmCareerDelete} disabled={careerDeleteBusy}>{careerDeleteBusy ? 'Deleting…' : pendingCareerDelete.kind === 'assessment' ? 'Delete assessment' : 'Remove career'}</button>
        <button class="secondary" type="button" onclick={() => { careerDeleteDialogOpen = false; pendingCareerDelete = null; }} disabled={careerDeleteBusy}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>

<style>
  .career-finder-page { display: grid; gap: 1.25rem; }
  .career-hub-panel, .career-history-panel { display: grid; gap: 1rem; padding: 1.25rem; border: 1px solid var(--mx-border); border-radius: 1rem; background: var(--mx-surface); }
  .career-hub-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-hub-heading h2 { margin: .5rem 0; }
  .career-hub-heading p { margin: 0; color: var(--mx-muted); max-width: 58rem; }
  .career-hub-count { color: var(--mx-muted); font-size: .85rem; white-space: nowrap; }
  .career-catalog-filters { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .8rem; padding: 1rem; border-radius: .8rem; background: var(--mx-surface-muted); }
  .career-catalog-filters label, .career-describe-input { display: grid; gap: .35rem; min-width: 0; }
  .career-catalog-filters label > span, .career-describe-input > span { color: var(--mx-muted); font-size: .8rem; font-weight: 650; }
  .career-catalog-filters input, .career-catalog-filters select, .career-describe-input textarea { width: 100%; min-width: 0; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .7rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-catalog-query { grid-column: span 2; }
.career-catalog-actions { display: flex; align-items: center; gap: 1rem; grid-column: 1/-1; }
  .career-catalog-results, .career-description-results { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .8rem; }
  .career-catalog-card, .career-description-card { display: grid; align-content: start; gap: .55rem; min-width: 0; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; }
  .career-catalog-card-top { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
  .career-soc { color: var(--mx-muted); font-size: .75rem; font-variant-numeric: tabular-nums; }
  .career-catalog-title { color: var(--mx-text); font-weight: 750; text-decoration: none; }
  .career-catalog-title:hover, .career-description-title a:hover { color: var(--mx-accent-strong); }
  .career-catalog-card > p, .career-description-card > p { margin: 0; color: var(--mx-muted); font-size: .86rem; line-height: 1.5; }
  .career-catalog-card .career-sample-task { color: var(--mx-text); }
  .career-catalog-metrics { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .65rem; margin-top: .35rem; }
  .career-catalog-metrics > span { display: grid; gap: .15rem; min-width: 0; }
  .career-catalog-metrics strong { font-size: .9rem; overflow-wrap: anywhere; }
  .career-catalog-metrics small { color: var(--mx-muted); font-size: 12px; }
  .career-catalog-links { display: flex; flex-wrap: wrap; gap: 1rem; margin-top: .35rem; font-size: .85rem; }
  .career-catalog-pagination { display: flex; align-items: center; justify-content: space-between; gap: 1rem; color: var(--mx-muted); font-size: .83rem; }
  .career-catalog-pagination > div { display: flex; gap: .5rem; }
  .career-catalog-pagination a { padding: .5rem .75rem; border: 1px solid var(--mx-border); border-radius: .6rem; color: var(--mx-text); text-decoration: none; }
  .career-describe-input textarea { resize: vertical; line-height: 1.55; }
  .career-history-heading-actions { display: flex; align-items: center; gap: .6rem; }
  .career-describe-actions { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .career-description-title { display: flex; align-items: flex-start; justify-content: space-between; gap: .5rem; }
  .career-description-title a { color: var(--mx-text); font-weight: 750; text-decoration: none; }
  .career-description-meta { display: flex; flex-wrap: wrap; gap: .5rem .9rem; color: var(--mx-muted); font-size: .78rem; }
  .career-evidence-tags { display: flex; flex-wrap: wrap; gap: .35rem; }
  .career-description-reasons { margin: 0; padding-left: 1.15rem; color: var(--mx-muted); font-size: .78rem; line-height: 1.5; }
  .career-avoid-conflict { margin: 0; padding: .55rem .7rem; border-radius: .6rem; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: .78rem; line-height: 1.5; }
  .career-evidence-tags span { border-radius: 999px; padding: .2rem .55rem; color: var(--mx-muted); background: var(--mx-surface-muted); font-size: 12px; }
  .career-history-list { display: grid; gap: .55rem; }
  .career-history-heading-actions { display: flex; align-items: center; gap: .6rem; }
  .career-history-item { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-history-item.active { border-color: var(--mx-accent-strong); }
  .career-history-item > div:first-child { display: grid; gap: .2rem; min-width: 0; }
  .career-history-item small { color: var(--mx-muted); }
  .career-history-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
  .career-history-actions button { padding: .5rem .65rem; }
  .danger-quiet { border: 1px solid var(--mx-border); background: transparent; color: var(--mx-danger); border-radius: .6rem; cursor: pointer; }
  .career-history-notice, .career-empty { color: var(--mx-muted); margin: 0; }
  .career-value-profile { display: grid; gap: .6rem; border-top: 1px solid var(--mx-border); padding-top: 1rem; margin-top: 1.3rem; }
  .career-value-profile h3 { margin: 0; }
  .career-value-profile > p { margin: 0; }
  .career-value-row { display: grid; grid-template-columns: minmax(8rem,1fr) minmax(8rem,2fr) 3.5rem; align-items: center; gap: .8rem; font-size: .85rem; }
  .career-value-row strong { text-align: right; font-variant-numeric: tabular-nums; }
  .career-intro-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 1rem; align-items: stretch; }
  .career-intro-grid h2, .career-assessment-heading h2, .career-results-heading h2 { margin: .6rem 0; }
  .career-feature-list { display: grid; gap: .6rem; padding-left: 1.2rem; margin: 1.2rem 0; }
  .career-interest-preview { display: grid; gap: .8rem; margin-top: 1rem; }
  .career-interest-preview > div { display: flex; align-items: center; gap: .8rem; }
  .career-interest-code { display: grid; place-items: center; flex: 0 0 2rem; height: 2rem; border-radius: .6rem; background: var(--mx-surface-muted); font-weight: 750; }
  .career-interest-preview small, .career-interest-row small { display: block; color: var(--mx-muted); margin-top: .15rem; }
  .career-status { display: flex; justify-content: space-between; gap: 1rem; }
  .career-assessment-heading, .career-results-heading, .career-match-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-progress-count { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .career-progress-track, .career-interest-track { overflow: hidden; height: .5rem; background: var(--mx-surface-muted); border-radius: 999px; }
  .career-progress-track > span, .career-interest-track > span { display: block; height: 100%; background: var(--mx-accent); border-radius: inherit; }
  .career-scale-hint { margin: 1.2rem 0 .6rem; color: var(--mx-muted); font-size: .85rem; }
  .career-assessment-draft-status { margin: .65rem 0 0; color: var(--mx-muted); font-size: .8rem; }
  .career-question-list { display: grid; gap: 1rem; margin-top: 1rem; }
  .career-question { border: 0; border-bottom: 1px solid var(--mx-border); padding: 0 0 1rem; margin: 0; min-width: 0; }
  .career-question legend { font-weight: 650; margin-bottom: .65rem; }
  .career-rating-options { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .5rem; }
  .career-rating-options button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .3rem; min-height: 4rem; border: 1px solid var(--mx-border); border-radius: .7rem; background: var(--mx-surface); color: var(--mx-text); padding: .45rem .25rem; font-size: 12px; cursor: pointer; }
  .career-rating-options button.chosen { border-color: var(--mx-accent-strong); background: color-mix(in srgb, var(--mx-accent) 11%, var(--mx-surface)); }
  .rating-value { display: grid; place-items: center; width: 1.55rem; height: 1.55rem; border-radius: 50%; background: var(--mx-surface-muted); font-weight: 750; font-size: .8rem; }
  .career-context-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; margin-top: 1.5rem; }
  .career-context-grid label { display: grid; gap: .5rem; font-weight: 600; }
  .career-context-grid select, .career-context-grid input { width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); color: var(--mx-text); padding: .75rem; }
  .career-context-grid small { color: var(--mx-muted); font-weight: 400; }
  .career-work-style-evidence { display: grid; gap: .35rem; margin-top: .7rem; padding: .75rem; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface-muted); }
  .career-work-style-evidence ul { display: grid; gap: .35rem; margin: 0; padding-left: 1.1rem; color: var(--mx-muted); font-size: .82rem; line-height: 1.45; }
  .career-work-style-evidence li span { color: var(--mx-text); font-weight: 650; }
  .career-work-style-evidence small { color: var(--mx-muted); font-size: .75rem; }
  .career-ranking-controls { display: grid; gap: .85rem; margin-top: 1.4rem; padding-top: 1.2rem; border-top: 1px solid var(--mx-border); }
  .career-ranking-controls h3 { margin: 0 0 .3rem; }
  .career-ranking-controls p { margin: 0; color: var(--mx-muted); font-size: .85rem; line-height: 1.5; }
  .career-ranking-list { display: grid; gap: .4rem; }
  .career-ranking-row { display: grid; grid-template-columns: minmax(0,1fr) minmax(11rem,.9fr); gap: 1rem; align-items: center; padding: .75rem 0; border-bottom: 1px solid var(--mx-border); }
  .career-ranking-row > span:first-child { display: grid; gap: .2rem; }
  .career-ranking-row small { color: var(--mx-muted); font-weight: 400; line-height: 1.4; }
  .career-ranking-control { display: grid; grid-template-columns: minmax(4rem,1fr) minmax(6.5rem,auto); align-items: center; gap: .65rem; }
  .career-ranking-control input { width: 100%; accent-color: var(--mx-accent-strong); }
  .career-ranking-control strong { font-size: .78rem; text-align: right; }
  .career-ranking-footer { display: flex; justify-content: space-between; align-items: center; gap: 1rem; color: var(--mx-muted); font-size: .8rem; }
  .career-match-factor-list { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .55rem; }
  .career-match-factor-list span { border-radius: 999px; padding: .25rem .55rem; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 12px; }
  .career-input-prefix { position: relative; display: flex; align-items: center; }
  .career-input-prefix > span { position: absolute; left: .8rem; color: var(--mx-muted); }
  .career-input-prefix input { padding-left: 1.7rem; }
  .career-step-actions { display: flex; justify-content: space-between; gap: .75rem; margin-top: 1.4rem; }
  .career-privacy-note { margin: 1rem 0 0; }
  .career-error { color: var(--mx-danger); font-weight: 600; }
  .career-results-heading { align-items: end; }
  .career-results-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .55rem; }
  .career-interest-bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem 1.5rem; margin-top: 1rem; }
  .career-interest-row > div:first-child { display: flex; justify-content: space-between; gap: .8rem; margin-bottom: .4rem; }
  .career-interest-row > div:first-child span { font-variant-numeric: tabular-nums; color: var(--mx-muted); }
  .career-interest-row small { font-size: .8rem; margin-top: .35rem; }
  .career-match-list { display: grid; gap: .65rem; }
  .career-match-card { display: grid; grid-template-columns: 2.5rem minmax(0, 1fr) 1.25rem; align-items: start; gap: .85rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; background: var(--mx-surface); color: inherit; text-decoration: none; transition: border-color .15s ease, transform .15s ease; }
  .career-match-card:hover { border-color: var(--mx-accent-strong); transform: translateY(-1px); }
  .career-match-rank { display: grid; place-items: center; height: 2.5rem; border-radius: .65rem; background: var(--mx-surface-muted); font-weight: 750; font-variant-numeric: tabular-nums; }
  .career-match-title-row { display: flex; justify-content: space-between; gap: .8rem; align-items: start; }
  .career-match-title-row h4 { margin: .15rem 0 .5rem; }
  .career-match-metrics { display: flex; flex-wrap: wrap; gap: .4rem 1rem; margin-top: .6rem; color: var(--mx-muted); font-size: .8rem; }
  .career-match-main p { color: var(--mx-muted); margin: .5rem 0 0; font-size: .88rem; }
  @media (max-width: 760px) {
    .career-intro-grid, .career-context-grid, .career-interest-bars, .career-catalog-results, .career-description-results { grid-template-columns: 1fr; }
    .career-catalog-filters { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .career-history-item, .career-describe-actions, .career-hub-heading, .career-ranking-footer { align-items: flex-start; flex-direction: column; }
    .career-ranking-row { grid-template-columns: 1fr; gap: .5rem; }
    .career-ranking-control { grid-template-columns: minmax(0,1fr) 7rem; }
.career-catalog-query { grid-column: 1/-1; }
    .career-value-row { grid-template-columns: minmax(6rem,1fr) minmax(5rem,1fr) 3rem; gap: .45rem; }
    .career-catalog-pagination { align-items: flex-start; flex-direction: column; }
    .career-rating-options { gap: .25rem; }
    .career-rating-options button { font-size: 12px; }
    .career-match-card { grid-template-columns: 2rem minmax(0,1fr); }
    .career-match-title-row, .career-results-heading, .career-results-actions { flex-direction: column; align-items: flex-start; }
  }

  .career-shortlist-panel { min-width: 0; }
  .career-compare-scroll { max-width: 100%; overflow-x: auto; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-compare-table { width: 100%; min-width: 760px; border-collapse: collapse; font-size: .85rem; }
  .career-compare-table th, .career-compare-table td { min-width: 8.5rem; padding: .75rem; border-bottom: 1px solid var(--mx-border); text-align: left; vertical-align: top; }
  .career-compare-table thead th { background: var(--mx-surface-muted); }
  .career-compare-table thead th:first-child, .career-compare-table tbody th { position: sticky; left: 0; z-index: 1; background: var(--mx-surface); }
  .career-compare-table thead th:first-child { background: var(--mx-surface-muted); }
  .career-compare-table thead th a { display: block; color: var(--mx-text); text-decoration: none; font-weight: 700; }
  .career-compare-table thead th small { display: block; margin: .3rem 0 .55rem; color: var(--mx-muted); font-weight: 400; }
  .career-compare-table tbody th { font-weight: 650; }
  .career-compare-table tbody tr:last-child th, .career-compare-table tbody tr:last-child td { border-bottom: 0; }
  .career-catalog-links button { padding: .5rem .65rem; white-space: nowrap; }


</style>
