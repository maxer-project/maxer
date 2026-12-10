import { validateCareerExplorationProfile, type CareerExplorationProfile } from './career-exploration.js';

export const CAREER_INTERESTS = [
  { code: 'R', label: 'Realistic', description: 'Hands-on work with tools, equipment, materials, or the outdoors.' },
  { code: 'I', label: 'Investigative', description: 'Research, analysis, science, and solving complex problems.' },
  { code: 'A', label: 'Artistic', description: 'Design, writing, creativity, and original expression.' },
  { code: 'S', label: 'Social', description: 'Teaching, helping, supporting, and working closely with people.' },
  { code: 'E', label: 'Enterprising', description: 'Leading, persuading, organizing, and building initiatives.' },
  { code: 'C', label: 'Conventional', description: 'Organizing information, working with details, and improving processes.' }
] as const;

type CareerInterestCode = typeof CAREER_INTERESTS[number]['code'];
export const CAREER_WORK_VALUES = [
  { code: 'achievement', label: 'Achievement', description: 'Doing meaningful work and seeing the results of your effort.' },
  { code: 'independence', label: 'Independence', description: 'Having autonomy, responsibility, and room to make decisions.' },
  { code: 'recognition', label: 'Recognition', description: 'Advancement, recognition, status, and opportunities to lead.' },
  { code: 'relationships', label: 'Relationships', description: 'Helpful coworkers, service to others, and positive interactions.' },
  { code: 'support', label: 'Support', description: 'Fair management, dependable policies, and supportive leadership.' },
  { code: 'workingConditions', label: 'Working conditions', description: 'Security, compensation, schedule, and a comfortable work environment.' }
] as const;
export type CareerWorkValueCode = typeof CAREER_WORK_VALUES[number]['code'];
export const CAREER_VALUE_QUESTIONS = CAREER_WORK_VALUES.map((value) => ({
  id: value.code,
  code: value.code,
  text: 'How important is ' + value.description.charAt(0).toLowerCase() + value.description.slice(1)
}));
export type CareerPriority = 'interest' | 'pay' | 'growth' | 'openings' | 'shorter-training';
export const CAREER_RANKING_FACTORS = [
  { code: 'interest', label: 'Interest-profile similarity', description: 'How closely the occupation’s six O*NET interest areas resemble your profile.' },
  { code: 'pay', label: 'Earning potential', description: 'Higher national median pay, with extra weight for meeting your pay target.' },
  { code: 'growth', label: 'Projected job growth', description: 'Occupations with stronger projected employment growth.' },
  { code: 'openings', label: 'Annual job openings', description: 'Occupations with more expected openings, including replacement demand.' },
  { code: 'training', label: 'Training and education path', description: 'How well the typical preparation requirements fit your education and training plans.' },
  { code: 'workValues', label: 'Workplace values', description: 'Similarity to the workplace qualities you marked as important, using historical O*NET data.' },
  { code: 'taskPreferences', label: 'Tasks you actually enjoy', description: 'Similarity to real O*NET responsibilities you have marked appealing or not for me in saved career guides.' },
  { code: 'resumeSkills', label: 'Resume skill overlap', description: 'Matches skills you explicitly listed in your confirmed resume profile to O*NET transferable and software skill lists. This is not a proficiency or qualification verification.' },
  { code: 'workActivities', label: 'Work activities you prefer', description: 'Compares how much you enjoy specific activities with O*NET ratings of how important those activities are in the occupation. This is a transparent similarity signal, not an aptitude or job-satisfaction test.' },
  { code: 'knowledge', label: 'Subjects and knowledge you enjoy', description: 'Compares subjects you want to learn and use with O*NET ratings of knowledge that matters in each occupation. This is a preference comparison, not a test of current knowledge or ability.' },
  { code: 'workContext', label: 'Working conditions that suit you', description: 'Compares the working conditions you prefer with O*NET importance ratings for those conditions. Coverage depends on available occupation evidence; this is not a prediction of a specific employer’s environment.' }
] as const;
export type CareerRankingFactor = typeof CAREER_RANKING_FACTORS[number]['code'];
export type CareerRankingWeights = Record<CareerRankingFactor, number>;
export const CAREER_RANKING_IMPORTANCE_LABELS = ['Ignore', 'Low', 'Some', 'Important', 'Very important', 'Top priority'] as const;
export const DEFAULT_CAREER_RANKING_WEIGHTS: CareerRankingWeights = {
  interest: 5,
  pay: 3,
  growth: 2,
  openings: 2,
  training: 3,
  workValues: 2,
  taskPreferences: 2,
  resumeSkills: 2,
  workActivities: 2,
  knowledge: 2,
  workContext: 2
};

