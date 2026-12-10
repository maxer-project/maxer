import { validateCareerExplorationProfile, type CareerExplorationProfile } from './career-exploration.js';
import {
  CAREER_ASSESSMENT_INSTRUMENT_VERSION,
  CAREER_EDUCATION_OPTIONS,
  CAREER_QUESTION_GROUPS,
  CAREER_RANKING_FACTORS,
  CAREER_TRAINING_OPTIONS,
  CAREER_WORK_VALUES,
  type CareerEducationLevel,
  type CareerRankingWeights,
  type CareerTrainingCommitment,
  type CareerWorkValueCode
} from './career-assessment.js';

export const CAREER_ASSESSMENT_DRAFT_STORAGE_KEY = 'maxer:career-assessment-draft:v1';
const CAREER_ASSESSMENT_DRAFT_VERSION = 1;
const CAREER_ASSESSMENT_DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CAREER_QUESTION_IDS = new Set(CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => question.id)));
const CAREER_WORK_VALUE_CODES = new Set<string>(CAREER_WORK_VALUES.map((value) => value.code));
const CAREER_EDUCATION_LEVELS = new Set<string>(CAREER_EDUCATION_OPTIONS.map((option) => option.value));
const CAREER_TRAINING_COMMITMENTS = new Set<string>(CAREER_TRAINING_OPTIONS.map((option) => option.value));
const CAREER_RANKING_FACTOR_CODES = new Set<string>(CAREER_RANKING_FACTORS.map((factor) => factor.code));

export interface CareerAssessmentDraft {
  version: typeof CAREER_ASSESSMENT_DRAFT_VERSION;
  instrumentVersion: typeof CAREER_ASSESSMENT_INSTRUMENT_VERSION;
  updatedAt: number;
  assessmentId: string | null;
  step: number;
  ratings: Record<string, number>;
  workValueRatings: Partial<Record<CareerWorkValueCode, number>>;
  educationLevel: CareerEducationLevel;
  trainingCommitment: CareerTrainingCommitment;
  minimumAnnualPay: number;
  rankingWeights: CareerRankingWeights;
  explorationProfile?: CareerExplorationProfile;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function hasOnlyKnownRatings(value: unknown, knownKeys: Set<string>): value is Record<string, number> {
  return isRecord(value) && Object.entries(value).every(([key, rating]) => knownKeys.has(key) && isRating(rating));
}

function hasValidRankingWeights(value: unknown): value is CareerRankingWeights {
  return isRecord(value) &&
    Object.keys(value).length >= CAREER_RANKING_FACTOR_CODES.size - 5 &&
    Object.keys(value).length <= CAREER_RANKING_FACTOR_CODES.size &&
    Object.entries(value).every(([code, weight]) =>
      CAREER_RANKING_FACTOR_CODES.has(code) && typeof weight === 'number' && Number.isInteger(weight) && weight >= 0 && weight <= 5
    ) &&
    CAREER_RANKING_FACTORS.every((factor) =>
      ['taskPreferences', 'resumeSkills', 'workActivities', 'knowledge', 'workContext'].includes(factor.code) || typeof value[factor.code] === 'number'
    );
}

export function parseCareerAssessmentDraft(raw: string, now = Date.now()): CareerAssessmentDraft | null {
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(value) ||
    value.version !== CAREER_ASSESSMENT_DRAFT_VERSION ||
    value.instrumentVersion !== CAREER_ASSESSMENT_INSTRUMENT_VERSION ||
    !Number.isSafeInteger(value.updatedAt) ||
    Number(value.updatedAt) <= 0 ||
    Number(value.updatedAt) > now + 60_000 ||
    now - Number(value.updatedAt) > CAREER_ASSESSMENT_DRAFT_MAX_AGE_MS ||
    !Number.isInteger(value.step) ||
    Number(value.step) < 0 ||
    Number(value.step) > CAREER_QUESTION_GROUPS.length + 1 ||
    (value.assessmentId !== null && (typeof value.assessmentId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.assessmentId))) ||
    !hasOnlyKnownRatings(value.ratings, CAREER_QUESTION_IDS) ||
    !hasOnlyKnownRatings(value.workValueRatings, CAREER_WORK_VALUE_CODES) ||
    !CAREER_EDUCATION_LEVELS.has(String(value.educationLevel)) ||
    !CAREER_TRAINING_COMMITMENTS.has(String(value.trainingCommitment)) ||
    !Number.isSafeInteger(value.minimumAnnualPay) ||
    Number(value.minimumAnnualPay) < 0 ||
    Number(value.minimumAnnualPay) > 400000 ||
    !hasValidRankingWeights(value.rankingWeights) ||
    (value.explorationProfile !== undefined && !validateCareerExplorationProfile(value.explorationProfile))
  ) return null;

  return {
    version: CAREER_ASSESSMENT_DRAFT_VERSION,
    instrumentVersion: CAREER_ASSESSMENT_INSTRUMENT_VERSION,
    updatedAt: Number(value.updatedAt),
    assessmentId: value.assessmentId as string | null,
    step: Number(value.step),
    ratings: value.ratings as Record<string, number>,
    workValueRatings: value.workValueRatings as Partial<Record<CareerWorkValueCode, number>>,
    educationLevel: value.educationLevel as CareerEducationLevel,
    trainingCommitment: value.trainingCommitment as CareerTrainingCommitment,
    minimumAnnualPay: Number(value.minimumAnnualPay),
    rankingWeights: value.rankingWeights as CareerRankingWeights,
    ...(value.explorationProfile === undefined ? {} : { explorationProfile: value.explorationProfile as CareerExplorationProfile })
  };
}
