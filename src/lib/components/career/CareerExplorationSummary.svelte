<script lang="ts">
  import { CAREER_EXPLORATION_OPTIONS, type CareerExplorationProfile } from '#lib/career-exploration.js';
  export let profile: CareerExplorationProfile | undefined;
  export let activityOptions: Array<{ id: string; label: string }> = [];
  export let knowledgeOptions: Array<{ id: string; label: string }> = [];
  export let contextOptions: Array<{ id: string; label: string }> = [];

  const dealbreakerQuestions: Record<CareerExplorationProfile['dealbreakers'][number], string> = {
    'night-shifts': 'Confirm typical shift patterns, on-call expectations, and schedule changes.',
    'physical-demand': 'Review the physical requirements and, if possible, observe or try representative tasks.',
    'high-stress': 'Ask about workload, emergency frequency, staffing, and support during difficult periods.',
    'frequent-travel': 'Confirm the expected travel frequency, overnight stays, and notice given for trips.',
    'customer-facing': 'Find out how much of a typical day involves customers, patients, or the public.',
    'desk-bound': 'Check how much of the day is seated, screen-based, or spent moving between locations.',
    'repetitive': 'Ask to see a realistic week of tasks and how much the work changes over time.',
    'income-uncertainty': 'Verify guaranteed base pay, variable compensation, and how often workers reach advertised earnings.'
  };

  function label(options: readonly { value: string; label: string }[], value: string) {
    return options.find((option) => option.value === value)?.label ?? value;
  }

  function trainingGuidance(value: CareerExplorationProfile) {
    switch (value.investment) {
      case 'low-cost':
        return 'Compare public colleges, short credentials, apprenticeships, and employer-sponsored routes before paying for a private program. Include fees, materials, and time away from paid work.';
      case 'earn-while-learn':
        return 'Prioritize paid apprenticeships, trainee roles, employer-funded credentials, and programs that let you earn while building experience.';
      case 'degree-open':
        return 'For degree paths, verify accreditation, total cost, completion rates, required prerequisites, and the actual entry requirements for the occupations you are considering.';
      default:
        return 'Compare degree, certificate, apprenticeship, and employer-training routes using total cost, time to entry, completion requirements, and credible job outcomes.';
    }
  }
</script>

