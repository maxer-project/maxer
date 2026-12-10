import { describe, expect, it } from 'vitest';
import { DEFAULT_CAREER_EXPLORATION_PROFILE } from './career-exploration.js';
import {
  CAREER_ASSESSMENT_INSTRUMENT_VERSION,
  CAREER_INTERESTS,
  CAREER_QUESTION_COUNT,
  CAREER_QUESTION_GROUPS,
  CAREER_TOTAL_QUESTION_COUNT,
  CAREER_WORK_VALUES,
  CAREER_RANKING_FACTORS,
  DEFAULT_CAREER_RANKING_WEIGHTS,
  calculatePrioritizedWorkValueFit,
  defaultCareerRankingWeights,
  normalizeCareerRankingWeights,
  calculateCareerRoi,
  calculateWorkValueFit,
  normalizeCareerAssessmentAnswers,
  calculateInterestProfile,
  careerInterestFitForCorrelation,
  educationRequirementLevel,
  pearsonInterestCorrelation,
  pearsonInterestMatch,
  validateCareerAssessmentAnswers,
  type CareerAssessmentAnswers,
  type CareerInterestProfile
} from './career-assessment.js';

function completeAnswers(): CareerAssessmentAnswers {
  return {
    instrumentVersion: CAREER_ASSESSMENT_INSTRUMENT_VERSION,
    ratings: Object.fromEntries(CAREER_QUESTION_GROUPS.flatMap((group) =>
      group.questions.map((question) => [question.id, group.code === 'I' || group.code === 'R' ? 5 : 2])
    )),
    educationLevel: 'high-school',
    trainingCommitment: 'one-two-years',
    minimumAnnualPay: 60000,
    priority: 'interest'
  };
}

function legacyAnswers(): CareerAssessmentAnswers {
  const ids = ['r1','r2','r3','r4','r5','r6','i1','i2','i3','i4','i5','i6','a1','a2','a3','a4','a5','a6','s1','s2','s3','s4','s5','s6','e1','e2','e3','e4','e5','e6','c1','c2','c3','c4','c5','c6'];
  return {
    ratings: Object.fromEntries(ids.map((id) => [id, 3])),
    educationLevel: 'high-school',
    trainingCommitment: 'one-two-years',
    minimumAnnualPay: 60000,
    priority: 'interest'
  };
}

