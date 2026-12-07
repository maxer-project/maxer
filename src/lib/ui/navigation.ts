import type { IconKey } from './icons.js';

export interface NavigationItem {
  id: string;
  href: string;
  label: string;
  icon?: string;
  iconKey?: IconKey;
  exact?: boolean;
  activePaths?: readonly string[];
}

export interface NavigationGroup {
  id: 'activity' | 'access' | 'tools' | 'system';
  label: string;
  items: readonly NavigationItem[];
}

export const PRIMARY_NAVIGATION: readonly NavigationItem[] = [
  { id: 'jobs', href: '/', label: 'Jobs', icon: 'work', iconKey: 'jobs', exact: true },
  { id: 'decisions', href: '/job-decisions', label: 'Decisions', icon: 'checklist' },
  { id: 'career', href: '/career-finder', label: 'Find My Career', icon: 'insights', iconKey: 'insights' },
  { id: 'applications', href: '/applications', label: 'Applications', icon: 'assignment', iconKey: 'applications' },
  { id: 'needs-you', href: '/needs-you', label: 'Needs you', icon: 'inbox' },
  {
    id: 'documents', href: '/resumes', label: 'Documents', icon: 'description', iconKey: 'resumes',
    activePaths: ['/resume-builder', '/cv-studio', '/tailor', '/cover-letters']
  },
  { id: 'sources', href: '/sources', label: 'Sources', icon: 'travel_explore', iconKey: 'sources' },
  { id: 'preferences', href: '/preferences', label: 'Preferences', icon: 'settings', iconKey: 'settings' }
];

export const MANAGEMENT_NAVIGATION: readonly NavigationGroup[] = [
  {
    id: 'activity',
    label: 'ACTIVITY',
    items: [
      { id: 'coming-up', href: '/coming-up', label: 'Coming Up' },
      { id: 'interview-workspace', href: '/interview-prep', label: 'Interview Workspace' },
      { id: 'professional-development', href: '/professional-development', label: 'Professional Development' },
      { id: 'achievements', href: '/achievements', label: 'Achievement Library' },
      { id: 'networking', href: '/networking', label: 'Networking Tracker' },
      { id: 'progress', href: '/progress', label: 'Progress' },
      { id: 'insights', href: '/insights', label: 'Insights' },
      { id: 'application-sessions', href: '/application-sessions', label: 'Automation sessions' }
    ]
  },
  {
    id: 'access',
    label: 'ACCOUNTS & ACCESS',
    items: [
      { id: 'integrations', href: '/integrations', label: 'Integrations' },
      { id: 'accounts', href: '/accounts', label: 'Connected accounts' },
      { id: 'browser-profiles', href: '/browser-profiles', label: 'Browser profiles' },
      { id: 'extension', href: '/extension', label: 'Browser extension' },
      { id: 'vault', href: '/vault', label: 'Credential vault' }
    ]
  },
  {
    id: 'tools',
    label: 'TOOLS',
    items: [
      { id: 'categories', href: '/categories', label: 'Job categories' },
      { id: 'plugins', href: '/plugins', label: 'Plugins' }
    ]
  },
  {
    id: 'system',
    label: 'SYSTEM',
    items: [
      { id: 'diagnostics', href: '/diagnostics', label: 'System diagnostics' }
    ]
  }
];

export const MOBILE_NAVIGATION: readonly NavigationItem[] = [
  { id: 'jobs', href: '/', label: 'Jobs', icon: 'work', iconKey: 'jobs', exact: true },
  { id: 'applications', href: '/applications', label: 'Apps', icon: 'assignment', iconKey: 'applications', activePaths: ['/application-sessions', '/interview-prep'] },
  { id: 'needs-you', href: '/needs-you', label: 'Needs you', icon: 'inbox' },
  { id: 'sources', href: '/sources', label: 'Sources', icon: 'travel_explore', iconKey: 'sources' },
  {
    id: 'documents', href: '/resumes', label: 'Documents', icon: 'description', iconKey: 'resumes',
    activePaths: ['/resume-builder', '/cv-studio', '/tailor', '/cover-letters']
  },
  { id: 'preferences', href: '/preferences', label: 'Settings', icon: 'settings', iconKey: 'settings' }
];

function matchesPath(pathname: string, path: string): boolean {
  return path === '/'
    ? pathname === '/'
    : pathname === path || pathname.startsWith(path + '/');
}

export function isNavigationItemActive(pathname: string, item: NavigationItem): boolean {
  if (item.exact) return pathname === item.href;
  return [item.href, ...(item.activePaths ?? [])].some((path) => matchesPath(pathname, path));
}

export function hasActiveNavigationItem(pathname: string, groups: readonly NavigationGroup[] = MANAGEMENT_NAVIGATION): boolean {
  return groups.some((group) => group.items.some((item) => isNavigationItemActive(pathname, item)));
}
