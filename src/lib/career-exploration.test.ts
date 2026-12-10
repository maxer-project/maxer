import { describe, expect, it } from 'vitest';
import {
  CAREER_EXPLORATION_OPTIONS,
  DEFAULT_CAREER_EXPLORATION_PROFILE,
  calculateContextSimilarity,
  calculateContextSimilarity,
  calculateKnowledgeSimilarity,
  calculateWorkActivitySimilarity,
  findCareerWorkStyleEvidence,
  validateCareerExplorationProfile,
  type CareerExplorationProfile
} from './career-exploration.js';

describe('career exploration profile', () => {
  it('accepts the default undecided profile and bounded selections', () => {
    expect(validateCareerExplorationProfile(DEFAULT_CAREER_EXPLORATION_PROFILE)).toBe(true);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      workModes: ['analysis', 'hands-on'],
      priorities: ['income', 'impact', 'learning'],
      dealbreakers: ['night-shifts', 'frequent-travel']
    })).toBe(true);
  });

  it('rejects unknown fields, invalid values, duplicates, and selections beyond the limits', () => {
    expect(validateCareerExplorationProfile({ ...DEFAULT_CAREER_EXPLORATION_PROFILE, unknown: true })).toBe(false);
    expect(validateCareerExplorationProfile({ ...DEFAULT_CAREER_EXPLORATION_PROFILE, environment: 'invented' })).toBe(false);
    expect(validateCareerExplorationProfile({ ...DEFAULT_CAREER_EXPLORATION_PROFILE, workModes: ['analysis', 'analysis'] })).toBe(false);
    expect(validateCareerExplorationProfile({ ...DEFAULT_CAREER_EXPLORATION_PROFILE, priorities: ['income', 'stability', 'impact', 'learning'] })).toBe(false);
    expect(validateCareerExplorationProfile({ ...DEFAULT_CAREER_EXPLORATION_PROFILE, dealbreakers: ['night-shifts', 'physical-demand', 'high-stress', 'frequent-travel', 'desk-bound'] })).toBe(false);
  });

  it('accepts only well-formed O*NET work activity preference ratings', () => {
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      activityRatings: { '4.A.1.a.1': 5, '4.A.1.a.2': 3, '4.A.1.a.3': 1 }
    })).toBe(true);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      activityRatings: { 'invented-id': 5 }
    })).toBe(false);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      activityRatings: { '4.A.1.a.1': 6 }
    })).toBe(false);
  });

  it('compares activity preferences only when enough occupation evidence is available', () => {
    const preferences = { '4.A.1.a.1': 5, '4.A.1.a.2': 4, '4.A.1.a.3': 1 };
    expect(calculateWorkActivitySimilarity(preferences, {
      '4.A.1.a.1': 5, '4.A.1.a.2': 4, '4.A.1.a.3': 1
    })).toBe(100);
    expect(calculateWorkActivitySimilarity(preferences, {
      '4.A.1.a.1': 1, '4.A.1.a.2': 1, '4.A.1.a.3': 5
    })).toBe(0);
    expect(calculateWorkActivitySimilarity({ '4.A.1.a.1': 5, '4.A.1.a.2': 4 }, {
      '4.A.1.a.1': 5, '4.A.1.a.2': 4
    })).toBeNull();
    expect(calculateWorkActivitySimilarity(preferences, { '4.A.1.a.1': 5 })).toBeNull();
    expect(calculateWorkActivitySimilarity({
      '4.A.1.a.1': 3, '4.A.1.a.2': 3, '4.A.1.a.3': 3,
      '4.A.1.a.4': 5, '4.A.1.a.5': 4
    }, {
      '4.A.1.a.1': 3, '4.A.1.a.2': 3, '4.A.1.a.3': 3,
      '4.A.1.a.4': 5, '4.A.1.a.5': 4
    })).toBeNull();
  });

  it('validates and compares subject preferences with occupation knowledge ratings', () => {
    const preferences = { '2.C.1.a': 5, '2.C.2.a': 4, '2.A.1.a': 1 };
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      knowledgeRatings: preferences
    })).toBe(true);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      knowledgeRatings: { '2.C.1.a': 6 }
    })).toBe(false);
    expect(calculateKnowledgeSimilarity(preferences, {
      '2.C.1.a': 5, '2.C.2.a': 4, '2.A.1.a': 1
    })).toBe(100);
    expect(calculateKnowledgeSimilarity(preferences, {
      '2.C.1.a': 1, '2.C.2.a': 1, '2.A.1.a': 5
    })).toBe(0);
  });

  it('validates and compares working condition preferences with occupation context ratings', () => {
    const preferences = { '4.C.1.a.1': 5, '4.C.1.a.2': 4, '4.C.1.a.3': 1 };
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      contextRatings: preferences
    })).toBe(true);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      contextRatings: { '4.C.1.a.1': 6 }
    })).toBe(false);
    expect(calculateContextSimilarity(preferences, {
      '4.C.1.a.1': 5, '4.C.1.a.2': 4, '4.C.1.a.3': 1
    })).toBe(100);
    expect(calculateContextSimilarity(preferences, {
      '4.C.1.a.1': 1, '4.C.1.a.2': 1, '4.C.1.a.3': 5
    })).toBe(0);
  });

  it('validates and compares working condition preferences with O*NET context ratings', () => {
    const preferences = { '4.C.1.a.1': 5, '4.C.1.a.2': 4, '4.C.1.a.3': 1 };
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      contextRatings: preferences
    })).toBe(true);
    expect(validateCareerExplorationProfile({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      contextRatings: { '4.C.1.a.1': 6 }
    })).toBe(false);
    expect(calculateContextSimilarity(preferences, {
      '4.C.1.a.1': 5, '4.C.1.a.2': 4, '4.C.1.a.3': 1
    })).toBe(100);
    expect(calculateContextSimilarity(preferences, {
      '4.C.1.a.1': 1, '4.C.1.a.2': 1, '4.C.1.a.3': 5
    })).toBe(0);
  });

  it('returns only task statements with explicit keyword overlap for selected work modes', () => {
    const profile: CareerExplorationProfile = {
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      workModes: ['analysis', 'hands-on']
    };
    const tasks = [
      { type: 'Supplemental', text: 'Repair and maintain electrical equipment.' },
      { type: 'Core', text: 'Analyze data to identify the cause of a system failure.' },
      { type: 'Core', text: 'Install and inspect equipment at a work site.' }
    ];
    expect(findCareerWorkStyleEvidence(profile, tasks)).toEqual([
      { mode: 'analysis', task: 'Analyze data to identify the cause of a system failure.' },
      { mode: 'hands-on', task: 'Install and inspect equipment at a work site.' }
    ]);
  });

  it('does not mistake a substring in an unrelated word for work-style evidence', () => {
    expect(findCareerWorkStyleEvidence({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      workModes: ['people']
    }, [{ type: 'Core', text: 'Plan career development goals.' }])).toEqual([]);
  });

  it('does not invent task evidence when no work mode or matching task is available', () => {
    expect(findCareerWorkStyleEvidence(DEFAULT_CAREER_EXPLORATION_PROFILE, [{ type: 'Core', text: 'Prepare routine reports.' }])).toEqual([]);
    expect(findCareerWorkStyleEvidence({
      ...DEFAULT_CAREER_EXPLORATION_PROFILE,
      workModes: ['creative']
    }, [{ type: 'Core', text: 'Prepare routine reports.' }])).toEqual([]);
    expect(CAREER_EXPLORATION_OPTIONS.workModes.length).toBeGreaterThan(4);
  });
});
