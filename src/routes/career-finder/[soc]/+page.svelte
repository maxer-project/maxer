<script lang="ts">
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import CareerActionPlan from '#lib/components/career/CareerActionPlan.svelte';
  import { calculateCareerRoi } from '#lib/career-assessment.js';
  import type { PageData } from './$types.js';

  export let data: PageData;
  let annualIncomeInput: string | number = '';
  let trainingCostInput: string | number = '';
  let learningResourceTitle = '';
  let learningResourceUrl = '';
  let learningResourceCategory = 'course';
  let learningResourceAccess = 'unknown';
  let learningResourceNotes = '';
  let learningResourceSaving = false;
  let learningResourceError = '';
  let learningResourceNotice = '';
  let pendingLearningResource: PageData['learningResources'][number] | null = null;
  let learningResourceDeleteDialogOpen = false;
  let learningResourceDeleteBusy = false;
  let learningResources = data.learningResources;
  let learningResourcesCareerCode = data.career.onetCode;
  let hiddenCareerRecommendationUrls = data.hiddenCareerRecommendationUrls;
  let recommendationSavingUrls: string[] = [];
  let learningResourceSearch = '';
  let learningResourceAccessFilter = 'free';
  let learningResourceCategoryFilter = 'all';
  let jobMarketFilter = 'all';
  let resourceSearchProvider: 'searxng' | 'tavily' | 'brave' = data.careerResourceDiscoveryOptions.providers.find((provider) => provider.available)?.id ?? 'searxng';
  let resourceSearchQuery = '';
  let resourceSearchConsent = false;
  let resourceDiscoveryRunning = false;
  let resourceDiscoveryError = '';
  let resourceDiscoveryNotice = '';
  let discoveredCareerResources: Array<PageData['learningGuide']['resources'][number] & { id: string; relevance: number }> = [];
  let discoveredSavingUrls: string[] = [];
  $: availableResourceSearchProviders = data.careerResourceDiscoveryOptions.providers.filter((provider) => provider.available);
  $: selectedResourceSearchProvider = data.careerResourceDiscoveryOptions.providers.find((provider) => provider.id === resourceSearchProvider);
  $: visibleDiscoveredCareerResources = discoveredCareerResources.filter((resource) => {
    const query = learningResourceSearch.trim().toLowerCase();
    const searchable = [resource.title, resource.category, resource.description, resource.matchReason, ...resource.keywords].join(' ').toLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    const matchesAccess = learningResourceAccessFilter === 'all' ||
      (learningResourceAccessFilter === 'free' && resource.access === 'free') ||
      (learningResourceAccessFilter === 'free-or-freemium' && resource.access !== 'paid');
    const matchesCategory = learningResourceCategoryFilter === 'all' || resource.type === learningResourceCategoryFilter;
    return matchesSearch && matchesAccess && matchesCategory;
  });
  $: if (learningResourcesCareerCode !== data.career.onetCode) {
    learningResourcesCareerCode = data.career.onetCode;
    learningResources = data.learningResources;
    hiddenCareerRecommendationUrls = data.hiddenCareerRecommendationUrls;
    recommendationSavingUrls = [];
    learningResourceSearch = '';
    learningResourceAccessFilter = 'free';
    learningResourceCategoryFilter = 'all';
    resourceSearchProvider = data.careerResourceDiscoveryOptions.providers.find((provider) => provider.available)?.id ?? 'searxng';
    resourceSearchQuery = '';
    resourceSearchConsent = false;
    resourceDiscoveryError = '';
    resourceDiscoveryNotice = '';
    discoveredCareerResources = [];
    discoveredSavingUrls = [];
    learningResourceAccess = 'unknown';
    learningResourceTitle = '';
    learningResourceUrl = '';
    learningResourceNotes = '';
    learningResourceError = '';
    learningResourceNotice = '';
  }
  $: visibleCareerGuideResources = data.learningGuide.resources.filter((resource) => {
    if (hiddenCareerRecommendationUrls.includes(resource.url)) return false;
    const query = learningResourceSearch.trim().toLowerCase();
    const searchable = [resource.title, resource.category, resource.description, resource.accessNote, ...resource.keywords].join(' ').toLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    const matchesAccess = learningResourceAccessFilter === 'all' ||
      (learningResourceAccessFilter === 'free' && resource.access === 'free') ||
      (learningResourceAccessFilter === 'free-or-freemium' && resource.access !== 'paid');
    const matchesCategory = learningResourceCategoryFilter === 'all' || resource.type === learningResourceCategoryFilter;
    return matchesSearch && matchesAccess && matchesCategory;
  });
  $: hiddenCareerGuideResources = data.learningGuide.resources.filter((resource) => hiddenCareerRecommendationUrls.includes(resource.url));
  $: visiblePersonalLearningResources = learningResources.filter((resource) => {
    const query = learningResourceSearch.trim().toLowerCase();
    const searchable = [resource.title, resource.url, resource.category, resource.notes].join(' ').toLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    const matchesCategory = learningResourceCategoryFilter === 'all' || resource.category === learningResourceCategoryFilter;
    return matchesSearch && matchesCategory;
  });
  $: visibleCareerJobSources = jobMarketFilter === 'all'
    ? data.careerJobSources
    : data.careerJobSources.filter((source) => source.market === jobMarketFilter);
  $: incomeText = String(annualIncomeInput ?? '').trim();
  $: trainingCostText = String(trainingCostInput ?? '').trim();
  $: incomeValue = incomeText === '' ? Number.NaN : Number(incomeText);
  $: trainingCostValue = trainingCostText === '' ? Number.NaN : Number(trainingCostText);
  $: roiReady = data.career.medianAnnualWage !== null && incomeText !== '' && trainingCostText !== '' && Number.isFinite(incomeValue) && incomeValue >= 0 && incomeValue <= 1000000 && Number.isFinite(trainingCostValue) && trainingCostValue >= 0 && trainingCostValue <= 500000;
  $: roiInputInvalid = incomeText !== '' && (!Number.isFinite(incomeValue) || incomeValue < 0 || incomeValue > 1000000) || trainingCostText !== '' && (!Number.isFinite(trainingCostValue) || trainingCostValue < 0 || trainingCostValue > 500000);
  $: roi = roiReady
    ? calculateCareerRoi(data.career.medianAnnualWage ?? 0, incomeValue, trainingCostValue)
    : null;

  function accessLabel(access: string) {
    if (access === 'free') return 'Free';
    if (access === 'freemium') return 'Free + paid options';
    if (access === 'paid') return 'Paid';
    return 'Cost not verified';
  }

  function resourceTypeLabel(type: string) {
    const labels: Record<string, string> = {
      course: 'Courses and training',
      official: 'Official and licensing guidance',
      practice: 'Practice and projects',
      community: 'Communities and mentors',
      reference: 'References and documentation',
      other: 'Other resources'
    };
    return labels[type] ?? labels.other;
  }

  async function setRecommendationHidden(resourceUrl: string, hidden: boolean) {
    if (recommendationSavingUrls.includes(resourceUrl)) return;
    recommendationSavingUrls = [...recommendationSavingUrls, resourceUrl];
    learningResourceError = '';
    learningResourceNotice = '';
    try {
      const response = await fetch('/api/career-learning-resources/recommendations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ occupationCode: data.career.onetCode, resourceUrl, hidden })
      });
      const payload = await response.json() as { error?: string; hidden?: boolean };
      if (!response.ok) throw new Error(payload.error ?? 'The recommendation preference could not be saved.');
      hiddenCareerRecommendationUrls = hidden
        ? [...new Set([...hiddenCareerRecommendationUrls, resourceUrl])]
        : hiddenCareerRecommendationUrls.filter((url) => url !== resourceUrl);
      learningResourceNotice = hidden ? 'Recommendation removed for this career.' : 'Recommendation restored.';
    } catch (error) {
      learningResourceError = error instanceof Error ? error.message : 'The recommendation preference could not be saved.';
    } finally {
      recommendationSavingUrls = recommendationSavingUrls.filter((url) => url !== resourceUrl);
    }
  }

  function money(value: number | null) {
    return value === null ? 'Not available' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }
  function signedMoney(value: number) {
    if (!Number.isFinite(value)) return 'Not available';
    const formatted = money(Math.abs(value));
    return (value > 0 ? '+' : value < 0 ? '−' : '') + formatted;
  }
  function percent(value: number | null) {
    return value === null ? 'Not available' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }
  function years(value: number | null) {
    return value === null ? 'No positive pay premium at these inputs' : value === 0 ? 'Immediate, based on $0 training cost' : value.toFixed(1) + ' years';
  }
  async function addLearningResource(event: SubmitEvent) {
    event.preventDefault();
    if (learningResourceSaving) return;
    learningResourceSaving = true;
    learningResourceError = '';
    learningResourceNotice = '';
    try {
      const response = await fetch('/api/career-learning-resources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          occupationCode: data.career.onetCode,
          title: learningResourceTitle,
          url: learningResourceUrl,
          category: learningResourceCategory,
          access: learningResourceAccess,
          notes: learningResourceNotes
        })
      });
      const payload = await response.json() as { resource?: typeof learningResources[number]; error?: string };
      const savedResource = payload.resource;
      if (!response.ok || !savedResource) throw new Error(payload.error ?? 'The resource could not be saved.');
      learningResources = [savedResource, ...learningResources.filter((item) => item.id !== savedResource.id)];
      learningResourceTitle = '';
      learningResourceUrl = '';
      learningResourceAccess = 'free';
      learningResourceNotes = '';
      learningResourceNotice = 'Resource saved to this career guide.';
    } catch (error) {
      learningResourceError = error instanceof Error ? error.message : 'The resource could not be saved.';
    } finally {
      learningResourceSaving = false;
    }
  }

  function deleteLearningResource(id: string) {
    pendingLearningResource = learningResources.find((item) => item.id === id) ?? null;
    learningResourceDeleteDialogOpen = pendingLearningResource !== null;
  }

  async function confirmDeleteLearningResource() {
    const resource = pendingLearningResource;
    if (!resource || learningResourceDeleteBusy) return;
    learningResourceDeleteBusy = true;
    learningResourceError = '';
    learningResourceNotice = '';
    try {
      const response = await fetch('/api/career-learning-resources/' + encodeURIComponent(resource.id), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'The resource could not be removed.');
      learningResources = learningResources.filter((item) => item.id !== resource.id);
      learningResourceNotice = 'Resource removed.';
      learningResourceDeleteDialogOpen = false;
      pendingLearningResource = null;
    } catch (error) {
      learningResourceError = error instanceof Error ? error.message : 'The resource could not be removed.';
    } finally {
      learningResourceDeleteBusy = false;
    }
  }
  async function searchCareerResources() {
    if (resourceDiscoveryRunning) return;
    if (!resourceSearchConsent) {
      resourceDiscoveryError = 'Confirm that Maxer may send the career title, search query, and public search snippets to the selected search and AI providers.';
      return;
    }
    if (!data.careerResourceDiscoveryOptions.aiAvailable) {
      resourceDiscoveryError = 'Configure and enable a local AI model or OpenAI in Preferences before using AI resource discovery.';
      return;
    }
    if (!availableResourceSearchProviders.some((provider) => provider.id === resourceSearchProvider)) {
      resourceDiscoveryError = 'Select a configured search provider or configure one in Maxer.';
      return;
    }
    resourceDiscoveryRunning = true;
    resourceSearchConsent = false;
    resourceDiscoveryError = '';
    resourceDiscoveryNotice = '';
    discoveredCareerResources = [];
    try {
      const response = await fetch('/api/career-learning-resources/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          occupationCode: data.career.onetCode,
          query: resourceSearchQuery,
          provider: resourceSearchProvider,
          consent: true
        })
      });
      const payload = await response.json() as {
        resources?: Array<PageData['learningGuide']['resources'][number] & { id: string; relevance: number }>;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? 'AI resource discovery failed.');
      discoveredCareerResources = payload.resources ?? [];
      resourceDiscoveryNotice = discoveredCareerResources.length
        ? 'Results are categorized and ranked by AI. Check each provider page and cost before relying on a resource.'
        : 'No suitable results were returned. Try a more specific skill, credential, or resource type.';
    } catch (error) {
      resourceDiscoveryError = error instanceof Error ? error.message : 'AI resource discovery failed.';
    } finally {
      resourceDiscoveryRunning = false;
    }
  }

  async function saveDiscoveredCareerResource(resource: typeof discoveredCareerResources[number]) {
    if (discoveredSavingUrls.includes(resource.url) || learningResources.some((item) => item.url === resource.url)) return;
    discoveredSavingUrls = [...discoveredSavingUrls, resource.url];
    learningResourceError = '';
    learningResourceNotice = '';
    try {
      const notes = [resource.matchReason, resource.accessNote].filter(Boolean).join(' ').slice(0, 500);
      const response = await fetch('/api/career-learning-resources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          occupationCode: data.career.onetCode,
          title: resource.title,
          url: resource.url,
          category: resource.type,
          access: resource.access,
          notes
        })
      });
      const payload = await response.json() as { resource?: typeof learningResources[number]; error?: string };
      const savedResource = payload.resource;
      if (!response.ok || !savedResource) throw new Error(payload.error ?? 'The resource could not be saved.');
      learningResources = [savedResource, ...learningResources.filter((item) => item.id !== savedResource.id)];
      resourceDiscoveryNotice = 'Resource saved to Your learning resources.';
    } catch (error) {
      resourceDiscoveryError = error instanceof Error ? error.message : 'The discovered resource could not be saved.';
    } finally {
      discoveredSavingUrls = discoveredSavingUrls.filter((url) => url !== resource.url);
    }
  }


