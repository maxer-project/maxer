import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildThemeVariables, defaultThemePreferences, THEME_PRESETS } from './theme.js';
import { hasActiveNavigationItem, isNavigationItemActive, MANAGEMENT_NAVIGATION, MOBILE_NAVIGATION, PRIMARY_NAVIGATION } from './navigation.js';
const navigation = readFileSync(new URL('./navigation.ts', import.meta.url), 'utf8');

const routeRoot = fileURLToPath(new URL('../../routes/', import.meta.url));
const componentRoot = fileURLToPath(new URL('../components/', import.meta.url));
const appTemplate = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const runtimeTheme = readFileSync(new URL('./theme.ts', import.meta.url), 'utf8');
const appStyles = readFileSync(new URL('../../routes/app.css', import.meta.url), 'utf8');
const shellLayoutStyles = readFileSync(new URL('../../routes/shell-layout.css', import.meta.url), 'utf8');
const designStyles = readFileSync(new URL('../../routes/design-system.css', import.meta.url), 'utf8');
const themeOverrides = readFileSync(new URL('../../routes/theme-overrides.css', import.meta.url), 'utf8');
const motionStyles = readFileSync(new URL('../../routes/motion-system.css', import.meta.url), 'utf8');
const homePage = readFileSync(new URL('../../routes/+page.svelte', import.meta.url), 'utf8');
const preferencesPage = readFileSync(new URL('../../routes/preferences/+page.svelte', import.meta.url), 'utf8');
const resumesPage = readFileSync(new URL('../../routes/resumes/+page.svelte', import.meta.url), 'utf8');
const sourcesPage = readFileSync(new URL('../../routes/sources/+page.svelte', import.meta.url), 'utf8');
const progressPage = readFileSync(new URL('../../routes/progress/+page.svelte', import.meta.url), 'utf8');
const welcomePage = readFileSync(new URL('../../routes/welcome/+page.svelte', import.meta.url), 'utf8');
const insightsPage = readFileSync(new URL('../../routes/insights/+page.svelte', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../../routes/+layout.svelte', import.meta.url), 'utf8');
const careerActionPlan = readFileSync(new URL('../components/career/CareerActionPlan.svelte', import.meta.url), 'utf8');
const applicationsPage = readFileSync(new URL('../../routes/applications/+page.svelte', import.meta.url), 'utf8');
const sessionsPage = readFileSync(new URL('../../routes/application-sessions/+page.svelte', import.meta.url), 'utf8');
const pluginRuntime = readFileSync(new URL('../components/PluginRuntime.svelte', import.meta.url), 'utf8');
const resumeThumbnail = readFileSync(new URL('../components/ResumePdfThumbnail.svelte', import.meta.url), 'utf8');
const resumeViewer = readFileSync(new URL('../components/ResumePdfViewer.svelte', import.meta.url), 'utf8');
const pageHeader = readFileSync(new URL('../components/ui/PageHeader.svelte', import.meta.url), 'utf8');
const sharedCard = readFileSync(new URL('../components/ui/Card.svelte', import.meta.url), 'utf8');
const dialog = readFileSync(new URL('../components/ui/Dialog.svelte', import.meta.url), 'utf8');
const toastHost = readFileSync(new URL('../components/ui/ToastHost.svelte', import.meta.url), 'utf8');
const commandPalette = readFileSync(new URL('../components/ui/CommandPalette.svelte', import.meta.url), 'utf8');
const badge = readFileSync(new URL('../components/ui/Badge.svelte', import.meta.url), 'utf8');
const jobPagination = readFileSync(new URL('../components/ui/JobPagination.svelte', import.meta.url), 'utf8');
const globalQueueControl = readFileSync(new URL('../components/ui/GlobalQueueControl.svelte', import.meta.url), 'utf8');
const onboardingPage = readFileSync(new URL('../../routes/onboarding/+page.svelte', import.meta.url), 'utf8');
const careerFinderPage = readFileSync(new URL('../../routes/career-finder/+page.svelte', import.meta.url), 'utf8');
const pluginsPage = readFileSync(new URL('../../routes/plugins/+page.svelte', import.meta.url), 'utf8');
const disclosure = readFileSync(new URL('../components/ui/DisclosureSection.svelte', import.meta.url), 'utf8');
const resumeBuilderPage = readFileSync(new URL('../../routes/resume-builder/+page.svelte', import.meta.url), 'utf8');
const coverLettersPage = readFileSync(new URL('../../routes/cover-letters/[jobId]/+page.svelte', import.meta.url), 'utf8');
const diagnosticsPage = readFileSync(new URL('../../routes/diagnostics/+page.svelte', import.meta.url), 'utf8');
const diagnosticsServer = readFileSync(new URL('../../routes/diagnostics/+page.server.ts', import.meta.url), 'utf8');
const workspaceStyles = readFileSync(new URL('../../routes/workspace-redesign.css', import.meta.url), 'utf8');
const extensionPage = readFileSync(new URL('../../routes/extension/+page.svelte', import.meta.url), 'utf8');
const needsYouPage = readFileSync(new URL('../../routes/needs-you/+page.svelte', import.meta.url), 'utf8');
const tailorPage = readFileSync(new URL('../../routes/tailor/[jobId]/+page.svelte', import.meta.url), 'utf8');
const vaultPage = readFileSync(new URL('../../routes/vault/+page.svelte', import.meta.url), 'utf8');
const documentDiff = readFileSync(new URL('../components/ui/DocumentDiff.svelte', import.meta.url), 'utf8');

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/.{2}/g)?.map((value) => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) ?? [];

  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function listSvelteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = directory + '/' + entry.name;
    if (entry.isDirectory()) return listSvelteFiles(path);
    return entry.isFile() && entry.name.endsWith('.svelte') ? [path] : [];
  });
}

