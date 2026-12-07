import { describe, expect, it } from 'vitest';
import {
  hasActiveNavigationItem,
  isNavigationItemActive,
  MANAGEMENT_NAVIGATION,
  MOBILE_NAVIGATION,
  PRIMARY_NAVIGATION
} from './navigation.js';

const findItem = (items: typeof PRIMARY_NAVIGATION, id: string) => items.find((item) => item.id === id)!;
const findMobileItem = (id: string) => MOBILE_NAVIGATION.find((item) => item.id === id)!;

describe('shared application navigation', () => {
  it('keeps the root Jobs destination exact', () => {
    const jobs = findItem(PRIMARY_NAVIGATION, 'jobs');
    expect(isNavigationItemActive('/', jobs)).toBe(true);
    expect(isNavigationItemActive('/applications', jobs)).toBe(false);
  });

  it('does not confuse Applications with Automation sessions', () => {
    const applications = findItem(PRIMARY_NAVIGATION, 'applications');
    const mobileApplications = findMobileItem('applications');

    expect(isNavigationItemActive('/applications', applications)).toBe(true);
    expect(isNavigationItemActive('/applications/123', applications)).toBe(true);
    expect(isNavigationItemActive('/application-sessions', applications)).toBe(false);
    expect(isNavigationItemActive('/application-sessions', mobileApplications)).toBe(true);
    expect(isNavigationItemActive('/application-sessions/123', mobileApplications)).toBe(true);
  });

  it('keeps the application-linked interview studio under Interview Workspace', () => {
    const interviewWorkspace = MANAGEMENT_NAVIGATION.flatMap((group) => group.items)
      .find((item) => item.id === 'interview-workspace')!;
    const mobileApplications = findMobileItem('applications');

    expect(interviewWorkspace.href).toBe('/interview-prep');
    expect(isNavigationItemActive('/interview-prep', interviewWorkspace)).toBe(true);
    expect(isNavigationItemActive('/interview-prep/123', interviewWorkspace)).toBe(true);
    expect(isNavigationItemActive('/interview-prep/123', mobileApplications)).toBe(true);
    expect(hasActiveNavigationItem('/interview-prep/123')).toBe(true);
  });

  it('groups all document editing routes under Documents', () => {
    const documents = findItem(PRIMARY_NAVIGATION, 'documents');
    for (const pathname of [
      '/resumes',
      '/resumes/123',
      '/resume-builder',
      '/cv-studio',
      '/tailor/123',
      '/cover-letters/123'
    ]) {
      expect(isNavigationItemActive(pathname, documents)).toBe(true);
    }
    expect(isNavigationItemActive('/tailored', documents)).toBe(false);
  });

  it('uses the same route boundary semantics for every management destination', () => {
    const items = MANAGEMENT_NAVIGATION.flatMap((group) => group.items);
    for (const item of items) {
      expect(isNavigationItemActive(item.href, item)).toBe(true);
      expect(isNavigationItemActive(item.href + '/detail', item)).toBe(true);
    }
    expect(hasActiveNavigationItem('/diagnostics/database')).toBe(true);
    expect(hasActiveNavigationItem('/jobs')).toBe(false);
    expect(hasActiveNavigationItem('/application-sessions/123')).toBe(true);
  });

  it('keeps every existing desktop and mobile destination represented', () => {
    expect(PRIMARY_NAVIGATION.map((item) => item.href)).toEqual([
      '/',
      '/job-decisions',
      '/career-finder',
      '/applications',
      '/needs-you',
      '/resumes',
      '/sources',
      '/preferences'
    ]);
    expect(MOBILE_NAVIGATION.map((item) => item.href)).toEqual([
      '/',
      '/applications',
      '/needs-you',
      '/sources',
      '/resumes',
      '/preferences'
    ]);
  });
});
