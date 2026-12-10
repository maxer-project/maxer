import { randomUUID } from 'node:crypto';
import {
  calculateInterestProfile,
  calculateWorkValueFit,
  calculatePrioritizedWorkValueFit,
  normalizeCareerAssessmentAnswers,
  CAREER_RANKING_FACTORS,
  normalizeCareerRankingWeights,
  CAREER_WORK_VALUES,
  type CareerRankingFactor,
  educationLevelValue,
  educationRequirementLevel,
  maximumEducationForTraining,
  pearsonInterestCorrelation,
  careerInterestFitForCorrelation,
  type CareerInterestFit,
  type CareerAssessmentAnswers,
  type CareerInterestProfile
} from '#lib/career-assessment.js';
import { calculateContextSimilarity, calculateKnowledgeSimilarity, calculateWorkActivitySimilarity, findCareerWorkStyleEvidence, type CareerActivityOption, type CareerWorkStyleEvidence } from '#lib/career-exploration.js';
import { getDatabase } from './db/index.js';

interface MarketOccupation {
  title: string;
  soc: string;
  growthPercent: number | null;
  annualOpenings: number;
  medianAnnualWage: number | null;
  annualMeanWage?: number | null;
  typicalEducation?: string | null;
  relatedWorkExperience?: string | null;
  typicalOnTheJobTraining?: string | null;
}
interface MarketSnapshot {
  kind?: string;
  occupations?: MarketOccupation[];
  projectionsPublishedAt?: string;
  projectionsSourceUrl?: string;
  employmentReferencePeriod?: string;
  fetchedAt?: string;
  nextRefreshAt?: string;
  stale?: boolean;
  lastError?: string | null;
}
interface OccupationProfile {
  code: string;
  soc: string;
  title: string;
  description: string;
  interests: CareerInterestProfile;
  jobZone: number | null;
  workValues: Partial<Record<(typeof CAREER_WORK_VALUES)[number]['code'], number>>;
  tasks: Array<{ text: string; type: string }>;
  transferableSkills: Array<{ name: string; importanceScore: number; levelScore: number }>;
  softwareSkills: Array<{ name: string; hotTechnology: boolean; inDemand: boolean }>;
  workActivities: Record<string, number>;
  knowledge: Record<string, number>;
  workContext: Record<string, number>;
}
interface CareerMatch {
  soc: string;
  onetCode: string;
  title: string;
  matchScore: number;
  interestScore: number;
  interestCorrelation?: number | null;
  interestFit?: CareerInterestFit | null;
  jobZone?: number | null;
  educationFit: number;
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  workValueFit: number | null;
  growthPercent: number | null;
  annualOpenings: number | null;
  typicalEducation: string | null;
  relatedWorkExperience: string | null;
  typicalOnTheJobTraining: string | null;
  highlights: string[];
  rankingFactors?: Record<CareerRankingFactor, number | null>;
  rankingCoverage?: number;
  workStyleEvidence?: CareerWorkStyleEvidence[];
}
export interface SavedCareerAssessment {
  id: string;
  createdAt: string;
  updatedAt: string;
  answers: CareerAssessmentAnswers;
  interests: CareerInterestProfile;
  matches: CareerMatch[];
}
export interface CareerDataStatus {
  ready: boolean;
  occupations: number;
  interestProfiles: number;
  tasks: number;
  workValueRows: number;
  jobZoneRows: number;
  transferableSkillRows: number;
  softwareSkillRows: number;
  occupationEvidenceRows: number;
  workActivityRows: number;
  knowledgeRows: number;
  workContextRows: number;
  careerSkillDataAvailable: boolean;
  confirmedResumeSkillCount: number;
  workValueDataAvailable: boolean;
  workActivityDataAvailable: boolean;
  marketDataAvailable: boolean;
  marketDataStale: boolean;
}

const interestCodes = ['R', 'I', 'A', 'S', 'E', 'C'] as const;

function readMarketSnapshot(): MarketSnapshot | null {
  const row = getDatabase().sqlite.prepare('SELECT snapshot_json,fetched_at,next_refresh_at,last_error FROM labor_market_cache WHERE id=1').get() as { snapshot_json: string | null; fetched_at: string | null; next_refresh_at: string | null; last_error: string | null } | undefined;
  if (!row?.snapshot_json) return null;
  try {
    const parsed = JSON.parse(row.snapshot_json) as MarketSnapshot;
    if (parsed.kind === 'world-bank' || !Array.isArray(parsed.occupations)) return null;
    const nextRefreshAt = row.next_refresh_at ?? parsed.nextRefreshAt;
    const fetchedAt = row.fetched_at ?? parsed.fetchedAt;
    const refreshAt = nextRefreshAt ? Date.parse(nextRefreshAt) : Number.NaN;
    return {
      ...parsed,
      ...(fetchedAt === undefined ? {} : { fetchedAt }),
      ...(nextRefreshAt === undefined ? {} : { nextRefreshAt }),
      stale: Boolean(row.last_error) || !Number.isFinite(refreshAt) || Date.now() > refreshAt,
      lastError: row.last_error
    };
  } catch {
    return null;
  }
}

function marketBySoc(snapshot: MarketSnapshot | null): Map<string, MarketOccupation> {
  return new Map((snapshot?.occupations ?? []).map((item) => [item.soc, item]));
}