export function defaultCareerRankingWeights(priority: CareerPriority = 'interest'): CareerRankingWeights {
  const weights = { ...DEFAULT_CAREER_RANKING_WEIGHTS };
  if (priority === 'pay') weights.pay = 5;
  else if (priority === 'growth') weights.growth = 5;
  else if (priority === 'openings') weights.openings = 5;
  else if (priority === 'shorter-training') weights.training = 5;
  else weights.interest = 5;
  return weights;
}

export function normalizeCareerRankingWeights(
  weights?: Partial<CareerRankingWeights>,
  priority: CareerPriority = 'interest'
): CareerRankingWeights {
  const defaults = defaultCareerRankingWeights(priority);
  if (!weights) return defaults;
  return Object.fromEntries(CAREER_RANKING_FACTORS.map(({ code }) => [
    code,
    Number.isInteger(weights[code]) && Number(weights[code]) >= 0 && Number(weights[code]) <= 5
      ? Number(weights[code])
      : defaults[code]
  ])) as CareerRankingWeights;
}
export type CareerEducationLevel = 'no-credential' | 'high-school' | 'some-college' | 'certificate' | 'associate' | 'bachelor' | 'graduate';
export type CareerTrainingCommitment = 'none' | 'under-year' | 'one-two-years' | 'four-years' | 'graduate' | 'open';

export const CAREER_ASSESSMENT_INSTRUMENT_VERSION = 2 as const;

