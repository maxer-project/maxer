import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAREER_QUESTION_COUNT, CAREER_TOTAL_QUESTION_COUNT, CAREER_QUESTION_GROUPS, CAREER_WORK_VALUES, careerInterestFitForCorrelation, type CareerAssessmentAnswers } from '#lib/career-assessment.js';
import { DEFAULT_CAREER_EXPLORATION_PROFILE } from '#lib/career-exploration.js';
import { addCareerLearningResource, buildCareerLearningGuide, deleteCareerLearningResource, getCareerJobSources, listCareerLearningResources, listHiddenCareerRecommendationUrls, setCareerRecommendationHidden } from './career-learning.js';
import { deleteCareerFromWorkspace, getCareerWorkspace, listCareerWorkspaces, saveCareerToWorkspace, updateCareerWorkspace } from './career-workspace.js';
import { deleteCareerAssessment as removeSavedCareerAssessment, findCareersFromDescription, getCareerDataStatus, getCareerDetail, getCareerAssessmentHistory, getCareerActivityOptions, getCareerKnowledgeOptions, searchCareerCatalog } from './career-discovery.js';
import { getDatabase } from './db/index.js';
import { GET as getCareerAssessment, POST as createCareerAssessment } from '../../routes/api/career-assessments/+server.js';
import { PUT as updateCareerAssessment, DELETE as deleteCareerAssessment } from '../../routes/api/career-assessments/[id]/+server.js';
import { POST as describeCareers } from '../../routes/api/career-search/+server.js';
import { GET as listCareerWorkspaceApi, POST as createCareerWorkspaceApi, PUT as updateCareerWorkspaceApi } from '../../routes/api/career-workspace/+server.js';
import { DELETE as deleteCareerWorkspaceApi } from '../../routes/api/career-workspace/[code]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function requestEvent(
  method: string,
  path: '/api/career-search',
  body?: unknown,
  ownerId?: number | null
): Parameters<typeof describeCareers>[0];
function requestEvent(
  method: string,
  path: string,
  body?: unknown,
  ownerId?: number | null
): Parameters<typeof getCareerAssessment>[0];
function requestEvent(
  method: string,
  path: string,
  body?: unknown,
  ownerId: number | null = 1
): Parameters<typeof describeCareers>[0] | Parameters<typeof getCareerAssessment>[0] {
  const url = new URL(path, 'http://127.0.0.1:4173');
  const request = new Request(url, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  });
  return { locals: { ownerId }, request, url } as unknown as Parameters<typeof describeCareers>[0] | Parameters<typeof getCareerAssessment>[0];
}

function interestFitOrder(correlation: number | null): number {
  const fit = careerInterestFitForCorrelation(correlation);
  if (fit === 'Best Fit') return 0;
  if (fit === 'Great Fit') return 1;
  if (fit === 'Good Fit') return 2;
  return typeof correlation === 'number' && Number.isFinite(correlation) && correlation < 0 ? 3 : 4;
}

