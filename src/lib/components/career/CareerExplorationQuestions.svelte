<script lang="ts">
  import { CAREER_RATING_LABELS } from '#lib/career-assessment.js';
  import {
    CAREER_EXPLORATION_OPTIONS,
    type CareerExplorationProfile,
    type CareerActivityOption,
    type CareerWorkMode
  } from '#lib/career-exploration.js';

  export let value: CareerExplorationProfile;
  export let activityOptions: CareerActivityOption[] = [];
  export let knowledgeOptions: CareerActivityOption[] = [];
  export let contextOptions: CareerActivityOption[] = [];

  type SingleField = 'stage' | 'environment' | 'collaboration' | 'pace' | 'investment' | 'timeline';

  function setSingle<K extends SingleField>(field: K, next: CareerExplorationProfile[K]) {
    value = { ...value, [field]: next } as CareerExplorationProfile;
  }

  function toggleWorkMode(option: CareerWorkMode, checked: boolean) {
    const next = checked
      ? [...value.workModes, option].slice(0, 3)
      : value.workModes.filter((item) => item !== option);
    value = { ...value, workModes: next };
  }

  function togglePriority(option: CareerExplorationProfile['priorities'][number], checked: boolean) {
    const next = checked
      ? [...value.priorities, option].slice(0, 3)
      : value.priorities.filter((item) => item !== option);
    value = { ...value, priorities: next };
  }

  function setActivityRating(id: string, rating: number) {
    value = { ...value, activityRatings: { ...(value.activityRatings ?? {}), [id]: rating } };
  }

  function setKnowledgeRating(id: string, rating: number) {
    value = { ...value, knowledgeRatings: { ...(value.knowledgeRatings ?? {}), [id]: rating } };
  }

  function setContextRating(id: string, rating: number) {
    value = { ...value, contextRatings: { ...(value.contextRatings ?? {}), [id]: rating } };
  }

  function clearContextRating(id: string) {
    const contextRatings = { ...(value.contextRatings ?? {}) };
    delete contextRatings[id];
    value = { ...value, contextRatings };
  }

  function clearKnowledgeRating(id: string) {
    const knowledgeRatings = { ...(value.knowledgeRatings ?? {}) };
    delete knowledgeRatings[id];
    value = { ...value, knowledgeRatings };
  }

  function clearActivityRating(id: string) {
    const activityRatings = { ...(value.activityRatings ?? {}) };
    delete activityRatings[id];
    value = { ...value, activityRatings };
  }

  function toggleDealbreaker(option: CareerExplorationProfile['dealbreakers'][number], checked: boolean) {
    const next = checked
      ? [...value.dealbreakers, option].slice(0, 4)
      : value.dealbreakers.filter((item) => item !== option);
    value = { ...value, dealbreakers: next };
  }
</script>