function readOccupationProfiles(includeMatchingEvidence = false): OccupationProfile[] {
  const rows = getDatabase().sqlite.prepare(`
    SELECT o.code,o.title,o.description,i.interest_code AS interestCode,i.interest_score AS interestScore,j.job_zone AS jobZone
    FROM onet_occupations o
    INNER JOIN onet_career_interests i ON i.occupation_code=o.code
    LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code
    WHERE o.code GLOB '[0-9][0-9]-[0-9][0-9][0-9][0-9].[0-9][0-9]'
    ORDER BY o.code
  `).all() as Array<{ code: string; title: string; description: string; interestCode: string; interestScore: number; jobZone: number | null }>;
  const grouped = new Map<string, OccupationProfile>();
  const workContextRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    "SELECT occupation_code AS occupationCode,element_id AS elementId,data_value AS dataValue FROM onet_occupation_evidence WHERE domain='work-context' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY occupation_code,element_id"
  ).all() as Array<{ occupationCode: string; elementId: string; dataValue: number }> : [];
  const workContextByCode = new Map<string, OccupationProfile['workContext']>();
  for (const row of workContextRows) {
    const context = workContextByCode.get(row.occupationCode) ?? {};
    context[row.elementId] = Number(row.dataValue);
    workContextByCode.set(row.occupationCode, context);
  }
  const knowledgeRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    "SELECT occupation_code AS occupationCode,element_id AS elementId,data_value AS dataValue FROM onet_occupation_evidence WHERE domain='knowledge' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY occupation_code,element_id"
  ).all() as Array<{ occupationCode: string; elementId: string; dataValue: number }> : [];
  const knowledgeByCode = new Map<string, OccupationProfile['knowledge']>();
  for (const row of knowledgeRows) {
    const knowledge = knowledgeByCode.get(row.occupationCode) ?? {};
    knowledge[row.elementId] = Number(row.dataValue);
    knowledgeByCode.set(row.occupationCode, knowledge);
  }
  const workActivityRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    "SELECT occupation_code AS occupationCode,element_id AS elementId,data_value AS dataValue FROM onet_occupation_evidence WHERE domain='work-activities' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY occupation_code,element_id"
  ).all() as Array<{ occupationCode: string; elementId: string; dataValue: number }> : [];
  const workActivitiesByCode = new Map<string, OccupationProfile['workActivities']>();
  for (const row of workActivityRows) {
    const activities = workActivitiesByCode.get(row.occupationCode) ?? {};
    activities[row.elementId] = Number(row.dataValue);
    workActivitiesByCode.set(row.occupationCode, activities);
  }
  const workValueRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,value_code AS valueCode,value_score AS valueScore FROM onet_work_values'
  ).all() as Array<{ occupationCode: string; valueCode: string; valueScore: number }> : [];
  const workValuesByCode = new Map<string, OccupationProfile['workValues']>();
  const tasksByCode = new Map<string, OccupationProfile['tasks']>();
  const taskRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,task_text AS taskText,task_type AS taskType FROM onet_occupation_tasks ORDER BY occupation_code,task_type,task_id'
  ).all() as Array<{ occupationCode: string; taskText: string; taskType: string }> : [];
  for (const row of taskRows) {
    const tasks = tasksByCode.get(row.occupationCode) ?? [];
    tasks.push({ text: row.taskText, type: row.taskType });
    tasksByCode.set(row.occupationCode, tasks);
  }
  const transferableSkillRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,skill_name AS name,importance_score AS importanceScore,level_score AS levelScore FROM onet_occupation_transferable_skills ORDER BY occupation_code,element_id'
  ).all() as Array<{ occupationCode: string; name: string; importanceScore: number; levelScore: number }> : [];
  const transferableSkillsByCode = new Map<string, OccupationProfile['transferableSkills']>();
  for (const row of transferableSkillRows) {
    const skills = transferableSkillsByCode.get(row.occupationCode) ?? [];
    skills.push({ name: row.name, importanceScore: Number(row.importanceScore), levelScore: Number(row.levelScore) });
    transferableSkillsByCode.set(row.occupationCode, skills);
  }
  const softwareSkillRows = includeMatchingEvidence ? getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,software_skill AS name,hot_technology AS hotTechnology,in_demand AS inDemand FROM onet_occupation_software_skills ORDER BY occupation_code,software_skill'
  ).all() as Array<{ occupationCode: string; name: string; hotTechnology: number; inDemand: number }> : [];
  const softwareSkillsByCode = new Map<string, OccupationProfile['softwareSkills']>();
  for (const row of softwareSkillRows) {
    const skills = softwareSkillsByCode.get(row.occupationCode) ?? [];
    skills.push({ name: row.name, hotTechnology: row.hotTechnology === 1, inDemand: row.inDemand === 1 });
    softwareSkillsByCode.set(row.occupationCode, skills);
  }
  for (const row of workValueRows) {
    const values = workValuesByCode.get(row.occupationCode) ?? {};
    values[row.valueCode as keyof typeof values] = Number(row.valueScore);
    workValuesByCode.set(row.occupationCode, values);
  }
  for (const row of rows) {
    const soc = row.code.slice(0, 7);
    if (!/^\d{2}-\d{4}$/.test(soc) || !/^\d{2}-\d{4}\.\d{2}$/.test(row.code) || !interestCodes.includes(row.interestCode as typeof interestCodes[number])) continue;
    let occupation = grouped.get(row.code);
    if (!occupation) {
      occupation = {
        code: row.code, soc, title: row.title, description: row.description,
        interests: {} as CareerInterestProfile,
        jobZone: row.jobZone === null ? null : Number(row.jobZone),
        workValues: workValuesByCode.get(row.code) ?? {},
        tasks: tasksByCode.get(row.code) ?? [],
        transferableSkills: transferableSkillsByCode.get(row.code) ?? [],
        softwareSkills: softwareSkillsByCode.get(row.code) ?? [],
        workActivities: workActivitiesByCode.get(row.code) ?? {},
        knowledge: knowledgeByCode.get(row.code) ?? {},
        workContext: workContextByCode.get(row.code) ?? {}
      };
      grouped.set(row.code, occupation);
    }
    occupation.interests[row.interestCode as typeof interestCodes[number]] = Number(row.interestScore);
  }
  return [...grouped.values()].filter((item) => interestCodes.every((code) => Number.isFinite(item.interests[code])));
}

type TaskPreferenceRating = 'appealing' | 'unsure' | 'not-for-me';
interface TaskPreferenceEvidence {
  text: string;
  rating: Exclude<TaskPreferenceRating, 'unsure'>;
}

const TASK_PREFERENCE_STOPWORDS = new Set([
  'a','an','and','are','as','at','be','by','for','from','in','into','is','it','of','on','or','that','the','their','to','with',
  'using','use','work','working','perform','performing','provide','providing','various','other','related','including','such'
]);

function taskTokens(value: string): Set<string> {
  return new Set(value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/)
    .map((token) => token.length > 6 && token.endsWith('ing') ? token.slice(0, -3)
      : token.length > 5 && token.endsWith('ed') ? token.slice(0, -2)
      : token.length > 4 && token.endsWith('s') ? token.slice(0, -1) : token)
    .filter((token) => token.length >= 3 && !TASK_PREFERENCE_STOPWORDS.has(token)));
}

function readTaskPreferences(ownerId: number): TaskPreferenceEvidence[] {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) return [];
  const rows = getDatabase().sqlite.prepare(
    'SELECT task_ratings_json AS taskRatings FROM career_workspaces WHERE owner_id=? ORDER BY updated_at DESC'
  ).all(ownerId) as Array<{ taskRatings: string }>;
  const seen = new Set<string>();
  const preferences: TaskPreferenceEvidence[] = [];
  for (const row of rows) {
    let parsed: unknown;
    try { parsed = JSON.parse(row.taskRatings); } catch { continue; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    for (const [text, rating] of Object.entries(parsed)) {
      const normalized = text.trim().toLowerCase();
      if (normalized.length < 12 || normalized.length > 1000 || seen.has(normalized)) continue;
      seen.add(normalized);
      if (rating === 'appealing' || rating === 'not-for-me') preferences.push({ text, rating });
    }
  }
  return preferences;
}

function taskSimilarity(left: Set<string>, right: Set<string>, idf: Map<string, number>): number {
  if (!left.size || !right.size) return 0;
  const weight = (tokens: Set<string>) => [...tokens].reduce((sum, token) => sum + (idf.get(token) ?? 1), 0);
  const intersection = [...left].filter((token) => right.has(token));
  if (!intersection.length) return 0;
  const overlapWeight = intersection.reduce((sum, token) => sum + (idf.get(token) ?? 1), 0);
  return 2 * overlapWeight / (weight(left) + weight(right));
}

function buildTaskIdf(profiles: OccupationProfile[], preferences: TaskPreferenceEvidence[]): Map<string, number> {
  const documents = [
    ...profiles.flatMap((profile) => profile.tasks.map((task) => task.text)),
    ...preferences.map((preference) => preference.text)
  ].map(taskTokens).filter((tokens) => tokens.size > 0);
  const frequency = new Map<string, number>();
  for (const tokens of documents) for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  return new Map([...frequency].map(([token, count]) => [token, Math.log(1 + documents.length / (1 + count)) + 1]));
}

function taskPreferenceScore(
  tasks: OccupationProfile['tasks'],
  preferences: TaskPreferenceEvidence[],
  idf: Map<string, number>
): number | null {
  if (tasks.length === 0 || preferences.length < 3) return null;
  const candidateTasks = tasks.map((task) => ({
    tokens: taskTokens(task.text),
    weight: task.type.toLowerCase() === 'core' ? 1 : 0.7
  })).filter((task) => task.tokens.size > 0);
  if (!candidateTasks.length) return null;
  const similarities = preferences.map((preference) => {
    const tokens = taskTokens(preference.text);
    const best = candidateTasks.reduce((maximum, candidate) =>
      Math.max(maximum, taskSimilarity(tokens, candidate.tokens, idf) * candidate.weight), 0);
    return { rating: preference.rating, similarity: best };
  });
  const appealing = similarities.filter((item) => item.rating === 'appealing');
  const notForMe = similarities.filter((item) => item.rating === 'not-for-me');
  const appealingAverage = appealing.length
    ? appealing.reduce((sum, item) => sum + item.similarity, 0) / appealing.length
    : 0;
  const notForMeAverage = notForMe.length
    ? notForMe.reduce((sum, item) => sum + item.similarity, 0) / notForMe.length
    : 0;
  const confidence = Math.min(1, preferences.length / 6);
  return Math.max(0, Math.min(100, Math.round(50 + (appealingAverage - notForMeAverage) * 50 * confidence)));
}

