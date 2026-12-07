<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { showToast } from '#lib/ui/toasts.js';

  export let data: PageData;

  type Round = PageData['preparation']['rounds'][number];
  type Story = PageData['preparation']['starStories'][number];
  type ReviewField = 'roleRelevance' | 'specificity' | 'clarity' | 'confidence';

  function createDraft(
    preparation: PageData['preparation'],
    questions: PageData['questionSuggestions']
  ): PageData['preparation'] {
    const initial = JSON.parse(JSON.stringify(preparation)) as PageData['preparation'];
    return {
      ...initial,
      answers: Object.fromEntries(questions.map((question) => [
        question.id,
        initial.answers[question.id] ?? {
          answer: '',
          practiced: false,
          selfReview: { roleRelevance: null, specificity: null, clarity: null, confidence: null, notes: '' }
        }
      ]))
    };
  }
  let activeApplicationId = data.application.id;
  let draft = createDraft(data.preparation, data.questionSuggestions);
  let selectedAchievementId = '';
  let questionsToAskText = draft.questionsToAsk.join('\n');
  let saving = false;
  let errorMessage = '';
  let notice = '';
  $: if (data.application.id !== activeApplicationId) {
    activeApplicationId = data.application.id;
    draft = createDraft(data.preparation, data.questionSuggestions);
    selectedAchievementId = '';
    questionsToAskText = draft.questionsToAsk.join('\n');
    errorMessage = '';
    notice = '';
  }

  $: answeredCount = data.questionSuggestions.filter((item) => Boolean(draft.answers[item.id]?.answer.trim())).length;
  $: practicedCount = data.questionSuggestions.filter((item) => draft.answers[item.id]?.practiced === true).length;
  $: checklistCount = Object.values(draft.checklist).filter(Boolean).length;
  $: storyCount = draft.starStories.filter((story) => story.situation.trim() && story.task.trim() && story.action.trim() && story.result.trim()).length;
  $: selfReviewedCount = data.questionSuggestions.filter((question) => (['roleRelevance', 'specificity', 'clarity', 'confidence'] as const).every((field) => draft.answers[question.id]?.selfReview[field] !== null && draft.answers[question.id]?.selfReview[field] !== undefined)).length;

  function toLocalDateTime(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function updateRoundDate(roundId: string, value: string): void {
    const scheduledAt = value ? new Date(value).toISOString() : null;
    draft.rounds = draft.rounds.map((round) => round.id === roundId ? { ...round, scheduledAt } : round);
  }

  function updateRound(roundId: string, patch: Partial<Round>): void {
    draft.rounds = draft.rounds.map((round) => round.id === roundId ? { ...round, ...patch } : round);
  }

  function addRound(): void {
    if (draft.rounds.length >= 8) return;
    draft.rounds = [...draft.rounds, {
      id: crypto.randomUUID(),
      name: 'Additional interview round',
      scheduledAt: null,
      format: 'unspecified',
      locationOrLink: '',
      interviewers: '',
      notes: ''
    }];
  }

  function removeRound(roundId: string): void {
    draft.rounds = draft.rounds.filter((round) => round.id !== roundId);
  }

  function updateAnswerReview(questionId: string, field: ReviewField, value: string): void {
    const answer = draft.answers[questionId];
    if (!answer) return;
    const rating = value === '' ? null : Number(value);
    draft.answers = {
      ...draft.answers,
      [questionId]: {
        ...answer,
        selfReview: { ...answer.selfReview, [field]: rating }
      }
    };
  }

  function addStory(): void {
    if (draft.starStories.length >= 8) return;
    draft.starStories = [...draft.starStories, {
      id: crypto.randomUUID(),
      title: '',
      situation: '',
      task: '',
      action: '',
      result: '',
      relatedRequirement: '',
      achievementId: null
    }];
  }

  function addAchievementStory(): void {
    if (draft.starStories.length >= 8) return;
    const achievement = data.achievements.find((item) => item.id === selectedAchievementId);
    if (!achievement) return;
    draft.starStories = [...draft.starStories, {
      id: crypto.randomUUID(),
      title: achievement.title,
      situation: achievement.context,
      task: '',
      action: achievement.action,
      result: achievement.result,
      relatedRequirement: achievement.skills.join(', ').slice(0, 240),
      achievementId: achievement.id
    }];
    selectedAchievementId = '';
  }

  function removeStory(storyId: string): void {
    draft.starStories = draft.starStories.filter((story) => story.id !== storyId);
  }

  function updateStory(storyId: string, patch: Partial<Story>): void {
    draft.starStories = draft.starStories.map((story) => story.id === storyId ? { ...story, ...patch } : story);
  }

  async function savePreparation(): Promise<void> {
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/applications/' + encodeURIComponent(data.application.id) + '/interview-preparation', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          questionsToAsk: questionsToAskText.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
        })
      });
      const result = await response.json() as { preparation?: PageData['preparation']; error?: string };
      if (!response.ok || !result.preparation) throw new Error(result.error ?? 'Interview preparation could not be saved.');
      draft = result.preparation;
      questionsToAskText = draft.questionsToAsk.join('\n');
      notice = 'Interview preparation saved to this application.';
      showToast(notice, { tone: 'success' });
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Interview preparation could not be saved.';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  <title>Interview Preparation · {data.application.title} · Maxer</title>
  <meta name="description" content="Prepare role-specific interview answers, STAR stories, interview details, and questions for the employer." />
