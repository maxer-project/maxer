export const CAREER_EXPLORATION_OPTIONS = {
  stage: [
    { value: 'not-sure', label: 'Not sure / prefer not to say' },
    { value: 'first-career', label: 'Choosing a first career' },
    { value: 'exploring', label: 'Exploring without a clear direction' },
    { value: 'early-career', label: 'Early in my career and reconsidering' },
    { value: 'changing', label: 'Changing careers or industries' },
    { value: 'returning', label: 'Returning to work or restarting' }
  ],
  workModes: [
    { value: 'hands-on', label: 'Build, repair, operate, or work with physical systems', description: 'Tools, equipment, materials, fieldwork, and practical problem-solving.' },
    { value: 'analysis', label: 'Investigate, research, calculate, or solve complex problems', description: 'Evidence, science, data, diagnosis, and careful reasoning.' },
    { value: 'creative', label: 'Design, write, invent, or create things', description: 'Original ideas, visual work, communication, and making new things.' },
    { value: 'people', label: 'Teach, help, advise, care for, or serve people', description: 'Explaining, supporting, guiding, and working directly with others.' },
    { value: 'organizing', label: 'Coordinate people, information, or operations', description: 'Planning, improving processes, managing details, and keeping work moving.' },
    { value: 'building', label: 'Build systems, products, or organizations', description: 'Developing, implementing, maintaining, and improving something over time.' }
  ],
  environment: [
    { value: 'no-preference', label: 'No preference / still figuring it out' },
    { value: 'indoor', label: 'Mostly indoors' },
    { value: 'outdoor', label: 'Outdoors or in the field' },
    { value: 'mixed', label: 'A mix of indoor and outdoor settings' },
    { value: 'remote', label: 'Remote or location-flexible when possible' }
  ],
  collaboration: [
    { value: 'no-preference', label: 'No preference / depends on the work' },
    { value: 'independent', label: 'Mostly independent work' },
    { value: 'small-team', label: 'A small, close-working team' },
    { value: 'public-facing', label: 'Frequent interaction with customers, patients, or the public' },
    { value: 'leadership', label: 'Leading, teaching, or coordinating others' },
    { value: 'mixed', label: 'A balance of independent and collaborative work' }
  ],
  pace: [
    { value: 'no-preference', label: 'No preference / not sure yet' },
    { value: 'steady', label: 'Steady, predictable pace' },
    { value: 'fast-changing', label: 'Fast-moving with frequent decisions' },
    { value: 'deep-focus', label: 'Long periods of focused, uninterrupted work' },
    { value: 'varied', label: 'Varied days with different kinds of tasks' }
  ],
  priorities: [
    { value: 'income', label: 'Strong long-term earning potential' },
    { value: 'stability', label: 'Reliable employment and stability' },
    { value: 'flexibility', label: 'Schedule or location flexibility' },
    { value: 'impact', label: 'Meaningful contribution or public impact' },
    { value: 'creativity', label: 'Creative freedom and original work' },
    { value: 'autonomy', label: 'Independence and control over decisions' },
    { value: 'advancement', label: 'Advancement and leadership opportunities' },
    { value: 'learning', label: 'Continuous learning and intellectual challenge' }
  ],
  investment: [
    { value: 'low-cost', label: 'Keep education and training costs as low as possible' },
    { value: 'earn-while-learn', label: 'Prefer paid training, apprenticeships, or earning while learning' },
    { value: 'degree-open', label: 'Open to a degree if the long-term value is clear' },
    { value: 'open', label: 'Open to different routes; compare the trade-offs first' }
  ],
  timeline: [
    { value: 'undecided', label: 'I do not know yet' },
    { value: 'immediate', label: 'I need a realistic path into work soon' },
    { value: 'under-year', label: 'I could prepare for up to one year' },
    { value: 'one-two-years', label: 'I could invest one to two years' },
    { value: 'three-four-years', label: 'I could invest three to four years' },
    { value: 'longer', label: 'I am open to a longer path' }
  ],
  dealbreakers: [
    { value: 'night-shifts', label: 'Night shifts or unpredictable schedules' },
    { value: 'physical-demand', label: 'Heavy physical demands' },
    { value: 'high-stress', label: 'High-pressure or crisis-driven work' },
    { value: 'frequent-travel', label: 'Frequent travel' },
    { value: 'customer-facing', label: 'Frequent customer or public interaction' },
    { value: 'desk-bound', label: 'Being at a desk for most of the day' },
    { value: 'repetitive', label: 'Highly repetitive tasks' },
    { value: 'income-uncertainty', label: 'Unpredictable income or commission-only pay' }
  ]
} as const;