export const CAREER_QUESTION_GROUPS = [
  {
    "code": "R",
    "title": "Realistic",
    "questions": [
      {
        "id": "ip-01",
        "text": "Build kitchen cabinets"
      },
      {
        "id": "ip-02",
        "text": "Lay brick or tile"
      },
      {
        "id": "ip-03",
        "text": "Repair household appliances"
      },
      {
        "id": "ip-04",
        "text": "Raise fish in a fish hatchery"
      },
      {
        "id": "ip-05",
        "text": "Assemble electronic parts"
      },
      {
        "id": "ip-06",
        "text": "Drive a truck to deliver packages to offices and homes"
      },
      {
        "id": "ip-07",
        "text": "Test the quality of parts before shipment"
      },
      {
        "id": "ip-08",
        "text": "Repair and install locks"
      },
      {
        "id": "ip-09",
        "text": "Set up and operate machines to make products"
      },
      {
        "id": "ip-10",
        "text": "Put out forest fires"
      }
    ]
  },
  {
    "code": "I",
    "title": "Investigative",
    "questions": [
      {
        "id": "ip-11",
        "text": "Develop a new medicine"
      },
      {
        "id": "ip-12",
        "text": "Study ways to reduce water pollution"
      },
      {
        "id": "ip-13",
        "text": "Conduct chemical experiments"
      },
      {
        "id": "ip-14",
        "text": "Study the movement of planets"
      },
      {
        "id": "ip-15",
        "text": "Examine blood samples using a microscope"
      },
      {
        "id": "ip-16",
        "text": "Investigate the cause of a fire"
      },
      {
        "id": "ip-17",
        "text": "Develop a way to better predict the weather"
      },
      {
        "id": "ip-18",
        "text": "Work in a biology lab"
      },
      {
        "id": "ip-19",
        "text": "Invent a replacement for sugar"
      },
      {
        "id": "ip-20",
        "text": "Do laboratory tests to identify diseases"
      }
    ]
  },
  {
    "code": "A",
    "title": "Artistic",
    "questions": [
      {
        "id": "ip-21",
        "text": "Write books or plays"
      },
      {
        "id": "ip-22",
        "text": "Play a musical instrument"
      },
      {
        "id": "ip-23",
        "text": "Compose or arrange music"
      },
      {
        "id": "ip-24",
        "text": "Draw pictures"
      },
      {
        "id": "ip-25",
        "text": "Create special effects for movies"
      },
      {
        "id": "ip-26",
        "text": "Paint sets for plays"
      },
      {
        "id": "ip-27",
        "text": "Write scripts for movies or television shows"
      },
      {
        "id": "ip-28",
        "text": "Perform jazz or tap dance"
      },
      {
        "id": "ip-29",
        "text": "Sing in a band"
      },
      {
        "id": "ip-30",
        "text": "Edit movies"
      }
    ]
  },
  {
    "code": "S",
    "title": "Social",
    "questions": [
      {
        "id": "ip-31",
        "text": "Teach an individual an exercise routine"
      },
      {
        "id": "ip-32",
        "text": "Help people with personal or emotional problems"
      },
      {
        "id": "ip-33",
        "text": "Give career guidance to people"
      },
      {
        "id": "ip-34",
        "text": "Perform rehabilitation therapy"
      },
      {
        "id": "ip-35",
        "text": "Do volunteer work at a non-profit organization"
      },
      {
        "id": "ip-36",
        "text": "Teach children how to play sports"
      },
      {
        "id": "ip-37",
        "text": "Teach sign language to people who are deaf or hard of hearing"
      },
      {
        "id": "ip-38",
        "text": "Help conduct a group therapy session"
      },
      {
        "id": "ip-39",
        "text": "Take care of children at a day-care center"
      },
      {
        "id": "ip-40",
        "text": "Teach a high-school class"
      }
    ]
  },
  {
    "code": "E",
    "title": "Enterprising",
    "questions": [
      {
        "id": "ip-41",
        "text": "Buy and sell stocks and bonds"
      },
      {
        "id": "ip-42",
        "text": "Manage a retail store"
      },
      {
        "id": "ip-43",
        "text": "Operate a beauty salon or barber shop"
      },
      {
        "id": "ip-44",
        "text": "Manage a department within a large company"
      },
      {
        "id": "ip-45",
        "text": "Start your own business"
      },
      {
        "id": "ip-46",
        "text": "Negotiate business contracts"
      },
      {
        "id": "ip-47",
        "text": "Represent a client in a lawsuit"
      },
      {
        "id": "ip-48",
        "text": "Market a new line of clothing"
      },
      {
        "id": "ip-49",
        "text": "Sell merchandise at a department store"
      },
      {
        "id": "ip-50",
        "text": "Manage a clothing store"
      }
    ]
  },
  {
    "code": "C",
    "title": "Conventional",
    "questions": [
      {
        "id": "ip-51",
        "text": "Develop a spreadsheet using computer software"
      },
      {
        "id": "ip-52",
        "text": "Proofread records or forms"
      },
      {
        "id": "ip-53",
        "text": "Install software across computers on a large network"
      },
      {
        "id": "ip-54",
        "text": "Operate a calculator"
      },
      {
        "id": "ip-55",
        "text": "Keep shipping and receiving records"
      },
      {
        "id": "ip-56",
        "text": "Calculate the wages of employees"
      },
      {
        "id": "ip-57",
        "text": "Inventory supplies using a hand-held computer"
      },
      {
        "id": "ip-58",
        "text": "Record rent payments"
      },
      {
        "id": "ip-59",
        "text": "Keep inventory records"
      },
      {
        "id": "ip-60",
        "text": "Stamp, sort, and distribute mail for an organization"
      }
    ]
  }
] as const;

