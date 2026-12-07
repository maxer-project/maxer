import { createHash } from 'node:crypto';
import { parseJobContent } from '#lib/job-content.js';
import { listResumeEvidenceSnippets } from './resume-preparation.js';
import { getDatabase } from './db/index.js';

export type InterviewFormat = 'unspecified' | 'phone' | 'video' | 'onsite' | 'panel' | 'technical' | 'other';

export interface InterviewRound {
  id: string;
  name: string;
  scheduledAt: string | null;
  format: InterviewFormat;
  locationOrLink: string;
  interviewers: string;
  notes: string;
}

interface InterviewStarStory {
  id: string;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  relatedRequirement: string;
  achievementId: string | null;
}

interface InterviewAnswerSelfReview {
  roleRelevance: number | null;
  specificity: number | null;
  clarity: number | null;
  confidence: number | null;
  notes: string;
}

interface InterviewQuestionAnswer {
  answer: string;
  practiced: boolean;
  selfReview: InterviewAnswerSelfReview;
}

interface InterviewDebrief {
  overallImpression: string;
  strongestMoment: string;
  challengingQuestions: string;
  improvements: string;
  followUpActions: string;
}

interface InterviewPreparationChecklist {
  researchedEmployer: boolean;
  reviewedJobDescription: boolean;
  preparedExamples: boolean;
  practicedAnswers: boolean;
  preparedQuestions: boolean;
  confirmedInterviewDetails: boolean;
  testedTravelOrTechnology: boolean;
}

export interface InterviewPreparation {
  rounds: InterviewRound[];
  answers: Record<string, InterviewQuestionAnswer>;
  questionsToAsk: string[];
  starStories: InterviewStarStory[];
  checklist: InterviewPreparationChecklist;
  debrief: InterviewDebrief;
  notes: string;
}

export interface InterviewQuestionSuggestion {
  id: string;
  prompt: string;
  source: string;
}

export interface InterviewWorkspaceSummary {
  application: {
    id: string;
    status: string;
    updatedAt: string;
    title: string;
    employerName: string;
    locationText: string | null;
    descriptionText: string | null;
    postingUrl: string | null;
  };
  rounds: InterviewRound[];
  nextRound: InterviewRound | null;
  questionCount: number;
  answeredCount: number;
  practicedCount: number;
  selfReviewedCount: number;
  questionsToAskCount: number;
  completedStoryCount: number;
  checklistCompleted: number;
  checklistTotal: number;
  hasPreparation: boolean;
}

export interface InterviewPreparationStudio {
  application: {
    id: string;
    status: string;
    appliedAt: string | null;
    followUpAt: string | null;
    updatedAt: string;
    title: string;
    employerName: string;
    locationText: string | null;
    descriptionText: string | null;
    postingUrl: string | null;
  };
  preparation: InterviewPreparation;
  questionSuggestions: InterviewQuestionSuggestion[];
  confirmedStrengths: Array<{ requirement: string; category: string; confidence: number }>;
  resumeEvidence: Array<{ id: string; snippetText: string; reviewedAt: string }>;
  history: Array<{ fromStatus: string | null; toStatus: string; occurredAt: string }>;
  updatedAt: string | null;
}

export class InterviewPreparationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'InterviewPreparationError';
  }
}

const EMPTY_INTERVIEW_CHECKLIST: InterviewPreparationChecklist = {
  researchedEmployer: false,
  reviewedJobDescription: false,
  preparedExamples: false,
  practicedAnswers: false,
  preparedQuestions: false,
  confirmedInterviewDetails: false,
  testedTravelOrTechnology: false
};

function createEmptyInterviewPreparation(): InterviewPreparation {
  return {
    rounds: [{
      id: 'round-default',
      name: 'Interview',
      scheduledAt: null,
      format: 'unspecified',
      locationOrLink: '',
      interviewers: '',
      notes: ''
    }],
    answers: {},
    questionsToAsk: [],
    starStories: [],
    checklist: { ...EMPTY_INTERVIEW_CHECKLIST },
    debrief: { overallImpression: '', strongestMoment: '', challengingQuestions: '', improvements: '', followUpActions: '' },
    notes: ''
  };
}