{#if profile}
  <section class="career-exploration-summary" aria-labelledby="career-exploration-summary-title">
    <div>
      <h3 id="career-exploration-summary-title">Your career decision profile</h3>
      <p>These are the conditions and trade-offs you want to investigate. They help turn a broad list into questions you can validate through real tasks, conversations, and training research.</p>
    </div>
    <dl>
      <div><dt>Career stage</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.stage, profile.stage)}</dd></div>
      <div><dt>Work that interests you</dt><dd>{profile.workModes.length ? profile.workModes.map((item) => label(CAREER_EXPLORATION_OPTIONS.workModes, item)).join(' · ') : 'Still exploring'}</dd></div>
      <div><dt>Setting</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.environment, profile.environment)}</dd></div>
      <div><dt>Interaction</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.collaboration, profile.collaboration)}</dd></div>
      <div><dt>Work pace</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.pace, profile.pace)}</dd></div>
      <div><dt>Top outcomes</dt><dd>{profile.priorities.length ? profile.priorities.map((item) => label(CAREER_EXPLORATION_OPTIONS.priorities, item)).join(' · ') : 'Not ranked yet'}</dd></div>
      <div><dt>Training approach</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.investment, profile.investment)}</dd></div>
      <div><dt>Preparation timeline</dt><dd>{label(CAREER_EXPLORATION_OPTIONS.timeline, profile.timeline)}</dd></div>
      <div><dt>Detailed activity ratings</dt><dd>{Object.keys(profile.activityRatings ?? {}).length} of {activityOptions.length || 41} activities rated</dd></div>
      <div><dt>Knowledge areas rated</dt><dd>{Object.keys(profile.knowledgeRatings ?? {}).length} of {knowledgeOptions.length || 33} areas rated</dd></div>
      <div><dt>Working conditions rated</dt><dd>{Object.keys(profile.contextRatings ?? {}).length} of {contextOptions.length || 57} conditions rated</dd></div>
      <div><dt>Prefer to avoid</dt><dd>{profile.dealbreakers.length ? profile.dealbreakers.map((item) => label(CAREER_EXPLORATION_OPTIONS.dealbreakers, item)).join(' · ') : 'No dealbreakers specified'}</dd></div>
    </dl>
    {#if Object.keys(profile.activityRatings ?? {}).length}
      <div class="career-activity-profile-summary">
        <h4>Activities you rated</h4>
        <ul>{#each Object.entries(profile.activityRatings ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 5) as item (item[0])}<li><span>{activityOptions.find((option) => option.id === item[0])?.label ?? item[0]}</span><strong>{['', 'Strongly dislike', 'Dislike', 'Unsure', 'Like', 'Strongly like'][item[1]]}</strong></li>{/each}</ul>
        <p>Activity similarity is calculated separately from your O*NET interest result and only when enough matching occupation ratings are available.</p>
      </div>
    {/if}
    {#if Object.keys(profile.knowledgeRatings ?? {}).length}
      <div class="career-activity-profile-summary">
        <h4>Subjects and knowledge areas you prefer</h4>
        <ul>{#each Object.entries(profile.knowledgeRatings ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 5) as item (item[0])}<li><span>{knowledgeOptions.find((option) => option.id === item[0])?.label ?? item[0]}</span><strong>{['', 'Strongly dislike', 'Dislike', 'Unsure', 'Like', 'Strongly like'][item[1]]}</strong></li>{/each}</ul>
        <p>Knowledge similarity compares preferences with O*NET occupational importance ratings. It does not represent existing knowledge, qualifications, or ability.</p>
      </div>
    {/if}
    {#if Object.keys(profile.contextRatings ?? {}).length}
      <div class="career-activity-profile-summary">
        <h4>Working conditions you prefer</h4>
        <ul>{#each Object.entries(profile.contextRatings ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 5) as item (item[0])}<li><span>{contextOptions.find((option) => option.id === item[0])?.label ?? item[0]}</span><strong>{['', 'Strongly dislike', 'Dislike', 'Unsure', 'Like', 'Strongly like'][item[1]]}</strong></li>{/each}</ul>
        <p>Context alignment compares selected preferences with O*NET occupation-level importance ratings. It does not confirm the conditions at a specific workplace.</p>
      </div>
    {/if}
    <div class="career-investment-guidance">
      <h4>Compare the training route before paying for it</h4>
      <p>{trainingGuidance(profile)}</p>
    </div>
    {#if profile.dealbreakers.length}
      <div class="career-validation-checklist">
        <h4>Validate these conditions before investing</h4>
        <ul>{#each profile.dealbreakers as item (item)}<li>{dealbreakerQuestions[item]}</li>{/each}</ul>
      </div>
    {/if}
    <p class="fine-print">This decision profile is not a psychometric score and does not change the weighted career ranking. Maxer does not treat an unanswered preference as a mismatch or claim that a career meets a constraint without supporting occupation data.</p>
  </section>
{/if}

<style>
  .career-exploration-summary { display: grid; gap: .8rem; padding: 1.1rem 0; border-top: 1px solid var(--mx-border); }
  .career-exploration-summary h3 { margin: 0 0 .3rem; }
  .career-exploration-summary h4 { margin: 0 0 .25rem; font-size: .88rem; }
  .career-exploration-summary p { margin: 0; color: var(--mx-muted); line-height: 1.5; }
  .career-exploration-summary dl { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .7rem 1.2rem; margin: 0; }
  .career-exploration-summary dl > div { display: grid; gap: .15rem; min-width: 0; }
  .career-exploration-summary dt { color: var(--mx-muted); font-size: .78rem; font-weight: 650; }
  .career-exploration-summary dd { margin: 0; font-size: .88rem; overflow-wrap: anywhere; }
  .career-activity-profile-summary { display: grid; gap: .4rem; padding-top: .8rem; border-top: 1px solid var(--mx-border); }
  .career-activity-profile-summary h4 { margin: 0; }
  .career-activity-profile-summary ul { display: grid; gap: .35rem; margin: 0; padding: 0; list-style: none; }
  .career-activity-profile-summary li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem; font-size: .84rem; }
  .career-activity-profile-summary li strong { color: var(--mx-muted); font-weight: 600; }
  .career-investment-guidance, .career-validation-checklist { display: grid; gap: .35rem; padding-top: .8rem; border-top: 1px solid var(--mx-border); }
  .career-validation-checklist ul { display: grid; gap: .35rem; margin: 0; padding-left: 1.1rem; color: var(--mx-muted); font-size: .84rem; line-height: 1.5; }
  @media (max-width: 760px) { .career-exploration-summary dl { grid-template-columns: 1fr; } }
</style>