function answers(): CareerAssessmentAnswers {
  return {
    instrumentVersion: 2,
    ratings: Object.fromEntries(CAREER_QUESTION_GROUPS.flatMap((group) =>
      group.questions.map((question) => [question.id, group.code === 'R' || group.code === 'I' ? 5 : 2])
    )),
    workValues: Object.fromEntries(CAREER_WORK_VALUES.map((value, index) => [value.code, 2 + (index % 4)])) as NonNullable<CareerAssessmentAnswers['workValues']>,
    educationLevel: 'high-school',
    trainingCommitment: 'four-years',
    minimumAnnualPay: 65000,
    priority: 'interest',
    rankingWeights: { interest: 5, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 0, workActivities: 0, knowledge: 0 }
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-career-discovery-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  client.prepare("INSERT OR IGNORE INTO owners(id,password_hash,created_at) VALUES(1,'test-hash',?)").run(now);
  const occupationCount = 801;
  const occupations = Array.from({ length: occupationCount }, (_, index) => {
    const soc = '10-' + String(1000 + index);
    const code = soc + '.00';
    const title = 'Career Test Occupation ' + String(index + 1).padStart(3, '0');
    return { soc, code, title, description: title + ' uses practical knowledge to complete specialized work.' };
  });
  const addOccupation = client.prepare('INSERT INTO onet_occupations(code,title,description) VALUES(?,?,?)');
  const addInterest = client.prepare('INSERT INTO onet_career_interests(occupation_code,interest_code,interest_score) VALUES(?,?,?)');
  const addTask = client.prepare('INSERT INTO onet_occupation_tasks(occupation_code,task_id,task_text,task_type) VALUES(?,?,?,?)');
  const addRelated = client.prepare('INSERT INTO onet_related_occupations(occupation_code,related_code,related_title,relatedness_tier,position) VALUES(?,?,?,?,?)');
  const addWorkValue = client.prepare('INSERT INTO onet_work_values(occupation_code,value_code,value_score) VALUES(?,?,?)');
  const addJobZone = client.prepare('INSERT INTO onet_occupation_job_zones(occupation_code,job_zone) VALUES(?,?)');
  const addTransferableSkill = client.prepare('INSERT INTO onet_occupation_transferable_skills(occupation_code,element_id,skill_name,importance_score,level_score) VALUES(?,?,?,?,?)');
  const addSoftwareSkill = client.prepare('INSERT INTO onet_occupation_software_skills(occupation_code,element_id,software_skill,hot_technology,in_demand) VALUES(?,?,?,?,?)');
  const addEducationCategory = client.prepare('INSERT INTO onet_education_categories(element_id,scale_id,category,category_description) VALUES(?,?,?,?)');
  const addWorkContextCategory = client.prepare('INSERT INTO onet_work_context_categories(element_id,scale_id,category,category_description) VALUES(?,?,?,?)');
  const addOccupationEvidence = client.prepare('INSERT INTO onet_occupation_evidence(occupation_code,domain,element_id,element_name,scale_id,scale_name,category,data_value,sample_size,standard_error,lower_ci_bound,upper_ci_bound,recommend_suppress,not_relevant,date_updated,domain_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const addResumeProfile = client.prepare('INSERT INTO resume_profiles(id,source_resume_id,profile_json,confirmed_at) VALUES(1,NULL,?,?)');
  const addResumeSkill = client.prepare("INSERT INTO resume_profile_entries(id,profile_id,source_resume_id,section,entry_type,group_id,sort_order,category,title,organization,start_date,end_date,value,source_text,evidence_hash,updated_at) VALUES(?,1,NULL,'skills','skill',NULL,?,NULL,NULL,NULL,NULL,NULL,?,?,?,?)");
  const codes = ['R', 'I', 'A', 'S', 'E', 'C'];
  client.transaction(() => {
    for (const [index, occupation] of occupations.entries()) {
      addOccupation.run(occupation.code, occupation.title, occupation.description);
      addJobZone.run(occupation.code, index % 4 + 2);
    }
    for (const [index, occupation] of occupations.entries()) {
      codes.forEach((interest, position) => {
        addInterest.run(occupation.code, interest, 1 + ((index * (position + 2) + position * 3) % 7));
      });
      addTask.run(occupation.code, '1', index < 2
        ? 'Review records, analyze the information, and prepare a work plan.' + (index === 1 ? ' Sell products and complete repetitive paperwork.' : '')
        : 'Maintain equipment and monitor routine operations.', 'Core');
      CAREER_WORK_VALUES.forEach((value, position) => addWorkValue.run(occupation.code, value.code, 2 + ((index + position) % 5)));
      const related = occupations[index + 1];
      if (related) addRelated.run(occupation.code, related.code, related.title, 'primary-short', 1);
    }
    const specialtyCode = '10-1000.01';
    addOccupation.run(specialtyCode, 'Specialty Instrument Technician', 'Maintains and calibrates specialized measurement instruments.');
    addOccupation.run('99-9999.00', 'Summary Taxonomy Occupation', 'A taxonomy-only summary entry without individual occupational ratings.');
    addJobZone.run(specialtyCode, 2);
    codes.forEach((interest, position) => addInterest.run(specialtyCode, interest, [4, 5, 3, 2, 2, 4][position]!));
    addTask.run(specialtyCode, '1', 'Calibrate specialized measurement instruments and document test results.', 'Core');
    addTask.run(specialtyCode, '2', 'Inspect precision sensors and diagnose equipment faults.', 'Core');
    addTask.run(specialtyCode, '3', 'Document calibration measurements and test results.', 'Core');
    addTransferableSkill.run(specialtyCode, '1.A.1.a', 'Troubleshooting', 4.5, 6);
    addTransferableSkill.run(specialtyCode, '1.A.1.b', 'Quality Control Analysis', 4.4, 5);
    addTransferableSkill.run(specialtyCode, '1.A.1.c', 'Critical Thinking', 4.2, 6);
    addSoftwareSkill.run(specialtyCode, '1.A.2.a', 'Python', 1, 1);
    addSoftwareSkill.run(specialtyCode, '1.A.2.b', 'Microsoft Excel', 1, 1);
    addOccupationEvidence.run(specialtyCode, 'work-activities', '4.A.1.a.1', 'Getting Information', 'IM', 'Importance', -1, 5, 30, 0.1, 4.8, 5.0, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-activities', '4.A.1.a.2', 'Identifying Objects, Actions, and Events', 'IM', 'Importance', -1, 4, 30, 0.1, 3.8, 4.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-activities', '4.A.1.a.3', 'Inspecting Equipment, Structures, or Material', 'IM', 'Importance', -1, 2, 30, 0.1, 1.8, 2.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'knowledge', '2.C.1.a', 'Computers and Electronics', 'IM', 'Importance', -1, 5, 30, 0.1, 4.8, 5.0, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'knowledge', '2.C.2.a', 'Engineering and Technology', 'IM', 'Importance', -1, 4, 30, 0.1, 3.8, 4.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'knowledge', '2.A.1.a', 'Mathematics', 'IM', 'Importance', -1, 2, 30, 0.1, 1.8, 2.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-context', '4.C.1.a.1', 'Face-to-Face Discussions', 'IM', 'Importance', -1, 5, 30, 0.1, 4.8, 5.0, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-context', '4.C.1.a.2', 'Work With Work Group or Team', 'IM', 'Importance', -1, 4, 30, 0.1, 3.8, 4.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-context', '4.C.1.a.3', 'Time Pressure', 'IM', 'Importance', -1, 2, 30, 0.1, 1.8, 2.2, 0, 0, '2026-08', 'Analyst');
    addOccupationEvidence.run(specialtyCode, 'work-context', '4.C.1.a.1', 'Face-to-Face Discussions', 'CXP', 'Context (Categories 1-5)', 5, 65, 30, 0.1, 61, 69, 0, 0, '2026-08', 'Analyst');
    addEducationCategory.run('2.D.1', 'RL', 6, 'Bachelor degree');
    addWorkContextCategory.run('4.C.1.a.1', 'CXP', 5, 'Constant contact with others');
    addOccupationEvidence.run(specialtyCode, 'education', '2.D.1', 'Required Level of Education', 'RL', 'Required Level of Education', 6, 62, 30, 0.1, 61, 63, 0, 0, '2026-08', 'Analyst');
    addResumeProfile.run('{}', now);
    for (const [index, skill] of ['Troubleshooting', 'Quality Control Analysis', 'Critical Thinking', 'Python', 'Excel'].entries()) {
      addResumeSkill.run('career-skill-fixture-' + index, index, skill, skill, 'a'.repeat(64), now);
    }
    CAREER_WORK_VALUES.forEach((value, position) => addWorkValue.run(specialtyCode, value.code, 3 + (position % 3)));
  })();
  const marketSnapshot = {
    kind: 'bls',
    occupations: occupations.map((occupation, index) => ({
      title: occupation.title,
      soc: occupation.soc,
      growthPercent: 4 + (index % 15),
      annualOpenings: 1000 + index * 10,
      medianAnnualWage: 55000 + index * 100,
      annualMeanWage: 58000 + index * 125,
      typicalEducation: index % 2 ? "Bachelor's degree" : "Associate's degree",
      relatedWorkExperience: 'None',
      typicalOnTheJobTraining: 'Moderate-term on-the-job training'
    })),
    projectionsSourceUrl: 'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm',
    projectionsPublishedAt: '2026-08-27',
    employmentReferencePeriod: 'May 2025',
    fetchedAt: now,
    nextRefreshAt: new Date(Date.now() + 86400000).toISOString(),
    stale: false
  };
  client.prepare('INSERT INTO labor_market_cache(id,snapshot_json,fetched_at,next_refresh_at) VALUES(1,?,?,?)')
    .run(JSON.stringify(marketSnapshot), now, new Date(Date.now() + 86400000).toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('Find My Career data and API', () => {
  it('waits for complete occupation-interest data before enabling the assessment', () => {
    expect(CAREER_QUESTION_COUNT).toBe(60);
    expect(CAREER_TOTAL_QUESTION_COUNT).toBe(66);
    expect(getCareerDataStatus()).toMatchObject({
      ready: true,
      occupations: 803,
      interestProfiles: 4812,
      tasks: 804,
      workValueRows: 4812,
      jobZoneRows: 802,
      transferableSkillRows: 3,
      softwareSkillRows: 2,
      careerSkillDataAvailable: false,
      confirmedResumeSkillCount: 5,
      workValueDataAvailable: true,
      marketDataAvailable: true,
      marketDataStale: false
    });
  });

  it('marks BLS occupation data stale after its scheduled refresh time or a refresh error', () => {
    const client = getDatabase().sqlite;
    const nextRefreshAt = (client.prepare('SELECT next_refresh_at FROM labor_market_cache WHERE id=1').get() as { next_refresh_at: string }).next_refresh_at;
    client.prepare('UPDATE labor_market_cache SET next_refresh_at=? WHERE id=1').run('2000-01-01T00:00:00.000Z');
    expect(getCareerDataStatus().marketDataStale).toBe(true);
    client.prepare('UPDATE labor_market_cache SET next_refresh_at=?,last_error=? WHERE id=1').run(nextRefreshAt, 'BLS refresh failed');
    expect(getCareerDataStatus().marketDataStale).toBe(true);
    client.prepare('UPDATE labor_market_cache SET last_error=NULL WHERE id=1').run();
  });

  it('requires authentication and rejects incomplete questionnaire responses', async () => {
    expect((await getCareerAssessment(requestEvent('GET', '/api/career-assessments', undefined, null))).status).toBe(401);
    expect((await createCareerAssessment(requestEvent('POST', '/api/career-assessments', answers(), null))).status).toBe(401);
    const complete = answers();
    const incomplete = { ...complete, ratings: Object.fromEntries(Object.entries(complete.ratings).filter(([id]) => id !== CAREER_QUESTION_GROUPS[0]!.questions[0]!.id)) };
    expect((await createCareerAssessment(requestEvent('POST', '/api/career-assessments', incomplete))).status).toBe(400);
  });

  it('ranks occupations, persists results, and serves detailed career guides', async () => {
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', answers()));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string; matches: Array<{ soc: string; onetCode: string; title: string; matchScore: number; jobZone: number; interestCorrelation: number; interestFit: string | null; medianAnnualWage: number | null; workValueFit: number | null; rankingFactors?: Record<string, number | null>; rankingCoverage?: number }> } };
    expect(payload.assessment.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(payload.assessment.matches.length).toBeGreaterThan(40);
    expect(new Set(payload.assessment.matches.map((match) => match.jobZone)).size).toBe(4);
    expect([2, 3, 4, 5].every((zone) => payload.assessment.matches.filter((match) => match.jobZone === zone).length > 10)).toBe(true);
    expect(payload.assessment.matches.every((match, index, matches) =>
      index === 0 || match.matchScore <= matches[index - 1]!.matchScore
    )).toBe(true);
    expect(payload.assessment.matches.every((match, index, matches) =>
      index === 0 || match.matchScore !== matches[index - 1]!.matchScore ||
        interestFitOrder(match.interestCorrelation) >= interestFitOrder(matches[index - 1]!.interestCorrelation)
    )).toBe(true);
    expect(payload.assessment.matches.every((match) => match.rankingFactors !== undefined)).toBe(true);
    expect(payload.assessment.matches.every((match) => match.rankingCoverage === 100)).toBe(true);
    expect(payload.assessment.matches.every((match) => match.rankingFactors?.taskPreferences === null && match.rankingFactors?.resumeSkills === null)).toBe(true);
    expect(payload.assessment.matches.every((match) => match.matchScore >= 0 && match.matchScore <= 100)).toBe(true);
    expect(payload.assessment.matches.every((match) =>
      ['Best Fit', 'Great Fit', 'Good Fit'].includes(match.interestFit ?? '')
    )).toBe(true);
    expect(payload.assessment.matches.every((match) =>
      typeof match.interestCorrelation === 'number' && match.interestCorrelation >= 0
    )).toBe(true);
    expect(payload.assessment.matches.every((match) => match.medianAnnualWage !== null)).toBe(true);

    getDatabase().sqlite.prepare('UPDATE career_assessments SET matches_json=? WHERE id=?')
      .run(JSON.stringify([...payload.assessment.matches].reverse()), payload.assessment.id);
    const stored = await getCareerAssessment(requestEvent('GET', '/api/career-assessments'));
    expect(stored.status).toBe(200);
    const saved = await stored.json() as { assessment: { id: string; answers: CareerAssessmentAnswers; matches: Array<{ soc: string; matchScore: number; interestCorrelation: number | null }> }; assessments: Array<{ id: string }> };
    expect(saved.assessment.id).toBe(payload.assessment.id);
    expect(saved.assessment.answers).toEqual(answers());
    expect(saved.assessments).toHaveLength(1);
    expect(saved.assessment.matches.every((match, index, matches) =>
      index === 0 || match.matchScore <= matches[index - 1]!.matchScore
    )).toBe(true);
    expect(payload.assessment.matches.some((match) => match.workValueFit !== null)).toBe(true);

    const firstMatch = payload.assessment.matches[0]!;
    const detail = getCareerDetail(firstMatch.onetCode);
    expect(detail).toMatchObject({
      soc: firstMatch.soc,
      title: firstMatch.title,
      matchScore: firstMatch.matchScore,
      description: expect.stringContaining('uses practical knowledge'),
      typicalEducation: expect.any(String),
      medianAnnualWage: expect.any(Number),
      tasks: [expect.objectContaining({ type: 'Core' })],
      assessmentMatch: expect.objectContaining({ matchScore: firstMatch.matchScore })
    });
    expect(detail?.relatedCareers.length).toBeGreaterThan(0);
  });


  it('normalizes legacy exploration preference maps when loading saved assessments', async () => {
    const profile = {
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      workModes: ['analysis' as const],
      activityRatings: { '4.A.1.a.1': 5 },
      knowledgeRatings: { '2.C.1.a': 4 }
    };
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...answers(),
      explorationProfile: profile
    }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string } };
    const assessmentId = payload.assessment.id;
    const client = getDatabase().sqlite;

    try {
      const row = client.prepare('SELECT answers_json FROM career_assessments WHERE id=?').get(assessmentId) as { answers_json: string };
      const storedAnswers = JSON.parse(row.answers_json) as { explorationProfile: Record<string, unknown> };
      delete storedAnswers.explorationProfile.activityRatings;
      delete storedAnswers.explorationProfile.knowledgeRatings;
      client.prepare('UPDATE career_assessments SET answers_json=? WHERE id=?')
        .run(JSON.stringify(storedAnswers), assessmentId);

      const saved = getCareerAssessmentHistory().find((item) => item.id === assessmentId);
      expect(saved?.answers.explorationProfile).toMatchObject({
        workModes: ['analysis'],
        activityRatings: {},
        knowledgeRatings: {}
      });
    } finally {
      removeSavedCareerAssessment(assessmentId);
    }
  });

  it('keeps an assessment successful when its optional progress reward fails', async () => {
    const client = getDatabase().sqlite;
    let assessmentId: string | undefined;
    client.exec(`
      CREATE TEMP TRIGGER fail_career_progress_event
      BEFORE INSERT ON progress_events
      BEGIN
        SELECT RAISE(ABORT, 'synthetic optional gamification failure');
      END;
    `);
    try {
      const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', answers()));
      expect(response.status).toBe(200);
      const payload = await response.json() as { assessment: { id: string } };
      assessmentId = payload.assessment.id;
      expect(assessmentId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(getCareerAssessmentHistory().some((item) => item.id === assessmentId)).toBe(true);
    } finally {
      client.exec('DROP TRIGGER IF EXISTS fail_career_progress_event');
      if (assessmentId) removeSavedCareerAssessment(assessmentId);
    }
  });

  it('changes the personalized career order when users change factor priorities', async () => {
    const base = answers();
    const interestOnly = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...base,
      rankingWeights: { interest: 5, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 0 }
    }));
    const payOnly = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...base,
      rankingWeights: { interest: 0, pay: 5, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 0 }
    }));
    expect(interestOnly.status).toBe(200);
    expect(payOnly.status).toBe(200);
    const interestPayload = await interestOnly.json() as { assessment: { id: string; matches: Array<{ soc: string; matchScore: number; interestCorrelation: number | null; interestFit: string | null; rankingFactors: Record<string, number | null> }> } };
    const payPayload = await payOnly.json() as { assessment: { id: string; matches: Array<{ soc: string; matchScore: number; interestCorrelation: number | null; interestFit: string | null; rankingFactors: Record<string, number | null> }> } };
    expect(interestPayload.assessment.matches.map((match) => match.soc)).not.toEqual(payPayload.assessment.matches.map((match) => match.soc));
    expect(interestPayload.assessment.matches.length).toBeGreaterThan(0);
    expect(interestPayload.assessment.matches.every((match) =>
      typeof match.interestCorrelation === 'number' && match.interestCorrelation >= 0
    )).toBe(true);
    expect(payPayload.assessment.matches.some((match) => match.rankingFactors.pay === 100)).toBe(true);
    expect(payPayload.assessment.matches.every((match, index, matches) =>
      index === 0 || match.matchScore <= matches[index - 1]!.matchScore
    )).toBe(true);
    expect(payPayload.assessment.matches[0]?.rankingFactors.pay).toBe(100);
    expect(payPayload.assessment.matches.some((match) => match.interestCorrelation !== null && match.interestCorrelation < 0 && match.interestFit === null)).toBe(true);
    expect(interestPayload.assessment.matches[0]?.rankingFactors.pay).toBeGreaterThanOrEqual(0);
    removeSavedCareerAssessment(interestPayload.assessment.id);
    removeSavedCareerAssessment(payPayload.assessment.id);
  });

  it('uses only confirmed resume skills and O*NET skill evidence for resume overlap ranking', async () => {
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...answers(),
      rankingWeights: { interest: 0, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 5, workActivities: 0, knowledge: 0 }
    }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string; matches: Array<{ onetCode: string; matchScore: number; rankingFactors: Record<string, number | null>; rankingCoverage: number }> } };
    const specialtyMatch = payload.assessment.matches.find((match) => match.onetCode === '10-1000.01');
    expect(specialtyMatch).toBeDefined();
    expect(specialtyMatch?.rankingFactors.resumeSkills).toBe(100);
    expect(specialtyMatch?.rankingCoverage).toBe(100);
    expect(specialtyMatch?.matchScore).toBe(specialtyMatch?.rankingFactors.resumeSkills);
    expect(payload.assessment.matches.every((match) => match.rankingFactors.resumeSkills === null || match.onetCode === '10-1000.01')).toBe(true);
    removeSavedCareerAssessment(payload.assessment.id);
  });

  it('compares subject preferences with O*NET occupation knowledge ratings', async () => {
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...answers(),
      explorationProfile: {
        ...DEFAULT_CAREER_EXPLORATION_PROFILE,
        knowledgeRatings: { '2.C.1.a': 5, '2.C.2.a': 4, '2.A.1.a': 2 }
      },
      rankingWeights: { interest: 0, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 0, workActivities: 0, knowledge: 5 }
    }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string; matches: Array<{ onetCode: string; interestFit: string | null; interestCorrelation: number | null; rankingFactors: Record<string, number | null> }> } };
    expect(payload.assessment.matches).toHaveLength(1);
    expect(payload.assessment.matches[0]).toMatchObject({
      onetCode: '10-1000.01',
      rankingFactors: { knowledge: 100 }
    });
    expect(payload.assessment.matches[0]?.interestFit).toBeDefined();
    expect(payload.assessment.matches[0]?.interestCorrelation).toBeDefined();
    removeSavedCareerAssessment(payload.assessment.id);
  });

  it('scores selected O*NET work activities independently of the official interest bands', async () => {
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...answers(),
      explorationProfile: {
        ...DEFAULT_CAREER_EXPLORATION_PROFILE,
        activityRatings: { '4.A.1.a.1': 5, '4.A.1.a.2': 4, '4.A.1.a.3': 2 }
      },
      rankingWeights: { interest: 0, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 0, resumeSkills: 0, workActivities: 5 }
    }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string; matches: Array<{ onetCode: string; matchScore: number; interestCorrelation: number | null; interestFit: string | null; rankingFactors: Record<string, number | null> }> } };
    expect(payload.assessment.matches).toHaveLength(1);
    expect(payload.assessment.matches[0]).toMatchObject({
      onetCode: '10-1000.01',
      rankingFactors: { workActivities: 100 }
    });
    expect(payload.assessment.matches[0]?.interestFit).toBeDefined();
    expect(payload.assessment.matches[0]?.interestCorrelation).toBeDefined();
    removeSavedCareerAssessment(payload.assessment.id);
  });

  it('shows occupation evidence with readable education categories and quality metadata', () => {
    const detail = getCareerDetail('10-1000.01');
    expect(detail?.occupationEvidence).toEqual(expect.arrayContaining([
      expect.objectContaining({
        domain: 'education',
        items: expect.arrayContaining([
          expect.objectContaining({
            id: '2.D.1',
            category: 6,
            categoryDescription: 'Bachelor degree',
            dataValue: 62,
            sampleSize: 30,
            lowerCiBound: 61,
            upperCiBound: 63
          })
        ])
      })
    ]));
    expect(detail?.occupationEvidence).toEqual(expect.arrayContaining([
      expect.objectContaining({
        domain: 'work-context',
        scaleId: 'CXP',
        scaleName: 'Context (Categories 1-5)',
        items: expect.arrayContaining([
          expect.objectContaining({
            id: '4.C.1.a.1',
            category: 5,
            categoryDescription: 'Constant contact with others',
            dataValue: 65
          })
        ])
      })
    ]));
    expect(detail?.occupationEvidence.some((group) => group.domain === 'abilities')).toBe(false);
  });

  it('exposes current work activity options only from unsuppressed O*NET importance rows', () => {
    expect(getCareerActivityOptions()).toEqual([
      { id: '4.A.1.a.1', label: 'Getting Information' },
      { id: '4.A.1.a.2', label: 'Identifying Objects, Actions, and Events' },
      { id: '4.A.1.a.3', label: 'Inspecting Equipment, Structures, or Material' }
    ]);
    expect(getCareerDataStatus().workActivityRows).toBe(3);
    expect(getCareerDataStatus().workActivityDataAvailable).toBe(false);
    expect(getCareerDataStatus().knowledgeRows).toBe(3);

    expect(getCareerKnowledgeOptions()).toEqual([
      { id: '2.A.1.a', label: 'Mathematics' },
      { id: '2.C.1.a', label: 'Computers and Electronics' },
      { id: '2.C.2.a', label: 'Engineering and Technology' }
    ]);
  });

  it('uses rated O*NET tasks to personalize recommendations without mixing task fit into interest bands', async () => {
    saveCareerToWorkspace(1, '10-1000.01', {
      'Calibrate specialized measurement instruments and document test results.': 'appealing',
      'Inspect precision sensors and diagnose equipment faults.': 'appealing',
      'Document calibration measurements and test results.': 'appealing'
    });
    saveCareerToWorkspace(1, '10-1000.00', {
      'Review records, analyze the information, and prepare a work plan.': 'not-for-me'
    });
    const response = await createCareerAssessment(requestEvent('POST', '/api/career-assessments', {
      ...answers(),
      explorationProfile: { ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: ['analysis', 'hands-on'] },
      rankingWeights: { interest: 0, pay: 0, growth: 0, openings: 0, training: 0, workValues: 0, taskPreferences: 5, resumeSkills: 0 }
    }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { assessment: { id: string; matches: Array<{ onetCode: string; matchScore: number; interestCorrelation: number | null; interestFit: string | null; rankingFactors: Record<string, number | null>; workStyleEvidence?: Array<{ mode: string; task: string }> }> } };
    const specialtyMatch = payload.assessment.matches.find((match) => match.onetCode === '10-1000.01');
    expect(specialtyMatch).toBeDefined();
    expect(specialtyMatch?.rankingFactors.taskPreferences).toBeGreaterThan(70);
    expect(specialtyMatch?.interestFit).toBeDefined();
    expect(specialtyMatch?.interestCorrelation).toBeDefined();
    expect(specialtyMatch?.matchScore).toBe(specialtyMatch?.rankingFactors.taskPreferences);
    expect(specialtyMatch?.workStyleEvidence?.map((item) => item.mode)).toEqual(['analysis', 'hands-on']);
    expect(specialtyMatch?.workStyleEvidence?.every((item) => item.task.length > 0)).toBe(true);
    removeSavedCareerAssessment(payload.assessment.id);
    deleteCareerFromWorkspace(1, '10-1000.01');
    deleteCareerFromWorkspace(1, '10-1000.00');
  });

  it('lists O*NET specialty profiles individually while retaining parent-SOC market data', () => {
    const catalog = searchCareerCatalog({
      query: '', category: '', profileType: 'specialty', minimumAnnualPay: 0,
      minimumGrowth: null, maximumEducation: null, sort: 'title', page: 1, pageSize: 10
    });
    expect(catalog.total).toBe(1);
    expect(catalog.careers[0]).toMatchObject({
      onetCode: '10-1000.01',
      title: 'Specialty Instrument Technician',
      medianAnnualWage: 55000,
      growthPercent: 4
    });
    expect(getCareerDetail('10-1000.01')).toMatchObject({
      onetCode: '10-1000.01',
      title: 'Specialty Instrument Technician',
      soc: '10-1000',
      description: expect.stringContaining('measurement instruments')
    });
  });

  it('includes taxonomy-only O*NET occupations in search without inventing personalized evidence', () => {
    const all = searchCareerCatalog({
      query: '', category: '', profileType: 'all', minimumAnnualPay: 0,
      minimumGrowth: null, maximumEducation: null, sort: 'title', page: 1, pageSize: 30
    });
    expect(all.total).toBe(803);
    const summary = searchCareerCatalog({
      query: 'Summary Taxonomy', category: '', profileType: 'all', minimumAnnualPay: 0,
      minimumGrowth: null, maximumEducation: null, sort: 'title', page: 1, pageSize: 10
    });
    expect(summary.total).toBe(1);
    expect(summary.careers[0]).toMatchObject({
      onetCode: '99-9999.00',
      profileCoverage: 'taxonomy-only',
      medianAnnualWage: null
    });
    expect(summary.careers[0]).not.toHaveProperty('matchScore');

    expect(getCareerDetail('99-9999.00')).toMatchObject({
      onetCode: '99-9999.00',
      profileCoverage: 'taxonomy-only',
      tasks: [],
      matchScore: null,
      interestScore: null,
      interestCorrelation: null,
      interestFit: null,
      educationFit: null,
      workValueFit: null,
      assessmentMatch: null
    });
  });

  it('builds learning guidance and keeps custom resources private to their owner', () => {
    const guide = buildCareerLearningGuide({
      soc: '15-1252',
      onetCode: '15-1252.00',
      title: 'Software Developers',
      typicalEducation: "Bachelor's degree",
      relatedWorkExperience: 'None',
      typicalOnTheJobTraining: 'None'
    });
    expect(guide.steps).toHaveLength(5);
    expect(guide.resources.some((item) => item.title === 'GitHub Skills')).toBe(true);
    expect(guide.resources.some((item) => item.title === 'Exercism language tracks and mentoring')).toBe(true);
    expect(guide.resources.some((item) => item.title === 'The Cyber Pantry')).toBe(false);
    expect(guide.resources.some((item) => item.title === 'The Odin Project')).toBe(true);
    expect(new Set(guide.resources.map((item) => item.url)).size).toBe(guide.resources.length);
    expect(guide.resources.every((item) => ['free', 'freemium', 'paid'].includes(item.access))).toBe(true);
    expect(guide.resources.filter((item) => item.access === 'paid')).toHaveLength(0);
    expect(guide.resources.length).toBeGreaterThan(35);
    expect(guide.resources.map((item) => item.title)).toEqual(expect.arrayContaining([
      'OpenLearn by The Open University',
      'HP LIFE free business courses',
      'NonprofitReady',
      'Google Applied Digital Skills',
      'Apprenticeship.gov'
    ]));
    expect(new Set(guide.resources.map((item) => item.type))).toEqual(new Set([
      'course', 'official', 'practice', 'community', 'reference', 'other'
    ]));
    expect(guide.resources.every((item) => item.type && item.category && item.accessNote)).toBe(true);
    expect(guide.resources.map((item) => item.title)).toContain('USAGov job-training guide');
    expect(guide.resources.map((item) => item.title)).not.toContain('USAGov free job training guide');
    const managementGuide = buildCareerLearningGuide({ soc: '11-1011', onetCode: '11-1011.00', title: 'Chief Executives', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(managementGuide.resources.map((item) => item.title)).toContain('SCORE free small-business mentoring');
    expect(managementGuide.resources.map((item) => item.title)).not.toContain('SCORE free mentoring');

    const cyberGuide = buildCareerLearningGuide({ soc: '15-1212', onetCode: '15-1212.00', title: 'Information Security Analysts', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(cyberGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['PortSwigger Web Security Academy', 'picoCTF by Carnegie Mellon', 'CyberDefenders community labs']));
    expect(cyberGuide.resources.find((item) => item.title === 'CyberDefenders community labs')).toEqual(expect.objectContaining({ access: 'freemium', accessNote: expect.stringContaining('paid') }));
    expect(cyberGuide.resources.find((item) => item.title === 'The Plug: free and free-tier cyber learning index')).toEqual(expect.objectContaining({ access: 'freemium' }));
    expect(cyberGuide.resources.find((item) => item.title === 'NIST NICE cybersecurity learning directory')).toEqual(expect.objectContaining({ access: 'freemium' }));
    const networkGuide = buildCareerLearningGuide({ soc: '15-1242', onetCode: '15-1242.00', title: 'Network and Computer Systems Administrators', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(networkGuide.resources.find((item) => item.title === 'Microsoft Learn')).toEqual(expect.objectContaining({ access: 'freemium' }));
    const dataGuide = buildCareerLearningGuide({ soc: '15-2051', onetCode: '15-2051.00', title: 'Data Scientists', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(dataGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['DataTalks.Club free courses and community', 'Kaggle Learn']));
    const animalCareGuide = buildCareerLearningGuide({ soc: '39-2011', onetCode: '39-2011.00', title: 'Animal Care and Service Workers', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Short-term on-the-job training' });
    expect(animalCareGuide.resources.map((item) => item.title)).toContain('ASPCA Pro');
    const childcareGuide = buildCareerLearningGuide({ soc: '39-9011', onetCode: '39-9011.00', title: 'Childcare Workers', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Short-term on-the-job training' });
    expect(childcareGuide.resources.map((item) => item.title)).toContain('Head Start Early Childhood Learning and Knowledge Center');
    expect(childcareGuide.resources.some((item) => item.title === 'ASPCA Pro')).toBe(false);
    const personalAppearanceGuide = buildCareerLearningGuide({ soc: '39-5012', onetCode: '39-5012.00', title: 'Hairdressers, Hairstylists, and Cosmetologists', typicalEducation: 'Postsecondary nondegree award', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(personalAppearanceGuide.resources.some((item) => item.title === 'ASPCA Pro')).toBe(false);
    const cnaGuide = buildCareerLearningGuide({ soc: '31-1131', onetCode: '31-1131.00', title: 'Nursing Assistants', typicalEducation: 'Postsecondary nondegree award', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Short-term on-the-job training' });
    expect(cnaGuide.resources.map((item) => item.title)).toContain('Nursing Assistant open textbook (WisTech Open)');
    const medicalLabGuide = buildCareerLearningGuide({ soc: '29-2011', onetCode: '29-2011.00', title: 'Medical and Clinical Laboratory Technologists', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(medicalLabGuide.resources.some((item) => item.title === 'Nursing Assistant open textbook (WisTech Open)')).toBe(false);
    const architectGuide = buildCareerLearningGuide({ soc: '17-1011', onetCode: '17-1011.00', title: 'Architects, Except Landscape and Naval', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Internship/residency' });
    expect(architectGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['NCARB candidate and architect resources', 'Archinect']));
    const veterinarianGuide = buildCareerLearningGuide({ soc: '29-1131', onetCode: '29-1131.00', title: 'Veterinarians', typicalEducation: 'Doctoral or professional degree', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(veterinarianGuide.resources.map((item) => item.title)).toContain('Merck Veterinary Manual');
    const reporterGuide = buildCareerLearningGuide({ soc: '27-3021', onetCode: '27-3021.00', title: 'Reporters and Correspondents', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Short-term on-the-job training' });
    expect(reporterGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['Google News Initiative courses', 'Investigative Reporters and Editors training']));
    const carpenterGuide = buildCareerLearningGuide({ soc: '47-2031', onetCode: '47-2031.00', title: 'Carpenters', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Apprenticeship' });
    expect(carpenterGuide.resources.map((item) => item.title)).toContain('r/Carpentry');
    const pilotGuide = buildCareerLearningGuide({ soc: '53-2011', onetCode: '53-2011.00', title: 'Airline Pilots, Copilots, and Flight Engineers', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Moderate-term on-the-job training' });
    expect(pilotGuide.resources.map((item) => item.title)).toContain('FAA Safety Team');
    expect(pilotGuide.resources.some((item) => item.title === 'FMCSA commercial driver resources')).toBe(false);
    const projectGuide = buildCareerLearningGuide({ soc: '13-1082', onetCode: '13-1082.00', title: 'Project Management Specialists', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(projectGuide.resources.map((item) => item.title)).toContain('PMI KICKOFF');
    const militaryGuide = buildCareerLearningGuide({ soc: '55-3011', onetCode: '55-3011.00', title: 'Military Enlisted Tactical Operations', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Varies' });
    expect(militaryGuide.resources.map((item) => item.title)).toContain('Today’s Military');
    const nurseGuide = buildCareerLearningGuide({ soc: '29-1141', onetCode: '29-1141.00', title: 'Registered Nurses', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(nurseGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['Open RN nursing textbooks', 'AllNurses specialty forums']));
    const electricianGuide = buildCareerLearningGuide({ soc: '47-2111', onetCode: '47-2111.00', title: 'Electricians', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Apprenticeship' });
    expect(electricianGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['ElectricianTalk forums', 'Empower Trade free electrical training']));
    expect(electricianGuide.resources.find((item) => item.title === 'Mike Holt free electrical articles')).toEqual(expect.objectContaining({ access: 'freemium' }));
    const paralegalGuide = buildCareerLearningGuide({ soc: '23-2011', onetCode: '23-2011.00', title: 'Paralegals and Legal Assistants', typicalEducation: 'Associate degree', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(paralegalGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['NALA Paralegal Resource Navigator', 'Perfectly Paralegal resource library', 'r/paralegal community']));
    expect(new Set(paralegalGuide.resources.map((item) => item.url)).size).toBe(paralegalGuide.resources.length);
    const socialWorkGuide = buildCareerLearningGuide({ soc: '21-1022', onetCode: '21-1022.00', title: 'Healthcare Social Workers', typicalEducation: "Master's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(socialWorkGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['INASW National Social Worker Community Resource Directory', 'SocialWorkersToolbox free practice library', 'NASW Social Work Talks podcast']));
    expect(socialWorkGuide.resources.some((item) => item.title === 'Open RN nursing textbooks')).toBe(false);
    const policeGuide = buildCareerLearningGuide({ soc: '33-3051', onetCode: '33-3051.00', title: 'Police and Sheriffs Patrol Officers', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Long-term on-the-job training' });
    expect(policeGuide.resources.map((item) => item.title)).toContain('COPS Training Portal');
    expect(policeGuide.resources).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Police1 law-enforcement community', access: 'freemium' })]));
    expect(policeGuide.resources.some((item) => item.title === 'r/EMS community')).toBe(false);
    const firefighterGuide = buildCareerLearningGuide({ soc: '33-2011', onetCode: '33-2011.00', title: 'Firefighters', typicalEducation: 'Postsecondary nondegree award', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Moderate-term on-the-job training' });
    expect(firefighterGuide.resources.map((item) => item.title)).toContain('r/Firefighting community');
    expect(firefighterGuide.resources.some((item) => item.title === 'r/EMS community')).toBe(false);
    const emsGuide = buildCareerLearningGuide({ soc: '29-2042', onetCode: '29-2042.00', title: 'Emergency Medical Technicians and Paramedics', typicalEducation: 'Postsecondary nondegree award', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(emsGuide.resources.map((item) => item.title)).toContain('r/EMS community');
    const attorneyGuide = buildCareerLearningGuide({ soc: '23-1011', onetCode: '23-1011.00', title: 'Lawyers', typicalEducation: 'Doctoral or professional degree', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(attorneyGuide.resources.some((item) => item.title === 'r/paralegal community')).toBe(false);
    const uxGuide = buildCareerLearningGuide({ soc: '15-1255', onetCode: '15-1255.00', title: 'Web and Digital Interface Designers', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'None', typicalOnTheJobTraining: 'None' });
    expect(uxGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['Designed.org free design mentorship community', 'Open Source Design community']));
    const graphicGuide = buildCareerLearningGuide({ soc: '27-1024', onetCode: '27-1024.00', title: 'Graphic Designers', typicalEducation: "Bachelor's degree", relatedWorkExperience: 'Portfolio', typicalOnTheJobTraining: 'None' });
    expect(graphicGuide.resources.map((item) => item.title)).toContain('Society of the Sacred Pixel design community');
    const photographyGuide = buildCareerLearningGuide({ soc: '27-4021', onetCode: '27-4021.00', title: 'Photographers', typicalEducation: 'High school diploma', relatedWorkExperience: 'Portfolio', typicalOnTheJobTraining: 'None' });
    expect(photographyGuide.resources.map((item) => item.title)).toEqual(expect.arrayContaining(['PIXLS.US photography community', 'darktable documentation']));
    const truckGuide = buildCareerLearningGuide({ soc: '53-3032', onetCode: '53-3032.00', title: 'Heavy and Tractor-Trailer Truck Drivers', typicalEducation: 'High school diploma', relatedWorkExperience: 'None', typicalOnTheJobTraining: 'Short-term on-the-job training' });
    expect(truckGuide.resources.map((item) => item.title)).toContain('FMCSA commercial driver guidance');
    const sources = getCareerJobSources('Software Developers');
    expect(new Set(sources.map((item) => item.market))).toEqual(new Set(['local', 'government', 'international', 'private', 'apprenticeship']));
    expect(new Set(sources.map((item) => item.url)).size).toBe(sources.length);
    expect(sources.filter((item) => item.url === 'https://mn.gov/mmb/careers/search-for-jobs/')).toEqual([
      expect.objectContaining({ title: 'State of Minnesota careers', market: 'government' })
    ]);
    expect(sources.some((item) => item.title === 'City of Minneapolis jobs')).toBe(true);

    const resource = addCareerLearningResource(1, {
      occupationCode: '10-1000.01',
      title: 'My local lab notes',
      url: 'https://example.org/lab-notes',
      category: 'practice',
      access: 'paid',
      notes: 'Paid local training; verify total cost before enrolling.'
    });
    expect(listCareerLearningResources(1, '10-1000.01')).toContainEqual(expect.objectContaining({
      id: resource.id,
      title: 'My local lab notes',
      category: 'practice',
      access: 'paid'
    }));
    const resourceForeignKeys = getDatabase().sqlite.prepare("PRAGMA foreign_key_list('career_learning_resources')").all() as Array<{ from: string }>;
    expect(resourceForeignKeys.map((item) => item.from)).not.toContain('occupation_code');
    expect(listCareerLearningResources(2, '10-1000.01')).toHaveLength(0);
    const specialtyCareer = getCareerDetail('10-1000.01');
    expect(specialtyCareer).not.toBeNull();
    const defaultRecommendationUrl = buildCareerLearningGuide(specialtyCareer!).resources[0]!.url;
    expect(setCareerRecommendationHidden(1, specialtyCareer!.onetCode, defaultRecommendationUrl, true)).toBe(true);
    expect(listHiddenCareerRecommendationUrls(1, specialtyCareer!.onetCode)).toContain(defaultRecommendationUrl);
    expect(listHiddenCareerRecommendationUrls(2, specialtyCareer!.onetCode)).toHaveLength(0);
    expect(() => setCareerRecommendationHidden(1, specialtyCareer!.onetCode, 'https://example.org/not-a-maxer-recommendation', true)).toThrow(/Only Maxer recommendations/i);
    expect(setCareerRecommendationHidden(1, specialtyCareer!.onetCode, defaultRecommendationUrl, false)).toBe(false);
    expect(listHiddenCareerRecommendationUrls(1, specialtyCareer!.onetCode)).not.toContain(defaultRecommendationUrl);
    expect(() => addCareerLearningResource(1, {
      occupationCode: '10-1000.01',
      title: 'Duplicate link',
      url: 'https://example.org/lab-notes',
      category: 'practice',
      notes: ''
    })).toThrow(/already saved/i);
    expect(deleteCareerLearningResource(2, resource.id)).toBe(false);
    const unverifiedResource = addCareerLearningResource(1, {
      occupationCode: '10-1000.01',
      title: 'Unverified access link',
      url: 'https://example.org/unverified',
      category: 'reference',
      notes: ''
    });
    expect(unverifiedResource.access).toBe('unknown');
    expect(deleteCareerLearningResource(1, unverifiedResource.id)).toBe(true);
    expect(() => addCareerLearningResource(1, {
      occupationCode: '10-1000.01',
      title: 'Unsafe link',
      url: 'javascript:alert(1)',
      category: 'other',
      notes: ''
    })).toThrow(/HTTPS/i);
    expect(deleteCareerLearningResource(1, resource.id)).toBe(true);
    expect(listCareerLearningResources(1, '10-1000.01')).toHaveLength(0);
  });

  it('stores career shortlists and action-plan progress with an account owner', () => {
    const occupationCode = '10-1002.00';
    const sampleTask = getCareerDetail(occupationCode)!.tasks[0]!.text;
    const saved = saveCareerToWorkspace(1, occupationCode, { [sampleTask]: 'appealing' });
    expect(saved.career.onetCode).toBe(occupationCode);
    expect(saved.completedTaskIds).toEqual([]);
    expect(saved.taskRatings).toEqual({ [sampleTask]: 'appealing' });
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM progress_events WHERE event_key=?').get('career-saved:1:' + occupationCode)).toMatchObject({ count: 1 });
    expect(getCareerWorkspace(2, occupationCode)).toBeNull();
    expect(listCareerWorkspaces(1).map((item) => item.occupationCode)).toContain(occupationCode);
    expect(listCareerWorkspaces(2)).toHaveLength(0);

    const updated = updateCareerWorkspace(1, occupationCode, ['requirements', 'practice'], 'Ask about local entry requirements.', { [sampleTask]: 'not-for-me' });
    expect(updated.completedTaskIds).toEqual(['requirements', 'practice']);
    expect(updated.notes).toBe('Ask about local entry requirements.');
    expect(updated.taskRatings).toEqual({ [sampleTask]: 'not-for-me' });
    expect(saveCareerToWorkspace(1, occupationCode).completedTaskIds).toEqual(['requirements', 'practice']);
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM progress_events WHERE event_type='career_plan_step_completed' AND event_key LIKE ?").get('career-plan-step:1:' + occupationCode + ':%')).toMatchObject({ count: 2 });
    updateCareerWorkspace(1, occupationCode, ['requirements', 'practice'], 'Ask about local entry requirements.', { [sampleTask]: 'not-for-me' });
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM progress_events WHERE event_type='career_plan_step_completed' AND event_key LIKE ?").get('career-plan-step:1:' + occupationCode + ':%')).toMatchObject({ count: 2 });
    expect(() => updateCareerWorkspace(1, occupationCode, [], '', { 'Invented occupation duty': 'appealing' })).toThrow(/sample responsibilities/i);
    expect(() => updateCareerWorkspace(1, occupationCode, ['not-a-plan-task'] as never, '')).toThrow(/invalid task/i);
    expect(() => updateCareerWorkspace(1, occupationCode, [], 'x'.repeat(2001))).toThrow(/2,000 characters/i);
    expect(deleteCareerFromWorkspace(2, occupationCode)).toBe(false);
    expect(deleteCareerFromWorkspace(1, occupationCode)).toBe(true);
    expect(getCareerWorkspace(1, occupationCode)).toBeNull();
  });

  it('protects career workspace endpoints and scopes saved plans to the authenticated owner', async () => {
    const occupationCode = '10-1000.01';
    expect((await listCareerWorkspaceApi(requestEvent('GET', '/api/career-workspace', undefined, null) as never)).status).toBe(401);
    expect((await createCareerWorkspaceApi(requestEvent('POST', '/api/career-workspace', { occupationCode }, null) as never)).status).toBe(401);

    const sampleTask = getCareerDetail(occupationCode)!.tasks[0]!.text;
    const created = await createCareerWorkspaceApi(requestEvent('POST', '/api/career-workspace', {
      occupationCode,
      taskRatings: { [sampleTask]: 'unsure' }
    }) as never);
    expect(created.status).toBe(200);
    const createdPayload = await created.json() as { workspace: { occupationCode: string } };
    expect(createdPayload.workspace.occupationCode).toBe(occupationCode);

    const updated = await updateCareerWorkspaceApi(requestEvent('PUT', '/api/career-workspace', {
      occupationCode,
      completedTaskIds: ['requirements'],
      notes: 'Verify local licensing rules.'
    }) as never);
    expect(updated.status).toBe(200);
    const updatedPayload = await updated.json() as { workspace: { completedTaskIds: string[]; notes: string } };
    expect(updatedPayload.workspace.completedTaskIds).toEqual(['requirements']);
    expect(updatedPayload.workspace.notes).toBe('Verify local licensing rules.');
    const invalidReaction = await updateCareerWorkspaceApi(requestEvent('PUT', '/api/career-workspace', {
      occupationCode,
      completedTaskIds: ['requirements'],
      notes: 'Invalid task reaction should not persist.',
      taskRatings: { 'Invented occupation duty': 'appealing' }
    }) as never);
    expect(invalidReaction.status).toBe(400);
    expect((await getCareerWorkspace(1, occupationCode))?.taskRatings).toEqual({ [sampleTask]: 'unsure' });

    const foreignDelete = {
      ...requestEvent('DELETE', '/api/career-workspace/' + occupationCode, undefined, 2),
      params: { code: occupationCode }
    } as never;
    expect((await deleteCareerWorkspaceApi(foreignDelete)).status).toBe(404);
    const ownerDelete = {
      ...requestEvent('DELETE', '/api/career-workspace/' + occupationCode),
      params: { code: occupationCode }
    } as never;
    expect((await deleteCareerWorkspaceApi(ownerDelete)).status).toBe(200);
  });

  it('limits the career comparison list to twelve saved occupations', () => {
    const codes = Array.from({ length: 12 }, (_, index) => '10-' + String(1000 + index).padStart(4, '0') + '.00');
    for (const code of codes) saveCareerToWorkspace(1, code);
    expect(listCareerWorkspaces(1)).toHaveLength(12);
    expect(() => saveCareerToWorkspace(1, '10-1012.00')).toThrow(/up to 12 careers/i);
    for (const code of codes) expect(deleteCareerFromWorkspace(1, code)).toBe(true);
  });

  it('matches career descriptions through the authenticated API and rejects anonymous callers', async () => {
    const description = 'I want work analyzing information, reviewing records, and preparing plans.';
    expect((await describeCareers(requestEvent('POST', '/api/career-search', { description }, null))).status).toBe(401);
    const response = await describeCareers(requestEvent('POST', '/api/career-search', { description }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { method: string; matches: Array<{ soc: string; matchScore: number }> };
    expect(['local-ai-reranking', 'local-keyword-and-task-matching']).toContain(payload.method);
    expect(payload.matches.length).toBeGreaterThan(0);
    expect(payload.matches.every((match) => match.matchScore >= 0 && match.matchScore <= 100)).toBe(true);
  });

  it('searches the occupation library and matches free-text career descriptions against tasks', () => {
    const catalog = searchCareerCatalog({
      query: 'career test occupation',
      category: '',
      minimumAnnualPay: 0,
      minimumGrowth: null,
      maximumEducation: null,
      sort: 'pay',
      page: 1,
      pageSize: 10
    });
    expect(catalog.total).toBe(801);
    expect(catalog.careers[0]?.annualMeanWage).toBeGreaterThan(0);
    expect(searchCareerCatalog({
      query: '', category: '', minimumAnnualPay: 60000, minimumGrowth: 10,
      maximumEducation: null, sort: 'growth', page: 1, pageSize: 12
    }).total).toBeGreaterThan(0);
    const matches = findCareersFromDescription('I want work analyzing information, reviewing records, and preparing plans. I do not want sales or repetitive paperwork.');
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(matches[0]?.soc).toBe('10-1000');
    expect(matches[0]?.matchedTerms).toContain('analyzing');
    const salesCareer = matches.find((match) => match.soc === '10-1001');
    expect(salesCareer).toBeDefined();
    expect(salesCareer?.avoidConflicts.length).toBeGreaterThan(0);
  });

  it('retains assessment history and supports editing and deleting an older result', async () => {
    const first = createCareerAssessment(requestEvent('POST', '/api/career-assessments', answers()));
    const firstResponse = await first;
    expect(firstResponse.status).toBe(200);
    const firstPayload = await firstResponse.json() as { assessment: { id: string; updatedAt: string } };
    const changed = { ...answers(), priority: 'pay' as const, minimumAnnualPay: 72000 };
    const updateEvent = {
      ...requestEvent('PUT', '/api/career-assessments/' + firstPayload.assessment.id, changed),
      params: { id: firstPayload.assessment.id }
    } as never;
    const updateResponse = await updateCareerAssessment(updateEvent);
    expect(updateResponse.status).toBe(200);
    const updated = await updateResponse.json() as { assessment: { id: string; createdAt: string; updatedAt: string; answers: CareerAssessmentAnswers } };
    expect(updated.assessment.id).toBe(firstPayload.assessment.id);
    expect(updated.assessment.answers.priority).toBe('pay');
    expect(updated.assessment.createdAt).toBeTruthy();
    expect(updated.assessment.updatedAt).toBeTruthy();
    expect(Date.parse(updated.assessment.updatedAt)).toBeGreaterThan(Date.parse(updated.assessment.createdAt));
    expect(getCareerAssessmentHistory(20)).toHaveLength(2);
    const deleteEvent = {
      ...requestEvent('DELETE', '/api/career-assessments/' + firstPayload.assessment.id),
      params: { id: firstPayload.assessment.id }
    } as never;
    expect((await deleteCareerAssessment(deleteEvent)).status).toBe(200);
    expect(getCareerAssessmentHistory(20).some((item) => item.id === firstPayload.assessment.id)).toBe(false);
  });
});