const SKILL_EQUIVALENCES = [
  ['customer service', 'customer support', 'service orientation'],
  ['problem solving', 'complex problem solving'],
  ['teamwork', 'team work', 'collaboration', 'coordination'],
  ['written communication', 'writing'],
  ['oral communication', 'verbal communication', 'speaking'],
  ['decision making', 'judgment and decision making'],
  ['mathematics', 'math'],
  ['data analysis', 'data analytics', 'analyzing data'],
  ['microsoft excel', 'excel'],
  ['microsoft powerpoint', 'powerpoint'],
  ['microsoft word', 'ms word'],
  ['sql', 'structured query language'],
  ['javascript', 'javascript programming'],
  ['python', 'python programming language'],
  ['project management', 'project coordination']
] as const;

function normalizeSkillLabel(value: string): string {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 120);
}

function skillLabelVariants(value: string): Set<string> {
  const normalized = normalizeSkillLabel(value);
  const group = SKILL_EQUIVALENCES.find((items) => items.some((item) => item === normalized));
  return new Set(group ? [...group] : [normalized]);
}

function skillLabelsMatch(left: string, right: Set<string>): boolean {
  return [...skillLabelVariants(left)].some((value) => right.has(value));
}

function readConfirmedResumeSkills(ownerId: number): string[] {
  if (!Number.isSafeInteger(ownerId) || ownerId !== 1) return [];
  const rows = getDatabase().sqlite.prepare(
    "SELECT e.value FROM resume_profile_entries e INNER JOIN resume_profiles p ON p.id=e.profile_id WHERE p.id=1 AND p.confirmed_at IS NOT NULL AND e.section='skills' AND e.entry_type='skill' ORDER BY e.sort_order,e.id LIMIT 120"
  ).all() as Array<{ value: string }>;
  return [...new Set(rows.map((row) => row.value.trim()).filter((value) => value.length >= 2 && value.length <= 120))];
}

interface ResumeSkillContext {
  normalizedSkills: Set<string>;
  hasTransferableEvidence: boolean;
  hasSoftwareEvidence: boolean;
}

function createResumeSkillContext(profiles: OccupationProfile[], skills: string[]): ResumeSkillContext | null {
  const normalizedSkills = new Set(skills.flatMap((skill) => [...skillLabelVariants(skill)]));
  if (!normalizedSkills.size) return null;
  const hasTransferableEvidence = profiles.some((profile) =>
    profile.transferableSkills.some((skill) => skillLabelsMatch(skill.name, normalizedSkills))
  );
  const hasSoftwareEvidence = profiles.some((profile) =>
    profile.softwareSkills.some((skill) => skillLabelsMatch(skill.name, normalizedSkills))
  );
  return hasTransferableEvidence || hasSoftwareEvidence
    ? { normalizedSkills, hasTransferableEvidence, hasSoftwareEvidence }
    : null;
}

function resumeSkillOverlapScore(profile: OccupationProfile, context: ResumeSkillContext | null): number | null {
  if (!context) return null;
  const components: Array<{ score: number; weight: number }> = [];
  if (context.hasTransferableEvidence && profile.transferableSkills.length) {
    const weighted = profile.transferableSkills.map((skill) => ({
      weight: skill.importanceScore * (0.7 + 0.3 * skill.levelScore / 7),
      matched: skillLabelsMatch(skill.name, context.normalizedSkills)
    }));
    const total = weighted.reduce((sum, item) => sum + item.weight, 0);
    if (total > 0) {
      const matched = weighted.reduce((sum, item) => sum + (item.matched ? item.weight : 0), 0);
      components.push({ score: matched / total * 100, weight: 0.65 });
    }
  }
  if (context.hasSoftwareEvidence && profile.softwareSkills.length) {
    const weighted = profile.softwareSkills.map((skill) => ({
      weight: 1 + (skill.hotTechnology ? 0.5 : 0) + (skill.inDemand ? 1 : 0),
      matched: skillLabelsMatch(skill.name, context.normalizedSkills)
    }));
    const total = weighted.reduce((sum, item) => sum + item.weight, 0);
    if (total > 0) {
      const matched = weighted.reduce((sum, item) => sum + (item.matched ? item.weight : 0), 0);
      components.push({ score: matched / total * 100, weight: 0.35 });
    }
  }
  const totalWeight = components.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight
    ? Math.round(components.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight)
    : null;
}

function educationFit(answers: CareerAssessmentAnswers, requirement: string | null | undefined): number {
  const required = educationRequirementLevel(requirement);
  if (required === null) return 55;
  const current = educationLevelValue(answers.educationLevel);
  if (current >= required) return 100;
  const allowed = Math.max(current, maximumEducationForTraining(answers.trainingCommitment));
  if (allowed >= required) return Math.max(65, 90 - (required - current) * 7);
  return Math.max(15, 55 - (required - allowed) * 12);
}

function priorityScore(answers: CareerAssessmentAnswers, occupation: MarketOccupation | undefined, maximumOpenings: number): number {
  const { priority, minimumAnnualPay } = answers;
  if (!occupation) return 50;
  if (priority === 'pay') {
    if (occupation.medianAnnualWage === null || minimumAnnualPay <= 0) return 50;
    return Math.max(0, Math.min(100, Math.round((occupation.medianAnnualWage / minimumAnnualPay) * 75)));
  }
  if (priority === 'growth') {
    if (occupation.growthPercent === null) return 50;
    return Math.max(0, Math.min(100, Math.round(50 + occupation.growthPercent * 1.5)));
  }
  if (priority === 'openings') {
    if (occupation.annualOpenings <= 0 || maximumOpenings <= 0) return 0;
    return Math.round(10 + 90 * Math.log1p(occupation.annualOpenings) / Math.log1p(maximumOpenings));
  }
  if (priority === 'shorter-training') {
    const required = educationRequirementLevel(occupation.typicalEducation);
    const additionalLevels = required === null ? null : Math.max(0, required - educationLevelValue(answers.educationLevel));
    return additionalLevels === null ? 50 : Math.max(0, 100 - additionalLevels * 22);
  }
  return 50;
}

function percentileScore(values: number[], current: number | null | undefined): number | null {
  if (current === null || current === undefined || !Number.isFinite(current) || !values.length) return null;
  if (values.length === 1) return 50;
  let lower = 0, equal = 0;
  for (const value of values) {
    if (value < current) lower += 1;
    else if (value === current) equal += 1;
  }
  return Math.round(((lower + Math.max(0, equal - 1) / 2) / (values.length - 1)) * 100);
}

function jobZonePreparationFit(
  jobZone: number | null,
  commitment: CareerAssessmentAnswers['trainingCommitment']
): number | null {
  if (jobZone === null || commitment === 'open') return null;
  const scores: Record<Exclude<CareerAssessmentAnswers['trainingCommitment'], 'open'>, Record<number, number>> = {
    none: { 2: 100, 3: 35, 4: 10, 5: 0 },
    'under-year': { 2: 100, 3: 70, 4: 20, 5: 0 },
    'one-two-years': { 2: 100, 3: 100, 4: 60, 5: 15 },
    'four-years': { 2: 100, 3: 100, 4: 100, 5: 60 },
    graduate: { 2: 100, 3: 100, 4: 100, 5: 100 }
  };
  return scores[commitment][jobZone] ?? null;
}

function trainingPathScore(
  answers: CareerAssessmentAnswers,
  profile: OccupationProfile,
  market: MarketOccupation | undefined
): number | null {
  const requiredEducation = educationRequirementLevel(market?.typicalEducation);
  const education = requiredEducation === null
    ? null
    : Math.max(0, Math.min(100, 100 - Math.max(0, requiredEducation - educationLevelValue(answers.educationLevel)) * 16));
  const preparation = jobZonePreparationFit(profile.jobZone, answers.trainingCommitment);
  const available = [
    ...(education === null ? [] : [{ score: education, weight: 0.55 }]),
    ...(preparation === null ? [] : [{ score: preparation, weight: 0.45 }])
  ];
  const totalWeight = available.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight ? Math.round(available.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight) : null;
}