type OptionValue<T extends readonly { value: string }[]> = T[number]['value'];
export type CareerWorkMode = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.workModes>;
type CareerExplorationStage = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.stage>;
type CareerExplorationEnvironment = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.environment>;
type CareerExplorationCollaboration = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.collaboration>;
type CareerExplorationPace = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.pace>;
type CareerExplorationPriority = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.priorities>;
type CareerExplorationInvestment = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.investment>;
type CareerExplorationTimeline = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.timeline>;
type CareerExplorationDealbreaker = OptionValue<typeof CAREER_EXPLORATION_OPTIONS.dealbreakers>;

export interface CareerActivityOption {
  id: string;
  label: string;
}

export interface CareerExplorationProfile {
  stage: CareerExplorationStage;
  workModes: CareerWorkMode[];
  environment: CareerExplorationEnvironment;
  collaboration: CareerExplorationCollaboration;
  pace: CareerExplorationPace;
  priorities: CareerExplorationPriority[];
  investment: CareerExplorationInvestment;
  timeline: CareerExplorationTimeline;
  dealbreakers: CareerExplorationDealbreaker[];
  activityRatings: Record<string, number>;
  knowledgeRatings: Record<string, number>;
  contextRatings: Record<string, number>;
}

export const DEFAULT_CAREER_EXPLORATION_PROFILE: CareerExplorationProfile = {
  stage: 'not-sure',
  workModes: [],
  environment: 'no-preference',
  collaboration: 'no-preference',
  pace: 'no-preference',
  priorities: [],
  investment: 'open',
  timeline: 'undecided',
  dealbreakers: [],
  activityRatings: {},
  knowledgeRatings: {},
  contextRatings: {}
};

const optionValues = <T extends readonly { value: string }[]>(options: T): Set<string> =>
  new Set(options.map((option) => option.value));

const validValues = {
  stage: optionValues(CAREER_EXPLORATION_OPTIONS.stage),
  workModes: optionValues(CAREER_EXPLORATION_OPTIONS.workModes),
  environment: optionValues(CAREER_EXPLORATION_OPTIONS.environment),
  collaboration: optionValues(CAREER_EXPLORATION_OPTIONS.collaboration),
  pace: optionValues(CAREER_EXPLORATION_OPTIONS.pace),
  priorities: optionValues(CAREER_EXPLORATION_OPTIONS.priorities),
  investment: optionValues(CAREER_EXPLORATION_OPTIONS.investment),
  timeline: optionValues(CAREER_EXPLORATION_OPTIONS.timeline),
  dealbreakers: optionValues(CAREER_EXPLORATION_OPTIONS.dealbreakers)
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validSelection(value: unknown, allowed: Set<string>, maximum: number): value is string[] {
  return Array.isArray(value) &&
    value.length <= maximum &&
    value.every((item) => typeof item === 'string' && allowed.has(item)) &&
    new Set(value).size === value.length;
}

function validatePreferenceRatings(value: unknown, maximum: number): boolean {
  return value === undefined || (
    isRecord(value) && Object.keys(value).length <= maximum &&
    Object.entries(value).every(([id, rating]) =>
      /^\d+\.[A-Z]\.\d+\.[a-z](?:\.\d+)?$/.test(id) &&
      typeof rating === 'number' && Number.isInteger(rating) && rating >= 1 && rating <= 5
    )
  );
}

export function validateCareerExplorationProfile(value: unknown): value is CareerExplorationProfile {
  if (!isRecord(value)) return false;
  const baseKeys = ['stage', 'workModes', 'environment', 'collaboration', 'pace', 'priorities', 'investment', 'timeline', 'dealbreakers'];
  const optionalKeys = ['activityRatings', 'knowledgeRatings', 'contextRatings'];
  const keys = Object.keys(value);
  const shapeIsValid = baseKeys.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => baseKeys.includes(key) || optionalKeys.includes(key)) &&
    keys.length >= baseKeys.length && keys.length <= baseKeys.length + optionalKeys.length;
  return shapeIsValid &&
    validatePreferenceRatings(value.activityRatings, 41) &&
    validatePreferenceRatings(value.knowledgeRatings, 33) &&
    validatePreferenceRatings(value.contextRatings, 57) &&
    typeof value.stage === 'string' && validValues.stage.has(value.stage) &&
    validSelection(value.workModes, validValues.workModes, 3) &&
    typeof value.environment === 'string' && validValues.environment.has(value.environment) &&
    typeof value.collaboration === 'string' && validValues.collaboration.has(value.collaboration) &&
    typeof value.pace === 'string' && validValues.pace.has(value.pace) &&
    validSelection(value.priorities, validValues.priorities, 3) &&
    typeof value.investment === 'string' && validValues.investment.has(value.investment) &&
    typeof value.timeline === 'string' && validValues.timeline.has(value.timeline) &&
    validSelection(value.dealbreakers, validValues.dealbreakers, 4);
}