const LEGACY_QUESTION_IDS = ["r1","r2","r3","r4","r5","r6","i1","i2","i3","i4","i5","i6","a1","a2","a3","a4","a5","a6","s1","s2","s3","s4","s5","s6","e1","e2","e3","e4","e5","e6","c1","c2","c3","c4","c5","c6"];

export const CAREER_QUESTION_COUNT = CAREER_QUESTION_GROUPS.reduce((total, group) => total + group.questions.length, 0);
export const CAREER_TOTAL_QUESTION_COUNT = CAREER_QUESTION_COUNT + CAREER_WORK_VALUES.length;
export const CAREER_RATING_LABELS = ['Strongly dislike', 'Dislike', 'Unsure', 'Like', 'Strongly like'] as const;
export const CAREER_IMPORTANCE_LABELS = ['Not important', 'Slightly important', 'Moderately important', 'Very important', 'Essential'] as const;
export const CAREER_EDUCATION_OPTIONS: Array<{ value: CareerEducationLevel; label: string }> = [
  { value: 'no-credential', label: 'No diploma or credential yet' },
  { value: 'high-school', label: 'High school diploma or GED' },
  { value: 'some-college', label: 'Some college, no degree' },
  { value: 'certificate', label: 'Trade school or certificate' },
  { value: 'associate', label: 'Associate degree' },
  { value: 'bachelor', label: "Bachelor's degree" },
  { value: 'graduate', label: 'Graduate or professional degree' }
];
export const CAREER_TRAINING_OPTIONS: Array<{ value: CareerTrainingCommitment; label: string }> = [
  { value: 'none', label: 'I want to start with what I know now' },
  { value: 'under-year', label: 'A few months to about one year' },
  { value: 'one-two-years', label: 'One to two years' },
  { value: 'four-years', label: 'Up to four years' },
  { value: 'graduate', label: 'Graduate or professional study is possible' },
  { value: 'open', label: 'I am open to different paths' }
];
const CAREER_PRIORITY_OPTIONS: Array<{ value: CareerPriority; label: string }> = [
  { value: 'interest', label: 'Enjoying the day-to-day work' },
  { value: 'pay', label: 'Higher earning potential' },
  { value: 'growth', label: 'Strong projected growth' },
  { value: 'openings', label: 'Many expected job openings' },
  { value: 'shorter-training', label: 'A shorter or more affordable path into the field' }
];

export type CareerAssessmentInstrumentVersion = 1 | typeof CAREER_ASSESSMENT_INSTRUMENT_VERSION;
export type CareerInterestFit = 'Best Fit' | 'Great Fit' | 'Good Fit';

export interface CareerAssessmentAnswers {
  instrumentVersion?: CareerAssessmentInstrumentVersion;
  ratings: Record<string, number>;
  workValues?: Record<CareerWorkValueCode, number>;
  educationLevel: CareerEducationLevel;
  trainingCommitment: CareerTrainingCommitment;
  minimumAnnualPay: number;
  priority?: CareerPriority;
  rankingWeights?: CareerRankingWeights;
  explorationProfile?: CareerExplorationProfile;
}

export type CareerInterestProfile = Record<CareerInterestCode, number>;

const validEducation = new Set(CAREER_EDUCATION_OPTIONS.map((option) => option.value));
const validTraining = new Set(CAREER_TRAINING_OPTIONS.map((option) => option.value));
const validPriorities = new Set(CAREER_PRIORITY_OPTIONS.map((option) => option.value));
const questionIds = CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => question.id));

