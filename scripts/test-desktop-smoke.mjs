import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { expect } from '@playwright/test';

const executableCandidates = process.platform === 'win32'
  ? [resolve('release-desktop', 'win-unpacked', 'Maxer.exe')]
  : process.platform === 'darwin'
    ? [
      resolve('release-desktop', 'mac', 'Maxer.app', 'Contents', 'MacOS', 'Maxer'),
      resolve('release-desktop', 'mac-arm64', 'Maxer.app', 'Contents', 'MacOS', 'Maxer'),
      resolve('release-desktop', 'mac-x64', 'Maxer.app', 'Contents', 'MacOS', 'Maxer')
    ]
    : [
      join(resolve('release-desktop', 'linux-unpacked'), 'maxer'),
      join(resolve('release-desktop', 'linux-unpacked'), 'Maxer')
    ];
const executable = executableCandidates.find((path) => existsSync(path));
if (!executable) {
  throw new Error('The packaged Maxer executable was not found for ' + process.platform +
    ' in release-desktop. Run npm run desktop:pack first.');
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local DevTools port.');
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  return address.port;
}

async function waitForDevTools(url, child, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'DevTools endpoint is not ready.';
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Packaged Maxer exited before its window became available (' + (child.signalCode ?? child.exitCode) + ').');
    }
    try {
      const response = await fetch(url + '/json/list');
      if (response.ok) {
        const targets = await response.json();
        if (targets.some((target) => target.type === 'page')) return;
      }
      lastError = 'DevTools returned HTTP ' + response.status + '.';
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(250);
  }
  throw new Error('Packaged Maxer did not expose a renderer within ' + timeoutMs + 'ms: ' + lastError);
}

async function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolveExit) => {
    const timeout = setTimeout(() => resolveExit(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolveExit(true);
    });
  });
}

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'maxer-desktop-smoke-'));
const dataDirectory = join(temporaryDirectory, 'data');
const userDataDirectory = join(temporaryDirectory, 'electron-profile');
const debugPort = await reservePort();
const debugUrl = 'http://127.0.0.1:' + debugPort;
mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
writeFileSync(join(dataDirectory, 'database-encryption.json'), '{"enabled":false}\n', { mode: 0o600 });

const environment = {
  ...process.env,
  MAXER_DATA_DIR: dataDirectory,
  MAXER_DESKTOP_SMOKE_TEST: '1',
  MAXER_TEST_COMPONENT_HARNESS: '1',
  // Keep the worker's full taxonomy bootstrap from replacing this deterministic one-row fixture.
  MAXER_SKIP_STARTUP_RECOMMENDATION_BOOTSTRAP: '1',
  ELECTRON_DISABLE_SECURITY_WARNINGS: '1'
};
delete environment.MAXER_DATABASE_KEY;