</svelte:head>

<main class="content standalone interview-prep-page">
  <PageHeader
    title="Interview Preparation Studio"
    description="Prepare evidence-backed answers and interview details for this application. Your notes and practice answers remain in your local workspace."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/interview-prep"><Icon name="arrow_back" size={16} />Interview workspace</a>
      <a class="quiet-button" href="/applications">Applications</a>
      {#if data.application.postingUrl}
        <a class="quiet-button" href={data.application.postingUrl} target="_blank" rel="noopener noreferrer">Original posting <Icon name="open_in_new" size={14} /></a>
      {/if}
    </svelte:fragment>
  </PageHeader>

  <section class="panel interview-role-summary">
    <div>
      <p class="eyebrow">{data.application.status.replace(/_/g, ' ')}</p>
      <h2>{data.application.title}</h2>
      <p>{data.application.employerName} · {data.application.locationText ?? 'Location not disclosed'}</p>
    </div>
    <div class="interview-progress" aria-label="Preparation progress">
      <strong>{checklistCount}/7</strong>
      <span>Preparation checks</span>
      <small>{answeredCount} answers drafted · {practicedCount} practiced · {selfReviewedCount} self-reviewed · {storyCount} complete STAR stories</small>
    </div>
  </section>

  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}

  <section class="panel interview-prep-section" aria-labelledby="interview-logistics-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">01 · SCHEDULING</p>
        <h2 id="interview-logistics-title">Interview rounds and logistics</h2>
        <p>Record details confirmed by the employer. Scheduled rounds appear in Coming Up and the calendar export; the Maxer worker can send a local reminder within 24 hours. This does not change the application follow-up date.</p>
      </div>
      <Badge>{draft.rounds.length} round(s)</Badge>
    </div>
    {#each draft.rounds as round, index (round.id)}
      <article class="interview-round">
        <div class="interview-round-heading">
          <label>Round name<input maxlength="100" value={round.name} oninput={(event) => updateRound(round.id, { name: event.currentTarget.value })} /></label>
          <button class="quiet-button" type="button" onclick={() => removeRound(round.id)} disabled={draft.rounds.length <= 1}>Remove round</button>
        </div>
        <div class="interview-form-grid">
          <label>Interview date and time<input type="datetime-local" value={toLocalDateTime(round.scheduledAt)} onchange={(event) => updateRoundDate(round.id, event.currentTarget.value)} /></label>
          <label>Format
            <select value={round.format} onchange={(event) => updateRound(round.id, { format: event.currentTarget.value as Round['format'] })}>
              <option value="unspecified">Not confirmed</option>
              <option value="phone">Phone</option>
              <option value="video">Video</option>
              <option value="onsite">On-site</option>
              <option value="panel">Panel</option>
              <option value="technical">Technical / practical</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>Location or meeting link<input maxlength="1000" value={round.locationOrLink} oninput={(event) => updateRound(round.id, { locationOrLink: event.currentTarget.value })} placeholder="Address, room, or video meeting details" /></label>
          <label>Interviewers<input maxlength="1000" value={round.interviewers} oninput={(event) => updateRound(round.id, { interviewers: event.currentTarget.value })} placeholder="Names and roles, when confirmed" /></label>
        </div>
        <label>Round-specific notes<textarea rows="2" maxlength="3000" value={round.notes} oninput={(event) => updateRound(round.id, { notes: event.currentTarget.value })} placeholder="Agenda, expected topics, accessibility or travel notes…"></textarea></label>
      </article>
    {/each}
    <button class="secondary" type="button" onclick={addRound} disabled={draft.rounds.length >= 8}>Add interview round</button>
  </section>

  <section class="panel interview-prep-section" aria-labelledby="question-practice-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">02 · PRACTICE</p>
        <h2 id="question-practice-title">Role-specific question practice</h2>
        <p>Prompts are grounded in the saved job title and description. Draft answers in your own words; Maxer does not invent experience or claim that an answer is correct.</p>
      </div>
      <Badge>{answeredCount}/{data.questionSuggestions.length} drafted</Badge>
    </div>
    {#if data.questionSuggestions.length}
      <div class="interview-question-list">
        {#each data.questionSuggestions as question, index (question.id)}
          <article class="interview-question">
            <div class="interview-question-heading">
              <div><span class="interview-question-number">{index + 1}</span><strong>{question.prompt}</strong></div>
              <small>{question.source}</small>
            </div>
            <label>Practice answer
              <textarea rows="4" maxlength="5000" bind:value={draft.answers[question.id]!.answer} placeholder="Use a specific example. Explain your own contribution and the outcome…"></textarea>
            </label>
            <label class="check-option"><input type="checkbox" bind:checked={draft.answers[question.id]!.practiced} /> I have practiced this answer aloud.</label>
            <div class="interview-answer-review">
              <div class="interview-answer-review-heading">
                <strong>Self-review · rate your current answer</strong>
                <span>1 = needs work · 5 = strong</span>
              </div>
              <div class="interview-review-grid">
                <label>Role relevance
                  <select value={draft.answers[question.id]!.selfReview.roleRelevance?.toString() ?? ''} onchange={(event) => updateAnswerReview(question.id, 'roleRelevance', event.currentTarget.value)}>
                    <option value="">Not rated</option>
                    {#each [1,2,3,4,5] as score}<option value={score}>{score}</option>{/each}
                  </select>
                </label>
                <label>Specificity
                  <select value={draft.answers[question.id]!.selfReview.specificity?.toString() ?? ''} onchange={(event) => updateAnswerReview(question.id, 'specificity', event.currentTarget.value)}>
                    <option value="">Not rated</option>
                    {#each [1,2,3,4,5] as score}<option value={score}>{score}</option>{/each}
                  </select>
                </label>
                <label>Clarity
                  <select value={draft.answers[question.id]!.selfReview.clarity?.toString() ?? ''} onchange={(event) => updateAnswerReview(question.id, 'clarity', event.currentTarget.value)}>
                    <option value="">Not rated</option>
                    {#each [1,2,3,4,5] as score}<option value={score}>{score}</option>{/each}
                  </select>
                </label>
                <label>Confidence
                  <select value={draft.answers[question.id]!.selfReview.confidence?.toString() ?? ''} onchange={(event) => updateAnswerReview(question.id, 'confidence', event.currentTarget.value)}>
                    <option value="">Not rated</option>
                    {#each [1,2,3,4,5] as score}<option value={score}>{score}</option>{/each}
                  </select>
                </label>
              </div>
              <label>What would you improve on the next attempt?
                <textarea rows="2" maxlength="1000" bind:value={draft.answers[question.id]!.selfReview.notes} placeholder="Note missing detail, a clearer example, or a result you need to explain better."></textarea>
              </label>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="empty-hint">The saved posting does not contain enough detail to generate role-specific prompts. Add questions to your employer-question notes below.</p>
    {/if}
  </section>

  <section class="panel interview-prep-section" aria-labelledby="star-stories-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">03 · EVIDENCE</p>
        <h2 id="star-stories-title">Build STAR stories</h2>
        <p>Capture situation, task, action, and result separately. Use accurate examples from work, school, projects, volunteering, or other experience you can discuss honestly.</p>
      </div>
      <Badge>{storyCount} complete</Badge>
    </div>
    {#if data.confirmedStrengths.length}
      <div class="interview-strengths">
        <h3>Qualifications already found in your confirmed profile</h3>
        <p>These are existing match records, not guarantees that an interviewer will ask about them.</p>
        <div class="interview-strength-chips">
          {#each data.confirmedStrengths as strength}
            <span>{strength.requirement}<small>{strength.category.replaceAll('_', ' ')} · {Math.round(strength.confidence * 100)}% extraction confidence</small></span>
          {/each}
        </div>
      </div>
    {/if}
    {#if data.resumeEvidence.length}
      <details class="interview-evidence-details">
        <summary>Reviewed resume excerpts ({data.resumeEvidence.length})</summary>
        <p class="fine-print">These are exact excerpts from current, reviewed resume evidence. They can help you remember a real example but are not a complete STAR story by themselves.</p>
        {#each data.resumeEvidence as evidence}
          <blockquote>{evidence.snippetText}<small>Reviewed {new Date(evidence.reviewedAt).toLocaleDateString()}</small></blockquote>
        {/each}
      </details>
    {/if}
    {#if data.achievements.length}
      <div class="interview-achievement-import">
        <div>
          <strong>Start from a saved achievement</strong>
          <p>Import an existing record as a draft STAR story. Review the task and details before using it in an interview.</p>
        </div>
        <div class="interview-achievement-import-controls">
          <select bind:value={selectedAchievementId} aria-label="Choose achievement to turn into a STAR story">
            <option value="">Choose an achievement…</option>
            {#each data.achievements as achievement}
              <option value={achievement.id}>{achievement.title}</option>
            {/each}
          </select>
          <button class="secondary" type="button" onclick={addAchievementStory} disabled={!selectedAchievementId || draft.starStories.length >= 8}>Use as STAR story</button>
        </div>
      </div>
    {:else}
      <p class="fine-print">Build a reusable achievement first in the <a href="/achievements">Achievement Library</a>, then import it here as a STAR story.</p>
    {/if}
    {#each draft.starStories as story, index (story.id)}
      <article class="interview-story">
        <div class="interview-round-heading">
          <label>Story title<input maxlength="160" value={story.title} oninput={(event) => updateStory(story.id, { title: event.currentTarget.value })} placeholder={'Example ' + (index + 1) + ': Solved a customer issue'} /></label>
          <button class="quiet-button" type="button" onclick={() => removeStory(story.id)}>Remove story</button>
        </div>
        <label>Situation · What was happening?<textarea rows="2" maxlength="3000" value={story.situation} oninput={(event) => updateStory(story.id, { situation: event.currentTarget.value })}></textarea></label>
        <label>Task · What were you responsible for?<textarea rows="2" maxlength="2000" value={story.task} oninput={(event) => updateStory(story.id, { task: event.currentTarget.value })}></textarea></label>
        <label>Action · What did you personally do?<textarea rows="3" maxlength="4000" value={story.action} oninput={(event) => updateStory(story.id, { action: event.currentTarget.value })}></textarea></label>
        <label>Result · What changed? Include measurable outcomes only when you can support them.<textarea rows="2" maxlength="3000" value={story.result} oninput={(event) => updateStory(story.id, { result: event.currentTarget.value })}></textarea></label>
        {#if story.achievementId}
          <p class="interview-linked-achievement">Imported from your Achievement Library. Check that the example is accurate and add your specific responsibility to the Task field.</p>
        {/if}
        <label>Related job requirement<input maxlength="240" value={story.relatedRequirement} oninput={(event) => updateStory(story.id, { relatedRequirement: event.currentTarget.value })} placeholder="Optional: connect this story to a role requirement" /></label>
      </article>
    {/each}
    <button class="secondary" type="button" onclick={addStory} disabled={draft.starStories.length >= 8}>Add STAR story</button>
  </section>

  <section class="panel interview-prep-section" aria-labelledby="employer-questions-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">04 · YOUR QUESTIONS</p>
        <h2 id="employer-questions-title">Questions to ask the employer</h2>
        <p>Prepare questions about expectations and working conditions. Confirm important claims with the interviewer rather than relying on assumptions in the posting.</p>
      </div>
    </div>
    <label>One question per line<textarea rows="6" maxlength="6000" bind:value={questionsToAskText} placeholder={'What would success look like in the first 90 days?\nHow is training structured for this role?\nWhat are the next steps and expected timeline?'}></textarea></label>
  </section>

  <section class="panel interview-prep-section" aria-labelledby="prep-checklist-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">05 · FINAL CHECK</p>
        <h2 id="prep-checklist-title">Preparation checklist</h2>
        <p>Check each item only after you have completed it. These are personal reminders and do not change application status or submission permissions.</p>
      </div>
      <Badge>{checklistCount}/7 done</Badge>
    </div>
    <div class="interview-checklist">
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.researchedEmployer} /> Review the employer’s official website and role context.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.reviewedJobDescription} /> Review the full job description and confirm requirements.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.preparedExamples} /> Prepare relevant examples and STAR stories.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.practicedAnswers} /> Practice answers aloud without memorizing a script.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.preparedQuestions} /> Choose questions to ask the interviewer.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.confirmedInterviewDetails} /> Confirm date, time, time zone, format, and interviewer details.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.checklist.testedTravelOrTechnology} /> Check travel plans or test video, audio, and network setup.</label>
    </div>
  </section>

  <section class="panel interview-prep-section" aria-labelledby="interview-debrief-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">06 · AFTER THE INTERVIEW</p>
        <h2 id="interview-debrief-title">Interview debrief and follow-up</h2>
        <p>Capture details soon after the conversation. Separate what the interviewer actually said from your interpretation or assumptions.</p>
      </div>
    </div>
    <label>Overall impression
      <textarea rows="2" maxlength="1500" bind:value={draft.debrief.overallImpression} placeholder="How did the conversation go? What did you learn about the role and team?"></textarea>
    </label>
    <div class="interview-form-grid">
      <label>Strongest moment
        <textarea rows="3" maxlength="1500" bind:value={draft.debrief.strongestMoment} placeholder="Which answer or example landed well?"></textarea>
      </label>
      <label>Challenging questions
        <textarea rows="3" maxlength="1500" bind:value={draft.debrief.challengingQuestions} placeholder="Which questions were difficult or unexpected?"></textarea>
      </label>
      <label>What to improve
        <textarea rows="3" maxlength="1500" bind:value={draft.debrief.improvements} placeholder="What would you prepare differently for the next round?"></textarea>
      </label>
      <label>Follow-up actions
        <textarea rows="3" maxlength="1500" bind:value={draft.debrief.followUpActions} placeholder="Record promised materials, names, dates, and next steps. Add confirmed dates to Coming Up."></textarea>
      </label>
    </div>
  </section>

  <section class="panel interview-prep-section" aria-labelledby="interview-notes-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">07 · PRIVATE NOTES</p>
        <h2 id="interview-notes-title">Preparation notes</h2>
        <p>Personal reminders, topics to clarify, and details to revisit after the conversation.</p>
      </div>
    </div>
    <label>Notes<textarea rows="5" maxlength="5000" bind:value={draft.notes} placeholder="What do you want to remember before or after the interview?"></textarea></label>
    <div class="interview-save-row">
      <span class="fine-print">Saved with this application · included in workspace export · removed when workspace data is deleted</span>
      <button class="primary" type="button" onclick={savePreparation} disabled={saving}>{saving ? 'Saving…' : 'Save interview preparation'}</button>
    </div>
  </section>

  {#if data.history.length}
    <section class="panel interview-history">
      <h2>Application history</h2>
      <ol>
        {#each data.history as event}
          <li><span>{event.fromStatus ? event.fromStatus.replace(/_/g, ' ') : 'Created'} → {event.toStatus.replace(/_/g, ' ')}</span><time>{new Date(event.occurredAt).toLocaleString()}</time></li>
        {/each}
      </ol>
    </section>
  {/if}
</main>

<style>
  .interview-prep-page { display: grid; gap: 15px; }
  .interview-role-summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .interview-role-summary h2 { margin: 2px 0 4px; font-size: 20px; }
  .interview-role-summary p:not(.eyebrow) { margin: 0; color: var(--mx-muted); font-size: 12px; }
  .interview-progress { display: grid; min-width: 185px; gap: 3px; text-align: right; }
  .interview-progress strong { font-size: 24px; font-variant-numeric: tabular-nums; }
  .interview-progress span { font-size: 11px; font-weight: 650; }
  .interview-progress small { color: var(--mx-muted); font-size: 10px; }
  .interview-prep-section { display: grid; gap: 13px; }
  .section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .section-heading h2 { margin: 2px 0 5px; font-size: 17px; }
  .section-heading p:not(.eyebrow) { margin: 0; max-width: 760px; color: var(--mx-muted); font-size: 11px; line-height: 1.55; }
  .interview-round, .interview-question, .interview-story { display: grid; gap: 10px; padding: 13px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface-raised, var(--mx-surface)); }
  .interview-round-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
  .interview-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
  .interview-question-list { display: grid; gap: 10px; }
  .interview-answer-review { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--mx-border); border-radius: 9px; }
  .interview-answer-review-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  .interview-answer-review-heading strong { font-size: 10px; }
  .interview-answer-review-heading span { color: var(--mx-muted); font-size: 9px; }
  .interview-review-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 8px; }
  .interview-review-grid label { display: grid; gap: 4px; font-size: 9px; }
  .interview-review-grid select { min-width: 0; }
  .interview-achievement-import { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .interview-achievement-import strong { font-size: 11px; }
  .interview-achievement-import p { margin: 3px 0 0; color: var(--mx-muted); font-size: 10px; }
  .interview-achievement-import-controls { display: flex; gap: 8px; }
  .interview-achievement-import-controls select { flex: 1; min-width: 0; }
  .interview-linked-achievement { margin: 0; color: var(--mx-muted); font-size: 10px; }
  .interview-question-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .interview-question-heading > div { display: flex; align-items: flex-start; gap: 8px; }
  .interview-question-heading strong { font-size: 12px; line-height: 1.5; }
  .interview-question-heading small { flex: 0 0 auto; color: var(--mx-muted); font-size: 9px; }
  .interview-question-number { display: grid; flex: 0 0 23px; place-items: center; width: 23px; height: 23px; border: 1px solid var(--mx-border); border-radius: 7px; font-size: 10px; font-weight: 700; }
  .interview-strengths { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--mx-border); border-radius: 11px; }
  .interview-strengths h3 { margin: 0; font-size: 12px; }
  .interview-strengths p { margin: 0; color: var(--mx-muted); font-size: 10px; }
  .interview-strength-chips { display: flex; flex-wrap: wrap; gap: 7px; }
  .interview-strength-chips span { display: grid; gap: 2px; padding: 7px 9px; border: 1px solid var(--mx-border); border-radius: 8px; font-size: 10px; }
  .interview-strength-chips small { color: var(--mx-muted); font-size: 9px; }
  .interview-evidence-details { border: 1px solid var(--mx-border); border-radius: 10px; padding: 10px; }
  .interview-evidence-details summary { cursor: pointer; font-size: 11px; font-weight: 650; }
  .interview-evidence-details blockquote { display: grid; gap: 4px; margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--mx-border); color: var(--mx-text); font-size: 10px; }
  .interview-evidence-details blockquote small { color: var(--mx-muted); font-size: 9px; }
  .interview-checklist { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 14px; }
  .interview-checklist :global(.check-option) { align-items: flex-start; }
  .interview-save-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 12px; border-top: 1px solid var(--mx-border); }
  .interview-history h2 { margin: 0; font-size: 14px; }
  .interview-history ol { display: grid; gap: 7px; margin: 10px 0 0; padding-left: 20px; }
  .interview-history li { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 5px 12px; font-size: 10px; }
  .interview-history time { color: var(--mx-muted); }
  @media (max-width: 700px) {
    .interview-role-summary { align-items: flex-start; flex-direction: column; }
    .interview-progress { text-align: left; }
    .interview-form-grid, .interview-checklist, .interview-review-grid { grid-template-columns: minmax(0, 1fr); }
    .interview-achievement-import-controls { flex-direction: column; }
    .interview-save-row { align-items: stretch; flex-direction: column; }
    .interview-save-row button { width: 100%; }
  }
  @media (max-width: 460px) {
    .interview-round-heading, .interview-question-heading { align-items: stretch; flex-direction: column; }
  }
</style>