function rankPercentile(values: number[], value: number | null | undefined): number | null {
  return percentileScore(values, value);
}

function recommendationCoverage(
  factors: Record<CareerRankingFactor, number | null>,
  weights: ReturnType<typeof normalizeCareerRankingWeights>
): number {
  const selectedWeight = CAREER_RANKING_FACTORS.reduce((sum, factor) => sum + weights[factor.code], 0);
  if (!selectedWeight) return 0;
  const availableWeight = CAREER_RANKING_FACTORS.reduce((sum, factor) =>
    sum + (weights[factor.code] > 0 && factors[factor.code] !== null ? weights[factor.code] : 0), 0);
  return Math.round(availableWeight / selectedWeight * 100);
}

function recommendationScore(
  factors: Record<CareerRankingFactor, number | null>,
  weights: ReturnType<typeof normalizeCareerRankingWeights>,
  fallback: number
): number {
  const included = CAREER_RANKING_FACTORS.flatMap(({ code }) => {
    const score = factors[code];
    return weights[code] > 0 && typeof score === 'number'
      ? [{ score, weight: weights[code] }]
      : [];
  });
  const totalWeight = included.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight
    ? Math.round(included.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight)
    : fallback;
}
function highlightsFor(
  profile: OccupationProfile,
  person: CareerInterestProfile,
  market: MarketOccupation | undefined,
  education: number,
  workValueFit: number | null
): string[] {
  const strongest = [...interestCodes].toSorted((a, b) => person[b] - person[a]).slice(0, 2);
  const strongestLabels: Record<string, string> = { R: 'hands-on', I: 'investigative', A: 'creative', S: 'people-focused', E: 'leadership', C: 'organized' };
  const highlights = ['Your strongest interests include ' + strongest.map((code) => strongestLabels[code]).join(' and ') + ' work.'];
  const occupationStrengths = new Set([...interestCodes].toSorted((a, b) => profile.interests[b] - profile.interests[a]).slice(0, 2));
  if (strongest.some((code) => occupationStrengths.has(code))) highlights.push('The occupation profile emphasizes activities that overlap with your top interests.');
  if (market?.medianAnnualWage) highlights.push('National median pay is $' + Math.round(market.medianAnnualWage).toLocaleString('en-US') + ' a year.');
  if (market?.growthPercent !== null && market?.growthPercent !== undefined) highlights.push('Employment is projected to change by ' + market.growthPercent.toFixed(1) + '% from 2025 to 2035.');
  if (education >= 85) highlights.push('The typical education entry point is compatible with your current education or stated training plans.');
  if (workValueFit !== null) highlights.push('Your stated preferences show ' + workValueFit + '/100 similarity to archived O*NET work-value data.');
  return highlights.slice(0, 5);
}

function careerInterestFitOrder(match: CareerMatch): number {
  const correlation = match.interestCorrelation;
  const fit = careerInterestFitForCorrelation(typeof correlation === 'number' ? correlation : null);
  if (fit === 'Best Fit') return 0;
  if (fit === 'Great Fit') return 1;
  if (fit === 'Good Fit') return 2;
  return typeof correlation === 'number' && Number.isFinite(correlation) && correlation < 0 ? 3 : 4;
}

function sortCareerMatches(matches: readonly CareerMatch[]): CareerMatch[] {
  const hasInterestCorrelation = matches.some((match) =>
    typeof match.interestCorrelation === 'number' && Number.isFinite(match.interestCorrelation)
  );
  if (!hasInterestCorrelation) {
    return matches.toSorted((left, right) =>
      right.matchScore - left.matchScore ||
      right.interestScore - left.interestScore ||
      left.title.localeCompare(right.title)
    );
  }
  return matches.toSorted((left, right) =>
    careerInterestFitOrder(left) - careerInterestFitOrder(right) ||
    right.matchScore - left.matchScore ||
    (typeof right.interestCorrelation === 'number' ? right.interestCorrelation : -Infinity) -
      (typeof left.interestCorrelation === 'number' ? left.interestCorrelation : -Infinity) ||
    left.title.localeCompare(right.title)
  );
}

function rankCareerMatches(answers: CareerAssessmentAnswers, ownerId: number): CareerMatch[] {
  const instrumentVersion = answers.instrumentVersion ?? 1;
  const isOfficialShortForm = instrumentVersion === 2;
  const person = calculateInterestProfile(answers.ratings, instrumentVersion);
  const profiles = readOccupationProfiles(true);
  if (profiles.length < 300) throw new Error('Career interest data is still being prepared. Start the Maxer worker and try again after the O*NET career data sync finishes.');
  const snapshot = readMarketSnapshot();
  const market = marketBySoc(snapshot);
  const maximumOpenings = Math.max(1, ...[...market.values()].map((item) => item.annualOpenings));
  const marketValues = [...market.values()];
  const wageValues = marketValues.flatMap((item) => item.medianAnnualWage !== null && Number.isFinite(item.medianAnnualWage) ? [item.medianAnnualWage] : []);
  const growthValues = marketValues.flatMap((item) => item.growthPercent !== null && Number.isFinite(item.growthPercent) ? [item.growthPercent] : []);
  const openingValues = marketValues.flatMap((item) => Number.isFinite(item.annualOpenings) && item.annualOpenings >= 0 ? [Math.log1p(item.annualOpenings)] : []);
  const weights = normalizeCareerRankingWeights(answers.rankingWeights, answers.priority ?? 'interest');
  const taskPreferences = isOfficialShortForm && weights.taskPreferences > 0 ? readTaskPreferences(ownerId) : [];
  const taskIdf = taskPreferences.length >= 3 ? buildTaskIdf(profiles, taskPreferences) : new Map<string, number>();
  const resumeSkillNames = isOfficialShortForm && weights.resumeSkills > 0 ? readConfirmedResumeSkills(ownerId) : [];
  const resumeSkillContext = resumeSkillNames.length ? createResumeSkillContext(profiles, resumeSkillNames) : null;
  const matches = profiles.map((profile) => {
    const occupationMarket = market.get(profile.soc);
    const interestCorrelation = pearsonInterestCorrelation(person, profile.interests);
    const interestScore = interestCorrelation === null ? 50 : Math.round((interestCorrelation + 1) * 50);
    const fit = educationFit(answers, occupationMarket?.typicalEducation);
    const priority = priorityScore(answers, occupationMarket, maximumOpenings);
    const workValueFit = calculateWorkValueFit(answers.workValues, profile.workValues);
    const medianWage = occupationMarket?.medianAnnualWage;
    const wagePercentile = typeof medianWage === 'number' ? rankPercentile(wageValues, medianWage) : null;
    const rankingFactors: Record<CareerRankingFactor, number | null> = {
      interest: interestCorrelation === null ? null : interestScore,
      pay: medianWage === null || medianWage === undefined || wagePercentile === null
        ? null
        : Math.round(wagePercentile * 0.35 +
          (answers.minimumAnnualPay > 0
            ? Math.min(100, medianWage / answers.minimumAnnualPay * 100) * 0.65
            : wagePercentile * 0.65)),
      growth: rankPercentile(growthValues, occupationMarket?.growthPercent),
      openings: occupationMarket?.annualOpenings === null || occupationMarket?.annualOpenings === undefined
        ? null
        : rankPercentile(openingValues, Math.log1p(Math.max(0, occupationMarket.annualOpenings))),
      training: trainingPathScore(answers, profile, occupationMarket),
      workValues: calculatePrioritizedWorkValueFit(answers.workValues, profile.workValues),
      taskPreferences: weights.taskPreferences > 0 && taskPreferences.length >= 3
        ? taskPreferenceScore(profile.tasks, taskPreferences, taskIdf)
        : null,
      resumeSkills: weights.resumeSkills > 0
        ? resumeSkillOverlapScore(profile, resumeSkillContext)
        : null,
      workActivities: weights.workActivities > 0
        ? calculateWorkActivitySimilarity(answers.explorationProfile?.activityRatings, profile.workActivities)
        : null,
      knowledge: weights.knowledge > 0
        ? calculateKnowledgeSimilarity(answers.explorationProfile?.knowledgeRatings, profile.knowledge)
        : null,
      workContext: weights.workContext > 0
        ? calculateContextSimilarity(answers.explorationProfile?.contextRatings, profile.workContext)
        : null
    };
    const legacyInterestWeight = answers.priority === 'interest' ? 0.68 : answers.priority === 'shorter-training' ? 0.5 : 0.58;
    const legacyEducationWeight = answers.priority === 'shorter-training' ? 0.2 : 0.1;
    const legacyWorkValueWeight = workValueFit === null ? 0 : 0.1;
    const legacyScore = Math.round(
      interestScore * legacyInterestWeight +
      fit * legacyEducationWeight +
      priority * (1 - legacyInterestWeight - legacyEducationWeight - legacyWorkValueWeight) +
      (workValueFit ?? 0) * legacyWorkValueWeight
    );
    const matchScore = isOfficialShortForm
      ? recommendationScore(rankingFactors, weights, interestScore)
      : legacyScore;
    const interestFit = isOfficialShortForm ? careerInterestFitForCorrelation(interestCorrelation) : null;
    return {
      soc: profile.soc,
      onetCode: profile.code,
      title: profile.title,
      matchScore,
      interestScore,
      ...(isOfficialShortForm ? {
        interestCorrelation,
        interestFit,
        rankingFactors,
        rankingCoverage: recommendationCoverage(rankingFactors, weights)
      } : {}),
      jobZone: profile.jobZone,
      educationFit: fit,
      medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
      annualMeanWage: occupationMarket?.annualMeanWage ?? null,
      workValueFit,
      growthPercent: occupationMarket?.growthPercent ?? null,
      annualOpenings: occupationMarket?.annualOpenings ?? null,
      typicalEducation: occupationMarket?.typicalEducation ?? null,
      relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
      typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
      highlights: highlightsFor(profile, person, occupationMarket, fit, workValueFit),
      workStyleEvidence: findCareerWorkStyleEvidence(answers.explorationProfile, profile.tasks)
    };
  });
  if (isOfficialShortForm) {
    const zonedProfiles = profiles.filter((profile) => profile.jobZone !== null);
    if (zonedProfiles.length < 800) throw new Error('O*NET Job Zone data is still being prepared. Start the Maxer worker and try again after the O*NET 31.0 career-data sync finishes.');
    const rankedMatches = matches.filter((match) =>
      CAREER_RANKING_FACTORS.some(({ code }) =>
        weights[code] > 0 &&
        match.rankingFactors?.[code] !== null &&
        match.rankingFactors?.[code] !== undefined
      )
    );
    return sortCareerMatches(rankedMatches);
  }
  return matches.toSorted((left, right) => right.matchScore - left.matchScore || right.interestScore - left.interestScore || left.title.localeCompare(right.title)).slice(0, 20);
}
export function getCareerActivityOptions(): CareerActivityOption[] {
  return getDatabase().sqlite.prepare(
    "SELECT DISTINCT element_id AS id,element_name AS label FROM onet_occupation_evidence WHERE domain='work-activities' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY element_id LIMIT 50"
  ).all() as CareerActivityOption[];
}