<section class="career-exploration-questions" aria-labelledby="career-exploration-heading">
  <div class="career-exploration-intro">
    <h3 id="career-exploration-heading">Build a more complete career decision profile</h3>
    <p>These questions look beyond interests: what a good workday feels like, what you need from work, and how much time or money you can invest. You can leave uncertain answers at their defaults. Your answers are saved with this assessment and inform the decision brief and task examples; they do not change O*NET scoring or the weighted career ranking.</p>
  </div>
  <label class="career-exploration-field">
    <span>Where are you in your career journey?</span>
    <select value={value.stage} onchange={(event) => setSingle('stage', event.currentTarget.value as CareerExplorationProfile['stage'])}>
      {#each CAREER_EXPLORATION_OPTIONS.stage as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
    </select>
  </label>
  <fieldset class="career-exploration-choice-group">
    <legend>Which kinds of work would you like to spend time doing?</legend>
    <p>Select up to three. Choose what sounds engaging, not what you already know how to do.</p>
    <div class="career-exploration-choice-grid">
      {#each CAREER_EXPLORATION_OPTIONS.workModes as option (option.value)}
        <label class="career-exploration-choice">
          <input type="checkbox" checked={value.workModes.includes(option.value)} disabled={!value.workModes.includes(option.value) && value.workModes.length >= 3} onchange={(event) => toggleWorkMode(option.value, event.currentTarget.checked)} />
          <span><strong>{option.label}</strong><small>{option.description}</small></span>
        </label>
      {/each}
    </div>
  </fieldset>
  <div class="career-exploration-select-grid">
    <label class="career-exploration-field">
      <span>What kind of setting sounds most appealing?</span>
      <select value={value.environment} onchange={(event) => setSingle('environment', event.currentTarget.value as CareerExplorationProfile['environment'])}>
        {#each CAREER_EXPLORATION_OPTIONS.environment as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
    </label>
    <label class="career-exploration-field">
      <span>How much interaction do you want in a typical workday?</span>
      <select value={value.collaboration} onchange={(event) => setSingle('collaboration', event.currentTarget.value as CareerExplorationProfile['collaboration'])}>
        {#each CAREER_EXPLORATION_OPTIONS.collaboration as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
    </label>
    <label class="career-exploration-field">
      <span>Which pace is most sustainable for you?</span>
      <select value={value.pace} onchange={(event) => setSingle('pace', event.currentTarget.value as CareerExplorationProfile['pace'])}>
        {#each CAREER_EXPLORATION_OPTIONS.pace as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
    </label>
    <label class="career-exploration-field">
      <span>How do you want to approach education and training?</span>
      <select value={value.investment} onchange={(event) => setSingle('investment', event.currentTarget.value as CareerExplorationProfile['investment'])}>
        {#each CAREER_EXPLORATION_OPTIONS.investment as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
    </label>
    <label class="career-exploration-field">
      <span>What preparation timeline could work?</span>
      <select value={value.timeline} onchange={(event) => setSingle('timeline', event.currentTarget.value as CareerExplorationProfile['timeline'])}>
        {#each CAREER_EXPLORATION_OPTIONS.timeline as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
    </label>
  </div>
  <fieldset class="career-exploration-choice-group">
    <legend>What would make a career worthwhile?</legend>
    <p>Choose up to three outcomes you would protect when comparing options.</p>
    <div class="career-exploration-check-list">
      {#each CAREER_EXPLORATION_OPTIONS.priorities as option (option.value)}
        <label><input type="checkbox" checked={value.priorities.includes(option.value)} disabled={!value.priorities.includes(option.value) && value.priorities.length >= 3} onchange={(event) => togglePriority(option.value, event.currentTarget.checked)} /><span>{option.label}</span></label>
      {/each}
    </div>
  </fieldset>
  <details class="career-exploration-activities">
    <summary>Rate detailed work activities{#if activityOptions.length} ({activityOptions.length}){/if}</summary>
    <p>These are real O*NET work activities, separate from the official 60-question interest instrument. Rate activities you would enjoy doing regularly. Rate unfamiliar activities as Unsure, not as disliked. At least three matching ratings are needed before Maxer can compare this signal with an occupation.</p>
    {#if activityOptions.length}
      <div class="career-activity-rating-list">
        {#each activityOptions as option (option.id)}
          <fieldset class="career-activity-rating">
            <legend>{option.label}</legend>
            <div class="career-activity-rating-options">
              {#each CAREER_RATING_LABELS as label, index (index)}
                <label>
                  <input
                    type="radio"
                    name={'career-activity-' + option.id}
                    value={index + 1}
                    checked={(value.activityRatings?.[option.id] ?? 0) === index + 1}
                    onchange={() => setActivityRating(option.id, index + 1)}
                  />
                  <span>{label}</span>
                </label>
              {/each}
            </div>
            {#if value.activityRatings?.[option.id] !== undefined}
              <button class="career-activity-clear" type="button" onclick={() => clearActivityRating(option.id)}>Clear rating</button>
            {/if}
          </fieldset>
        {/each}
      </div>
    {:else}
      <p>Detailed O*NET work activity data is not available yet. You can still complete the core assessment; Maxer will not infer a preference score from missing data.</p>
    {/if}
  </details>
  <details class="career-exploration-activities">
    <summary>Rate subjects and knowledge areas{#if knowledgeOptions.length} ({knowledgeOptions.length}){/if}</summary>
    <p>These are O*NET knowledge areas used in different occupations. Rate how much you would enjoy learning and applying each subject. This does not test what you already know or how capable you are.</p>
    {#if knowledgeOptions.length}
      <div class="career-activity-rating-list">
        {#each knowledgeOptions as option (option.id)}
          <fieldset class="career-activity-rating">
            <legend>{option.label}</legend>
            <div class="career-activity-rating-options">
              {#each CAREER_RATING_LABELS as label, index (index)}
                <label>
                  <input
                    type="radio"
                    name={'career-knowledge-' + option.id}
                    value={index + 1}
                    checked={(value.knowledgeRatings?.[option.id] ?? 0) === index + 1}
                    onchange={() => setKnowledgeRating(option.id, index + 1)}
                  />
                  <span>{label}</span>
                </label>
              {/each}
            </div>
            {#if value.knowledgeRatings?.[option.id] !== undefined}
              <button class="career-activity-clear" type="button" onclick={() => clearKnowledgeRating(option.id)}>Clear rating</button>
            {/if}
          </fieldset>
        {/each}
      </div>
    {:else}
      <p>Detailed O*NET knowledge data is not available yet. Maxer will not infer a knowledge preference score without occupation evidence.</p>
    {/if}
  </details>
  <details class="career-exploration-activities">
    <summary>Rate working conditions that matter to you{#if contextOptions.length} ({contextOptions.length}){/if}</summary>
    <p>These are O*NET working-condition descriptors, such as contact with others, time pressure, and exposure to conditions at work. Rate how much each condition would suit you. They describe occupation-level patterns, not the policy or environment of a particular employer.</p>
    {#if contextOptions.length}
      <div class="career-activity-rating-list">
        {#each contextOptions as option (option.id)}
          <fieldset class="career-activity-rating">
            <legend>{option.label}</legend>
            <div class="career-activity-rating-options">
              {#each CAREER_RATING_LABELS as label, index (index)}
                <label>
                  <input
                    type="radio"
                    name={'career-context-' + option.id}
                    value={index + 1}
                    checked={(value.contextRatings?.[option.id] ?? 0) === index + 1}
                    onchange={() => setContextRating(option.id, index + 1)}
                  />
                  <span>{label}</span>
                </label>
              {/each}
            </div>
            {#if value.contextRatings?.[option.id] !== undefined}
              <button class="career-activity-clear" type="button" onclick={() => clearContextRating(option.id)}>Clear rating</button>
            {/if}
          </fieldset>
        {/each}
      </div>
    {:else}
      <p>O*NET working-condition ratings are not available yet. Maxer will not infer a work-environment match from missing data.</p>
    {/if}
  </details>
  <fieldset class="career-exploration-choice-group">
    <legend>What would you strongly prefer to avoid?</legend>
    <p>Choose up to four. Leave blank if you are still open to different kinds of work.</p>
    <div class="career-exploration-check-list">
      {#each CAREER_EXPLORATION_OPTIONS.dealbreakers as option (option.value)}
        <label><input type="checkbox" checked={value.dealbreakers.includes(option.value)} disabled={!value.dealbreakers.includes(option.value) && value.dealbreakers.length >= 4} onchange={(event) => toggleDealbreaker(option.value, event.currentTarget.checked)} /><span>{option.label}</span></label>
      {/each}
    </div>
  </fieldset>
</section>

<style>
  .career-exploration-questions { display: grid; gap: 1rem; margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid var(--mx-border); }
  .career-exploration-intro h3 { margin: 0 0 .35rem; }
  .career-exploration-intro p, .career-exploration-choice-group > p { margin: 0; color: var(--mx-muted); font-size: .85rem; line-height: 1.5; }
  .career-exploration-field { display: grid; gap: .45rem; min-width: 0; }
  .career-exploration-field > span, .career-exploration-choice-group legend { font-weight: 650; }
  .career-exploration-field select { width: 100%; min-height: 44px; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); color: var(--mx-text); padding: .7rem; font-size: 16px; }
  .career-exploration-select-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .85rem; }
  .career-exploration-choice-group { display: grid; gap: .65rem; min-width: 0; border: 0; border-top: 1px solid var(--mx-border); padding: 1rem 0 0; margin: 0; }
  .career-exploration-choice-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .55rem; }
  .career-exploration-choice { display: flex; align-items: flex-start; gap: .65rem; padding: .75rem; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); cursor: pointer; }
  .career-exploration-choice input, .career-exploration-check-list input { width: 1rem; height: 1rem; margin: .2rem 0 0; accent-color: var(--mx-accent-strong); flex: 0 0 auto; }
  .career-exploration-choice span { display: grid; gap: .2rem; min-width: 0; }
  .career-exploration-choice strong { font-size: .85rem; }
  .career-exploration-choice small { color: var(--mx-muted); font-size: .78rem; line-height: 1.4; }
  .career-exploration-check-list { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .45rem .8rem; }
  .career-exploration-check-list label { display: flex; align-items: flex-start; gap: .55rem; min-height: 44px; font-size: .85rem; line-height: 1.4; cursor: pointer; }
  .career-exploration-choice input:focus-visible, .career-exploration-check-list input:focus-visible, .career-exploration-field select:focus-visible { outline: 2px solid var(--mx-accent-strong); outline-offset: 2px; }
  .career-exploration-activities { display: grid; gap: .8rem; border-top: 1px solid var(--mx-border); padding-top: 1rem; }
  .career-exploration-activities > summary { cursor: pointer; font-weight: 700; }
  .career-exploration-activities > p { margin: 0; color: var(--mx-muted); font-size: .85rem; line-height: 1.5; }
  .career-activity-rating-list { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .75rem; }
  .career-activity-rating { display: grid; gap: .5rem; min-width: 0; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .75rem; }
  .career-activity-rating legend { font-weight: 650; font-size: .86rem; }
  .career-activity-rating-options { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: .3rem; }
  .career-activity-rating-options label { display: grid; justify-items: center; gap: .25rem; min-width: 0; text-align: center; color: var(--mx-muted); font-size: .72rem; line-height: 1.25; }
  .career-activity-rating-options input { width: 1.1rem; height: 1.1rem; accent-color: var(--mx-accent-strong); }
  .career-activity-rating-options input:focus-visible { outline: 2px solid var(--mx-accent-strong); outline-offset: 2px; }
  .career-activity-clear { justify-self: start; min-height: 36px; border: 0; background: transparent; color: var(--mx-muted); text-decoration: underline; cursor: pointer; }

  @media (max-width: 760px) { .career-exploration-select-grid, .career-exploration-choice-grid, .career-exploration-check-list, .career-activity-rating-list { grid-template-columns: 1fr; } }
</style>
