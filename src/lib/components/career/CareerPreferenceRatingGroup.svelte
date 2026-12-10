<script lang="ts">
  import { CAREER_RATING_LABELS } from '#lib/career-assessment.js';
  import type { CareerActivityOption } from '#lib/career-exploration.js';

  export let title: string;
  export let description: string;
  export let emptyMessage: string;
  export let namePrefix: string;
  export let options: CareerActivityOption[] = [];
  export let ratings: Record<string, number>;
  export let onRate: (id: string, rating: number) => void;
  export let onClear: (id: string) => void;
</script>

<details class="career-preference-rating-group">
  <summary>{title}{#if options.length} ({options.length}){/if}</summary>
  <p>{description}</p>
  {#if options.length}
    <div class="career-preference-rating-list">
      {#each options as option (option.id)}
        <fieldset class="career-preference-rating">
          <legend>{option.label}</legend>
          <div class="career-preference-rating-options">
            {#each CAREER_RATING_LABELS as label, index (index)}
              <label>
                <input
                  type="radio"
                  name={namePrefix + '-' + option.id}
                  value={index + 1}
                  checked={(ratings[option.id] ?? 0) === index + 1}
                  onchange={() => onRate(option.id, index + 1)}
                />
                <span>{label}</span>
              </label>
            {/each}
          </div>
          {#if ratings[option.id] !== undefined}
            <button class="career-preference-rating-clear" type="button" onclick={() => onClear(option.id)}>Clear rating</button>
          {/if}
        </fieldset>
      {/each}
    </div>
  {:else}
    <p>{emptyMessage}</p>
  {/if}
</details>

<style>
  .career-preference-rating-group { display: grid; gap: .8rem; border-top: 1px solid var(--mx-border); padding-top: 1rem; }
  .career-preference-rating-group > summary { cursor: pointer; font-weight: 700; }
  .career-preference-rating-group > p { margin: 0; color: var(--mx-muted); font-size: .85rem; line-height: 1.5; }
  .career-preference-rating-list { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .75rem; }
  .career-preference-rating { display: grid; gap: .5rem; min-width: 0; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .75rem; }
  .career-preference-rating legend { font-weight: 650; font-size: .86rem; }
  .career-preference-rating-options { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: .3rem; }
  .career-preference-rating-options label { display: grid; justify-items: center; gap: .25rem; min-width: 0; text-align: center; color: var(--mx-muted); font-size: .72rem; line-height: 1.25; }
  .career-preference-rating-options input { width: 1.1rem; height: 1.1rem; accent-color: var(--mx-accent-strong); }
  .career-preference-rating-options input:focus-visible { outline: 2px solid var(--mx-accent-strong); outline-offset: 2px; }
  .career-preference-rating-clear { justify-self: start; min-height: 36px; border: 0; background: transparent; color: var(--mx-muted); text-decoration: underline; cursor: pointer; }
  @media (max-width: 760px) { .career-preference-rating-list { grid-template-columns: 1fr; } }
</style>