export function validateCareerAssessmentAnswers(value: unknown): value is CareerAssessmentAnswers {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  if (!input.ratings || typeof input.ratings !== 'object' || Array.isArray(input.ratings)) return false;
  const instrumentVersion = input.instrumentVersion === undefined ? 1 : input.instrumentVersion;
  if (instrumentVersion !== 1 && instrumentVersion !== CAREER_ASSESSMENT_INSTRUMENT_VERSION) return false;
  const expectedQuestionIds = instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION ? questionIds : LEGACY_QUESTION_IDS;
  const ratings = input.ratings as Record<string, unknown>;
  if (Object.keys(ratings).length !== expectedQuestionIds.length || expectedQuestionIds.some((id) =>
    typeof ratings[id] !== 'number' || !Number.isInteger(ratings[id]) || Number(ratings[id]) < 1 || Number(ratings[id]) > 5
  )) return false;
  if (instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION && expectedQuestionIds.every((id) => ratings[id] === 1)) return false;
  const workValues = input.workValues;
  const validWorkValues = workValues === undefined || Boolean(workValues && typeof workValues === 'object' &&
    !Array.isArray(workValues) && Object.keys(workValues).length === CAREER_WORK_VALUES.length &&
    CAREER_WORK_VALUES.every((item) => Number.isInteger((workValues as Record<string, unknown>)[item.code]) &&
      Number((workValues as Record<string, unknown>)[item.code]) >= 1 &&
      Number((workValues as Record<string, unknown>)[item.code]) <= 5));
  const explorationProfile = input.explorationProfile;
  const validExplorationProfile = explorationProfile === undefined || validateCareerExplorationProfile(explorationProfile);
  const rankingWeights = input.rankingWeights;
  const validRankingWeights = rankingWeights === undefined || Boolean(rankingWeights &&
    typeof rankingWeights === 'object' && !Array.isArray(rankingWeights) &&
    CAREER_RANKING_FACTORS.every(({ code }) =>
      (code === 'taskPreferences' || code === 'resumeSkills' || code === 'workActivities' || code === 'knowledge' || code === 'workContext') && !Object.hasOwn(rankingWeights, code) ||
      Object.hasOwn(rankingWeights, code) &&
        Number.isInteger((rankingWeights as Record<string, unknown>)[code]) &&
        Number((rankingWeights as Record<string, unknown>)[code]) >= 0 &&
        Number((rankingWeights as Record<string, unknown>)[code]) <= 5
    ) &&
    Object.keys(rankingWeights).every((code) => CAREER_RANKING_FACTORS.some((factor) => factor.code === code)) &&
    CAREER_RANKING_FACTORS.some(({ code }) => Number((rankingWeights as Record<string, unknown>)[code] ?? 0) > 0));
  return validWorkValues &&
    validExplorationProfile &&
    validRankingWeights &&
    validEducation.has(input.educationLevel as CareerEducationLevel) &&
    validTraining.has(input.trainingCommitment as CareerTrainingCommitment) &&
    (input.priority === undefined || validPriorities.has(input.priority as CareerPriority)) &&
    typeof input.minimumAnnualPay === 'number' &&
    Number.isInteger(input.minimumAnnualPay) &&
    input.minimumAnnualPay >= 0 &&
    input.minimumAnnualPay <= 400000 &&
    Object.keys(input).every((key) => ['instrumentVersion', 'ratings', 'workValues', 'educationLevel', 'trainingCommitment', 'minimumAnnualPay', 'priority', 'rankingWeights', 'explorationProfile'].includes(key));
}