function boundedString(value: unknown, maximum: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maximum) : '';
}

function parseStringList(value: unknown, maximumItems: number, maximumLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  for (const item of value) {
    const text = boundedString(item, maximumLength);
    if (!text || output.some((existing) => existing.toLocaleLowerCase('en-US') === text.toLocaleLowerCase('en-US'))) continue;
    output.push(text);
    if (output.length >= maximumItems) break;
  }
  return output;
}

function parseRound(value: unknown, index: number): InterviewRound | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const formats: InterviewFormat[] = ['unspecified', 'phone', 'video', 'onsite', 'panel', 'technical', 'other'];
  const scheduledAt = typeof item.scheduledAt === 'string' && Number.isFinite(Date.parse(item.scheduledAt))
    ? new Date(item.scheduledAt).toISOString()
    : null;
  return {
    id: /^[a-zA-Z0-9-]{1,80}$/.test(String(item.id ?? '')) ? String(item.id) : 'round-' + (index + 1),
    name: boundedString(item.name, 100) || 'Interview round ' + (index + 1),
    scheduledAt,
    format: formats.includes(item.format as InterviewFormat) ? item.format as InterviewFormat : 'unspecified',
    locationOrLink: boundedString(item.locationOrLink, 1000),
    interviewers: boundedString(item.interviewers, 1000),
    notes: boundedString(item.notes, 3000)
  };
}

function parseStarStory(value: unknown, index: number): InterviewStarStory | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  return {
    id: /^[a-zA-Z0-9-]{1,80}$/.test(String(item.id ?? '')) ? String(item.id) : 'story-' + (index + 1),
    title: boundedString(item.title, 160),
    situation: boundedString(item.situation, 3000),
    task: boundedString(item.task, 2000),
    action: boundedString(item.action, 4000),
    result: boundedString(item.result, 3000),
    relatedRequirement: boundedString(item.relatedRequirement, 240),
    achievementId: /^[0-9a-f-]{36}$/i.test(String(item.achievementId ?? '')) ? String(item.achievementId) : null
  };
}

function parseReviewRating(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

export function parseInterviewPreparation(value: string | null | undefined): InterviewPreparation {
  let source: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(value ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) source = parsed as Record<string, unknown>;
  } catch {
    // Malformed historical preparation data must not prevent the application from opening.
  }

  const base = createEmptyInterviewPreparation();
  const rounds = Array.isArray(source.rounds)
    ? source.rounds.slice(0, 8).map(parseRound).filter((item): item is InterviewRound => item !== null)
    : base.rounds;
  const answers: Record<string, InterviewQuestionAnswer> = {};
  if (source.answers && typeof source.answers === 'object' && !Array.isArray(source.answers)) {
    for (const [key, answerValue] of Object.entries(source.answers as Record<string, unknown>).slice(0, 24)) {
      if (!/^[a-f0-9]{16}$/.test(key) || !answerValue || typeof answerValue !== 'object' || Array.isArray(answerValue)) continue;
      const item = answerValue as Record<string, unknown>;
      const reviewSource = item.selfReview && typeof item.selfReview === 'object' && !Array.isArray(item.selfReview)
        ? item.selfReview as Record<string, unknown>
        : {};
      answers[key] = {
        answer: boundedString(item.answer, 5000),
        practiced: item.practiced === true,
        selfReview: {
          roleRelevance: parseReviewRating(reviewSource.roleRelevance),
          specificity: parseReviewRating(reviewSource.specificity),
          clarity: parseReviewRating(reviewSource.clarity),
          confidence: parseReviewRating(reviewSource.confidence),
          notes: boundedString(reviewSource.notes, 1000)
        }
      };
    }
  }
  const checklistSource = source.checklist && typeof source.checklist === 'object' && !Array.isArray(source.checklist)
    ? source.checklist as Record<string, unknown>
    : {};
  const checklist: InterviewPreparationChecklist = {
    researchedEmployer: checklistSource.researchedEmployer === true,
    reviewedJobDescription: checklistSource.reviewedJobDescription === true,
    preparedExamples: checklistSource.preparedExamples === true,
    practicedAnswers: checklistSource.practicedAnswers === true,
    preparedQuestions: checklistSource.preparedQuestions === true,
    confirmedInterviewDetails: checklistSource.confirmedInterviewDetails === true,
    testedTravelOrTechnology: checklistSource.testedTravelOrTechnology === true
  };
  const debriefSource = source.debrief && typeof source.debrief === 'object' && !Array.isArray(source.debrief)
    ? source.debrief as Record<string, unknown>
    : {};

  return {
    rounds,
    answers,
    questionsToAsk: parseStringList(source.questionsToAsk, 12, 500),
    starStories: Array.isArray(source.starStories)
      ? source.starStories.slice(0, 8).map(parseStarStory).filter((item): item is InterviewStarStory => item !== null)
      : [],
    checklist,
    debrief: {
      overallImpression: boundedString(debriefSource.overallImpression, 1500),
      strongestMoment: boundedString(debriefSource.strongestMoment, 1500),
      challengingQuestions: boundedString(debriefSource.challengingQuestions, 1500),
      improvements: boundedString(debriefSource.improvements, 1500),
      followUpActions: boundedString(debriefSource.followUpActions, 1500)
    },
    notes: boundedString(source.notes, 5000)
  };
}