export function getCareerKnowledgeOptions(): CareerActivityOption[] {
  return getDatabase().sqlite.prepare(
    "SELECT DISTINCT element_id AS id,element_name AS label FROM onet_occupation_evidence WHERE domain='knowledge' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY element_id LIMIT 50"
  ).all() as CareerActivityOption[];
}

export function getCareerWorkContextOptions(): CareerActivityOption[] {
  return getDatabase().sqlite.prepare(
    "SELECT DISTINCT element_id AS id,element_name AS label FROM onet_occupation_evidence WHERE domain='work-context' AND scale_id='IM' AND category=-1 AND recommend_suppress=0 AND not_relevant=0 ORDER BY element_id LIMIT 60"
  ).all() as CareerActivityOption[];
}

export function getCareerDataStatus(): CareerDataStatus {
  const client = getDatabase().sqlite;
  const occupations = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupations').get() as { count: number }).count;
  const interestProfiles = (client.prepare('SELECT COUNT(*) AS count FROM onet_career_interests').get() as { count: number }).count;
  const tasks = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_tasks').get() as { count: number }).count;
  const workValueRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_work_values').get() as { count: number }).count;
  const jobZoneRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_job_zones').get() as { count: number }).count;
  const transferableSkillRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_transferable_skills').get() as { count: number }).count;
  const softwareSkillRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_software_skills').get() as { count: number }).count;
  const evidenceCounts = client.prepare(
    'SELECT domain,COUNT(*) AS count FROM onet_occupation_evidence GROUP BY domain'
  ).all() as Array<{ domain: string; count: number }>;
  const evidenceByDomain = new Map(evidenceCounts.map((item) => [item.domain, item.count]));
  const occupationEvidenceRows = evidenceCounts.reduce((sum, item) => sum + item.count, 0);
  const workActivityRows = evidenceByDomain.get('work-activities') ?? 0;
  const knowledgeRows = evidenceByDomain.get('knowledge') ?? 0;
  const workContextRows = evidenceByDomain.get('work-context') ?? 0;

  const confirmedResumeSkillCount = (client.prepare("SELECT COUNT(*) AS count FROM resume_profile_entries e INNER JOIN resume_profiles p ON p.id=e.profile_id WHERE p.id=1 AND p.confirmed_at IS NOT NULL AND e.section='skills' AND e.entry_type='skill'").get() as { count: number }).count;
  const market = readMarketSnapshot();
  return {
    ready: occupations >= 800 && interestProfiles >= 4000 && jobZoneRows >= 800,
    occupations, interestProfiles, tasks, workValueRows, jobZoneRows, transferableSkillRows, softwareSkillRows,
    occupationEvidenceRows, workActivityRows, knowledgeRows, workContextRows,
    careerSkillDataAvailable: transferableSkillRows >= 15000 && softwareSkillRows >= 20000,
    confirmedResumeSkillCount,
    workValueDataAvailable: workValueRows >= 4000,
    workActivityDataAvailable: workActivityRows >= 30000,
    marketDataAvailable: Boolean(market?.occupations?.length),
    marketDataStale: market?.stale ?? true
  };
}

type CareerAssessmentRow = {
  id: string; answers: string; interests: string; matches: string;
  createdAt: string; updatedAt: string;
};

function savedAssessmentFromRow(row: CareerAssessmentRow): SavedCareerAssessment | null {
  try {
    const matches = JSON.parse(row.matches) as CareerMatch[];
    return {
      id: row.id,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt || row.createdAt,
      answers: JSON.parse(row.answers) as CareerAssessmentAnswers,
      interests: JSON.parse(row.interests) as CareerInterestProfile,
      matches: sortCareerMatches(matches)
    };
  } catch {
    return null;
  }
}

const CAREER_ASSESSMENT_SELECT = `
  SELECT id,answers_json AS answers,interest_profile_json AS interests,
    matches_json AS matches,created_at AS createdAt,updated_at AS updatedAt
  FROM career_assessments
`;

export function getCareerAssessmentHistory(limit = 100): SavedCareerAssessment[] {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const rows = getDatabase().sqlite.prepare(CAREER_ASSESSMENT_SELECT + ' ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as CareerAssessmentRow[];
  return rows.flatMap((row) => {
    const saved = savedAssessmentFromRow(row);
    return saved ? [saved] : [];
  });
}

function getCareerAssessment(id: string): SavedCareerAssessment | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const row = getDatabase().sqlite.prepare(CAREER_ASSESSMENT_SELECT + ' WHERE id=? LIMIT 1')
    .get(id) as CareerAssessmentRow | undefined;
  return row ? savedAssessmentFromRow(row) : null;
}

export function getLatestCareerAssessment(): SavedCareerAssessment | null {
  return getCareerAssessmentHistory(1)[0] ?? null;
}