const seed = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/seed-playwright-data.ts'], {
  cwd: process.cwd(),
  env: environment,
  stdio: 'inherit'
});
if (seed.error || seed.status !== 0) {
  rmSync(temporaryDirectory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  throw seed.error ?? new Error('Could not seed the isolated desktop smoke database.');
}

const appProcess = spawn(executable, [
  ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=' + debugPort,
  '--remote-allow-origins=*',
  '--user-data-dir=' + userDataDirectory
], {
  cwd: process.cwd(),
  env: environment,
  stdio: 'inherit',
  windowsHide: true
});

let browser;
let failed = false;

try {
  await waitForDevTools(debugUrl, appProcess);
  browser = await chromium.connectOverCDP(debugUrl, { timeout: 15_000 });
  const context = browser.contexts()[0];
  if (!context) throw new Error('Packaged Maxer did not expose a browser context.');
  const page = context.pages()[0] ?? await context.newPage();
  const rendererErrors = [];
  page.on('pageerror', (error) => rendererErrors.push(error.message));
  page.setDefaultTimeout(20_000);
  await page.waitForURL((url) => url.protocol === 'http:' && url.hostname === '127.0.0.1', { timeout: 90_000 });
  const origin = new URL(page.url()).origin;

  const authState = await page.evaluate(async () => {
    const response = await fetch('/api/auth/status');
    return { status: response.status, body: await response.json() };
  });
  expect(authState.status).toBe(200);
  expect(authState.body).toEqual({ initialized: false, authenticated: false });

  await page.goto(new URL('/welcome', origin).toString());
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();

  const password = 'maxer-packaged-desktop-smoke-password';
  await page.goto(new URL('/?setup=account', origin).toString());
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.getByLabel('Create a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await page.waitForURL((url) => url.pathname === '/onboarding');
  await page.getByLabel('Full name').fill('Packaged Desktop Test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Search location').fill('Bloomington, MN');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I reviewed these details and confirm they accurately represent my profile and job-search preferences.').check();
  await page.getByRole('button', { name: 'Finish setup and open Maxer' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  // Dismiss the first-run Local AI prompt before testing navigation interactions.
  const localAiSetup = page.getByRole('dialog', { name: 'Set up private, on-device AI' });
  await expect(localAiSetup).toBeVisible();
  await localAiSetup.getByRole('button', { name: 'Not now' }).click();
  await expect(localAiSetup).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMenu = page.locator('.mobile-menu-toggle');
  const primaryNavigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(mobileMenu).toHaveAttribute('aria-label', 'Open navigation menu');
  await expect(mobileMenu).toHaveAttribute('aria-controls', 'primary-navigation');
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'false');
  await mobileMenu.click();
  await expect(mobileMenu).toHaveAttribute('aria-label', 'Close navigation menu');
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'true');
  await expect(primaryNavigation.getByRole('link', { name: 'Decisions' })).toBeVisible();
  await mobileMenu.focus();
  await page.keyboard.press('Escape');
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'false');
  await expect(mobileMenu).toBeFocused();
  await mobileMenu.press('Space');
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 1280, height: 900 });

  const jobResponse = await page.request.post(new URL('/api/jobs', origin).toString(), {
    headers: { origin },
    data: {
      title: 'Packaged Desktop Support Specialist',
      employerName: 'Desktop Smoke Employer',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.desktop-smoke-fixture.example.com/support',
      descriptionText: 'Help customers troubleshoot software, document support requests, and resolve technical problems.'
    }
  });
  const jobResponseText = await jobResponse.text();
  let job;
  try { job = JSON.parse(jobResponseText); }
  catch { job = { response: jobResponseText }; }
  expect(jobResponse.status(), 'POST /api/jobs failed: ' + JSON.stringify(job)).toBe(201);
  expect(job.id).toMatch(/^[0-9a-f-]{36}$/i);

  const applicationResponse = await page.request.post(new URL('/api/applications', origin).toString(), {
    headers: { origin },
    data: { jobId: job.id }
  });
  expect(applicationResponse.status()).toBe(201);
  const application = await applicationResponse.json();
  expect(application.id).toMatch(/^[0-9a-f-]{36}$/i);

  const pluginResponse = await page.request.post(new URL('/api/plugins', origin).toString(), {
    headers: { origin },
    data: {
      name: 'Desktop Smoke Plugin',
      version: '1.0.0',
      description: 'Exercises the authenticated plugin detail route.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 0, badge: 'Smoke', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'desktop-smoke', title: 'Desktop Smoke', render() {} });",
      permissions: ['ui.pages']
    }
  });
  expect(pluginResponse.status()).toBe(201);
  const plugin = await pluginResponse.json();
  const enabledPlugin = await page.request.patch(new URL('/api/plugins/' + plugin.id, origin).toString(), {
    headers: { origin },
    data: {
      name: 'Desktop Smoke Plugin',
      version: '1.0.0',
      description: 'Exercises the authenticated plugin detail route.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 0, badge: 'Smoke', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'desktop-smoke', title: 'Desktop Smoke', render() {} });",
      permissions: ['ui.pages'],
      enabled: true
    }
  });
  expect(enabledPlugin.status()).toBe(200);

  const routes = [
    '/',
    '/accounts',
    '/application-sessions',
    '/applications',
    '/browser-profiles',
    '/career-finder',
    '/career-finder/10-1000',
    '/categories',
    '/coming-up',
    '/cv-studio',
    '/diagnostics',
    '/extension',
    '/insights',
    '/job-decisions',
    '/needs-you',
    '/needs-you/receipt/' + application.id,
    '/plugins',
    '/preferences',
    '/progress',
    '/resume-builder',
    '/resumes',
    '/sources',
    '/vault',
    '/test-harness/components'
  ];

  for (const route of routes) {
    const response = await page.goto(new URL(route, origin).toString());
    const status = response?.status() ?? 0;
    if (status >= 500) {
      let serverDiagnostics = [];
      try {
        const diagnosticResponse = await page.request.get(new URL('/api/debug/events?limit=30', origin).toString());
        if (diagnosticResponse.ok()) {
          const diagnosticPayload = await diagnosticResponse.json();
          serverDiagnostics = (diagnosticPayload.events ?? [])
            .filter((event) => event.scope === 'server' || event.scope === 'http')
            .slice(-30)
            .map(({ event, message, stack, details }) => ({ event, message, stack, details }));
        } else {
          serverDiagnostics = [{ message: 'Diagnostics endpoint returned HTTP ' + diagnosticResponse.status() }];
        }
      } catch (error) {
        serverDiagnostics = [{ message: 'Could not retrieve sanitized server diagnostics: ' + (error instanceof Error ? error.message : String(error)) }];
      }
      expect(status, 'packaged route ' + route + '; sanitized server diagnostics: ' + JSON.stringify(serverDiagnostics)).toBe(200);
    } else {
      expect(status, 'packaged route ' + route).toBe(200);
    }
    await expect(page.getByRole('main'), route + ' main landmark').toHaveCount(1);
    await expect(page.locator('h1').first(), route + ' page heading').toBeVisible();
    await expect(page.locator('body'), route + ' rendered content').not.toContainText('Internal Error');
  }

  const dynamicRoutes = [
    '/plugins/' + plugin.id,
    '/tailor/' + job.id,
    '/cover-letters/' + job.id,
    '/interview-prep/' + application.id,
    '/offer-evaluation/' + application.id
  ];
  for (const route of dynamicRoutes) {
    const response = await page.goto(new URL(route, origin).toString());
    expect(response?.status() ?? 0, 'packaged dynamic route ' + route).toBe(200);
    await expect(page.getByRole('main'), route + ' main landmark').toHaveCount(1);
    await expect(page.locator('h1').first(), route + ' page heading').toBeVisible();
  }

  await page.goto(new URL('/resume-builder', origin).toString());
  await expect(page.locator('.pdf-page-canvas').first(), 'lazy-loaded PDF.js preview canvas').toBeVisible({ timeout: 45_000 });
  const editPdfButton = page.getByRole('button', { name: 'Edit PDF', exact: true });
  await editPdfButton.click();
  await expect(editPdfButton).toHaveAttribute('aria-pressed', 'true');
  await editPdfButton.click();
  await expect(editPdfButton).toHaveAttribute('aria-pressed', 'false');

  const responsiveRoutes = [...routes, ...dynamicRoutes];
  const responsiveViewports = [
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 720 }
  ];
  for (const responsiveViewport of responsiveViewports) {
    await page.setViewportSize(responsiveViewport);
    for (const route of responsiveRoutes) {
      const response = await page.goto(new URL(route, origin).toString());
      expect(response?.status() ?? 0, route + ' at ' + responsiveViewport.width + 'px').toBe(200);
      const dimensions = await page.evaluate(() => {
        const viewport = document.documentElement.clientWidth;
        const elements = [...document.querySelectorAll('body *')]
          .map((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return {
              tag: element.tagName.toLowerCase(),
              className: String(element.className ?? '').slice(0, 120),
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              clientWidth: element.clientWidth,
              scrollWidth: element.scrollWidth,
              overflowX: style.overflowX,
              text: (element.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 72)
            };
          })
          .filter((element) => element.width > 0 && element.right > viewport + 1 && element.left < viewport)
          .toSorted((left, right) => right.right - left.right)
          .slice(0, 12);
        const navigation = document.querySelector('.global-nav nav');
        const navigationStyle = navigation ? getComputedStyle(navigation) : null;
        return {
          viewport,
          document: document.documentElement.scrollWidth,
          navigation: navigation && navigationStyle ? {
            display: navigationStyle.display,
            width: Math.round(navigation.getBoundingClientRect().width),
            scrollWidth: navigation.scrollWidth,
            flexBasis: navigationStyle.flexBasis,
            gridTemplateColumns: navigationStyle.gridTemplateColumns,
            overflowX: navigationStyle.overflowX
          } : null,
          elements
        };
      });
      expect(
        dimensions.document,
        route + ' horizontal overflow at ' + responsiveViewport.width + 'px; layout=' + JSON.stringify({ navigation: dimensions.navigation, offenders: dimensions.elements })
      ).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  }

  expect(rendererErrors, 'uncaught renderer errors during packaged route and interaction smoke').toEqual([]);
  process.stdout.write('Packaged Electron smoke test passed: account setup, ' + (routes.length + dynamicRoutes.length) + ' route pages, the PDF.js preview/edit toggle, and ' + (responsiveRoutes.length * responsiveViewports.length) + ' responsive route/viewport combinations.\n');
} catch (error) {
  failed = true;
  throw error;
} finally {
  try { await browser?.close(); } catch {}
  if (appProcess.exitCode === null && appProcess.signalCode === null) {
    appProcess.kill('SIGTERM');
    if (!await waitForChildExit(appProcess, 12_000)) {
      appProcess.kill('SIGKILL');
      await waitForChildExit(appProcess, 3_000);
    }
  }
  rmSync(temporaryDirectory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  if (failed && appProcess.exitCode !== null && appProcess.exitCode !== 0) {
    process.stderr.write('Electron smoke process exited with code ' + appProcess.exitCode + '.\n');
  }
}