function questionId(prompt: string): string {
  return createHash('sha256')
    .update(prompt.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim())
    .digest('hex')
    .slice(0, 16);
}

export function buildInterviewQuestionSuggestions(input: {
  title: string;
  employerName: string;
  descriptionText: string | null;
}): InterviewQuestionSuggestion[] {
  const parsed = parseJobContent(input.descriptionText, { title: input.title });
  const candidates: Array<{ prompt: string; source: string }> = [
    {
      prompt: 'Walk me through your background and the experience you would bring to the ' + input.title + ' role.',
      source: 'Role introduction'
    },
    {
      prompt: 'What interests you about ' + input.employerName + ' and this position?',
      source: 'Motivation'
    },
    {
      prompt: 'Describe a time you handled competing priorities. How did you decide what to do first, and what was the result?',
      source: 'Behavioral'
    },
    {
      prompt: 'Tell me about a mistake or setback. What did you learn, and what did you change afterward?',
      source: 'Learning and accountability'
    },
    {
      prompt: 'Describe a time you received difficult feedback. How did you respond and apply it?',
      source: 'Coachability'
    },
    {
      prompt: 'How do you approach learning an unfamiliar tool, process, or responsibility?',
      source: 'Adaptability'
    }
  ];

  for (const responsibility of parsed.responsibilities.slice(0, 2)) {
    candidates.push({
      prompt: 'This role involves: ' + responsibility + ' How would you approach this, and what relevant example can you share?',
      source: 'Job responsibility'
    });
  }
  for (const skill of parsed.extractedSkills.filter((item) => item.confidence >= 0.55).slice(0, 2)) {
    candidates.push({
      prompt: 'What is a specific example of how you used ' + skill.name + ' to solve a problem or produce a result?',
      source: 'Extracted job skill'
    });
  }
  for (const requirement of parsed.required.slice(0, 2)) {
    candidates.push({
      prompt: 'The posting lists this requirement: ' + requirement + ' What relevant experience or preparation can you accurately describe?',
      source: 'Required qualification'
    });
  }

  const seen = new Set<string>();
  return candidates.flatMap((item) => {
    const prompt = item.prompt.replace(/\s+/g, ' ').trim();
    const id = questionId(prompt);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, prompt, source: item.source }];
  }).slice(0, 12);
}

function parseRequirementMatches(value: string | null): Array<{ requirement: string; category: string; status: string; confidence: number }> {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
      const row = item as Record<string, unknown>;
      if (typeof row.requirement !== 'string' ||
        !['matched', 'not_matched', 'unknown'].includes(String(row.status)) ||
        typeof row.confidence !== 'number' || !Number.isFinite(row.confidence)) return [];
      return [{
        requirement: row.requirement.trim().slice(0, 240),
        category: typeof row.category === 'string' ? row.category.slice(0, 80) : 'general',
        status: String(row.status),
        confidence: Math.max(0, Math.min(1, row.confidence))
      }];
    }).slice(0, 100);
  } catch {
    return [];
  }
}