export function saveCareerAssessment(input: CareerAssessmentAnswers, ownerId: number): SavedCareerAssessment {
  const answers = normalizeCareerAssessmentAnswers(input);
  const interests = calculateInterestProfile(answers.ratings, answers.instrumentVersion);
  const matches = rankCareerMatches(answers, ownerId);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare('INSERT INTO career_assessments(id,answers_json,interest_profile_json,matches_json,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run(id, JSON.stringify(answers), JSON.stringify(interests), JSON.stringify(matches), createdAt, createdAt);
  return { id, createdAt, updatedAt: createdAt, answers, interests, matches };
}

export function updateCareerAssessment(id: string, input: CareerAssessmentAnswers, ownerId: number): SavedCareerAssessment | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const existing = getCareerAssessment(id);
  if (!existing) return null;
  const answers = normalizeCareerAssessmentAnswers(input);
  const interests = calculateInterestProfile(answers.ratings, answers.instrumentVersion);
  const matches = rankCareerMatches(answers, ownerId);
  const previousTimestamp = Date.parse(existing.updatedAt);
  const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : 0)).toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE career_assessments SET answers_json=?,interest_profile_json=?,matches_json=?,updated_at=? WHERE id=?'
  ).run(JSON.stringify(answers), JSON.stringify(interests), JSON.stringify(matches), updatedAt, id);
  return { id, createdAt: existing.createdAt, updatedAt, answers, interests, matches };
}

export function deleteCareerAssessment(id: string): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  return getDatabase().sqlite.prepare('DELETE FROM career_assessments WHERE id=?').run(id).changes === 1;
}

export const CAREER_CATEGORIES = [
  { value: '11', label: 'Management' },
  { value: '13', label: 'Business and finance' },
  { value: '15', label: 'Computers and mathematics' },
  { value: '17', label: 'Architecture and engineering' },
  { value: '19', label: 'Science and research' },
  { value: '21', label: 'Community and social service' },
  { value: '23', label: 'Legal' },
  { value: '25', label: 'Education and training' },
  { value: '27', label: 'Arts, media, and design' },
  { value: '29', label: 'Healthcare practitioners' },
  { value: '31', label: 'Healthcare support' },
  { value: '33', label: 'Protective services' },
  { value: '35', label: 'Food preparation and service' },
  { value: '37', label: 'Building and grounds' },
  { value: '39', label: 'Personal care and service' },
  { value: '41', label: 'Sales' },
  { value: '43', label: 'Office and administration' },
  { value: '45', label: 'Agriculture and natural resources' },
  { value: '47', label: 'Construction and extraction' },
  { value: '49', label: 'Installation, maintenance, and repair' },
  { value: '51', label: 'Production' },
  { value: '53', label: 'Transportation and material moving' }
] as const;