const WORK_MODE_TERMS: Record<CareerWorkMode, string[]> = {
  'hands-on': ['repair', 'install', 'maintain', 'operate', 'operat', 'assemble', 'assembl', 'inspect', 'construct', 'equipment', 'machine', 'tool'],
  analysis: ['analyze', 'analyz', 'analyse', 'research', 'investigate', 'investigat', 'test', 'evaluate', 'evaluat', 'diagnose', 'diagnos', 'calculate', 'calculat', 'data', 'study'],
  creative: ['design', 'create', 'creat', 'develop', 'write', 'writ', 'compose', 'compos', 'produce', 'produc', 'draw', 'illustrate', 'illustrat', 'edit'],
  people: ['teach', 'advise', 'advis', 'assist', 'counsel', 'help', 'serve', 'serv', 'train', 'communicate', 'communicat', 'instruct', 'patient'],
  organizing: ['coordinate', 'coordinat', 'schedule', 'schedul', 'organize', 'organiz', 'manage', 'manag', 'record', 'document', 'track', 'plan', 'supervise', 'supervis'],
  building: ['build', 'develop', 'implement', 'maintain', 'creat', 'improv', 'design', 'construct']
};

function normalizedTaskWords(value: string): Set<string> {
  return new Set(value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean).map((token) => {
    if (token.length > 6 && token.endsWith('ing')) return token.slice(0, -3);
    if (token.length > 5 && token.endsWith('ed')) return token.slice(0, -2);
    if (token.length > 4 && token.endsWith('s')) return token.slice(0, -1);
    return token;
  }));
}

export interface CareerWorkStyleEvidence {
  mode: CareerWorkMode;
  task: string;
}

export function findCareerWorkStyleEvidence(
  profile: CareerExplorationProfile | undefined,
  tasks: readonly { text: string; type: string }[]
): CareerWorkStyleEvidence[] {
  if (!profile?.workModes.length || !tasks.length) return [];
  const orderedTasks = [...tasks].toSorted((left, right) =>
    (left.type.toLowerCase() === 'core' ? 0 : 1) - (right.type.toLowerCase() === 'core' ? 0 : 1)
  );
  return profile.workModes.flatMap((mode) => {
    const terms = WORK_MODE_TERMS[mode];
    const task = orderedTasks.find((item) => {
      const words = normalizedTaskWords(item.text);
      return terms.some((term) => words.has(term));
    });
    return task ? [{ mode, task: task.text }] : [];
  }).slice(0, 3);
}
\nexport function calculateWorkActivitySimilarity(
  preferences: Record<string, number> | undefined,
  occupationActivities: Readonly<Record<string, number>>
): number | null {
  if (!preferences) return null;
  const preferenceEntries = Object.entries(preferences).filter(([, rating]) =>
    Number.isInteger(rating) && rating >= 1 && rating <= 5 && rating !== 3
  );
  if (preferenceEntries.length < 3) return null;
  const comparisons = preferenceEntries.flatMap(([id, rating]) => {
    const importance = occupationActivities[id];
    return Number.isFinite(importance) && importance >= 1 && importance <= 5
      ? [{ preference: rating, importance }]
      : [];
  });
  if (comparisons.length < 3 || comparisons.length / preferenceEntries.length < 0.5) return null;
  const meanDifference = comparisons.reduce((total, item) =>
    total + Math.abs(item.preference - item.importance) / 4, 0
  ) / comparisons.length;
  return Math.round((1 - meanDifference) * 100);
}


export function calculateKnowledgeSimilarity(
  preferences: Record<string, number> | undefined,
  occupationKnowledge: Readonly<Record<string, number>>
): number | null {
  return calculateWorkActivitySimilarity(preferences, occupationKnowledge);
}

export function calculateContextSimilarity(
  preferences: Record<string, number> | undefined,
  occupationContext: Readonly<Record<string, number>>
): number | null {
  return calculateWorkActivitySimilarity(preferences, occupationContext);
}