export function listInterviewPreparationWorkspaces(nowMs = Date.now(), limit = 250): InterviewWorkspaceSummary[] {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const rows = getDatabase().sqlite.prepare([
    'SELECT a.id, a.status, a.updated_at AS updatedAt, a.interview_preparation_json AS preparationJson,',
    'j.title, j.employer_name AS employerName, j.location_text AS locationText, j.description_text AS descriptionText,',
    "COALESCE(NULLIF(j.manual_url, ''),",
    "(SELECT NULLIF(r.source_url, '') FROM job_source_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1),",
    "(SELECT NULLIF(r.source_url, '') FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1)) AS postingUrl",
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id',
    "WHERE a.status NOT IN ('rejected', 'withdrawn', 'closed')",
    'ORDER BY a.updated_at DESC LIMIT ?'
  ].join('\n')).all(safeLimit) as Array<{
    id: string;
    status: string;
    updatedAt: string;
    preparationJson: string | null;
    title: string;
    employerName: string;
    locationText: string | null;
    postingUrl: string | null;
  }>;

  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const summaries = rows.map((row): InterviewWorkspaceSummary => {
    const preparation = parseInterviewPreparation(row.preparationJson);
    const questionSuggestions = buildInterviewQuestionSuggestions(row);
    const completedAnswers = questionSuggestions.filter((question) =>
      Boolean(preparation.answers[question.id]?.answer.trim())
    );
    const practicedAnswers = questionSuggestions.filter((question) =>
      preparation.answers[question.id]?.practiced === true
    );
    const reviewedAnswers = questionSuggestions.filter((question) => {
      const review = preparation.answers[question.id]?.selfReview;
      return Boolean(review && [review.roleRelevance, review.specificity, review.clarity, review.confidence]
        .every((rating) => rating !== null));
    });
    const completedStories = preparation.starStories.filter((story) =>
      Boolean(story.situation.trim() && story.task.trim() && story.action.trim() && story.result.trim())
    );
    const checklistCompleted = Object.values(preparation.checklist).filter(Boolean).length;
    const rounds = preparation.rounds.toSorted((left, right) =>
      (left.scheduledAt ? Date.parse(left.scheduledAt) : Number.POSITIVE_INFINITY) -
      (right.scheduledAt ? Date.parse(right.scheduledAt) : Number.POSITIVE_INFINITY)
    );
    const nextRound = rounds.find((round) => round.scheduledAt && Date.parse(round.scheduledAt) >= now) ?? null;
    const hasRoundDetails = preparation.rounds.some((round) => Boolean(round.scheduledAt || round.locationOrLink ||
      round.interviewers || round.notes || round.format !== 'unspecified' || round.name !== 'Interview'));
    const hasAnswerActivity = Object.values(preparation.answers).some((answer) => answer.practiced ||
      Object.values(answer.selfReview).some((value) => value !== null && value !== ''));
    const hasPreparation = completedAnswers.length > 0 || hasAnswerActivity || hasRoundDetails ||
      preparation.starStories.length > 0 || preparation.questionsToAsk.length > 0 || checklistCompleted > 0 ||
      Boolean(preparation.notes.trim()) || Object.values(preparation.debrief).some((value) => Boolean(value.trim()));
    return {
      application: {
        id: row.id,
        status: row.status,
        updatedAt: row.updatedAt,
        title: row.title,
        employerName: row.employerName,
        locationText: row.locationText,
        postingUrl: row.postingUrl
      },
      rounds,
      nextRound,
      questionCount: questionSuggestions.length,
      answeredCount: completedAnswers.length,
      practicedCount: practicedAnswers.length,
      selfReviewedCount: reviewedAnswers.length,
      questionsToAskCount: preparation.questionsToAsk.length,
      completedStoryCount: completedStories.length,
      checklistCompleted,
      checklistTotal: Object.keys(EMPTY_INTERVIEW_CHECKLIST).length,
      hasPreparation
    };
  });

  return summaries.toSorted((left, right) => {
    const leftNext = left.nextRound?.scheduledAt ? Date.parse(left.nextRound.scheduledAt) : Number.POSITIVE_INFINITY;
    const rightNext = right.nextRound?.scheduledAt ? Date.parse(right.nextRound.scheduledAt) : Number.POSITIVE_INFINITY;
    return leftNext - rightNext ||
      Number(right.application.status === 'interview_scheduled') - Number(left.application.status === 'interview_scheduled') ||
      Date.parse(right.application.updatedAt) - Date.parse(left.application.updatedAt);
  });
}