export function normalizeCareerAssessmentAnswers(answers: CareerAssessmentAnswers): CareerAssessmentAnswers {
  const workValues = Object.fromEntries(CAREER_WORK_VALUES.map((value) => [
    value.code,
    answers.workValues?.[value.code] ?? 3
  ])) as Record<CareerWorkValueCode, number>;
  return {
    ...answers,
    instrumentVersion: answers.instrumentVersion ?? 1,
    workValues,
    priority: answers.priority ?? 'interest',
    rankingWeights: normalizeCareerRankingWeights(answers.rankingWeights, answers.priority ?? 'interest'),
    ...(answers.explorationProfile ? { explorationProfile: { ...answers.explorationProfile, activityRatings: answers.explorationProfile.activityRatings ?? {}, knowledgeRatings: answers.explorationProfile.knowledgeRatings ?? {}, contextRatings: answers.explorationProfile.contextRatings ?? {} } } : {})
  };
}

export function calculateWorkValueFit(
  preferences: Partial<Record<CareerWorkValueCode, number>> | undefined,
  occupation: Partial<Record<CareerWorkValueCode, number>>
): number | null {
  if (!preferences || CAREER_WORK_VALUES.some((value) => !Number.isFinite(preferences[value.code]))) return null;
  if (CAREER_WORK_VALUES.some((value) => !Number.isFinite(occupation[value.code]))) return null;
  const difference = CAREER_WORK_VALUES.reduce((sum, value) => {
    const preferred = (Number(preferences[value.code]) - 1) / 4;
    const occupational = (Number(occupation[value.code]) - 1) / 6;
    return sum + Math.abs(preferred - occupational);
  }, 0) / CAREER_WORK_VALUES.length;
  return Math.round((1 - difference) * 100);
}

export function calculatePrioritizedWorkValueFit(
  preferences: Partial<Record<CareerWorkValueCode, number>> | undefined,
  occupation: Partial<Record<CareerWorkValueCode, number>>
): number | null {
  if (!preferences || CAREER_WORK_VALUES.some((value) => !Number.isFinite(preferences[value.code]))) return null;
  if (CAREER_WORK_VALUES.some((value) => !Number.isFinite(occupation[value.code]))) return null;
  const comparisons = CAREER_WORK_VALUES.map((value) => ({
    weight: Math.max(0, Number(preferences[value.code]) - 1),
    difference: Math.abs((Number(preferences[value.code]) - 1) / 4 - (Number(occupation[value.code]) - 1) / 6)
  })).filter((item) => item.weight > 0);
  const totalWeight = comparisons.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight === 0) return null;
  const weightedDifference = comparisons.reduce((sum, item) => sum + item.difference * item.weight, 0) / totalWeight;
  return Math.round((1 - weightedDifference) * 100);
}

export function calculateInterestProfile(
  ratings: Record<string, number>,
  instrumentVersion: CareerAssessmentInstrumentVersion = 1
): CareerInterestProfile {
  const result = {} as CareerInterestProfile;
  const groups = instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION
    ? CAREER_QUESTION_GROUPS
    : [
        { code: 'R', questions: ['r1','r2','r3','r4','r5','r6'] },
        { code: 'I', questions: ['i1','i2','i3','i4','i5','i6'] },
        { code: 'A', questions: ['a1','a2','a3','a4','a5','a6'] },
        { code: 'S', questions: ['s1','s2','s3','s4','s5','s6'] },
        { code: 'E', questions: ['e1','e2','e3','e4','e5','e6'] },
        { code: 'C', questions: ['c1','c2','c3','c4','c5','c6'] }
      ];
  for (const group of groups) {
    const values = group.questions.map((question) => typeof question === 'string' ? ratings[question] : ratings[question.id]);
    const validValues = values.filter((value): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5);
    if (validValues.length !== values.length) throw new Error('Complete every career interest question before continuing.');
    result[group.code as CareerInterestCode] = instrumentVersion === CAREER_ASSESSMENT_INSTRUMENT_VERSION
      ? validValues.reduce((sum, value) => sum + value - 1, 0)
      : Math.round((validValues.reduce((sum, value) => sum + value, 0) / validValues.length) * 100) / 100;
  }
  return result;
}

export function educationLevelValue(level: CareerEducationLevel): number {
  return ({ 'no-credential': 0, 'high-school': 1, 'some-college': 2, certificate: 2, associate: 3, bachelor: 4, graduate: 6 })[level];
}

