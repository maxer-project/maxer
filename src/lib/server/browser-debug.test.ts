import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { clearBrowserDebugEntries, listBrowserDebugEntries, recordBrowserDebug } from './browser-debug.js';
import { recordException } from './diagnostics.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-debug-test-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
}, 30000);

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

beforeEach(() => clearBrowserDebugEntries());
afterEach(() => clearBrowserDebugEntries());

describe('browser debug log buffer', () => {
  it('records bounded structured events only when enabled', () => {
    recordBrowserDebug(false, 'browser', 'disabled event');
    recordBrowserDebug(true, 'browser', 'navigation inspected', { host: 'stripe.com', controls: 4 });
    expect(listBrowserDebugEntries()).toHaveLength(1);
    expect(listBrowserDebugEntries()[0]).toMatchObject({ scope: 'browser', event: 'navigation.inspected', details: { host: 'stripe.com', controls: 4 } });
  });

  it('always records warnings and errors even when verbose debugging is disabled', () => {
    recordBrowserDebug(false, 'browser', 'browser operation failed', { errorType: 'TimeoutError' }, 'error');
    recordBrowserDebug(false, 'browser', 'optional trace skipped', { step: 2 }, 'info');
    expect(listBrowserDebugEntries()).toHaveLength(1);
    expect(listBrowserDebugEntries()[0]?.level).toBe('error');
  });

  it('includes sanitized exception messages and stack frames in browser diagnostics', () => {
    recordException(new Error('Timeout 30000ms exceeded'), {
      scope: 'browser',
      event: 'browser.page.uncaught_error'
    });
    const entry = listBrowserDebugEntries()[0];
    expect(entry?.message).toBe('Error: Timeout 30000ms exceeded');
    expect(entry?.stack).toContain('browser-debug.test.ts');
  });

  it('redacts sensitive detail keys', () => {
    recordBrowserDebug(true, 'auto-apply', 'step inspected', { email: 'person@example.com', answerText: 'private', host: 'stripe.com' });
    expect(listBrowserDebugEntries()[0]?.details).toEqual({ host: 'stripe.com' });
  });

  it('keeps useful upload diagnostics while redacting raw form and network data', () => {
    recordBrowserDebug(true, 'browser', 'employer upload requirements', {
      controlId: 'resume',
      acceptSpec: '.pdf,application/pdf',
      advertisedMaxBytes: 10_000_000,
      requestMime: 'application/pdf',
      responseStatus: 422,
      responseErrorCategory: 'validation_rejected',
      failureCode: 'HTTP_422',
      body: 'private response body',
      payload: 'private upload payload',
      url: 'https://uploads.example.test/private?token=secret',
      path: '/private/candidate/123'
    });
    expect(listBrowserDebugEntries()[0]?.details).toEqual({
      acceptSpec: '.pdf,application/pdf',
      advertisedMaxBytes: 10_000_000,
      requestMime: 'application/pdf',
      responseStatus: 422,
      responseErrorCategory: 'validation_rejected',
      failureCode: 'HTTP_422'
    });
  });

  it('retains only the most recent 500 entries per scope', () => {
    for (let index = 0; index < 1005; index += 1) recordBrowserDebug(true, 'auto-apply', 'step', { step: index });
    expect(listBrowserDebugEntries()).toHaveLength(500);
    expect(listBrowserDebugEntries()[0]?.details?.step).toBe(505);
  }, 30_000);
});
