import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function makeResumePdf(): Buffer {
  const lines = [
    'Morgan Lee',
    'Minneapolis, MN 55401',
    'morgan.lee@example.com',
    '(612) 555-0133',
    'Professional Summary',
    'Entry-level customer support candidate.',
    'Skills',
    'Customer service, Microsoft Excel',
    'Experience',
    'Retail Associate - Example Market',
    'Education',
    'High School Diploma'
  ];
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const commands = ['BT', '/F1 12 Tf', '72 740 Td'];
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) commands.push('0 -18 Td');
    commands.push('(' + escape(lines[index] ?? '') + ') Tj');
  }
  commands.push('ET');
  const stream = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let output = '%PDF-1.7\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, 'binary'));
    output += (index + 1) + ' 0 obj\n' + objects[index] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(output, 'binary');
  output += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) output += String(offset).padStart(10, '0') + ' 00000 n \n';
  output += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(output, 'binary');
}


test('owner setup, job capture, application tracking, export, and permanent deletion', async ({ page }) => {
  test.setTimeout(240_000);
  const password = 'maxer-browser-e2e-password';
  const note = 'E2E private note: follow up with the hiring manager.';

  await page.context().clearCookies();
  const authStateResponse = await page.request.get('/api/auth/status');
  expect(authStateResponse.status()).toBe(200);
  expect(await authStateResponse.json()).toEqual({ initialized: false, authenticated: false });

  await page.goto('/?setup=account');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.getByLabel('Create a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Full name').fill('Morgan Lee');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Search location').fill('Bloomington, MN');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I reviewed these details and confirm they accurately represent my profile and job-search preferences.').check();
  await page.getByRole('button', { name: 'Finish setup and open Maxer' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const localAiSetup = page.getByRole('dialog', { name: 'Set up private, on-device AI' });
  await localAiSetup.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  if (await localAiSetup.isVisible()) {
    const dismissLocalAiSetup = localAiSetup.getByRole('button', { name: 'Not now' });
    await expect(dismissLocalAiSetup).toBeVisible();
    await dismissLocalAiSetup.click();
    await expect(localAiSetup).not.toBeVisible();
  }
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  const routePageErrors: string[] = [];
  const onRoutePageError = (error: Error) => routePageErrors.push(error.message);
  page.on('pageerror', onRoutePageError);

  for (const route of [
    '/',
    '/accounts',
    '/applications',
    '/application-sessions',
    '/browser-profiles',
    '/career-finder',
    '/career-finder/15-1252',
    '/categories',
    '/cover-letters/00000000-0000-4000-8000-000000000001',
    '/diagnostics',
    '/extension',
    '/insights',
    '/needs-you',
    '/needs-you/receipt/00000000-0000-4000-8000-000000000001',
    '/onboarding',
    '/plugins',
    '/plugins/00000000-0000-4000-8000-000000000001',
    '/preferences',
    '/progress',
    '/resume-builder',
    '/resumes',
    '/sources',
    '/tailor/00000000-0000-4000-8000-000000000001',
    '/vault',
    '/welcome'
  ]) {
    const response = await page.goto(route);
    expect([200, 404], 'authenticated page ' + route).toContain(response?.status());
    await expect(page.locator('body')).toBeVisible();
  }

  expect(routePageErrors, 'page loads must not produce uncaught JavaScript errors').toEqual([]);
  page.off('pageerror', onRoutePageError);
  await page.goto('/accounts');
  await page.locator('#account-platform').selectOption('indeed');
  await page.getByLabel('Account name').fill('E2E Indeed Account');
  await expect(page.getByRole('button', { name: 'Add account', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E Indeed Account' })).toBeVisible();

  await page.goto('/vault');
  const vaultMasterPassword = 'maxer-e2e-vault-master-password';
  await page.locator('#vault-master').fill(vaultMasterPassword);
  await page.locator('#vault-master-confirm').fill(vaultMasterPassword);
  await page.getByRole('button', { name: 'Create encrypted vault' }).click();
  const recoveryKeyValue = await page.locator('.vault-recovery-key code').textContent();
  expect(recoveryKeyValue).toMatch(/^[A-Za-z0-9_-]{43}$/);

  const savedAccountId = await page.locator('#vault-account option')
    .filter({ hasText: 'E2E Indeed Account' }).getAttribute('value');
  expect(savedAccountId).toBeTruthy();
  await page.locator('#vault-account').selectOption(savedAccountId!);
  await page.locator('#vault-username').fill('e2e-vault-user@example.test');
  const vaultSecret = 'E2E-vault-secret-must-remain-encrypted-123';
  await page.locator('#vault-password').fill(vaultSecret);
  await page.getByRole('button', { name: 'Save encrypted password' }).click();

  const vaultCredential = page.locator('.vault-credential').filter({ hasText: 'E2E Indeed Account' });
  await expect(vaultCredential).toBeVisible();
  await page.locator('#vault-reauth').fill(vaultMasterPassword);
  await page.getByRole('button', { name: 'Confirm for 60 seconds' }).click();
  await expect(page.getByText('Recently authenticated')).toBeVisible();
  await vaultCredential.locator('summary').click();
  await vaultCredential.getByRole('button', { name: 'Reveal', exact: true }).click();
  await expect(vaultCredential.locator('code')).toHaveText(vaultSecret);
  await expect(vaultCredential.getByText('Username: e2e-vault-user@example.test')).toBeVisible();

  await page.getByRole('button', { name: 'Lock vault' }).click();
  await expect(page.getByText('Locked · credentials remain encrypted')).toBeVisible();
  await page.locator('#vault-unlock-password').fill(vaultMasterPassword);
  await page.getByRole('button', { name: 'Unlock vault' }).click();
  await expect(page.getByText('Unlocked · auto-locks after 5 minutes of inactivity')).toBeVisible();

  await page.locator('#vault-reauth').fill(vaultMasterPassword);
  await page.getByRole('button', { name: 'Confirm for 60 seconds' }).click();
  await page.locator('#vault-recovery-backup > summary').click();
  await page.locator('#vault-backup-recovery').fill(recoveryKeyValue!);
  const vaultBackupDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download encrypted backup' }).click();
  const vaultBackupDownload = await vaultBackupDownloadPromise;
  const vaultBackupPath = await vaultBackupDownload.path();
  expect(vaultBackupPath).not.toBeNull();
  const vaultBackup = JSON.parse(await readFile(vaultBackupPath!, 'utf8')) as {
    format: string;
    encrypted?: string;
  };
  expect(vaultBackup.format).toBe('maxer-encrypted-vault-backup');
  expect(JSON.stringify(vaultBackup)).not.toContain(vaultSecret);
  expect(JSON.stringify(vaultBackup)).not.toContain('e2e-vault-user@example.test');

  await page.goto('/resume-builder');
  await expect(page.getByRole('heading', { name: 'Resume Studio' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue('Morgan Lee');
  const resumePreviewStatus = page.locator('.preview-status');
  await expect(resumePreviewStatus).toContainText('Up to date', { timeout: 20000 });

  await page.getByRole('button', { name: 'Content', exact: true }).click();
  await page.locator('#resume-section-summary textarea').fill(
    'Customer support candidate with retail experience, clear communication, and a focus on resolving customer questions accurately.'
  );
  await page.getByRole('button', { name: /Add custom section/ }).click();
  const customResumeSection = page.locator('.resume-section-editor').last();
  await customResumeSection.locator('input.section-title-input').fill('Community Projects');
  await customResumeSection.locator('textarea').fill(
    'Created a local project portfolio and documented setup steps, troubleshooting, and user-facing improvements.'
  );

  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await page.getByRole('button', { name: /Custom canvas/ }).click();
  await page.getByRole('button', { name: 'Start from scratch' }).click();
  await page.getByLabel('Page structure').selectOption('top-band');
  await page.getByLabel('Section treatment').selectOption('outlined');
  await page.getByLabel('Page pattern').selectOption('waves');
  await page.getByLabel('Page frame').selectOption('double');
  await page.getByLabel('Design name').fill('E2E Independent Canvas');
  await page.getByLabel('Description').fill('Custom page structure, pattern, frame, and section styling.');
  await page.getByRole('button', { name: 'Save as new' }).click();
  await expect(page.getByText('New design saved to your design library.')).toBeVisible();

  await expect(resumePreviewStatus).toContainText('Up to date', { timeout: 20000 });
  await page.getByRole('button', { name: 'Save Resume', exact: true }).click();
  await expect(page.getByText('Resume saved to your document library.')).toBeVisible();

  const builderPdfDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).first().click();
  const builderPdfDownload = await builderPdfDownloadPromise;
  expect(builderPdfDownload.suggestedFilename()).toMatch(/Morgan-Lee-resume\.pdf$/);
  const builderPdfPath = await builderPdfDownload.path();
  expect(builderPdfPath).not.toBeNull();
  expect((await readFile(builderPdfPath!)).subarray(0, 8).toString('ascii')).toBe('%PDF-1.7');

  const builderDocxDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download DOCX' }).click();
  const builderDocxDownload = await builderDocxDownloadPromise;
  expect(builderDocxDownload.suggestedFilename()).toMatch(/Morgan-Lee-resume\.docx$/);
  const builderDocxPath = await builderDocxDownload.path();
  expect(builderDocxPath).not.toBeNull();
  expect((await readFile(builderDocxPath!)).readUInt32LE(0)).toBe(0x04034b50);

  await page.goto('/?setup=account');
  await page.goto('/__maxer-missing-route__');
  await expect(page.getByRole('heading', { name: 'This page could not be found.' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Jobs' }).click();
  await expect(page.getByRole('heading', { name: 'Find your next job.' })).toBeVisible();
  await page.locator('#jobs-manual-save > summary').click();
  await expect(page.getByRole('heading', { name: 'Find your next job.' })).toBeVisible();

  await page.getByLabel('Job title').fill('E2E Customer Support Associate');
  await page.getByLabel('Employer', { exact: true }).fill('E2E Test Employer');
  await page.getByLabel('Location').fill('Bloomington, MN');
  await page.getByLabel('Posting URL (HTTPS)').fill('https://example.com/jobs/e2e-support');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Customer Support Associate' })).toBeVisible();
  const descriptionStatus = await page.evaluate(async () => {
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'E2E Customer Support Associate',
        employerName: 'E2E Test Employer',
        locationText: 'Bloomington, MN',
        url: 'https://example.com/jobs/e2e-support',
        descriptionText: 'Required Qualifications\n- Customer service\n- Microsoft Excel'
      })
    });
    return response.status;
  });
  expect(descriptionStatus).toBe(201);

  const capturedJob = page.locator('.job-card').filter({ has: page.getByRole('heading', { name: 'E2E Customer Support Associate' }) });
  await capturedJob.getByRole('button', { name: 'Auto apply' }).click();
  await page.waitForURL('**/applications**');
  await expect(page.getByRole('heading', { name: 'Applications', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'E2E Customer Support Associate' })).toBeVisible();

  await page.getByText('Notes, follow-up and status history').click();
  await page.getByLabel('Private notes').fill(note);
  await page.getByLabel('Follow-up date and time').fill('2026-11-20T10:30');
  const detailsResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'PATCH' && /^\/api\/applications\/[^/]+$/.test(new URL(response.url()).pathname)
  );
  await page.getByRole('button', { name: 'Save details' }).click();
  const detailsResponse = await detailsResponsePromise;
  const detailsResponseBody = await detailsResponse.text();
  expect(detailsResponse.status(), detailsResponseBody).toBe(200);
  await expect(page.getByLabel('Private notes')).toHaveValue(note);
  const statusSelect = page.getByLabel('Status');
  const statusResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'PATCH' && /^\/api\/applications\/[^/]+$/.test(new URL(response.url()).pathname)
  );
  await statusSelect.selectOption('applied');
  const statusResponse = await statusResponsePromise;
  const statusResponseBody = await statusResponse.text();
  expect(statusResponse.status(), statusResponseBody).toBe(200);
  await expect(statusSelect).toHaveValue('applied');
  await page.reload();
  await expect(page.getByLabel('Status')).toHaveValue('applied');
  await expect(page.getByLabel('Private notes')).toHaveValue(note);
  await expect(page.getByLabel('Follow-up date and time')).toHaveValue('2026-11-20T10:30');

  await page.getByRole('link', { name: 'Find jobs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Find your next job.' })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

  await page.goto('/resumes');
  await page.getByLabel('Resume file').setInputFiles({
    name: 'morgan-lee-resume.pdf',
    mimeType: 'application/pdf',
    buffer: makeResumePdf()
  });
  const resumeUploadPromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/resumes'
  );
  await page.getByRole('button', { name: 'Upload resume' }).click();
  const resumeUploadResponse = await resumeUploadPromise;
  const resumeUploadBody = await resumeUploadResponse.text();
  expect(resumeUploadResponse.status(), resumeUploadBody).toBe(201);
  const importedResumeCard = page.locator('.library-resume-card').filter({ hasText: 'morgan-lee-resume.pdf' });
  await expect(importedResumeCard.locator('.library-preview-name')).toHaveText('morgan-lee-resume.pdf');
  await importedResumeCard.locator('.library-preview-sheet').hover();
  await importedResumeCard.locator('.library-preview-more > summary').click();
  await importedResumeCard.getByRole('button', { name: 'Extract details' }).click();
  await expect(page.getByRole('heading', { name: 'Review your profile details' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue('Morgan Lee');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('morgan.lee@example.com');
  const extractedSkills = page.getByRole('region', { name: 'Structured profile skills' });
  await expect(extractedSkills.getByLabel('Skill 1')).toHaveValue('Customer service');
  await expect(extractedSkills.getByLabel('Skill 2')).toHaveValue('Microsoft Excel');
  await page.getByLabel('Full name').fill('Morgan L. Lee');
  await page.getByRole('button', { name: 'Continue to final review' }).click();
  await page.getByLabel('I reviewed and corrected these details. I confirm they accurately represent my profile.').check();
  await page.getByRole('button', { name: 'Confirm and save profile' }).click();
  await expect(page.getByRole('heading', { name: 'Morgan L. Lee' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Morgan L. Lee' })).toBeVisible();
  await page.goto('/?setup=account');
  const tailoringJob = page.locator('.job-card').filter({ has: page.getByRole('heading', { name: 'E2E Customer Support Associate' }) });
  await tailoringJob.locator('.job-select-button').click();
  const tailorLink = page.getByRole('link', { name: 'Tailor resume' });
  await expect(tailorLink).toBeVisible();
  await tailorLink.click();
  await expect(page.getByRole('button', { name: 'Generate job-specific draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Generate job-specific draft' }).click();
  await expect(page.getByLabel('Target role')).toHaveValue('E2E Customer Support Associate');
  await expect(page.getByLabel('Work history')).toHaveValue(/Retail Associate/);
  await page.getByRole('button', { name: 'Continue to final review' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm this tailored resume' })).toBeVisible();
  const confirmTailoring = page.getByRole('button', { name: 'Confirm tailored resume' });
  await expect(confirmTailoring).toBeDisabled();
  await page.getByLabel('I reviewed this job-specific version and confirm every statement is accurate.').check();
  await confirmTailoring.click();
  await page.locator('#tailor-version-history > summary').click();
  await expect(page.getByRole('link', { name: 'Download TXT' })).toBeVisible();
  const resumePdfDownloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  const resumePdfDownload = await resumePdfDownloadPromise;
  expect(resumePdfDownload.suggestedFilename()).toMatch(/resume\.pdf$/);
  const resumePdfPath = await resumePdfDownload.path();
  expect(resumePdfPath).not.toBeNull();
  expect((await readFile(resumePdfPath!)).subarray(0, 8).toString('ascii')).toBe('%PDF-1.7');
  const resumeDocxDownloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download DOCX' }).click();
  const resumeDocxDownload = await resumeDocxDownloadPromise;
  expect(resumeDocxDownload.suggestedFilename()).toMatch(/resume\.docx$/);
  const resumeDocxPath = await resumeDocxDownload.path();
  expect(resumeDocxPath).not.toBeNull();
  expect((await readFile(resumeDocxPath!)).readUInt32LE(0)).toBe(0x04034b50);
  await expect(page.getByRole('heading', { name: 'Document version history' })).toBeVisible();
  await expect(page.getByText('Version 1 · draft')).toBeVisible();
  const firstResumeRevision = page.locator('.version-list .source-row').filter({ hasText: 'Version 1 · draft' });
  await firstResumeRevision.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByText(/READ-ONLY SNAPSHOT · VERSION 1/)).toBeVisible();
  await page.getByRole('button', { name: 'Close snapshot' }).click();
  await page.goto('/?setup=account');
  const coverLetterJob = page.locator('.job-card').filter({ has: page.getByRole('heading', { name: 'E2E Customer Support Associate' }) });
  await coverLetterJob.locator('.job-select-button').click();
  const createCoverLetterLink = page.getByRole('link', { name: 'Create cover letter' });
  await expect(createCoverLetterLink).toBeVisible();
  await createCoverLetterLink.click();
  const generateCoverLetter = page.getByRole('button', { name: 'Generate evidence-card cover letter' });
  await expect(generateCoverLetter).toBeVisible();
  await expect(generateCoverLetter).toBeEnabled();
  await generateCoverLetter.click();
  await expect(page.getByLabel('Letter body')).toHaveValue(/Entry-level customer support candidate/);
  const bodyEditor = page.getByLabel('Letter body');
  await bodyEditor.fill((await bodyEditor.inputValue()) + '\n\nIn my retail role, I helped customers with their questions and processed transactions.');
  await page.getByRole('button', { name: 'Continue to final review' }).click();
  await expect(page.getByRole('heading', { name: 'Review the complete letter' })).toBeVisible();
  const confirmLetter = page.getByRole('button', { name: 'Confirm cover letter' });
  await expect(confirmLetter).toBeDisabled();
  await page.getByLabel('I reviewed this letter and confirm that every statement is accurate and appropriate for this employer.').check();
  await confirmLetter.click();
  await page.locator('#cover-letter-history > summary').click();
  const coverLetterDownload = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download TXT' }).click();
  expect((await coverLetterDownload).suggestedFilename()).toMatch(/cover-letter\.txt$/);
  const coverPdfDownloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  const coverPdfDownload = await coverPdfDownloadPromise;
  expect(coverPdfDownload.suggestedFilename()).toMatch(/cover-letter\.pdf$/);
  const coverPdfPath = await coverPdfDownload.path();
  expect(coverPdfPath).not.toBeNull();
  expect((await readFile(coverPdfPath!)).subarray(0, 8).toString('ascii')).toBe('%PDF-1.7');
  const coverDocxDownloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download DOCX' }).click();
  const coverDocxDownload = await coverDocxDownloadPromise;
  expect(coverDocxDownload.suggestedFilename()).toMatch(/cover-letter\.docx$/);
  const coverDocxPath = await coverDocxDownload.path();
  expect(coverDocxPath).not.toBeNull();
  expect((await readFile(coverDocxPath!)).readUInt32LE(0)).toBe(0x04034b50);
  await expect(page.getByRole('heading', { name: 'Document version history' })).toBeVisible();
  await expect(page.getByText('Version 1 · draft')).toBeVisible();
  await expect(page.getByText('Version 2 · draft')).toBeVisible();
  await expect(page.getByText('Version 3 · confirmed', { exact: true })).toBeVisible();
  await page.goto('/preferences');
  await page.locator('#settings-workspace-security > summary').click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download JSON export' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^maxer-export-\d{4}-\d{2}-\d{2}\.json$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    format: string;
    data: { job_postings: Array<{ title: string }>; applications: Array<{ notes: string; status: string }>; resume_profiles: Array<{ profile_json: string }>; resume_tailorings: Array<{ status: string; content_json: string }>; cover_letters: Array<{ status: string; content_json: string }> };
  };
  expect(exported.format).toBe('maxer-data-export');
  expect(exported.data.job_postings).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: 'E2E Customer Support Associate' })
  ]));
  expect(exported.data.applications).toEqual(expect.arrayContaining([
    expect.objectContaining({ notes: note, status: 'applied' })
  ]));
  expect(exported.data.resume_profiles).toHaveLength(1);
  expect(JSON.parse(exported.data.resume_profiles[0]!.profile_json)).toMatchObject({ fullName: 'Morgan L. Lee' });
  expect(exported.data.resume_tailorings).toHaveLength(1);
  expect(exported.data.resume_tailorings[0]!.status).toBe('confirmed');
  expect(JSON.parse(exported.data.resume_tailorings[0]!.content_json)).toMatchObject({ fullName: 'Morgan L. Lee', targetTitle: 'E2E Customer Support Associate' });
  expect(exported.data.cover_letters).toHaveLength(1);
  expect(exported.data.cover_letters[0]!.status).toBe('confirmed');
  expect(JSON.parse(exported.data.cover_letters[0]!.content_json)).toMatchObject({ fullName: 'Morgan L. Lee', subject: 'Application for E2E Customer Support Associate' });

  for (const route of ['/', '/applications', '/sources', '/preferences']) {
    await page.goto(route);
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const dimensions = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth
      }));
      expect(dimensions.documentWidth, route + ' overflows at ' + width + 'px').toBeLessThanOrEqual(dimensions.viewportWidth + 1);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/preferences');
  const workspaceSecuritySummary = page.locator('#settings-workspace-security > summary');
  if (!(await page.getByLabel('Current password').isVisible())) await workspaceSecuritySummary.click();
  await expect(page.getByLabel('Current password')).toBeVisible();

  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  let resolveDeletionResult!: (result: { status: number; storageCompacted: boolean }) => void;
  const deletionResultPromise = new Promise<{ status: number; storageCompacted: boolean }>((resolve) => {
    resolveDeletionResult = resolve;
  });
  await page.route('**/api/data/delete', async (route) => {
    const response = await route.fetch();
    const result = await response.json() as { storageCompacted: boolean };
    resolveDeletionResult({ status: response.status(), storageCompacted: result.storageCompacted });
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Permanently delete all data' }).click();
  const deletionResult = await deletionResultPromise;
  expect(deletionResult.status, 'permanent deletion API status').toBe(200);
  const setupHeading = page.getByRole('heading', { name: 'Set up Maxer' });
  const compactionNotice = page.getByText(/Workspace records and sessions were deleted, but SQLite could not compact the database file/);
  if (!deletionResult.storageCompacted) {
    const disclosureOpen = await workspaceSecuritySummary.evaluate((element) =>
      element.parentElement?.hasAttribute('open') ?? false
    );
    if (!disclosureOpen) await workspaceSecuritySummary.click();
    await expect(compactionNotice).toBeVisible();
    await page.getByRole('link', { name: 'Return to setup' }).click();
  }
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { name: 'Set up your workspace', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/' && url.searchParams.get('setup') === 'account');
  await expect(setupHeading).toBeVisible();
  await expect(page.getByLabel('Create a password')).toBeVisible();
});
