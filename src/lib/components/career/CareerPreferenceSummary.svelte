<script lang="ts">
  import type { CareerActivityOption } from '#lib/career-exploration.js';

  export let title: string;
  export let ratings: Record<string, number>;
  export let options: CareerActivityOption[] = [];
  export let description: string;
  const ratingLabels = ['', 'Strongly dislike', 'Dislike', 'Unsure', 'Like', 'Strongly like'] as const;
</script>

<section class="career-preference-summary">
  <h4>{title}</h4>
  <ul>
    {#each Object.entries(ratings).toSorted((left, right) => right[1] - left[1]).slice(0, 5) as [id, rating] (id)}
      <li>
        <span>{options.find((option) => option.id === id)?.label ?? id}</span>
        <strong>{ratingLabels[rating] ?? 'Unrated'}</strong>
      </li>
    {/each}
  </ul>
  <p>{description}</p>
</section>

<style>
  .career-preference-summary { display: grid; gap: .4rem; padding-top: .8rem; border-top: 1px solid var(--mx-border); }
  .career-preference-summary h4 { margin: 0; }
  .career-preference-summary ul { display: grid; gap: .35rem; margin: 0; padding: 0; list-style: none; }
  .career-preference-summary li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem; font-size: .84rem; }
  .career-preference-summary li strong { color: var(--mx-muted); font-weight: 600; }
  .career-preference-summary p { margin: 0; color: var(--mx-muted); line-height: 1.5; }
</style>