export interface CareerCatalogFilters {
  query: string;
  category: string;
  profileType?: 'all' | 'core' | 'specialty';
  minimumAnnualPay: number;
  minimumGrowth: number | null;
  maximumEducation: number | null;
  sort: 'title' | 'pay' | 'growth' | 'openings';
  page: number;
  pageSize: number;
}
interface CareerCatalogItem extends CareerMatch {
  description: string;
  category: string;
  sampleTask: string | null;
  profileCoverage: 'detailed' | 'taxonomy-only';
}
export interface CareerCatalogResult {
  careers: CareerCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function careerCategory(soc: string): string {
  return CAREER_CATEGORIES.find((item) => item.value === soc.slice(0, 2))?.label ?? 'Other occupations';
}

export function searchCareerCatalog(filters: CareerCatalogFilters): CareerCatalogResult {
  const client = getDatabase().sqlite;
  const detailedProfiles = new Map(readOccupationProfiles().map((profile) => [profile.code, profile]));
  const occupations = client.prepare(
    "SELECT code,title,description FROM onet_occupations WHERE code GLOB '[0-9][0-9]-[0-9][0-9][0-9][0-9].[0-9][0-9]' ORDER BY code"
  ).all() as Array<{ code: string; title: string; description: string }>;
  const market = marketBySoc(readMarketSnapshot());
  const taskRows = client.prepare(
    "SELECT occupation_code AS code,task_text AS text FROM onet_occupation_tasks WHERE lower(task_type)='core' ORDER BY occupation_code,task_id"
  ).all() as Array<{ code: string; text: string }>;
  const titleRows = client.prepare(
    'SELECT occupation_code AS code,title FROM onet_job_titles ORDER BY occupation_code,title'
  ).all() as Array<{ code: string; title: string }>;
  const firstTask = new Map<string, string>();
  const allTasks = new Map<string, string[]>();
  for (const task of taskRows) {
    if (!firstTask.has(task.code)) firstTask.set(task.code, task.text);
    const groupedTasks = allTasks.get(task.code) ?? [];
    groupedTasks.push(task.text);
    allTasks.set(task.code, groupedTasks);
  }
  const aliasesByCode = new Map<string, string[]>();
  for (const item of titleRows) {
    const aliases = aliasesByCode.get(item.code) ?? [];
    aliases.push(item.title);
    aliasesByCode.set(item.code, aliases);
  }
  const queryTokens = filters.query.toLocaleLowerCase('en-US').trim().split(/\s+/).filter(Boolean);
  const careers: CareerCatalogItem[] = [];
  for (const occupation of occupations) {
    const code = occupation.code;
    const soc = code.slice(0, 7);
    if (!/^\d{2}-\d{4}$/.test(soc)) continue;
    const profile = detailedProfiles.get(code);
    const occupationMarket = market.get(soc);
    if (filters.category && soc.slice(0, 2) !== filters.category) continue;
    if (filters.profileType === 'core' && !code.endsWith('.00')) continue;
    if (filters.profileType === 'specialty' && code.endsWith('.00')) continue;
    if (filters.minimumAnnualPay > 0 && (occupationMarket?.medianAnnualWage ?? -1) < filters.minimumAnnualPay) continue;
    if (filters.minimumGrowth !== null && (occupationMarket?.growthPercent ?? Number.NEGATIVE_INFINITY) < filters.minimumGrowth) continue;
    if (filters.maximumEducation !== null) {
      const required = educationRequirementLevel(occupationMarket?.typicalEducation);
      if (required === null || required > filters.maximumEducation) continue;
    }
    const sampleTask = firstTask.get(code) ?? null;
    const searchable = [
      occupation.title,
      occupation.description,
      ...(aliasesByCode.get(code) ?? []),
      ...(allTasks.get(code) ?? [])
    ].join(' ').toLocaleLowerCase('en-US');
    if (queryTokens.length && !queryTokens.every((token) => searchable.includes(token))) continue;
    careers.push({
      soc,
      onetCode: code,
      title: occupation.title,
      matchScore: 0,
      interestScore: 0,
      interestCorrelation: null,
      interestFit: null,
      jobZone: profile?.jobZone ?? null,
      educationFit: 0,
      medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
      annualMeanWage: occupationMarket?.annualMeanWage ?? null,
      workValueFit: null,
      growthPercent: occupationMarket?.growthPercent ?? null,
      annualOpenings: occupationMarket?.annualOpenings ?? null,
      typicalEducation: occupationMarket?.typicalEducation ?? null,
      relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
      typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
      description: occupation.description,
      category: careerCategory(soc),
      sampleTask,
      highlights: [],
      profileCoverage: profile ? 'detailed' : 'taxonomy-only'
    });
  }
  careers.sort((left, right) => {
    if (filters.sort === 'pay') return (right.medianAnnualWage ?? -1) - (left.medianAnnualWage ?? -1) || left.title.localeCompare(right.title);
    if (filters.sort === 'growth') return (right.growthPercent ?? -Infinity) - (left.growthPercent ?? -Infinity) || left.title.localeCompare(right.title);
    if (filters.sort === 'openings') return (right.annualOpenings ?? -1) - (left.annualOpenings ?? -1) || left.title.localeCompare(right.title);
    return left.title.localeCompare(right.title);
  });
  const pageSize = Math.max(1, Math.min(30, Math.floor(filters.pageSize)));
  const pageCount = Math.max(1, Math.ceil(careers.length / pageSize));
  const page = Math.max(1, Math.min(pageCount, Math.floor(filters.page)));
  return { careers: careers.slice((page - 1) * pageSize, page * pageSize), total: careers.length, page, pageSize, pageCount };
}

export interface CareerDescriptionMatch {
  soc: string;
  onetCode: string;
  title: string;
  matchScore: number;
  description: string;
  matchedTerms: string[];
  reasons: string[];
  avoidConflicts: string[];
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  growthPercent: number | null;
  annualOpenings: number | null;
  typicalEducation: string | null;
  sampleTask: string | null;
}

const DESCRIPTION_STOP_WORDS = new Set([
  'about','after','all','also','and','are','avoid','avoiding','being','can','could','day','did','doing','for','from','get','good','have',
  'hate','hated','hates','interested','into','just','like','looking','more','most','much','need','never','not','off','our','prefer','preferred','rather','role','some','that','the',
  'their','them','there','this','through','want','would','with','without','you','your'
]);
const CAREER_SYNONYMS: string[][] = [
  ['care','caring','support','assist','helping','help','service','patient','clients','students','teach','coach'],
  ['review','reviewing','inspect','inspecting','examine','examining','audit','auditing','check','checking','records'],
  ['prepare','preparing','plan','plans','planning','organize','organizing','schedule','scheduling'],
  ['analyze','analyzing','analysis','investigate','investigating','research','researching','data','information'],
  ['computer','computers','technology','software','coding','programming','cybersecurity','networking','systems','digital'],
  ['build','building','repair','repairs','fix','install','equipment','machines','hands','tools','construction'],
  ['create','creating','creative','design','designing','art','writing','write','media','visual'],
  ['lead','leading','leadership','manage','management','business','sell','sales','persuade','organize'],
  ['science','scientific','research','investigate','investigation','analyze','analysis','data','measure'],
  ['outdoors','outside','nature','environment','animals','plants','field'],
  ['protect','protection','safety','security','police','fire','emergency','enforce'],
  ['numbers','math','mathematics','accounting','budget','finance','financial','statistics'],
  ['travel','driving','drive','transport','delivery','vehicle','logistics','moving'],
  ['sales','sell','selling','selling products','persuade','persuasion','commission','prospecting','customers'],
  ['paperwork','administrative','administration','clerical','filing','data entry','routine','repetitive','forms'],
  ['outdoors','outside','nature','environment','animals','plants','field','landscaping']
];
const careerWord = (value: string) => value.toLocaleLowerCase('en-US').replace(/[^a-z0-9+#]+/g, ' ').trim();

function extractNegativeCareerTerms(description: string): Set<string> {
  const cue = /\b(?:do not|does not|did not|don't|don’t|doesn't|doesn’t|didn't|didn’t|avoid(?:ing)?|without|never|dislike(?:d|s)?|hate(?:d|s)?|rather not|prefer not to|not interested in|not looking for|not want(?:ed)? to)\b([^.!?]*)/gi;
  const terms = new Set<string>();
  for (const match of description.matchAll(cue)) {
    const clause = (match[1] ?? '').split(/\b(?:but|however|instead)\b/i, 1)[0] ?? '';
    for (const term of careerWord(clause).split(/\s+/)) {
      if (term.length >= 3 && !DESCRIPTION_STOP_WORDS.has(term)) terms.add(term);
    }
  }
  return terms;
}

export function findCareersFromDescription(description: string, limit = 12): CareerDescriptionMatch[] {
  const normalized = careerWord(description);
  const negativeTerms = extractNegativeCareerTerms(description);
  const terms = [...new Set(normalized.split(/\s+/).filter((term) =>
    term.length >= 3 && !DESCRIPTION_STOP_WORDS.has(term) && !negativeTerms.has(term)
  ))].slice(0, 50);
  if (terms.length < 2) return [];
  const profiles = readOccupationProfiles();
  const client = getDatabase().sqlite;
  const tasks = client.prepare(
    "SELECT occupation_code AS code,task_text AS text FROM onet_occupation_tasks WHERE lower(task_type)='core' ORDER BY occupation_code,task_id"
  ).all() as Array<{ code: string; text: string }>;
  const tasksByCode = new Map<string, string[]>();
  for (const row of tasks) {
    const group = tasksByCode.get(row.code) ?? [];
    group.push(row.text);
    tasksByCode.set(row.code, group);
  }
  const market = marketBySoc(readMarketSnapshot());
  const results: CareerDescriptionMatch[] = [];
  for (const profile of profiles) {
    const occupationTasks = tasksByCode.get(profile.code) ?? [];
    const titleWords = new Set(careerWord(profile.title).split(/\s+/));
    const taskWords = new Set(careerWord(occupationTasks.join(' ')).split(/\s+/));
    const descriptionWords = new Set(careerWord(profile.description).split(/\s+/));
    let points = 0;
    const matchedTerms: string[] = [];
    const reasons: string[] = [];
    for (const term of terms) {
      const synonymGroup = CAREER_SYNONYMS.find((group) => group.includes(term)) ?? [];
      const candidates = [term, ...synonymGroup.filter((candidate) => candidate !== term)];
      const titleMatch = candidates.some((candidate) => titleWords.has(candidate));
      const taskMatch = candidates.some((candidate) => taskWords.has(candidate));
      const detailMatch = candidates.some((candidate) => descriptionWords.has(candidate));
      if (titleMatch || taskMatch || detailMatch) {
        points += titleMatch ? 3 : taskMatch ? 2 : 1;
        matchedTerms.push(term);
        reasons.push((titleMatch ? 'Occupation title' : taskMatch ? 'Typical tasks' : 'Occupation description') + ' includes ' + term);
      }
    }
    let negativePenalty = 0;
    const avoidConflicts: string[] = [];
    for (const term of negativeTerms) {
      const synonymGroup = CAREER_SYNONYMS.find((group) => group.includes(term)) ?? [];
      const candidates = [term, ...synonymGroup.filter((candidate) => candidate !== term)];
      const titleMatch = candidates.some((candidate) => titleWords.has(candidate));
      const taskMatch = candidates.some((candidate) => taskWords.has(candidate));
      const detailMatch = candidates.some((candidate) => descriptionWords.has(candidate));
      if (titleMatch || taskMatch || detailMatch) {
        negativePenalty += titleMatch ? 18 : taskMatch ? 12 : 7;
        avoidConflicts.push((titleMatch ? 'Occupation title' : taskMatch ? 'Typical tasks' : 'Occupation description') + ' includes a type of work you said you would rather avoid: ' + term);
      }
    }
    const baseScore = Math.round((points / Math.max(1, terms.length * 3)) * 100);
    const score = Math.max(0, baseScore - Math.min(65, negativePenalty));
    if (matchedTerms.length >= 2) {
      const occupationMarket = market.get(profile.soc);
      results.push({
        soc: profile.soc, onetCode: profile.code, title: profile.title, matchScore: score,
        description: profile.description, matchedTerms: matchedTerms.slice(0, 8),
        reasons: reasons.slice(0, 4), avoidConflicts: avoidConflicts.slice(0, 3),
        medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
        annualMeanWage: occupationMarket?.annualMeanWage ?? null,
        growthPercent: occupationMarket?.growthPercent ?? null,
        annualOpenings: occupationMarket?.annualOpenings ?? null,
        typicalEducation: occupationMarket?.typicalEducation ?? null,
        sampleTask: occupationTasks[0] ?? null
      });
    }
  }
  return results.toSorted((left, right) => right.matchScore - left.matchScore || left.title.localeCompare(right.title))
    .slice(0, Math.max(1, Math.min(20, Math.floor(limit))));
}

interface RelatedCareer {
  soc: string;
  onetCode: string;
  title: string;
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  growthPercent: number | null;
}

export interface CareerEvidenceItem {
  id: string;
  name: string;
  scaleId: string;
  scaleName: string;
  category: number;
  categoryDescription: string | null;
  dataValue: number;
  sampleSize: number | null;
  standardError: number | null;
  lowerCiBound: number | null;
  upperCiBound: number | null;
}

export interface CareerEvidenceGroup {
  domain: 'abilities' | 'knowledge' | 'essential-skills' | 'education' | 'work-activities' | 'work-context';
  items: CareerEvidenceItem[];
}

export interface CareerDetail extends CareerMatch {
  jobZone: number | null;
  description: string;
  tasks: Array<{ text: string; type: string }>;
  occupationEvidence: CareerEvidenceGroup[];
  relatedCareers: RelatedCareer[];
  assessmentMatch: (Pick<CareerMatch, 'matchScore' | 'interestScore' | 'interestCorrelation' | 'jobZone' | 'educationFit' | 'workValueFit' | 'highlights'> & { interestFit: CareerInterestFit | null }) | null;
  marketReferencePeriod: string | null;
  marketPublishedAt: string | null;
  marketFetchedAt: string | null;
  marketStale: boolean;
  marketRefreshFailed: boolean;
  blsSourceUrl: string;
  onetSourceUrl: string;
  profileCoverage: 'detailed' | 'taxonomy-only';
}

export function getCareerDetail(occupationCode: string): CareerDetail | null {
  if (!/^\d{2}-\d{4}(?:\.\d{2})?$/.test(occupationCode)) return null;
  const client = getDatabase().sqlite;
  const profile = /^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)
    ? client.prepare("SELECT o.code,o.title,o.description,j.job_zone AS jobZone FROM onet_occupations o LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code WHERE o.code=? LIMIT 1").get(occupationCode) as { code: string; title: string; description: string; jobZone: number | null } | undefined
    : client.prepare("SELECT o.code,o.title,o.description,j.job_zone AS jobZone FROM onet_occupations o LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code WHERE substr(o.code,1,7)=? ORDER BY CASE WHEN o.code LIKE '%.00' THEN 0 ELSE 1 END,o.code LIMIT 1").get(occupationCode) as { code: string; title: string; description: string; jobZone: number | null } | undefined;
  if (!profile) return null;
  const profileInterestCount = (client.prepare('SELECT COUNT(DISTINCT interest_code) AS count FROM onet_career_interests WHERE occupation_code=?').get(profile.code) as { count: number }).count;
  const profileCoverage = profileInterestCount === 6 ? 'detailed' : 'taxonomy-only';
  const soc = profile.code.slice(0, 7);
  const tasks = client.prepare(`
    SELECT task_text AS text,task_type AS type FROM onet_occupation_tasks
    WHERE occupation_code=?
    ORDER BY CASE WHEN lower(task_type)='core' THEN 0 ELSE 1 END,task_id
    LIMIT 8
  `).all(profile.code) as Array<{ text: string; type: string }>;
  const evidenceRows = client.prepare(
    "SELECT e.domain,e.element_id AS id,e.element_name AS name,e.scale_id AS scaleId,e.scale_name AS scaleName,e.category,c.category_description AS categoryDescription,e.data_value AS dataValue,e.sample_size AS sampleSize,e.standard_error AS standardError,e.lower_ci_bound AS lowerCiBound,e.upper_ci_bound AS upperCiBound FROM onet_occupation_evidence e LEFT JOIN onet_education_categories c ON c.element_id=e.element_id AND c.scale_id=e.scale_id AND c.category=e.category WHERE e.occupation_code=? AND e.domain IN ('abilities','knowledge','essential-skills','education','work-activities','work-context') AND e.recommend_suppress=0 AND e.not_relevant=0 ORDER BY e.domain,CASE e.scale_id WHEN 'IM' THEN 0 ELSE 1 END,e.data_value DESC,e.element_id"
  ).all(profile.code) as Array<CareerEvidenceItem & { domain: CareerEvidenceGroup['domain'] }>;
  const evidenceByDomain = new Map<CareerEvidenceGroup['domain'], CareerEvidenceItem[]>();
  for (const row of evidenceRows) {
    const items = evidenceByDomain.get(row.domain) ?? [];
    if (items.length < 8) {
      items.push({
        id: row.id,
        name: row.name,
        scaleId: row.scaleId,
        scaleName: row.scaleName,
        category: Number(row.category),
        categoryDescription: row.categoryDescription ?? null,
        dataValue: Number(row.dataValue),
        sampleSize: row.sampleSize === null ? null : Number(row.sampleSize),
        standardError: row.standardError === null ? null : Number(row.standardError),
        lowerCiBound: row.lowerCiBound === null ? null : Number(row.lowerCiBound),
        upperCiBound: row.upperCiBound === null ? null : Number(row.upperCiBound)
      });
      evidenceByDomain.set(row.domain, items);
    }
  }
  const occupationEvidence = [...evidenceByDomain.entries()].map(([domain, items]) => ({ domain, items }));
  const snapshot = readMarketSnapshot();
  const occupationMarket = marketBySoc(snapshot).get(soc);
  const assessment = getLatestCareerAssessment();
  const assessmentMatch = assessment?.matches.find((item) => item.onetCode === profile.code) ?? assessment?.matches.find((item) => item.soc === soc && !item.onetCode);
  const relatedRows = client.prepare(`
    SELECT related_code AS code,related_title AS title,relatedness_tier AS tier,position
    FROM onet_related_occupations WHERE occupation_code=?
    ORDER BY CASE lower(relatedness_tier) WHEN 'primary-short' THEN 0 WHEN 'primary-long' THEN 1 ELSE 2 END,position
    LIMIT 12
  `).all(profile.code) as Array<{ code: string; title: string; tier: string; position: number }>;
  const market = marketBySoc(snapshot);
  const relatedCareers = relatedRows.map((item) => {
    const relatedSoc = item.code.slice(0, 7), relatedMarket = market.get(relatedSoc);
    return { soc: relatedSoc, onetCode: item.code, title: item.title, medianAnnualWage: relatedMarket?.medianAnnualWage ?? null, annualMeanWage: relatedMarket?.annualMeanWage ?? null, growthPercent: relatedMarket?.growthPercent ?? null };
  }).filter((item, index, list) => item.soc !== soc && list.findIndex((candidate) => candidate.soc === item.soc) === index).slice(0, 8);
  const match: CareerMatch = {
    soc, onetCode: profile.code, title: profile.title,
    matchScore: assessmentMatch?.matchScore ?? 0,
    interestScore: assessmentMatch?.interestScore ?? 0,
    interestCorrelation: assessmentMatch?.interestCorrelation ?? null,
    interestFit: assessmentMatch?.interestFit ?? null,
    jobZone: profile.jobZone,
    educationFit: assessmentMatch?.educationFit ?? 0,
    medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
    annualMeanWage: occupationMarket?.annualMeanWage ?? null,
    workValueFit: assessmentMatch?.workValueFit ?? null,
    growthPercent: occupationMarket?.growthPercent ?? null,
    annualOpenings: occupationMarket?.annualOpenings ?? null,
    typicalEducation: occupationMarket?.typicalEducation ?? null,
    relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
    typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
    highlights: assessmentMatch?.highlights ?? []
  };
  return {
    ...match,
    profileCoverage,
    jobZone: profile.jobZone,
    description: profile.description,
    tasks,
    occupationEvidence,
    relatedCareers,
    assessmentMatch: assessmentMatch ? { matchScore: assessmentMatch.matchScore, interestScore: assessmentMatch.interestScore, interestCorrelation: assessmentMatch.interestCorrelation ?? null, interestFit: assessmentMatch.interestFit ?? null, jobZone: profile.jobZone, educationFit: assessmentMatch.educationFit, workValueFit: assessmentMatch.workValueFit, highlights: assessmentMatch.highlights } : null,
    marketReferencePeriod: snapshot?.employmentReferencePeriod ?? null,
    marketPublishedAt: snapshot?.projectionsPublishedAt ?? null,
    marketFetchedAt: snapshot?.fetchedAt ?? null,
    marketStale: snapshot?.stale ?? true,
    marketRefreshFailed: Boolean(snapshot?.lastError),
    blsSourceUrl: snapshot?.projectionsSourceUrl ?? 'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm',
    onetSourceUrl: 'https://www.onetonline.org/link/summary/' + encodeURIComponent(profile.code)
  };
}