export function getInterviewPreparationStudio(applicationId: string): InterviewPreparationStudio {
  const client = getDatabase().sqlite;
  const row = client.prepare([
    'SELECT a.id, a.status, a.applied_at AS appliedAt, a.follow_up_at AS followUpAt,',
    'a.updated_at AS updatedAt, a.interview_preparation_json AS preparationJson,',
    'j.title, j.employer_name AS employerName, j.location_text AS locationText,',
    'j.description_text AS descriptionText,',
    "COALESCE(NULLIF(j.manual_url, ''),",
    "(SELECT NULLIF(r.source_url, '') FROM job_source_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1),",
    "(SELECT NULLIF(r.source_url, '') FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1)) AS postingUrl,",
    'm.requirement_matches_json AS requirementMatchesJson',
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id',
    'LEFT JOIN job_matches m ON m.job_posting_id = j.id WHERE a.id = ?'
  ].join('\n')).get(applicationId) as {
    id: string; status: string; appliedAt: string | null; followUpAt: string | null; updatedAt: string;
    preparationJson: string | null; title: string; employerName: string; locationText: string | null;
    descriptionText: string | null; postingUrl: string | null; requirementMatchesJson: string | null;
  } | undefined;

  if (!row) throw new InterviewPreparationError('Application not found.', 404);

  const history = client.prepare(
    'SELECT from_status AS fromStatus, to_status AS toStatus, occurred_at AS occurredAt ' +
    'FROM application_status_events WHERE application_id = ? ORDER BY occurred_at ASC'
  ).all(applicationId) as Array<{ fromStatus: string | null; toStatus: string; occurredAt: string }>;

  const evidence = listResumeEvidenceSnippets()
    .filter((item) => !item.stale)
    .slice(0, 12)
    .map((item) => ({ id: item.id, snippetText: item.snippetText, reviewedAt: item.reviewedAt }));

  return {
    application: {
      id: row.id,
      status: row.status,
      appliedAt: row.appliedAt,
      followUpAt: row.followUpAt,
      updatedAt: row.updatedAt,
      title: row.title,
      employerName: row.employerName,
      locationText: row.locationText,
      descriptionText: row.descriptionText,
      postingUrl: row.postingUrl
    },
    preparation: parseInterviewPreparation(row.preparationJson),
    questionSuggestions: buildInterviewQuestionSuggestions(row),
    confirmedStrengths: parseRequirementMatches(row.requirementMatchesJson)
      .filter((item) => item.status === 'matched')
      .toSorted((left, right) => right.confidence - left.confidence)
      .slice(0, 8)
      .map(({ requirement, category, confidence }) => ({ requirement, category, confidence })),
    resumeEvidence: evidence,
    history,
    updatedAt: row.updatedAt
  };
}

export function saveInterviewPreparation(applicationId: string, input: unknown): InterviewPreparation {
  const normalized = parseInterviewPreparation(JSON.stringify(input ?? {}));
  const changed = getDatabase().sqlite.prepare(
    'UPDATE applications SET interview_preparation_json = ?, updated_at = ? WHERE id = ?'
  ).run(JSON.stringify(normalized), new Date().toISOString(), applicationId).changes;
  if (!changed) throw new InterviewPreparationError('Application not found.', 404);
  return normalized;
}