describe('Find My Career assessment', () => {
  it('uses all 60 official Short Form activities with ten items in each RIASEC area', () => {
    expect(CAREER_QUESTION_GROUPS).toHaveLength(6);
    expect(CAREER_QUESTION_GROUPS.every((group) => group.questions.length === 10)).toBe(true);
    expect(CAREER_QUESTION_COUNT).toBe(60);
    expect(CAREER_INTERESTS.map((interest) => interest.code)).toEqual(['R', 'I', 'A', 'S', 'E', 'C']);
    expect(CAREER_WORK_VALUES).toHaveLength(6);
    expect(CAREER_TOTAL_QUESTION_COUNT).toBe(66);
  });

  it('validates current and legacy answer formats without accepting unknown items', () => {
    const answers = completeAnswers();
    expect(validateCareerAssessmentAnswers(answers)).toBe(true);
    expect(validateCareerAssessmentAnswers({ ...answers, explorationProfile: DEFAULT_CAREER_EXPLORATION_PROFILE })).toBe(true);
    expect(validateCareerAssessmentAnswers({ ...answers, explorationProfile: { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: ['invented'] } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, ratings: { ...answers.ratings, unknown: 5 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, ratings: { ...answers.ratings, 'ip-01': 6 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, instrumentVersion: 3 })).toBe(false);
    expect(validateCareerAssessmentAnswers(legacyAnswers())).toBe(true);
    expect(validateCareerAssessmentAnswers({ ...legacyAnswers(), ratings: { ...legacyAnswers().ratings, unknown: 5 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, minimumAnnualPay: 500000 })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, ratings: Object.fromEntries(CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => [question.id, 1]))) })).toBe(false);
  });

  it('preserves legacy assessments and normalizes missing work values', () => {
    const normalizedCurrent = normalizeCareerAssessmentAnswers(completeAnswers());
    expect(normalizedCurrent.instrumentVersion).toBe(CAREER_ASSESSMENT_INSTRUMENT_VERSION);
    expect(CAREER_WORK_VALUES.every((value) => normalizedCurrent.workValues?.[value.code] === 3)).toBe(true);
    expect(normalizeCareerAssessmentAnswers(legacyAnswers()).instrumentVersion).toBe(1);
  });

  it('validates and normalizes user-controlled career ranking weights', () => {
    const answers = completeAnswers();
    const weights = { interest: 2, pay: 5, growth: 3, openings: 0, training: 4, workValues: 1, taskPreferences: 2, workActivities: 2, knowledge: 2, workContext: 2 };
    expect(validateCareerAssessmentAnswers({ ...answers, rankingWeights: weights })).toBe(true);
    expect(validateCareerAssessmentAnswers({ ...answers, rankingWeights: { ...weights, extra: 1 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, rankingWeights: { interest: 0, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, workActivities: 0, knowledge: 0, workContext: 0 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, rankingWeights: { ...weights, pay: 6 } })).toBe(false);
    expect(normalizeCareerRankingWeights(undefined, 'pay')).toMatchObject({ pay: 5 });
    expect(normalizeCareerRankingWeights({ interest: 0, pay: 5, growth: 0, openings: 0, training: 0, workValues: 0 })).toEqual({
      interest: 0, pay: 5, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 2, resumeSkills: 2, workActivities: 2, knowledge: 2, workContext: 2
    });
    expect(validateCareerAssessmentAnswers({ ...answers, rankingWeights: { ...weights, resumeSkills: 0 } })).toBe(true);
    expect(defaultCareerRankingWeights()).toEqual(DEFAULT_CAREER_RANKING_WEIGHTS);
    expect(CAREER_RANKING_FACTORS).toHaveLength(10);
  });

  it('weights archived workplace-value similarity by the values the user considers important', () => {
    const preferences = Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 1])) as Record<(typeof CAREER_WORK_VALUES)[number]['code'], number>;
    const occupation = Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 7])) as Record<(typeof CAREER_WORK_VALUES)[number]['code'], number>;
    expect(calculatePrioritizedWorkValueFit(preferences, occupation)).toBeNull();
    preferences.achievement = 5;
    expect(calculatePrioritizedWorkValueFit(preferences, occupation)).toBe(100);
    occupation.achievement = 1;
    expect(calculatePrioritizedWorkValueFit(preferences, occupation)).toBe(0);
  });

  it('computes the official 0–40 Short Form sum for each RIASEC scale', () => {
    const profile = calculateInterestProfile(completeAnswers().ratings, CAREER_ASSESSMENT_INSTRUMENT_VERSION);
    expect(profile.I).toBe(40);
    expect(profile.R).toBe(40);
    expect(profile.A).toBe(10);
    expect(profile.S).toBe(10);
    expect(profile.E).toBe(10);
    expect(profile.C).toBe(10);
  });

  it('keeps historical Maxer scores readable for saved assessments', () => {
    const legacy = legacyAnswers();
    expect(calculateInterestProfile(legacy.ratings, 1)).toEqual({ R: 3, I: 3, A: 3, S: 3, E: 3, C: 3 });
  });

  it('uses Pearson profile correlation and the published O*NET fit cutoffs', () => {
    const person: CareerInterestProfile = { R: 40, I: 32, A: 16, S: 8, E: 16, C: 32 };
    const opposite: CareerInterestProfile = { R: 8, I: 16, A: 32, S: 40, E: 32, C: 16 };
    expect(pearsonInterestCorrelation(person, person)).toBeCloseTo(1);
    expect(pearsonInterestCorrelation(person, opposite)).toBeCloseTo(-1);
    expect(pearsonInterestMatch(person, person)).toBe(100);
    expect(pearsonInterestMatch(person, opposite)).toBe(0);
    expect(careerInterestFitForCorrelation(0.729)).toBe('Best Fit');
    expect(careerInterestFitForCorrelation(0.728)).toBe('Great Fit');
    expect(careerInterestFitForCorrelation(0.608)).toBe('Great Fit');
    expect(careerInterestFitForCorrelation(0.607)).toBe('Good Fit');
    expect(careerInterestFitForCorrelation(0)).toBe('Good Fit');
    expect(careerInterestFitForCorrelation(-0.01)).toBeNull();
    expect(pearsonInterestCorrelation({ R: 3, I: 3, A: 3, S: 3, E: 3, C: 3 }, person)).toBeNull();
  });

  it('rejects incomplete and non-finite occupational interest profiles', () => {
    const person: CareerInterestProfile = { R: 40, I: 32, A: 16, S: 8, E: 16, C: 32 };
    const incomplete: Partial<CareerInterestProfile> = { I: 32, A: 16, S: 8, E: 16, C: 32 };
    expect(pearsonInterestCorrelation(person, incomplete)).toBeNull();
    expect(pearsonInterestCorrelation(person, { ...person, R: Number.NaN })).toBeNull();
    expect(pearsonInterestCorrelation(person, { ...person, R: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it('compares stated work values without using them as an interest score', () => {
    expect(calculateWorkValueFit(
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 5])),
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 7]))
    )).toBe(100);
    expect(calculateWorkValueFit(
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 1])),
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 7]))
    )).toBe(0);
    expect(calculateWorkValueFit(undefined, {})).toBeNull();
  });

  it('maps common education-entry terms to an explainable training level', () => {
    expect(educationRequirementLevel('Bachelor\'s degree')).toBe(4);
    expect(educationRequirementLevel('Postsecondary nondegree award')).toBe(2);
    expect(educationRequirementLevel('No formal educational credential')).toBe(0);
    expect(educationRequirementLevel('Unknown')).toBeNull();
  });

  it('calculates payback and multi-year gross pay difference without assuming a school cost', () => {
    expect(calculateCareerRoi(80000, 50000, 15000)).toEqual({
      annualPayDifference: 30000,
      paybackYears: 0.5,
      fiveYearNetDifference: 135000,
      tenYearNetDifference: 285000
    });
    expect(calculateCareerRoi(40000, 50000, 12000).paybackYears).toBeNull();
    expect(calculateCareerRoi(80000, 50000, 0).paybackYears).toBe(0);
  });
});
