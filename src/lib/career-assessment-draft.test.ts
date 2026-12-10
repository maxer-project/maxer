import { describe, expect, it } from 'vitest';
import { DEFAULT_CAREER_EXPLORATION_PROFILE } from './career-exploration.js';
import {
  CAREER_ASSESSMENT_INSTRUMENT_VERSION,
  CAREER_QUESTION_GROUPS,
  CAREER_RANKING_FACTORS,
  CAREER_WORK_VALUES,
  DEFAULT_CAREER_RANKING_WEIGHTS
} from './career-assessment.js';
import { parseCareerAssessmentDraft } from './career-assessment-draft.js';

function validDraft(now: number) {
  return {
    version: 1,
    instrumentVersion: CAREER_ASSESSMENT_INSTRUMENT_VERSION,
    updatedAt: now,
    assessmentId: null,
    step: 2,
    ratings: { 'ip-01': 5, 'ip-02': 3 },
    workValueRatings: { achievement: 4 },
    educationLevel: 'high-school',
    trainingCommitment: 'open',
    minimumAnnualPay: 65000,
    rankingWeights: { ...DEFAULT_CAREER_RANKING_WEIGHTS },
    explorationProfile: { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: ['analysis'], priorities: ['income'], dealbreakers: [] }
  };
}

describe('career assessment drafts', () => {
  it('restores partial answers and planning preferences from the current instrument', () => {
    const now = Date.now();
    const draft = validDraft(now);
    expect(parseCareerAssessmentDraft(JSON.stringify(draft), now)).toEqual(draft);
    const legacyDraft = { ...draft };
    delete (legacyDraft as Partial<typeof legacyDraft>).explorationProfile;
    expect(parseCareerAssessmentDraft(JSON.stringify(legacyDraft), now)).not.toBeNull();
  });

  it('rejects malformed data, unsupported questions, and invalid ratings', () => {
    const now = Date.now();
    const draft = validDraft(now);
    expect(parseCareerAssessmentDraft('{not-json', now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, ratings: { invented: 5 } }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, ratings: { 'ip-01': 6 } }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, workValueRatings: { invented: 3 } }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, rankingWeights: { ...draft.rankingWeights, interest: 7 } }), now)).toBeNull();
    const previousWeights = { ...draft.rankingWeights } as Record<string, number>;
    delete previousWeights.knowledge;
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, rankingWeights: previousWeights }), now)).not.toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, explorationProfile: { ...draft.explorationProfile, workModes: ['invented'] } }), now)).toBeNull();
  });

  it('rejects expired drafts and drafts from a different assessment instrument', () => {
    const now = Date.now();
    const draft = validDraft(now);
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, updatedAt: now - 31 * 24 * 60 * 60 * 1000 }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, instrumentVersion: 1 }), now)).toBeNull();
  });

  it('validates assessment history references and step boundaries', () => {
    const now = Date.now();
    const draft = validDraft(now);
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, assessmentId: 'not-an-id' }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({ ...draft, step: CAREER_QUESTION_GROUPS.length + 2 }), now)).toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({
      ...draft,
      rankingWeights: Object.fromEntries(CAREER_RANKING_FACTORS.map((factor) => [factor.code, 1]))
    }), now)).not.toBeNull();
    expect(parseCareerAssessmentDraft(JSON.stringify({
      ...draft,
      workValueRatings: { [CAREER_WORK_VALUES[0]!.code]: 1 }
    }), now)).not.toBeNull();
  });
});