const routePages = listSvelteFiles(routeRoot).filter((path) => path.endsWith('/+page.svelte'));
const applicationComponents = listSvelteFiles(componentRoot);
const applicationSources = [...routePages, ...applicationComponents]
  .filter((path) => !path.includes('/test-harness/'))
  .map((path) => ({ path, content: readFileSync(path, 'utf8') }));

describe('application UI consistency', () => {
  it('uses the shared page header across user-facing route pages', () => {
    const missingHeaders = routePages
      .filter((path) => !path.includes('/test-harness/'))
      .filter((path) => {
        const source = readFileSync(path, 'utf8');
        return !/<PageHeader\b/.test(source);
      });

    expect(missingHeaders).toEqual([]);
  });

  it('does not use browser-native confirmation, prompt, or alert dialogs', () => {
    const nativeDialogCall = /\b(?:window\.)?(?:confirm|prompt|alert)\s*\(/;
    const violations = applicationSources.flatMap(({ path, content }) =>
      content.split('\n')
        .map((line, index) => nativeDialogCall.test(line) ? path + ':' + (index + 1) : null)
        .filter((entry): entry is string => entry !== null)
    );

    expect(violations).toEqual([]);
    expect(careerActionPlan).toContain('Dialog bind:open={removeCareerDialogOpen}');
  });

  it('keeps the old topbar and page-heading visual systems out of active stylesheets', () => {
    expect(appStyles).not.toMatch(/\.topbar\b|\.page-heading\b/);
    expect(designStyles).not.toMatch(/\.topbar\b|\.page-heading\b/);
    expect(themeOverrides).not.toMatch(/\.topbar\b|\.page-heading\b/);
  });

  it('keeps runtime and pre-hydration theme token names synchronized', () => {
    const bootstrap = appTemplate.match(/<script\b(?=[^>]*\bid="maxer-theme-bootstrap")[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const bootstrapTokens = [...bootstrap.matchAll(/['"](--mx-[\w-]+)['"]\s*:/g)]
      .map((match) => match[1])
      .toSorted();
    const runtimeTokens = Object.keys(buildThemeVariables(defaultThemePreferences(), false))
      .filter((name) => name.startsWith('--mx-'))
      .toSorted();

    expect(bootstrapTokens).toEqual(runtimeTokens);
    expect(runtimeTheme).toContain('export function buildThemeVariables');
  });

  it('uses one token owner for static fallbacks and styles temporary-profile conversion', () => {
    expect(designStyles).toContain('--mx-background: #F3F6F4');
    expect(appStyles).not.toMatch(/--mx-[\w-]+\s*:/);
    expect(appStyles).not.toMatch(/color-scheme:\s*light/);
    expect((appStyles.match(/:root\s*\{/g) ?? [])).toHaveLength(0);
    expect(designStyles).toContain(':root {\n  --mx-font-body: Inter, ui-sans-serif');
    expect(appStyles).not.toMatch(/\.global-nav\s*\{|\.topbar\s*\{|\.page-heading\s*\{/);
    expect(designStyles).toContain('.back-to-top {');
    expect(themeOverrides).not.toMatch(/--mx-[\w-]+\s*:/);
    expect((themeOverrides.match(/:root\s*\{/g) ?? [])).toHaveLength(0);
    expect(homePage).toContain('data.claimingGuest ? \'Keep this profile\'');
    expect(homePage).toContain('Set a password to keep this workspace');
    expect(themeOverrides).toContain('.auth-shell.guest-mode .auth-card');
    expect(layout).toContain('Temporary profile — this workspace is cleared when your computer restarts.');
    expect(layout).toContain('Set a password to keep it');
  });

  it('places application controls inside their destination pages instead of the global shell', () => {
    expect(layout).not.toContain('BulkApplicationActions');
    expect(layout).not.toContain('GlobalQueueControl');
    expect(applicationsPage).toContain('<section class="application-summary"');
    expect(applicationsPage).toContain('Filter applications');
    expect(applicationsPage).toContain('{#if data.applications.length}');
    expect(applicationsPage).toContain('<BulkApplicationActions applications={data.applications} />');
    expect(sessionsPage).toContain('<GlobalQueueControl sessions={data.sessions} />');
  });

  it('themes application controls while preserving the printable resume page', () => {
    expect(pluginRuntime).toContain('border: 1px solid var(--mx-border)');
    expect(documentDiff).toContain('var(--mx-danger-soft)');
    expect(documentDiff).toContain('var(--mx-success-soft)');
    expect(resumeThumbnail).toContain('background: var(--mx-surface-muted)');
    expect(resumeViewer).toContain('background: var(--mx-surface-muted)');
    expect(resumeViewer).toContain('background: #fff');
    expect(resumeViewer).not.toMatch(/var\(--(?:border|panel|muted|text|accent)\b/);
  });

  it('defers PDF.js loading until the viewer is mounted in the browser', () => {
    expect(resumeViewer).toContain("import { onDestroy, onMount } from 'svelte';");
    expect(resumeViewer).toContain('let isMounted=false;');
    expect(resumeViewer).toContain('if(isMounted){');
    expect(resumeViewer).toContain('onMount(()=>{');
  });

  it('keeps the static accent foreground readable against the default accent', () => {
    const accent = designStyles.match(/--mx-accent:\s*(#[0-9a-f]{6})/i)?.[1];
    const foreground = designStyles.match(/--mx-accent-foreground:\s*(#[0-9a-f]{6})/i)?.[1];

    expect(accent).toBeTruthy();
    expect(foreground).toBeTruthy();
    expect(contrastRatio(foreground!, accent!)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps theme text, muted labels, accents, and focus indicators accessible across presets', () => {
    const presets = [...Object.keys(THEME_PRESETS), 'custom'] as Array<keyof typeof THEME_PRESETS | 'custom'>;
    const custom = {
      accent: '#B8C8D8',
      background: '#F4F7F8',
      surface: '#FFFFFF',
      surfaceMuted: '#EDF3F3',
      text: '#152428',
      muted: '#52666A',
      border: '#D9E4E3'
    };

    for (const preset of presets) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = buildThemeVariables({
          ...defaultThemePreferences(),
          mode,
          preset,
          custom
        }, false);
        expect(
          contrastRatio(tokens['--mx-accent-foreground']!, tokens['--mx-accent']!)
        ).toBeGreaterThanOrEqual(4.5);
        for (const surface of ['--mx-background', '--mx-surface', '--mx-surface-muted']) {
          expect(
            contrastRatio(tokens['--mx-text']!, tokens[surface]!)
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(tokens['--mx-muted']!, tokens[surface]!)
          ).toBeGreaterThanOrEqual(4.5);
        }
        expect(
          contrastRatio(tokens['--mx-focus']!, tokens['--mx-surface']!)
        ).toBeGreaterThanOrEqual(3);

        for (const surface of ['--mx-background', '--mx-surface', '--mx-surface-muted']) {
          expect(
            contrastRatio(tokens['--mx-border']!, tokens[surface]!)
          ).toBeGreaterThanOrEqual(3);
        }

        for (const [foreground, background] of [
          ['--mx-success-foreground', '--mx-success'],
          ['--mx-danger-foreground', '--mx-danger']
        ] as const) {
          expect(
            contrastRatio(tokens[foreground]!, tokens[background]!)
          ).toBeGreaterThanOrEqual(4.5);
        }

        for (const [foreground, background] of [
          ['--mx-success', '--mx-success-soft'],
          ['--mx-warning', '--mx-warning-soft'],
          ['--mx-danger', '--mx-danger-soft'],
          ['--mx-info', '--mx-info-soft']
        ] as const) {
          expect(
            contrastRatio(tokens[foreground]!, tokens[background]!)
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keeps stored resume metadata and original-file actions within the hover preview', () => {
    expect(resumesPage).toContain('font-size: .68rem;\n    font-weight: 700;');
    expect(resumesPage).toContain('color: #fff; font-size: .7rem; font-weight: 750;');
    expect(resumesPage).toContain('class="library-preview-overlay"');
    expect(resumesPage).toContain('class="library-resume-copy"');
    expect(resumesPage).toContain('class="library-preview-details">{item.details}</p>');
    expect(resumesPage).toContain('<details class="library-preview-more">');
    expect(resumesPage).toContain('Removes only this imported original. Saved and tailored copies remain.');
    expect(resumesPage).toContain('>Delete original</button>');
    expect(resumesPage).toContain('class="library-preview-topline"');
    expect(resumesPage).toContain('<Icon name="visibility" size={16} />Preview</button>');
    expect(resumesPage).toContain('class="library-preview-format">{item.format}</span>');
    expect(resumesPage).toContain('grid-template-rows: auto auto minmax(0, 1fr) auto auto auto');
    expect(resumesPage).toContain('color-mix(in srgb, var(--mx-accent) 30%, transparent)');
    expect(resumesPage).toContain('{#if libraryPageCount > 1}');
    expect(resumesPage).not.toContain('class="library-copy-actions"');
    expect(resumesPage).toContain('grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 240px))');
    expect(resumesPage).toContain('max-width: 212px; height: 278px');
    expect(resumeThumbnail).toContain('Math.min(212 / base.width, 278 / base.height)');
  });

  it('supports a persisted, accessible collapsible desktop navigation rail', () => {
    expect(layout).toContain('let sidebarCollapsed = false;');
    expect(layout).toContain("window.localStorage.getItem('maxer-sidebar-collapsed-v1') === 'true'");
    expect(layout).toContain("window.localStorage.setItem('maxer-sidebar-collapsed-v1', String(sidebarCollapsed))");
    expect(layout).toContain('class:sidebar-collapsed={sidebarCollapsed}');
    expect(layout).toContain('class="sidebar-collapse-toggle"');
    expect(layout).toContain('aria-controls="primary-navigation"');
    expect(layout).toContain('class="nav-label"');
    expect(layout).toContain('title={item.label}');
    expect(layout).toContain('PRIMARY_NAVIGATION as item');
    expect(themeOverrides).toContain(':is(.global-nav.sidebar-collapsed, html[data-sidebar-collapsed="true"] .global-nav) {');
    expect(themeOverrides).toContain('width:76px;');
    expect(themeOverrides).toContain(':is(.global-nav.sidebar-collapsed, html[data-sidebar-collapsed="true"] .global-nav) nav > a,');
    expect(shellLayoutStyles).toContain('body:has(.global-nav.sidebar-collapsed) #main-content.route-transition');
    expect(themeOverrides).toContain('@media (max-width: 1100px) {\n  .global-nav .sidebar-collapse-toggle { display:none; }');
  });

  it('keeps page titles direct and consistent without decorative kickers', () => {
    const pageHeaderKickers = routePages.filter((path) => !path.includes('/test-harness/')).filter((path) => {
      const source = readFileSync(path, 'utf8');
      return /<PageHeader\b[^>]*\s+eyebrow=/.test(source);
    });
    expect(pageHeaderKickers).toEqual([]);
    expect(pageHeader).not.toContain('ui-page-eyebrow');
    expect(pageHeader).toContain('font-size: clamp(25px, 2.1vw, 31px)');
    expect(pageHeader).toContain('max-width: 68ch');
  });

  it('keeps shared controls accessible and gives surfaces one elevation treatment', () => {
    expect(resumeViewer).toContain('min-width: 44px;\n    min-height: 44px;');
    expect(careerActionPlan).toContain('.career-task-reaction-options button { display:inline-flex; min-height:44px;');
    expect(careerActionPlan).toContain('.career-interview-guide summary { display:flex; min-height:44px;');
    expect(designStyles).toContain('.primary, .secondary, .quiet-button, .danger-button {\n  min-height: 44px;');
    expect(appStyles).toContain('.job-list-pagination .pagination-controls a:not(.secondary){box-sizing:border-box;flex:0 0 44px;width:44px;min-width:44px;min-height:44px;');
    expect(appStyles).toContain('.job-detail-actions>a.quiet-button{height:auto;min-height:44px;');
    expect(appStyles).not.toMatch(/\.primary[^}]*min-height:\s*38px/);
    expect(appStyles).toContain('.compact-form input, .compact-form select { min-height: 44px;');
    expect(appStyles).toContain('.danger-button { min-height: 44px;');
    expect(appStyles).toContain('.theme-preset{display:inline-flex;align-items:center;gap:8px;min-height:44px;');
    expect(appStyles).toContain('.theme-color-grid input[type=color]{width:100%;height:44px;min-height:44px;');
    expect(appStyles).toContain('.job-select-actions button{box-sizing:border-box;height:44px;min-height:44px;');
    expect(appStyles).toContain('.job-select-actions .icon-only-action{display:inline-flex;flex:0 0 44px;');
    expect(appStyles).toContain('.pagination-gap-input{box-sizing:border-box;flex:0 0 44px;width:44px;');
    expect(appStyles).toContain('.source-list-filters input,.source-list-filters select,.account-filters input,.account-filters select,.application-filters input,.application-filters select,.resume-search input{width:100%;min-width:0;min-height:44px;');
    expect(appStyles).toContain('.import-plugin-control{position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:44px;');
    expect(appStyles).toContain('.vault-credential-actions button, .vault-panel .vault-actions button { min-height: 44px;');
    expect(appStyles).toContain('.account-card-actions button{min-height:44px;');
    expect(appStyles).not.toMatch(/\\.account-card-actions button\\s*\\{\\s*min-height:\\s*33px/);
    expect(appStyles).toContain('.category-actions button{min-height:44px;');
    expect(appStyles).toContain('.suggested-job-actions button{min-height:44px;');
    expect(appStyles).toContain('.suggestion-feedback>summary{display:inline-flex;min-height:44px;');
    expect(appStyles).toContain('.suggestion-feedback-options button{min-height:44px;');
    expect(appStyles).not.toMatch(/(?:primary|secondary|quiet-button|danger-button|suggested-job-actions|category-actions)[^{]*\{[^}]*min-height:\s*(?:30|32|34|36|38|40)px/);
    expect(themeOverrides).toContain('background: var(--mx-background);');
    expect(themeOverrides).not.toContain('radial-gradient(ellipse at 70% -18%');
    expect(themeOverrides).toContain('min-height: 44px;\n  align-items: center;\n  padding: 8px 10px;');
    expect(sharedCard).toContain('box-shadow:none');
    expect(sharedCard).not.toContain('--mx-shadow');
    expect(dialog).toContain('<Icon name="close" size={19} />');
    expect(toastHost).toContain('<Icon name="close" size={16} />');
    expect(designStyles).toContain('--mx-radius-card: 12px;');
    expect(designStyles).toContain('--mx-gradient-surface: var(--mx-surface-muted);');
    expect(designStyles).toContain('scrollbar-color: var(--mx-border-strong) var(--mx-surface-muted)');
    expect(designStyles).toContain('::selection { background: var(--mx-accent-soft)');
    expect(designStyles).toContain('input, textarea { caret-color: var(--mx-accent); }');
    expect(designStyles).toContain('box-shadow: none;');
    expect(designStyles).toContain('transition: background var(--mx-motion-fast) var(--mx-ease-standard), border-color var(--mx-motion-fast) var(--mx-ease-standard), box-shadow var(--mx-motion-fast) var(--mx-ease-standard), color var(--mx-motion-fast) var(--mx-ease-standard);');
    expect(designStyles).not.toContain('rgb(255 255 255 / 12%)');
    expect(designStyles).not.toContain('box-shadow: 0 4px 14px color-mix(in srgb, var(--mx-accent) 20%, transparent);');
    expect(designStyles).toContain('input[aria-invalid="true"]');
    expect(designStyles).toContain('.panel, .metrics article, .job-card, .account-card, .application-preparation, .ui-card {');
    expect(themeOverrides).toContain('box-shadow: none;');
  });

  it('keeps shared disclosures keyboard-friendly and icon-based', () => {
    expect(disclosure).toContain('<Icon name="expand_more" size={20} />');
    expect(disclosure).not.toContain('>⌄</span>');
  });

  it('uses consistent iconography for job details and resume section controls', () => {
    expect(homePage).toContain('<Icon name="arrow_forward" size={15} />');
    expect(homePage).toContain('<Icon name="arrow_back" size={17} />');
    expect(homePage).toContain('<Icon name="expand_more" size={20} />');
    expect(homePage).toContain('<Icon name="check_circle" size={15} />');
    expect(homePage).not.toContain('aria-hidden="true">⌄</span>');
    expect(resumeBuilderPage).toContain('<Icon name="arrow_upward" size={16} />');
    expect(resumeBuilderPage).toContain('<Icon name="arrow_downward" size={16} />');
    expect(resumeBuilderPage).toContain('<Icon name="close" size={16} />');
    expect(resumeBuilderPage).toContain('width: 44px; min-width:44px; height: 44px; min-height:44px;');
    expect(resumeBuilderPage).toContain('height: 44px; min-height:44px; padding: 0.15rem;');
  });

  it('keeps navigation, setup, and source disclosures consistent and touch-friendly', () => {
    expect(layout).toContain('class="nav-more-chevron"');
    expect(layout).toContain('<Icon name="expand_more" size={18} />');
    expect(themeOverrides).toContain('.global-nav nav .nav-more-chevron');
    expect(themeOverrides).not.toContain("content: '⌄'");
    expect(sourcesPage).toContain('class="source-disclosure-chevron"');
    expect(sourcesPage).toContain('<Icon name="expand_more" size={18} />');
    expect(sourcesPage).toContain('min-height:44px; padding:10px 13px;');
    expect(sourcesPage).toContain('.source-ingestion-details>summary { justify-content:flex-start; min-height:44px; padding:8px 10px; font-size: 11px;');
    expect(preferencesPage).toContain('min-height: 44px; align-items: center; gap: 8px;');
    expect(progressPage).toContain('<Icon name="check_circle" size={17} />');
    expect(progressPage).toContain('<Icon name="radio_button_unchecked" size={17} />');
    expect(welcomePage).toContain('<Icon name="check" size={15} />');
    expect(welcomePage).not.toContain("? '✓' :");
  });

  it('keeps compact route navigation and actions at the shared 44px target size', () => {
    expect(homePage).toContain('class="workspace-shortcuts"');
    expect(workspaceStyles).toContain('#main-content .job-search-page .workspace-shortcuts a { min-height: 44px;');
    expect(sessionsPage).toContain('.session-jump-links > a { display: inline-flex; min-height: 44px;');
    expect(coverLettersPage).toContain('.document-workflow-nav a { display: inline-flex; min-height: 44px;');
    expect(diagnosticsPage).toContain('.diagnostic-toolbar-status button { min-height: 44px;');
    expect(extensionPage).toContain('.extension-section-nav a { display: inline-flex; min-height: 44px;');
    expect(extensionPage).toContain('.extension-connections button { display: inline-flex; justify-content: center; align-items: center; gap: 6px; min-height: 44px;');
    expect(insightsPage).toContain('.insights-section-nav a { display: inline-flex; flex: 0 0 auto; align-items: center; min-height: 44px;');
    expect(needsYouPage).toContain('.inbox-action { display: inline-flex; min-height: 44px;');
    expect(preferencesPage).toContain('.settings-anchor-nav a { display: flex; width: 100%; min-height: 44px;');
    expect(progressPage).toContain('.progress-section-nav a { display: inline-flex; min-height: 44px;');
    expect(resumeBuilderPage).toContain('.section-jump-nav button { flex: 0 0 auto; min-height: 44px;');
    expect(resumesPage).toContain('min-height: 44px;');
    expect(sourcesPage).toContain('.source-connected-filters button { align-self:end; min-width:62px; min-height:44px; height:44px;');
    expect(tailorPage).toContain('.document-workflow-nav a { display: inline-flex; min-height: 44px;');
    expect(vaultPage).toContain('.vault-section-nav a { display: inline-flex; min-height: 44px;');
  });

  it('uses the sidebar settings workspace and responsive grouped navigation', () => {
    expect(preferencesPage).toContain('class="settings-layout"');
    expect(preferencesPage).toContain('class="settings-sidebar"');
    expect(preferencesPage).toContain('class="settings-content"');
    expect(preferencesPage).toContain('class="settings-utility-grid"');
    expect(preferencesPage).toContain('Search and matching');
    expect(preferencesPage).toContain('Automation');
    expect(preferencesPage.indexOf('</div>\n  </div>\n<style>')).toBeGreaterThan(0);
  });

  it('organizes Sources into discovery, connected-source management, and additional setup', () => {
    expect(sourcesPage).toContain('<main class="content standalone source-page source-workspace">');
    expect(sourcesPage).toContain('class="source-section-nav"');
    expect(sourcesPage).toContain('href="#directory"');
    expect(sourcesPage).toContain('href="#your-sources"');
    expect(sourcesPage).toContain('href="#source-setup"');
    expect(sourcesPage.indexOf('id="directory"')).toBeLessThan(sourcesPage.indexOf('id="your-sources"'));
    expect(sourcesPage.indexOf('id="your-sources"')).toBeLessThan(sourcesPage.indexOf('id="source-setup"'));
    expect(sourcesPage).toContain('class="compact-form source-directory-filters"');
    expect(sourcesPage).toContain('class="source-directory-import"');
    expect(sourcesPage).toContain('class="source-directory-notes"');
    expect(sourcesPage).toContain('class="source-bulk-controls"');
    expect(sourcesPage).toContain('class="panel source-review-queue"');
    expect(sourcesPage).toContain('class="source-ingestion-details"');
    expect(sourcesPage).toContain('class="source-setup-grid"');
    expect(sourcesPage).toContain('.source-directory-results { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:stretch;');
    expect(sourcesPage).toContain('.source-directory-results>.employer-board-directory-entry { grid-column:auto; grid-template-columns:minmax(0,1fr); align-content:space-between;');
    expect(sourcesPage).toContain('.employer-board-review-action { display:inline-flex; align-items:center; justify-content:center; justify-self:start; width:176px;');
    expect(sourcesPage).toContain('.source-card-heading { display:grid; grid-template-columns:minmax(0,1fr)');
    expect(sourcesPage).toContain('<span class="status-dot source-card-status" class:status-on={source.enabled}>{source.enabled ? \'Enabled\' : \'Disabled\'}</span>');
    expect(sourcesPage).toContain('.source-card-status { display:inline-flex; align-items:center; justify-content:center; justify-self:start; width:max-content;');
    expect(sourcesPage).toContain('.source-card-status.status-on { border-color:color-mix(in srgb,var(--mx-success) 36%,var(--mx-border));');
    expect(sourcesPage).not.toContain('<span class="status-dot" class:status-on={source.enabled}>{source.enabled ? \'Enabled\' : \'Disabled\'}</span>');
    expect(sourcesPage).not.toContain('.source-card-actions .status-dot');
    expect(sourcesPage).toContain('.source-card-heading p,.source-card-heading small,.source-card-heading a { max-width:100%; min-width:0; margin:0; color:var(--mx-muted); font-size: 12px;');
    expect(sourcesPage).toContain('.source-card-actions button { width:100%; min-width:0; min-height:44px; height:auto; padding:8px 9px; white-space:normal; line-height:1.3; font-size:11px;');
    expect(sourcesPage).toContain('.source-card-actions button { width:100%; min-width:0;');
    expect(sourcesPage).toContain('.source-results-column { position:static; top:auto; display:grid;');
    expect(sourcesPage).toContain('max-width:none; max-height:none; height:auto; min-width:0; overflow:visible;');
    expect(sourcesPage).toContain('.source-card-grid { display:grid; grid-template-columns:repeat(4,max-content); justify-content:space-between; align-items:stretch;');
    expect(sourcesPage).toContain('.source-card { display:grid; align-content:start; justify-self:start; gap:12px; min-width:0; width:fit-content; max-width:100%;');
    expect(sourcesPage).toContain('.source-card-actions { display:grid; grid-template-columns:repeat(2,minmax(0,148px)); align-items:center; gap:7px; width:fit-content; max-width:100%;');
    expect(sourcesPage).toContain('.source-card-grid { grid-template-columns:repeat(2,max-content); justify-content:space-between; }');
    expect(sourcesPage).toContain('.source-card-grid { grid-template-columns:max-content; justify-content:start; }');
    expect(sourcesPage).toContain('.source-directory-results { grid-template-columns:repeat(2,minmax(0,1fr)); }');
    expect(sourcesPage).toContain('.source-directory-results { grid-template-columns:minmax(0,1fr); }');
    expect(sourcesPage).toContain('.source-setup-section { display:grid; gap:14px; width:100%; max-width:none;');
    expect(sourcesPage).toContain('.source-setup-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:start; gap:18px; width:100%;');
    expect(sourcesPage).toContain('Application-form permissions are separate from job-feed permissions.');
    expect(sourcesPage).toContain('function approveSelectedSourcePolicies()');
    expect(sourcesPage).toContain('async function saveAccessPolicy(id: string');
    expect(sourcesPage).toContain('async function testPublicPage(id: string)');
    expect(sourcesPage).toContain('async function searchAllPublicPages()');
    expect(sourcesPage).toContain('async function loadMoreHistory(id: string)');
    expect(sourcesPage).toContain('@media (max-width:820px)');
    expect(sourcesPage).toContain('@media (max-width:620px)');
  });

  it('does not retain superseded job-card states or legacy text chevrons', () => {
    expect(appStyles).not.toContain(".job-select-card:hover{border-color:color-mix(in srgb,var(--mx-accent) 45%");
    expect(appStyles).not.toContain(".job-select-card.selected{border-color:var(--mx-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--mx-accent) 13%");
    expect(appStyles).not.toContain("content:'⌄'");
    expect(appStyles).not.toContain("content:'⌃'");
    expect(appStyles).toContain(".job-select-card:hover{");
    expect(appStyles).toContain(".job-select-card.selected{");
    expect(appStyles).toContain("content:'expand_more'");
  });

  it('selects the job from empty card surfaces and keeps the detail pane a stable size', () => {
    expect(homePage).toContain('function selectJobFromCard(node: HTMLElement, jobId: string)');
    expect(homePage).toContain('use:selectJobFromCard={job.id}');
    expect(homePage).toContain('target.closest(\'button, a, input, select, textarea, label, summary, [role="button"]\')');
    expect(homePage).toContain('class="job-category-chip"');
    expect(appStyles).toContain('.job-detail-panel { width: 100%; min-width: 0; height: clamp(480px, calc(100dvh - 150px), 820px)');
    expect(appStyles).toContain('.job-detail-title-row h2 { max-width: 100%');
    expect(appStyles).toContain('grid-template-columns: minmax(0, 1fr) 52px');
    expect(appStyles).toContain('min-width: 52px');
    expect(appStyles).toContain('max-width: 52px');
    expect(appStyles).toContain('grid-template-columns: minmax(0, 1fr) 46px');
    expect(appStyles).toContain('.job-cards-list > .job-select-card > .job-select-button');
    expect(appStyles).toContain('.job-cards-list > .job-select-card > .job-select-actions');
    expect(appStyles).toContain('grid-template-columns: 44px minmax(0, 1fr)');
    expect(appStyles).toContain('text-overflow: ellipsis');
  });
  it('organizes Insights into responsive work areas without removing analytics or local tools', () => {
    for (const anchor of ['insights-overview', 'insights-fit', 'insights-recommendations', 'insights-market', 'insights-search', 'insights-system']) {
      expect(insightsPage).toContain(`id="${anchor}"`);
      expect(insightsPage).toContain(`href="#${anchor}"`);
    }
    expect(insightsPage).toContain('Your search at a glance');
    expect(insightsPage).toContain('Profile signals and data quality');
    expect(insightsPage).toContain('How recommendations perform');
    expect(insightsPage).toContain('Career market and opportunity signals');
    expect(insightsPage).toContain('Model and processing diagnostics');
    expect(insightsPage).toContain('runVectorBenchmark');
    expect(insightsPage).toContain('rerankLocalJobs');
    expect(insightsPage).toContain('Recommendation conversion funnel');
    expect(insightsPage).toContain('Fastest-growing U.S. occupations');
    expect(insightsPage).toContain('Skills appearing in job descriptions');
    expect(insightsPage).toContain('@media (max-width: 820px)');
    expect(insightsPage).toContain('@media (max-width: 560px)');
  });

  it('uses semantic theme colors for safety and risk indicators', () => {
    expect(appStyles).toContain('.job-risk-chip--critical,.job-risk-chip--high{border-color:color-mix(in srgb,var(--mx-danger)');
    expect(appStyles).toContain('background:var(--mx-danger-soft);color:var(--mx-danger)');
    expect(appStyles).toContain('background:var(--mx-warning-soft);color:var(--mx-warning)');
    expect(appStyles).toContain('.job-safety-severity--critical,.job-safety-severity--high{color:var(--mx-danger)}');
    expect(appStyles).not.toMatch(/job-risk-chip--critical[^}]*#[0-9a-f]{3,8}/i);
  });

  it('keeps command navigation complete, searchable, and keyboard-first', () => {
    expect(commandPalette).toContain("href: '/career-finder'");
    expect(commandPalette).toContain("href: '/resume-builder'");
    expect(commandPalette).toContain("href: '/progress'");
    expect(commandPalette).toContain('return terms.every((term) => haystack.includes(term));');
    expect(commandPalette).toContain("replace(/[\\u0300-\\u036f]/g, '')");
    expect(commandPalette).toContain("scrollIntoView({ block: 'nearest' })");
    expect(commandPalette).toContain("event.key === 'PageDown'");
    expect(commandPalette).toContain('tabindex="-1"');
    expect(commandPalette).toContain('aria-activedescendant={filteredCommands.length ?');
  });

  it('keeps navigation menus dismissible and announces secondary active routes', () => {
    expect(layout).toContain('bind:open={navMoreOpen}');
    expect(layout).toContain('class:active={moreDestinationActive}');
    expect(layout).toContain('aria-current={page.url.pathname === \'/plugins/\' + pluginPage.pluginId && activePluginPageId === pluginPage.id ? \'page\' : undefined}');
    expect(themeOverrides).toContain('.global-nav nav .nav-more > summary.active');
    expect(layout).toContain('aria-current={page.url.pathname === \'/plugins/\' + pluginPage.pluginId && activePluginPageId === pluginPage.id ? \'page\' : undefined}');
    expect(themeOverrides).toContain('.global-nav nav .nav-more > summary.active');
    expect(layout).toContain('onkeydown={handleNavigationKeydown}');
    expect(layout).toContain('if (closeMobileMenu) mobileMenuToggle?.focus();');
    expect(layout).toContain('else if (closeMoreMenu) navMoreSummary?.focus();');
    expect(layout).toContain('MANAGEMENT_NAVIGATION as group');
    expect(layout).toContain('MOBILE_NAVIGATION as item');
    expect(layout).toContain('isNavigationItemActive(page.url.pathname, item)');
    expect(navigation).toContain("pathname.startsWith(path + '/'");
    expect(PRIMARY_NAVIGATION.map((item) => item.id)).toContain('documents');
    expect(MANAGEMENT_NAVIGATION.flatMap((group) => group.items).map((item) => item.href)).toContain('/progress');
    expect(MOBILE_NAVIGATION.map((item) => item.id)).toContain('applications');
    expect(isNavigationItemActive('/application-sessions', PRIMARY_NAVIGATION.find((item) => item.id === 'applications')!)).toBe(false);
    expect(hasActiveNavigationItem('/application-sessions')).toBe(true);
    expect(layout).toContain('navMoreOpen = false;');
  });

  it('shows measured diagnostics health without claiming unmeasured platform state', () => {
    expect(diagnosticsPage).toContain('Application health');
    expect(diagnosticsPage).toContain('data.health.database.detail');
    expect(diagnosticsPage).toContain('data.health.worker.detail');
    expect(diagnosticsPage).toContain('data.health.sources.lastSuccessAt');
    expect(diagnosticsPage).toContain('data.health.localAi.detail');
    expect(diagnosticsPage).toContain('data.health.browser.detail');
    expect(diagnosticsPage).toContain('data.health.backups.detail');
    expect(diagnosticsServer).toContain("sqlite.pragma('quick_check(1)'");
    expect(diagnosticsServer).toContain('getSearchSchedule()');
    expect(diagnosticsServer).toContain('statfsSync(getDataDirectory())');
    expect(diagnosticsServer).toContain('This does not run an inference health check.');
    expect(diagnosticsServer).toContain('historical status, not a live connectivity probe.');
    expect(workspaceStyles).toContain('#main-content .diagnostic-health-list');
    expect(workspaceStyles).toContain('#main-content .diagnostic-health-item');
  });

  it('keeps shared status and form assistance text readable', () => {
    expect(badge).toContain('.ui-badge--sm { padding: 2px 6px; font-size: 10px; }');
  });


  it('keeps compact data labels readable across navigation and key workflows', () => {
    expect(appStyles).toContain('.match-score-indicator small{color:var(--mx-muted);font-size:10px;');
    expect(appStyles).toContain('.requirement-accordion-copy>small{color:var(--mx-muted);font-size:11px;');
    expect(appStyles).toContain('.job-select-button > .job-card-categories span');
    expect(designStyles).toContain('.mobile-bottom-nav a { display: grid; min-width: 0; min-height: 48px; align-content: center; justify-items: center; gap: 3px; border-radius: 10px; color: var(--mx-muted); font-size:10px;');
    expect(themeOverrides).toContain('.nav-section-label {');
    expect(themeOverrides).toContain('font-size: 10px;');
    for (const page of [insightsPage, sourcesPage, progressPage]) {
      expect(page).not.toMatch(/font-size\s*:\s*(?:[0-9](?:\.[0-9]+)?px|0\.[0-9]+rem)\b/);
    }
  });

  it('uses accessible iconography and readable content in onboarding, career, and plugin review', () => {
    expect(onboardingPage).toContain('<Icon name="check" size={16} />');
    expect(onboardingPage).not.toContain('✓');
    expect(onboardingPage).toContain('.onboarding-steps small { margin-top: .15rem; color: var(--mx-muted); font-size: 12px; }');
    expect(careerFinderPage).toContain('<Icon name="arrow_forward" size={17} />');
    expect(careerFinderPage).not.toContain('aria-hidden="true">→');
    expect(pluginsPage).toContain('.plugin-capability-diff li small{color:var(--mx-muted);font-size:12px}');
    expect(pluginsPage).toContain('.plugin-source-review>summary{display:flex;min-height:44px;');
    expect(pluginsPage).toContain('font:12px/1.55 ui-monospace,monospace;');
  });

  it('organizes Find My Career around its complete exploration workflow', () => {
    expect(careerFinderPage).toContain('class="career-hero"');
    expect(careerFinderPage).toContain('class="career-section-nav"');
    expect(careerFinderPage.indexOf('id="career-assessment"')).toBeLessThan(careerFinderPage.indexOf('id="career-describe"'));
    expect(careerFinderPage.indexOf('id="career-describe"')).toBeLessThan(careerFinderPage.indexOf('id="career-catalog"'));
    expect(careerFinderPage.indexOf('id="career-catalog"')).toBeLessThan(careerFinderPage.indexOf('id="career-comparison"'));
    expect(careerFinderPage.indexOf('id="career-comparison"')).toBeLessThan(careerFinderPage.indexOf('id="career-history"'));
    expect(careerFinderPage).toContain('Resume unfinished assessment');
    expect(careerFinderPage).toContain('replaceAssessmentDraftDialogOpen');
    expect(careerFinderPage).toContain('Discard draft and continue');
    expect(careerFinderPage).toContain("aria-label={'Save ' + match.title + ' to career comparison'}");
    expect(careerFinderPage).not.toContain('<a class="career-match-card"');
    expect(workspaceStyles).toContain('#main-content .career-finder-page .career-section-nav');
    expect(workspaceStyles).toContain('#main-content .career-finder-page .career-match-actions');
    expect(workspaceStyles).toContain('@media (max-width: 760px)');
  });


  it('makes pagination boundaries genuinely disabled and keeps page jumps client-side', () => {
    expect(jobPagination).toContain("import { goto } from '$app/navigation';");
    expect(jobPagination).toContain("void goto(hrefForPage(requestedPage));");
    expect(jobPagination).toContain('tabindex={currentPage <= 1 ? -1 : undefined}');
    expect(jobPagination).toContain('if (currentPage <= 1) event.preventDefault();');
    expect(jobPagination).toContain('tabindex={currentPage >= pageCount ? -1 : undefined}');
    expect(jobPagination).toContain('if (currentPage >= pageCount) event.preventDefault();');
    expect(appStyles).toContain('.job-list-pagination .fine-print{margin:0;font-size:11px}');
  });


  it('recovers from application queue refresh failures', () => {
    expect(globalQueueControl).toContain('let refreshFailed = false;');
    expect(globalQueueControl).toContain('await invalidateAll();');
    expect(globalQueueControl).toContain('refreshFailed = true;');
    expect(globalQueueControl).toContain('Reload to confirm the queue state.');
    expect(globalQueueControl).toContain('busy = false;');
  });


  it('removes deprecated theme variables from every route and shared component stylesheet', () => {
    const deprecatedVariables = /\bvar\(\s*--(?:background|surface|surface-muted|panel|text|muted|border|accent|success|danger|warning)\b/;
    const violations = applicationSources.flatMap(({ path, content }) =>
      content.split(/\r?\n/).flatMap((line, index) =>
        deprecatedVariables.test(line) ? [path + ':' + (index + 1) + ' ' + line.trim()] : []
      )
    );
    expect(violations).toEqual([]);
    expect(shellLayoutStyles).not.toMatch(deprecatedVariables);
    expect(designStyles).not.toMatch(deprecatedVariables);
    expect(themeOverrides).not.toMatch(deprecatedVariables);
    expect(appStyles).not.toMatch(deprecatedVariables);
  });

  it('keeps shared button, panel, navigation, and motion rules single-owned', () => {
    expect(themeOverrides).not.toContain('.danger-button { border-color: var(--mx-danger);');
    expect(themeOverrides).not.toContain('.panel { padding: clamp(');
    expect(themeOverrides).not.toContain('.mobile-bottom-nav { display: none; }');
    expect(themeOverrides).not.toContain('.global-nav nav .nav-more > summary::-webkit-details-marker');
    expect(themeOverrides).not.toContain('.mobile-bottom-nav a.active {');
    expect(designStyles).not.toContain('html[data-motion="off"]');
    expect(motionStyles).toContain('html[data-motion="off"]');
  });

  it('keeps retired shell selectors out of all active global stylesheets', () => {
    const retiredSelectors = /\.(?:topbar|app-header|legacy-[\w-]+)\b/;
    for (const stylesheet of [appStyles, designStyles, themeOverrides, shellLayoutStyles]) {
      expect(stylesheet).not.toMatch(retiredSelectors);
    }
  });

});