</script>

<svelte:head>
  <title>{data.career.title} · Find My Career · Maxer</title>
  <meta name="description" content={'Learn about ' + data.career.title + ': job duties, education, pay, outlook, and training return estimates.'} />
</svelte:head>

<main class="content standalone career-detail-page">
  <PageHeader title={data.career.title} description="Understand what the work involves, typical entry requirements, national pay and outlook, and whether a training investment could make sense for your circumstances.">
    <svelte:fragment slot="actions"><a class="primary" href={'/?q=' + encodeURIComponent(data.career.title)}>Search current openings</a><a class="secondary" href="/career-finder">Back to career matches</a></svelte:fragment>
  </PageHeader>
  {#if data.career.profileCoverage === 'taxonomy-only'}
    <p class="career-taxonomy-notice">This is an O*NET taxonomy entry without a complete occupation-level interest profile. Maxer can show its classification and available general information, but does not calculate a personalized O*NET match for it. Explore the related detailed occupations before choosing a training path.</p>
  {/if}

  <section class="career-detail-metrics">
    <Card padding="md">
      <span class="metric-label">National median annual pay</span>
      <strong class="career-metric-number">{money(data.career.medianAnnualWage)}</strong>
      <span class="fine-print">{data.career.marketReferencePeriod ?? 'BLS reference period unavailable'}</span>
    </Card>
    <Card padding="md">
      <span class="metric-label">Projected employment growth</span>
      <strong class="career-metric-number">{percent(data.career.growthPercent)}</strong>
      <span class="fine-print">2025–2035 · U.S.</span>
    </Card>
    <Card padding="md">
      <span class="metric-label">Average annual openings</span>
      <strong class="career-metric-number">{data.career.annualOpenings === null ? '—' : data.career.annualOpenings.toLocaleString()}</strong>
      <span class="fine-print">Projected annual average · U.S.</span>
    </Card>
    <Card padding="md">
      <span class="metric-label">Mean annual pay</span>
      <strong class="career-metric-number">{money(data.career.annualMeanWage)}</strong>
      <span class="fine-print">BLS OEWS average · U.S.</span>
    </Card>
    <Card padding="md">
      <span class="metric-label">Your interest-profile fit</span>
      <strong class="career-metric-number">{data.career.assessmentMatch ? data.career.assessmentMatch.interestFit ?? 'Earlier result' : 'Not assessed'}</strong>
      <span class="fine-print">{data.career.assessmentMatch?.interestCorrelation === undefined || data.career.assessmentMatch?.interestCorrelation === null ? 'Take the current O*NET Short Form to calculate a fit band' : 'Pearson profile correlation r = ' + data.career.assessmentMatch.interestCorrelation.toFixed(2)}</span>
    </Card>
  </section>

  {#if data.career.marketStale}
    <p class="career-data-notice"><Badge tone="warning">{data.career.marketRefreshFailed ? 'BLS refresh failed' : 'Market data may be stale'}</Badge> Maxer is showing its last saved BLS snapshot. Pay and projections can change when new releases are published. {#if data.career.marketRefreshFailed}<a href="/diagnostics">Open System diagnostics</a> and filter Subsystem to worker for the refresh failure code.{/if}</p>
  {/if}

  {#if data.career.assessmentMatch}
    <Card padding="lg">
      <div class="career-fit-heading">
        <div><h2>Why this career appeared in your results</h2><p class="fine-print">{data.career.assessmentMatch.interestCorrelation !== undefined && data.career.assessmentMatch.interestCorrelation !== null ? 'The O*NET Short Form fit category is based only on Pearson correlation between your six-area interest profile and this occupation’s profile. Other career-planning factors are separate.' : 'This match comes from an earlier Maxer assessment format and is not an O*NET Short Form fit category. Retake the upgraded assessment to calculate the current profile correlation.'}</p></div>
        <Badge tone={data.career.assessmentMatch.interestFit === 'Best Fit' ? 'success' : 'info'}>{data.career.assessmentMatch.interestFit ?? 'Earlier Maxer result'}</Badge>
      </div>
      <ul class="career-highlight-list">
        {#each data.career.assessmentMatch.highlights as highlight (highlight)}
          <li>{highlight}</li>
        {/each}
      </ul>
    </Card>
  {:else}
    <Card padding="lg">
      <h2>See how this career aligns with your interests</h2>
      <p>Complete the O*NET Interest Profiler Short Form to compare your six-area interest profile with this occupation’s profile and receive an official fit category.</p>
      <a class="primary" href="/career-finder">Take the career assessment</a>
    </Card>
  {/if}

  <section class="career-detail-grid">
    <Card padding="lg">
      <h2>What this job involves</h2>
      <p class="career-description">{data.career.description || 'A detailed occupation description is not available in the current O*NET dataset.'}</p>
      <p class="fine-print">Occupation code: {data.career.soc} · O*NET-SOC: {data.career.onetCode}</p>
    </Card>

    <Card padding="lg">
      <h2>Typical responsibilities</h2>
      {#if data.career.tasks.length}
        <ul class="career-task-list">
          {#each data.career.tasks as task, index (index)}
            <li>{task.text}</li>
          {/each}
        </ul>
      {:else}
        <p>Task examples are not available yet. See the official O*NET profile for current occupation details.</p>
      {/if}
      <a href={data.career.onetSourceUrl} target="_blank" rel="noopener noreferrer">View tasks and occupation details at O*NET</a>
    </Card>
  </section>

    {#if data.career.occupationEvidence.length}
      <Card padding="lg">
        <h2>Detailed occupation evidence</h2>
        <p class="fine-print">These are occupation-level O*NET ratings. Importance values describe the occupation in general; they do not prove that a particular worker has the ability or that a specific employer has the same conditions. Confidence intervals and sample sizes are shown when O*NET provides them.</p>
        <div class="career-evidence-grid">
          {#each data.career.occupationEvidence as group (group.domain + '-' + group.scaleId)}
            <section class="career-evidence-group">
              <h3>{{
                abilities: 'Abilities used',
                knowledge: 'Knowledge that matters',
                'essential-skills': 'Essential skills',
                education: 'Education evidence',
                'work-activities': 'Important work activities',
                'work-context': 'Working conditions'
              }[group.domain]} · {group.scaleName}</h3>
              <ul>
                {#each group.items as item (item.id + '-' + item.scaleId + '-' + item.category)}
                  <li>
                    <span>{item.name}{#if item.categoryDescription} · {item.categoryDescription}{:else if item.category >= 0} · Category {item.category}{/if}</span>
                    <strong>{item.dataValue.toFixed(1)}{item.category >= 0 ? '%' : ''}</strong>
                    {#if item.lowerCiBound !== null && item.upperCiBound !== null}
                      <small class="career-evidence-confidence">Range {item.lowerCiBound.toFixed(1)}–{item.upperCiBound.toFixed(1)}{#if item.sampleSize !== null} · n={item.sampleSize}{/if}</small>
                    {:else if item.sampleSize !== null}
                      <small class="career-evidence-confidence">n={item.sampleSize}</small>
                    {/if}
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      </Card>
    {/if}

  {#if data.career.assessmentMatch}
    <Card padding="lg">
      <h2>Your career-planning signals</h2>
      <div class="career-outlook-list">
        <div><span>O*NET profile correlation</span><strong>{data.career.assessmentMatch.interestCorrelation === undefined || data.career.assessmentMatch.interestCorrelation === null ? 'Not available' : 'r = ' + data.career.assessmentMatch.interestCorrelation.toFixed(2)}</strong></div>
        <div><span>O*NET Job Zone</span><strong>{data.career.jobZone ? (data.career.jobZone === 2 ? 'Job Zone 1–2' : 'Job Zone ' + data.career.jobZone) : 'Not available'}</strong></div>
        <div><span>O*NET interest-fit category</span><strong>{data.career.assessmentMatch.interestFit ?? 'Earlier Maxer result'}</strong></div>
        <div><span>Education-path planning estimate</span><strong>{data.career.assessmentMatch.educationFit}/100</strong></div>
        <div><span>Historical work-value similarity</span><strong>{data.career.assessmentMatch.workValueFit === null ? 'Not available' : data.career.assessmentMatch.workValueFit + '/100'}</strong></div>
      </div>
      <p class="fine-print">The education-path estimate is a heuristic, not a probability. Any work-value comparison uses archived O*NET data from 2008–2020 and is not a current measure of a specific employer or a job-satisfaction prediction.</p>
      {#each data.career.assessmentMatch.highlights as highlight}<p>{highlight}</p>{/each}
    </Card>
  {/if}

  <Card padding="lg">
    <h2>Education and how to enter the field</h2>
    <div class="career-entry-grid">
      <div>
        <span class="metric-label">Typical education for entry</span>
        <strong>{data.career.typicalEducation ?? 'Not available in the current BLS dataset'}</strong>
      </div>
      <div>
        <span class="metric-label">Related work experience</span>
        <strong>{data.career.relatedWorkExperience ?? 'Not specified'}</strong>
      </div>
      <div>
        <span class="metric-label">Typical on-the-job training</span>
        <strong>{data.career.typicalOnTheJobTraining ?? 'Not specified'}</strong>
      </div>
    </div>
    <div class="career-education-note">
      <h3>Does this mean you need a specific degree?</h3>
      <p>The education level shown is the BLS classification for typical entry into the occupation. It does not identify one required college major. Employers may accept different majors, certificates, apprenticeships, portfolios, or equivalent experience, depending on the role and specialization. Regulated careers can require state licenses, supervised hours, exams, or accreditation beyond the general education level.</p>
      <p>Before paying for a program, check several real job postings in your area, compare their requirements, and verify accreditation and licensing with the relevant state board.</p>
    </div>
  </Card>

  <CareerActionPlan
    career={data.career}
    workspace={data.workspace}
    firstFreeResource={
      data.learningGuide.resources.find((resource) => resource.access === 'free' && ['course', 'practice'].includes(resource.type)) ??
      data.learningGuide.resources.find((resource) => resource.access === 'free') ??
      null
    }
  />

  <section class="career-detail-grid">
    <Card padding="lg">
      <h2>Learn this career efficiently</h2>
      <p>{data.learningGuide.introduction}</p>
      <ol class="career-learning-steps">
        {#each data.learningGuide.steps as item, index (item.title)}
          <li><span class="career-learning-step-number">{index + 1}</span><div><strong>{item.title}</strong><p>{item.description}</p></div></li>
        {/each}
      </ol>
      <p class="fine-print">{data.learningGuide.caution}</p>
    </Card>
    <Card padding="lg">
      <h2>Learning resources for {data.career.title}</h2>
      <p class="fine-print">Recommendations are matched to this occupation or its specialist area. Free materials are prioritized. Any free tier, paid extras, or paid access are labelled; verify the price and credential recognition with the provider before enrolling.</p>
      <div class="career-resource-filters">
        <label>Search all resources for this career
          <input type="search" bind:value={learningResourceSearch} placeholder="Search course names, skills, communities, saved links…" />
        </label>
        <label>Recommended resource cost
          <select bind:value={learningResourceAccessFilter}>
            <option value="free">Fully free only</option>
            <option value="free-or-freemium">Free and free-tier resources</option>
            <option value="all">All access types</option>
          </select>
        </label>
        <label>Resource type
          <select bind:value={learningResourceCategoryFilter}>
            <option value="all">All types</option>
            <option value="community">Community</option>
            <option value="course">Courses and training</option>
            <option value="practice">Practice and projects</option>
            <option value="official">Official guidance</option>
            <option value="reference">References</option>
            <option value="other">Other</option>
          </select>
        </label>
      </div>
      <section class="career-resource-discovery" aria-labelledby="career-resource-discovery-title">
        <div>
          <h3 id="career-resource-discovery-title">Find more resources with AI</h3>
          <p class="fine-print">Searches public web results for {data.career.title}, then uses {data.careerResourceDiscoveryOptions.aiProvider} to sort and categorize them. Only the career title, your search terms, and public result snippets are sent. No resume, profile, or application data is included.</p>
        </div>
        <div class="career-resource-discovery-controls">
          <label>Search provider
            <select bind:value={resourceSearchProvider}>
              {#each data.careerResourceDiscoveryOptions.providers as provider (provider.id)}
                <option value={provider.id} disabled={!provider.available}>{provider.label}{provider.available ? '' : ' · not configured'}</option>
              {/each}
            </select>
          </label>
          <label>What do you want to learn or find?
            <input type="search" maxlength="160" bind:value={resourceSearchQuery} placeholder="e.g. free entry-level certification prep, GitHub projects, local mentorship" />
          </label>
          <button class="primary" type="button" onclick={searchCareerResources} disabled={resourceDiscoveryRunning || !data.careerResourceDiscoveryOptions.aiAvailable || availableResourceSearchProviders.length === 0 || !resourceSearchConsent}>
            {resourceDiscoveryRunning ? 'Searching and categorizing…' : 'Search with AI'}
          </button>
        </div>
        <label class="career-resource-consent">
          <input type="checkbox" bind:checked={resourceSearchConsent} />
          <span>I agree to send the career title, search query, and public search snippets to the selected search provider and the AI provider configured in Maxer. I understand external API usage may incur provider charges.</span>
        </label>
        {#if !data.careerResourceDiscoveryOptions.aiAvailable || availableResourceSearchProviders.length === 0}
          <p class="fine-print">Configure your AI model or search provider in <a href="/preferences">Preferences</a>. API keys for Tavily and Brave must be added to the Maxer server environment.</p>
        {/if}
        <div class="career-resource-provider-status">
          <span>AI: {data.careerResourceDiscoveryOptions.aiProvider} · {data.careerResourceDiscoveryOptions.aiAvailable ? 'Ready' : 'Not configured'}</span>
          {#if selectedResourceSearchProvider}<span>{selectedResourceSearchProvider.detail}</span>{/if}
          {#each data.careerResourceDiscoveryOptions.providers as provider (provider.id)}
            <span>{provider.label}: {provider.available ? 'Ready' : 'Not configured'}</span>
          {/each}
        </div>
        {#if resourceDiscoveryError}<p class="career-resource-error" role="alert">{resourceDiscoveryError}</p>{/if}
        {#if resourceDiscoveryNotice}<p class="career-resource-notice" role="status">{resourceDiscoveryNotice}</p>{/if}
        {#if visibleDiscoveredCareerResources.length}
          <div class="career-resource-list career-discovered-resources">
            {#each visibleDiscoveredCareerResources as resource (resource.id)}
              <article class="career-resource-card">
                <a href={resource.url} target="_blank" rel="noopener noreferrer">
                  <span><strong>{resource.title}</strong><small>{resource.category} · AI relevance {resource.relevance}%</small></span>
                  <span>{resource.description || 'Open the provider page to review this resource.'}</span>
                </a>
                <div class="career-resource-meta">
                  <span class="career-resource-access cost-{resource.access}">{accessLabel(resource.access)}</span>
                  <small>{resource.accessNote}</small>
                  <small>{resource.matchReason}</small>
                </div>
                <button class="secondary" type="button" disabled={discoveredSavingUrls.includes(resource.url) || learningResources.some((item) => item.url === resource.url)} onclick={() => saveDiscoveredCareerResource(resource)}>
                  {#if learningResources.some((item) => item.url === resource.url)}Saved{:else if discoveredSavingUrls.includes(resource.url)}Saving…{:else}Save resource{/if}
                </button>
              </article>
            {/each}
          </div>
        {:else if discoveredCareerResources.length}
          <p class="fine-print">AI results were found, but none match the current category, cost, or text filters.</p>
        {/if}
      </section>
      {#if visibleCareerGuideResources.length}
        <div class="career-resource-list">
          {#each visibleCareerGuideResources as resource (resource.url)}
            <article class="career-resource-card">
              <a href={resource.url} target="_blank" rel="noopener noreferrer">
                <span><strong>{resource.title}</strong><small>{resourceTypeLabel(resource.type)} · {resource.category}</small></span>
                <span>{resource.description}</span>
              </a>
              <div class="career-resource-meta">
                <span class="career-resource-access cost-{resource.access}">{accessLabel(resource.access)}</span>
                <small>{resource.accessNote}</small>
              </div>
              <button class="secondary" type="button" disabled={recommendationSavingUrls.includes(resource.url)} onclick={() => setRecommendationHidden(resource.url, true)}>
                {recommendationSavingUrls.includes(resource.url) ? 'Saving…' : 'Remove from this career'}
              </button>
            </article>
          {/each}
        </div>
      {:else}
        <p class="fine-print">No recommendations match these filters. Try a broader search or access-cost setting.</p>
      {/if}
      {#if hiddenCareerGuideResources.length}
        <details class="career-hidden-recommendations">
          <summary>Removed Maxer recommendations ({hiddenCareerGuideResources.length})</summary>
          <div class="career-resource-list">
            {#each hiddenCareerGuideResources as resource (resource.url)}
              <article class="career-resource-card">
                <a href={resource.url} target="_blank" rel="noopener noreferrer">
                  <span><strong>{resource.title}</strong><small>{resourceTypeLabel(resource.type)} · {resource.category}</small></span>
                  <span>{resource.description}</span>
                </a>
                <div class="career-resource-meta"><span class="career-resource-access cost-{resource.access}">{accessLabel(resource.access)}</span><small>{resource.accessNote}</small></div>
                <button class="secondary" type="button" disabled={recommendationSavingUrls.includes(resource.url)} onclick={() => setRecommendationHidden(resource.url, false)}>
                  {recommendationSavingUrls.includes(resource.url) ? 'Saving…' : 'Restore recommendation'}
                </button>
              </article>
            {/each}
          </div>
        </details>
      {/if}
    </Card>
  </section>

  <Card padding="lg">
    <h2>Find openings by market</h2>
    <p>These links search external job sources or open official career portals. Maxer does not import or verify postings from these external links.</p>
    <label class="career-market-filter">Filter job sources
      <select bind:value={jobMarketFilter}>
        <option value="all">All markets and sectors</option>
        <option value="local">Local and regional</option>
        <option value="government">Government and public service</option>
        <option value="international">International</option>
        <option value="private">Private and nonprofit</option>
        <option value="apprenticeship">Apprenticeships and training</option>
      </select>
    </label>
    <div class="career-market-source-grid">
      {#each visibleCareerJobSources as source (source.url)}
        <a href={source.url} target={source.external ? '_blank' : undefined} rel={source.external ? 'noopener noreferrer' : undefined}>
          <strong>{source.title}</strong><span>{source.description}</span><small>{source.marketLabel}</small>
        </a>
      {/each}
    </div>
  </Card>

  <Card padding="lg">
    <h2>Your learning resources</h2>
    <p>Add your own courses, documentation, local programs, GitHub repositories, mentors, or other links. Saved links remain visible with their own cost label and are searched alongside Maxer recommendations.</p>
    <form class="career-resource-form" onsubmit={addLearningResource}>
      <label>Resource name<input bind:value={learningResourceTitle} maxlength="120" required placeholder="e.g. FreeCodeCamp JavaScript curriculum" /></label>
      <label>URL<input bind:value={learningResourceUrl} type="url" maxlength="2048" required placeholder="https://…" /></label>
      <label>Access cost
        <select bind:value={learningResourceAccess}>
          <option value="free">Free</option>
          <option value="freemium">Free tier with paid options</option>
          <option value="paid">Paid</option>
          <option value="unknown">Not verified</option>
        </select>
      </label>
      <label>Resource type
        <select bind:value={learningResourceCategory}>
          <option value="course">Course or training</option>
          <option value="official">Official / licensing</option>
          <option value="practice">Practice or project</option>
          <option value="community">Community or mentor</option>
          <option value="reference">Documentation or reference</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label>Notes<textarea bind:value={learningResourceNotes} maxlength="500" rows="2" placeholder="Why this resource is useful, prerequisites, cost, or local details"></textarea></label>
      <div class="career-resource-form-actions"><button class="primary" type="submit" disabled={learningResourceSaving || !learningResourceTitle.trim() || !learningResourceUrl.trim()}>{learningResourceSaving ? 'Saving…' : 'Save resource'}</button></div>
    </form>
    {#if learningResourceError}<p class="career-resource-error" role="alert">{learningResourceError}</p>{/if}
    {#if learningResourceNotice}<p class="career-resource-notice" role="status">{learningResourceNotice}</p>{/if}
    {#if visiblePersonalLearningResources.length}
      <div class="career-resource-list career-user-resource-list">
        {#each visiblePersonalLearningResources as resource (resource.id)}
          <div class="career-user-resource">
            <a href={resource.url} target="_blank" rel="noopener noreferrer"><strong>{resource.title}</strong><small>{resourceTypeLabel(resource.category)} · {resource.url}</small></a>
            <span class="career-resource-access cost-{resource.access}">{accessLabel(resource.access)}</span>
            {#if resource.notes}<p>{resource.notes}</p>{/if}
            <button type="button" class="secondary" onclick={() => deleteLearningResource(resource.id)} disabled={learningResourceDeleteBusy}>Remove</button>
          </div>
        {/each}
      </div>
    {:else if learningResources.length}
      <p class="fine-print">No saved resources match the current search and filters.</p>
    {:else}
      <p class="fine-print">No personal resources saved for this occupation yet.</p>
    {/if}
  </Card>

  <section class="career-detail-grid">
    <Card padding="lg">
      <h2>Pay and job outlook</h2>
      <div class="career-outlook-list">
        <div><span>National median annual wage</span><strong>{money(data.career.medianAnnualWage)}</strong></div>
        <div><span>National mean annual wage</span><strong>{money(data.career.annualMeanWage)}</strong></div>
        <div><span>Projected employment change</span><strong>{percent(data.career.growthPercent)}</strong></div>
        <div><span>Average annual openings</span><strong>{data.career.annualOpenings === null ? 'Not available' : data.career.annualOpenings.toLocaleString()}</strong></div>
        <div><span>Projection period</span><strong>2025–2035</strong></div>
      </div>
      <p class="fine-print">Median pay describes the midpoint of workers in the occupation, not starting pay. Mean pay is the arithmetic average across workers. Neither value is a year-by-year salary ladder; higher wages may reflect experience, education, specialization, location, or industry. Annual openings include replacement needs as well as new positions created by employment growth. These national estimates can differ substantially by state, metro area, and employer.</p>
      <a href="https://www.bls.gov/ooh/" target="_blank" rel="noopener noreferrer">Browse the Occupational Outlook Handbook</a>
    </Card>

    <Card padding="lg">
      <h2>Training return estimator</h2>
      <p>Use actual tuition, fees, books, tools, licensing costs, and any income you expect to give up while training. Maxer does not assume a school price or an entry-level salary.</p>
      {#if data.career.medianAnnualWage !== null}
        <div class="career-roi-inputs">
          <label>
            Your current annual gross income
            <span class="career-roi-prefix"><span>$</span><input type="number" min="0" max="1000000" step="1000" bind:value={annualIncomeInput} placeholder="e.g. 42000" /></span>
          </label>
          <label>
            Your estimated total training cost
            <span class="career-roi-prefix"><span>$</span><input type="number" min="0" max="500000" step="500" bind:value={trainingCostInput} placeholder="e.g. 18000" /></span>
          </label>
        </div>
        {#if roi}
          <div class="career-roi-results">
            <div><span>Annual gross pay difference</span><strong>{signedMoney(roi.annualPayDifference)}</strong></div>
            <div><span>Simple training-cost payback</span><strong>{years(roi.paybackYears)}</strong></div>
            <div><span>5-year gross difference after training cost</span><strong>{signedMoney(roi.fiveYearNetDifference)}</strong></div>
            <div><span>10-year gross difference after training cost</span><strong>{signedMoney(roi.tenYearNetDifference)}</strong></div>
          </div>
        {:else if roiInputInvalid}
          <p class="career-roi-prompt" role="alert">Enter a current income from $0 to $1,000,000 and a training cost from $0 to $500,000.</p>
        {:else}
          <p class="career-roi-prompt">Enter both values to estimate the payback period and cumulative difference.</p>
        {/if}
      {:else}
        <p>Current BLS wage data is unavailable for this occupation, so the return estimator cannot calculate a wage difference yet.</p>
      {/if}
      <p class="fine-print">Simplified estimate only: it assumes the occupation's national median wage is reached immediately and remains unchanged. It does not account for taxes, debt interest, inflation, wage progression, time to find work, probability of completion or employment, benefits, or the earnings lost while studying. A negative result means the supplied wage estimate does not exceed your current income; it does not mean the career has no personal value.</p>
    </Card>
  </section>

  <Card padding="lg">
    <h2>Related career paths</h2>
    <p class="fine-print">Occupations grouped as related by O*NET. They may share skills or work activities, but their qualifications and day-to-day work can differ.</p>
    {#if data.career.relatedCareers.length}
      <div class="career-related-list">
        {#each data.career.relatedCareers as related (related.soc)}
          <a href={'/career-finder/' + related.onetCode}>
            <span><strong>{related.title}</strong><small>{related.soc}</small></span>
            <span class="career-related-metrics">{money(related.medianAnnualWage)} median · {percent(related.growthPercent)} growth</span>
          </a>
        {/each}
      </div>
    {:else}
      <p>Related occupation data is not available yet.</p>
    {/if}
  </Card>

  <Card padding="lg">
    <h2>Sources and data notes</h2>
    <p>Occupation descriptions, interest profiles, related careers, and example tasks: O*NET 31.0 database. The O*NET database is developed under the U.S. Department of Labor and is distributed under a Creative Commons Attribution 4.0 license.</p>
    <p>Education, wages, annual openings, and 2025–2035 projections: U.S. Bureau of Labor Statistics Occupational Projections and Characteristics. Pay data uses the published reference period {data.career.marketReferencePeriod ?? 'shown in the BLS release'}; projections are national estimates.</p>
    <p class="fine-print">O*NET: <a href={data.career.onetSourceUrl} target="_blank" rel="noopener noreferrer">Occupation profile</a> · BLS: <a href={data.career.blsSourceUrl} target="_blank" rel="noopener noreferrer">Projection data and methodology</a> · Data last fetched {data.career.marketFetchedAt ? new Date(data.career.marketFetchedAt).toLocaleString() : 'not yet available'} · Projection table published {data.career.marketPublishedAt ?? 'date unavailable'}.</p>
  </Card>
  <Dialog bind:open={learningResourceDeleteDialogOpen} title="Remove saved learning resource?" description="This removes the link and its notes from your personal career resources. It does not delete the external website or resource.">
    {#if pendingLearningResource}
      <p>Remove <strong>{pendingLearningResource.title}</strong> from this career guide?</p>
    {/if}
    <div class="job-actions">
      <button class="danger-button" type="button" onclick={confirmDeleteLearningResource} disabled={learningResourceDeleteBusy}>{learningResourceDeleteBusy ? 'Removing…' : 'Remove resource'}</button>
      <button class="secondary" type="button" onclick={() => { learningResourceDeleteDialogOpen = false; pendingLearningResource = null; }} disabled={learningResourceDeleteBusy}>Cancel</button>
    </div>
  </Dialog>
</main>

<style>
  .career-detail-page { display: grid; gap: 1.2rem; }
  .career-learning-steps { display: grid; gap: .85rem; list-style: none; padding: 0; }
  .career-learning-steps li { display: grid; grid-template-columns: 2rem minmax(0,1fr); gap: .75rem; align-items: start; }
  .career-learning-step-number { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; background: var(--mx-surface-muted); color: var(--mx-accent-strong); font-weight: 750; }
  .career-learning-steps p { margin: .25rem 0 0; color: var(--mx-muted); line-height: 1.55; }
  .career-resource-list, .career-market-source-grid { display: grid; gap: .6rem; }
  .career-resource-discovery { display: grid; gap: .75rem; margin: 1rem 0 1.2rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .8rem; }
  .career-resource-discovery h3 { margin: 0; }
  .career-resource-discovery-controls { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,2fr) auto; gap: .7rem; align-items: end; }
  .career-resource-discovery-controls label { display: grid; gap: .35rem; color: var(--mx-muted); font-size: .85rem; }
  .career-resource-discovery-controls input, .career-resource-discovery-controls select { width: 100%; min-width: 0; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .7rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-resource-consent { display: flex; align-items: flex-start; gap: .55rem; color: var(--mx-muted); font-size: .82rem; line-height: 1.45; }
  .career-resource-consent input { margin-top: .2rem; }
  .career-resource-provider-status { display: flex; flex-wrap: wrap; gap: .35rem .9rem; color: var(--mx-muted); font-size: .78rem; }
  .career-discovered-resources { margin-top: .25rem; }
  .career-resource-filters { display: grid; grid-template-columns: minmax(0,2fr) repeat(2,minmax(0,1fr)); gap: .65rem; margin: .8rem 0; }
  .career-resource-filters label { display: grid; gap: .35rem; color: var(--mx-muted); font-size: .85rem; }
  .career-resource-filters input, .career-resource-filters select { min-width: 0; width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .7rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-resource-card { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .6rem .9rem; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .7rem; }
  .career-resource-card > a { display: grid; gap: .3rem; min-width: 0; color: inherit; text-decoration: none; }
  .career-resource-card > a:hover strong { color: var(--mx-accent-strong); }
  .career-resource-card > button { grid-column: 2; grid-row: 1; align-self: start; }
  .career-resource-meta { display: grid; gap: .2rem; grid-column: 1; }
  .career-resource-access { display: inline-flex; width: fit-content; padding: .18rem .5rem; border: 1px solid var(--mx-border); border-radius: 999px; font-size: .75rem; font-weight: 700; }
  .career-resource-access.cost-free {
    border-color: color-mix(in srgb, var(--mx-success) 28%, var(--mx-border));
    background: var(--mx-success-soft);
    color: var(--mx-success);
  }
  .career-resource-access.cost-freemium {
    border-color: color-mix(in srgb, var(--mx-warning) 28%, var(--mx-border));
    background: var(--mx-warning-soft);
    color: var(--mx-warning);
  }
  .career-resource-access.cost-paid, .career-resource-access.cost-unknown { color: var(--mx-muted); }
  .career-hidden-recommendations { margin-top: 1rem; padding: .8rem; border: 1px dashed var(--mx-border); border-radius: .7rem; }
  .career-hidden-recommendations > summary { cursor: pointer; font-weight: 650; }
  .career-market-source-grid > a, .career-user-resource { display: grid; gap: .3rem; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .7rem; color: inherit; text-decoration: none; }
  .career-market-source-grid > a:hover { border-color: var(--mx-accent-strong); }
  .career-resource-list small, .career-market-source-grid span, .career-market-source-grid small, .career-user-resource small { color: var(--mx-muted); font-size: .82rem; line-height: 1.45; }
  .career-market-filter { display: grid; gap: .35rem; max-width: 24rem; color: var(--mx-muted); font-size: .85rem; }
  .career-market-filter select, .career-resource-form input, .career-resource-form select, .career-resource-form textarea { width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .7rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-market-source-grid { grid-template-columns: repeat(2,minmax(0,1fr)); margin-top: .8rem; }
  .career-resource-form { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .75rem; margin: 1rem 0; }
  .career-resource-form label { display: grid; gap: .35rem; color: var(--mx-muted); font-size: .85rem; }
  .career-resource-form label:last-of-type { grid-column: 1/-1; }
  .career-resource-form-actions { grid-column: 1/-1; }
  .career-resource-error { color: var(--mx-danger); }
  .career-resource-notice { color: var(--mx-success); }
  .career-user-resource-list { margin-top: 1rem; }
  .career-user-resource { grid-template-columns: minmax(0,1fr) auto auto; align-items: start; }
  .career-user-resource a { display: grid; gap: .25rem; min-width: 0; color: inherit; overflow-wrap: anywhere; }
  .career-user-resource p { margin: .25rem 0 0; color: var(--mx-muted); grid-column: 1/-1; }
  .career-user-resource button { grid-column: 3; grid-row: 1; }
  .career-taxonomy-notice { margin: 0 0 1.25rem; padding: .9rem 1rem; border: 1px solid var(--mx-border); border-radius: .65rem; color: var(--mx-muted); line-height: 1.5; }
  .career-detail-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .8rem; }
  .career-metric-number { display: block; margin: .45rem 0 .25rem; font-size: clamp(1.45rem, 2.3vw, 2rem); line-height: 1.15; font-variant-numeric: tabular-nums; }
  .career-fit-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-highlight-list, .career-task-list { display: grid; gap: .55rem; padding-left: 1.2rem; }
  .career-evidence-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 1.2rem; }
  .career-evidence-group { min-width: 0; }
  .career-evidence-group h3 { margin: 0 0 .55rem; font-size: .96rem; }
  .career-evidence-group ul { display: grid; gap: .45rem; margin: 0; padding: 0; list-style: none; }
  .career-evidence-group li { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .2rem .8rem; padding: .45rem 0; border-bottom: 1px solid var(--mx-border); font-size: .85rem; }
  .career-evidence-group li > span { min-width: 0; overflow-wrap: anywhere; }
  .career-evidence-group li > strong { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .career-evidence-group li > strong small { color: var(--mx-muted); font-weight: 400; }
  .career-evidence-confidence { grid-column: 1 / -1; color: var(--mx-muted); font-size: .74rem; }
  @media (max-width: 760px) { .career-evidence-grid { grid-template-columns: 1fr; } }
  .career-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; align-items: stretch; }
  .career-description { line-height: 1.7; }
  .career-task-list { margin-bottom: 1.2rem; }
  .career-entry-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin: 1.2rem 0; }
  .career-entry-grid > div { display: grid; gap: .45rem; padding: .9rem; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-entry-grid strong { line-height: 1.45; }
  .career-education-note { border-left: 3px solid var(--mx-accent); padding: .2rem 0 .2rem 1rem; margin-top: 1.2rem; }
  .career-education-note h3 { margin-top: 0; }
  .career-outlook-list, .career-roi-results { display: grid; gap: .75rem; margin: 1rem 0; }
  .career-outlook-list > div, .career-roi-results > div { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; border-bottom: 1px solid var(--mx-border); padding-bottom: .65rem; }
  .career-outlook-list span, .career-roi-results span { color: var(--mx-muted); }
  .career-outlook-list strong, .career-roi-results strong { text-align: right; font-variant-numeric: tabular-nums; }
  .career-roi-inputs { display: grid; gap: .8rem; margin: 1rem 0; }
  .career-roi-inputs label { display: grid; gap: .45rem; font-weight: 600; }
  .career-roi-prefix { position: relative; display: flex; align-items: center; }
  .career-roi-prefix > span { position: absolute; left: .8rem; color: var(--mx-muted); }
  .career-roi-prefix input { width: 100%; padding: .75rem .75rem .75rem 1.7rem; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-roi-results { padding: 1rem; border-radius: .75rem; background: var(--mx-surface-muted); }
  .career-roi-prompt, .career-data-notice { color: var(--mx-muted); }
  .career-related-list { display: grid; gap: .5rem; }
  .career-related-list > a { display: flex; justify-content: space-between; gap: 1rem; align-items: center; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .7rem; color: inherit; text-decoration: none; }
  .career-related-list > a:hover { border-color: var(--mx-accent-strong); }
  .career-related-list small { display: block; margin-top: .15rem; color: var(--mx-muted); }
  .career-related-metrics { color: var(--mx-muted); text-align: right; font-size: .85rem; white-space: nowrap; }
  .career-data-notice { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
  @media (max-width: 850px) { .career-detail-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .career-detail-grid { grid-template-columns: 1fr; } .career-market-source-grid { grid-template-columns: 1fr; } }
  @media (max-width: 850px) { .career-resource-discovery-controls { grid-template-columns: 1fr 1fr; } .career-resource-discovery-controls button { grid-column: 1/-1; } }
  @media (max-width: 600px) { .career-resource-form, .career-resource-filters, .career-resource-discovery-controls { grid-template-columns: 1fr; } .career-resource-card { grid-template-columns: 1fr; } .career-resource-card > button { grid-column: 1; grid-row: auto; } .career-user-resource { grid-template-columns: minmax(0,1fr) auto; } .career-user-resource button { grid-column: 2; grid-row: 2; } .career-resource-form { grid-template-columns: 1fr; } .career-entry-grid { grid-template-columns: 1fr; } .career-fit-heading { flex-direction: column; } .career-related-list > a { align-items: flex-start; flex-direction: column; } .career-related-metrics { white-space: normal; text-align: left; } }
</style>
