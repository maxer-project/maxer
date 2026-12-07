import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication } from './jobs.js';
import {
  buildInterviewQuestionSuggestions,
  getInterviewPreparationStudio,
  listInterviewPreparationWorkspaces,
  InterviewPreparationError,
  parseInterviewPreparation,
  saveInterviewPreparation
} from './interview-preparation.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-interview-prep-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function createApplicationWithInterviewRole() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const job = addManualJob({
    title: 'Inventory Coordinator',
    employerName: 'Northstar Logistics ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
  getDatabase().sqlite.prepare('UPDATE job_postings SET description_text = ? WHERE id = ?').run(
    'Responsibilities:\n- Maintain accurate inventory records and investigate discrepancies.\n- Coordinate shipments with warehouse teams.\nRequired Qualifications:\n- Experience with Excel and inventory software.',
    job.id
  );
  return createApplication(job.id);
}

describe('interview preparation', () => {
  it('builds questions from the saved role description with stable question identifiers', () => {
    const input = {
      title: 'Inventory Coordinator',
      employerName: 'Northstar Logistics',
      descriptionText: 'Responsibilities:\n- Maintain accurate inventory records and investigate discrepancies.\nRequired Qualifications:\n- Experience with Excel.'
    };
    const first = buildInterviewQuestionSuggestions(input);
    const second = buildInterviewQuestionSuggestions(input);

    expect(first.length).toBeGreaterThan(2);
    expect(first.some((item) => item.source === 'Learning and accountability')).toBe(true);
    expect(first.some((item) => item.source === 'Coachability')).toBe(true);
    expect(first.some((item) => item.source === 'Adaptability')).toBe(true);
    expect(first.length).toBeLessThanOrEqual(12);
    expect(first).toEqual(second);
    expect(first.some((item) => item.prompt.includes('inventory records'))).toBe(true);
    expect(first.every((item) => /^[a-f0-9]{16}$/.test(item.id))).toBe(true);
  });

  it('normalizes legacy answers and STAR stories with safe defaults', () => {
    const question = buildInterviewQuestionSuggestions({
      title: 'Inventory Coordinator',
      employerName: 'Northstar Logistics',
      descriptionText: null
    })[0]!;
    const legacy = parseInterviewPreparation(JSON.stringify({
      answers: {
        [question.id]: { answer: 'I corrected a receiving discrepancy.', practiced: true }
      },
      starStories: [{
        id: 'legacy-story',
        title: 'Receiving discrepancy',
        situation: 'A delivery did not match the purchase order.',
        task: 'Find and resolve the mismatch.',
        action: 'Compared the receiving paperwork and inventory record.',
        result: 'Corrected the inventory record.',
        relatedRequirement: 'Accuracy'
      }]
    }));

    expect(legacy.answers[question.id]).toEqual({
      answer: 'I corrected a receiving discrepancy.',
      practiced: true,
      selfReview: {
        roleRelevance: null,
        specificity: null,
        clarity: null,
        confidence: null,
        notes: ''
      }
    });
    expect(legacy.starStories[0]?.achievementId).toBeNull();
    expect(legacy.debrief).toMatchObject({ overallImpression: '', followUpActions: '' });
  });

  it('loads an application-specific preparation workspace', () => {
    const application = createApplicationWithInterviewRole();
    const studio = getInterviewPreparationStudio(application.id);

    expect(studio.application).toMatchObject({
      id: application.id,
      title: 'Inventory Coordinator',
      status: 'saved'
    });
    expect(studio.questionSuggestions.length).toBeGreaterThan(0);
    expect(studio.preparation.rounds[0]).toMatchObject({
      name: 'Interview',
      format: 'unspecified'
    });
    expect(studio.preparation.debrief).toMatchObject({ overallImpression: '', followUpActions: '' });
  });

  it('persists rounds, practiced answers, STAR stories, employer questions, and checklist state', () => {
    const application = createApplicationWithInterviewRole();
    const studio = getInterviewPreparationStudio(application.id);
    const questionId = studio.questionSuggestions[0]!.id;
    const saved = saveInterviewPreparation(application.id, {
      rounds: [{
        id: 'round-1',
        name: 'Hiring manager',
        scheduledAt: '2026-12-01T16:00:00.000Z',
        format: 'video',
        locationOrLink: 'https://meet.example.test/room',
        interviewers: 'Hiring manager',
        notes: 'Bring two project examples.'
      }],
      answers: { [questionId]: {
        answer: 'I coordinated a time-sensitive inventory count.',
        practiced: true,
        selfReview: { roleRelevance: 5, specificity: 4, clarity: 4, confidence: 3, notes: 'Explain the outcome sooner.' }
      } },
      questionsToAsk: ['How is success measured in the first 90 days?'],
      starStories: [{
        id: 'story-1',
        title: 'Inventory discrepancy',
        situation: 'The inventory count did not match the system.',
        task: 'Find the source of the discrepancy.',
        action: 'Compared receiving records and physical counts.',
        result: 'Corrected the record and documented the process.',
        relatedRequirement: 'Inventory records',
        achievementId: randomUUID()
      }],
      debrief: {
        overallImpression: 'The discussion was focused and constructive.',
        strongestMoment: 'Explained a real inventory discrepancy.',
        challengingQuestions: 'How would I handle an unfamiliar system?',
        improvements: 'Prepare a second example.',
        followUpActions: 'Send the requested work sample.'
      },
      checklist: {
        researchedEmployer: true,
        reviewedJobDescription: true,
        preparedExamples: true,
        practicedAnswers: true,
        preparedQuestions: true,
        confirmedInterviewDetails: true,
        testedTravelOrTechnology: false
      },
      notes: 'Ask about training.'
    });

    const reloaded = getInterviewPreparationStudio(application.id);
    expect(saved).toEqual(reloaded.preparation);
    expect(reloaded.preparation.rounds[0]?.name).toBe('Hiring manager');
    expect(reloaded.preparation.answers[questionId]).toEqual({
      answer: 'I coordinated a time-sensitive inventory count.',
      practiced: true,
      selfReview: { roleRelevance: 5, specificity: 4, clarity: 4, confidence: 3, notes: 'Explain the outcome sooner.' }
    });
    expect(reloaded.preparation.starStories[0]?.result).toBe('Corrected the record and documented the process.');
    expect(reloaded.preparation.starStories[0]?.achievementId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(reloaded.preparation.debrief).toMatchObject({
      overallImpression: 'The discussion was focused and constructive.',
      followUpActions: 'Send the requested work sample.'
    });
    expect(reloaded.preparation.questionsToAsk).toContain('How is success measured in the first 90 days?');
    expect(reloaded.preparation.checklist.testedTravelOrTechnology).toBe(false);
  });

  it('summarizes open application workspaces and sorts upcoming interview rounds', () => {
    const application = createApplicationWithInterviewRole();
    const studio = getInterviewPreparationStudio(application.id);
    const question = studio.questionSuggestions[0]!;
    const scheduledAt = new Date(Date.now() + 2 * 86400000).toISOString();
    saveInterviewPreparation(application.id, {
      ...studio.preparation,
      rounds: [{
        ...studio.preparation.rounds[0]!,
        id: 'round-hiring-manager',
        name: 'Hiring manager',
        scheduledAt,
        format: 'video'
      }],
      answers: {
        [question.id]: {
          answer: 'I compared the receiving records and fixed the inventory discrepancy.',
          practiced: true,
          selfReview: { roleRelevance: 4, specificity: 5, clarity: 4, confidence: 4, notes: '' }
        }
      },
      questionsToAsk: ['What does success look like in the first 90 days?'],
      starStories: [{
        id: 'story-inventory',
        title: 'Inventory discrepancy',
        situation: 'The delivery did not match the purchase order.',
        task: 'Find the source of the discrepancy.',
        action: 'Compared receiving records against the system.',
        result: 'Corrected the record and documented the process.',
        relatedRequirement: 'Inventory accuracy',
        achievementId: null
      }],
      checklist: {
        ...studio.preparation.checklist,
        researchedEmployer: true,
        preparedExamples: true
      }
    });

    const rejected = createApplicationWithInterviewRole();
    getDatabase().sqlite.prepare("UPDATE applications SET status = 'rejected' WHERE id = ?").run(rejected.id);
    const workspaces = listInterviewPreparationWorkspaces(Date.now());
    const summary = workspaces.find((item) => item.application.id === application.id);

    expect(summary).toMatchObject({
      application: { id: application.id, status: 'saved', title: 'Inventory Coordinator' },
      nextRound: { id: 'round-hiring-manager', name: 'Hiring manager', scheduledAt, format: 'video' },
      answeredCount: 1,
      practicedCount: 1,
      selfReviewedCount: 1,
      questionsToAskCount: 1,
      completedStoryCount: 1,
      checklistCompleted: 2,
      checklistTotal: 7,
      hasPreparation: true
    });
    expect(summary?.questionCount).toBeGreaterThan(0);
    expect(workspaces.some((item) => item.application.id === rejected.id)).toBe(false);
    expect(workspaces[0]?.application.id).toBe(application.id);
  });

  it('returns a not-found error rather than creating orphan preparation data', () => {
    expect(() => getInterviewPreparationStudio(randomUUID())).toThrow(InterviewPreparationError);
    expect(() => saveInterviewPreparation(randomUUID(), {
      rounds: [],
      answers: {},
      questionsToAsk: [],
      starStories: [],
      checklist: {
        researchedEmployer: false,
        reviewedJobDescription: false,
        preparedExamples: false,
        practicedAnswers: false,
        preparedQuestions: false,
        confirmedInterviewDetails: false,
        testedTravelOrTechnology: false
      },
      notes: ''
    })).toThrow(/not found/i);
  });
});