export function maximumEducationForTraining(commitment: CareerTrainingCommitment): number {
  return ({ none: 1, 'under-year': 2, 'one-two-years': 3, 'four-years': 4, graduate: 6, open: 6 })[commitment];
}

export function educationRequirementLevel(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (/no formal educational credential/.test(normalized)) return 0;
  if (/high school|ged/.test(normalized)) return 1;
  if (/postsecondary nondegree|postsecondary.*award|certificate/.test(normalized)) return 2;
  if (/some college/.test(normalized)) return 2;
  if (/associate/.test(normalized)) return 3;
  if (/bachelor/.test(normalized)) return 4;
  if (/master/.test(normalized)) return 5;
  if (/doctoral|professional degree/.test(normalized)) return 6;
  return null;
}

export function pearsonInterestCorrelation(
  person: CareerInterestProfile,
  occupation: Partial<CareerInterestProfile>
): number | null {
  const pairs: Array<{ person: number; occupation: number }> = [];
  for (const { code } of CAREER_INTERESTS) {
    const personValue = person[code];
    const occupationValue = occupation[code];
    if (typeof personValue !== 'number' || !Number.isFinite(personValue) ||
        typeof occupationValue !== 'number' || !Number.isFinite(occupationValue)) return null;
    pairs.push({ person: personValue, occupation: occupationValue });
  }
  if (pairs.length === 0) return null;

  const meanPerson = pairs.reduce((sum, pair) => sum + pair.person, 0) / pairs.length;
  const meanOccupation = pairs.reduce((sum, pair) => sum + pair.occupation, 0) / pairs.length;
  let numerator = 0;
  let personVariance = 0;
  let occupationVariance = 0;
  for (const pair of pairs) {
    const personDelta = pair.person - meanPerson;
    const occupationDelta = pair.occupation - meanOccupation;
    numerator += personDelta * occupationDelta;
    personVariance += personDelta ** 2;
    occupationVariance += occupationDelta ** 2;
  }
  const denominator = Math.sqrt(personVariance * occupationVariance);
  if (!denominator) return null;
  return Math.max(-1, Math.min(1, numerator / denominator));
}

export function careerInterestFitForCorrelation(correlation: number | null): CareerInterestFit | null {
  if (correlation === null || !Number.isFinite(correlation) || correlation < 0) return null;
  if (correlation >= 0.729) return 'Best Fit';
  if (correlation >= 0.608) return 'Great Fit';
  return 'Good Fit';
}

export function pearsonInterestMatch(
  person: CareerInterestProfile,
  occupation: Partial<CareerInterestProfile>
): number {
  const correlation = pearsonInterestCorrelation(person, occupation);
  return correlation === null ? 50 : Math.round((correlation + 1) * 50);
}

export interface CareerRoiEstimate {
  annualPayDifference: number;
  paybackYears: number | null;
  fiveYearNetDifference: number;
  tenYearNetDifference: number;
}

function clampFiniteNonnegative(value: number, maximum: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(maximum, value)) : 0;
}

export function calculateCareerRoi(
  medianAnnualWage: number,
  currentAnnualIncome: number,
  totalTrainingCost: number
): CareerRoiEstimate {
  const wage = clampFiniteNonnegative(medianAnnualWage, 1_000_000);
  const income = clampFiniteNonnegative(currentAnnualIncome, 1_000_000);
  const cost = clampFiniteNonnegative(totalTrainingCost, 500_000);
  const annualPayDifference = wage - income;
  return {
    annualPayDifference,
    paybackYears: cost === 0 ? 0 : annualPayDifference > 0 ? cost / annualPayDifference : null,
    fiveYearNetDifference: annualPayDifference * 5 - cost,
    tenYearNetDifference: annualPayDifference * 10 - cost
  };
}
