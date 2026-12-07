# Pre-release validation gates

Release channels, tag formats, and promotion rules are defined in the [release management policy](release-management.md).

This checklist is the release record for Maxer. A generated installer or archive is not proof that the application launches, upgrades, preserves user data, or restores successfully.

## Historical status snapshot — 2026-12-03

The following records the state observed on December 3, 2026; it is not a current CI status.

### Hosted CI execution blocker (historical)

The current `main` commit (`c54b08b328514d6d4de0ff5e7616630eb04faea1`) has a GitHub Actions CI run marked failed. Its only job started and ended within seconds with **zero executed steps**. The desktop platform matrix also reports failures with zero executed steps (the macOS ARM64 job was still queued at the time of inspection). GitHub exposes no job-step logs for these runs. This does not establish a code-level test failure, but it also does not establish a passing hosted validation run. Resolve the Actions runner/job initialization issue and obtain green hosted checks on the exact release commit before promotion.



| Area | Current evidence | Release status |
|---|---|---|
| Linux x64 native package | AppImage and pacman package were built. The pacman package was installed; application launch, basic use, restart, and data persistence were reported successful. | Tested by maintainer; repeat on release candidate |
| Windows x64 native installer | NSIS installer and unpacked x64 application were generated previously, but a signed installer has not yet been validated. The release workflow now requires Azure Artifact Signing and verifies the expected publisher before publishing. No native Windows install/upgrade test has been reported. | Signing pipeline configured; credentials/build and native tests still pending |
| macOS Apple silicon and Intel | Portable archives were cross-built and their Mach-O payloads were inspected, but they are excluded from stable release assets. The release workflow now builds native DMGs with Developer ID signing and App Store Connect notarization; no signed native DMG or native Mac runtime test has yet been reported. | Signing pipeline configured; credentials/build and native tests still pending |
| ASAR packaging | ASAR architecture was implemented and maintainer reported the latest packaged smoke test worked. | Re-run on final candidate and all OS targets |
| Backup/restore | An automated encrypted database backup/restore rehearsal exists. Resume files are stored outside the database backup and must be copied separately. | Automated coverage exists; real cross-version restore remains required |
| Upgrade/migrations | Startup takes a pre-migration recovery copy and rehearses migrations before applying them. A real previous-release-to-current upgrade still needs a documented rehearsal on each platform. | Not release-ready |
| Signing/notarization | The release workflow now uses Azure Artifact Signing Public Trust for Windows and Developer ID plus API-key notarization for macOS, with fail-closed build and signature checks. Actual signed release artifacts have not yet been produced and verified. | Configuration in place; platform credentials and successful signed builds required |

Update this table only when logs, commands, artifacts, and native-platform results are available. Do not mark a check complete based only on a file's existence.

## Automated checks

Run from a clean checkout on the release candidate:

```bash
npm ci
npm run check:all
npm run test:pre-release-quality
npm run test:ats-hermetic
npm run test:api-security
npm run test:desktop
npm audit --audit-level=high
npm run desktop:dist:release
npm run test:desktop:smoke
```

The release workflow runs the full `npm run check:all` gate, release-specific quality/recovery tests, hermetic ATS/browser fixtures, API security browser tests, desktop helper tests, and a high-severity dependency audit before its platform matrix. It also publishes a CycloneDX dependency inventory with the release assets. The broader `npm run verify` suite remains useful for scheduled/deep validation; release-specific acceptance gates below are still required. `desktop:dist` is useful for unsigned local packaging; public release candidates must use `desktop:dist:release` so missing Windows/macOS signing credentials fail the build.

For the tailoring evaluation and manual writing rubric, see [resume tailoring quality evaluation](resume-tailoring-quality-evaluation.md).

## Package inspection

Inspect the final output rather than relying on the packager exit code alone.

- Confirm one installer/archive per supported architecture and the expected version.
- Verify published SHA-256 checksums after downloading the artifacts from the release draft.
- Confirm Electron packages contain `resources/app.asar` and the expected `resources/app.asar.unpacked` runtime tree.
- Confirm the packaged Node runtime, worker, production build, migrations, database scripts, and native modules are present in the physical unpacked runtime paths.
- Verify executable architecture: Windows x64 PE32+, Linux x86-64 ELF, macOS ARM64 or x86-64 Mach-O as appropriate.
- Check that the application icon, product name, version, desktop entry, and uninstall metadata are correct.
- Inspect the installer signature and publisher identity for Windows; inspect the app signature, Gatekeeper assessment, and notarization ticket for macOS.

Do not distribute build directories, debug logs, source maps containing private values, local database files, credentials, or signing material.

## Native installation and upgrade matrix

Perform these checks on clean, real machines or clean VMs for every supported OS/architecture. A CI smoke test is useful but does not replace one clean install and one upgrade test per target.

### Linux x64

1. Install the pacman package and separately install/launch the AppImage.
2. Launch from the desktop entry and from the installed executable.
3. Complete first-run setup; confirm the database is created in the documented data directory.
4. Add a test profile, job, application, and resume. Restart and verify they persist.
5. Create an encrypted backup and verify the backup file is not a plaintext SQLite database.
6. Upgrade over the previous supported package version with test data present. Verify settings, profile, documents, and application state remain available.
7. Restore to a separate empty data directory and verify the restored workspace.
8. Uninstall and confirm the documented data-retention behavior; do not assume the package manager removes or retains user data.

### Windows x64

1. Install the signed NSIS installer as a standard user and launch from Start Menu and the installed executable.
2. Verify publisher identity in file properties and confirm Authenticode reports a valid signature.
3. Complete first-run setup and verify the workspace is stored under the expected Local AppData directory.
4. Exercise profile import, resume preview/export, browser runtime startup, worker activity, notifications, backup, and restore.
5. Install the next version over the previous version without deleting the user-data directory. Verify existing workspace data and settings remain intact.
6. Test clean uninstall and reinstall separately. Verify whether user data is retained and that the UI/documentation explains the behavior.
7. Verify the installer, app executable, bundled Node runtime, and native modules are x64.

PowerShell signature check:

```powershell
Get-AuthenticodeSignature .\Maxer.exe | Format-List Status, StatusMessage, SignerCertificate
```

### macOS Apple silicon and Intel

1. Install the native DMG on one Apple-silicon Mac and one Intel Mac, where those are supported targets.
2. Verify the Developer ID signature, hardened runtime, Gatekeeper acceptance, and stapled notarization ticket.
3. Complete first-run setup; test keychain storage, browser runtime, worker, PDF export, backup, and restore.
4. Install the next version over the previous application with test data present. Verify the user data directory is preserved.
5. Test clean uninstall/reinstall separately and record data-retention behavior.
6. Verify application and bundled native modules match the target architecture.
7. Test on a clean Mac without development tools, Homebrew, Node, or a preinstalled Chromium browser.

macOS verification commands (adjust the app path):

```bash
codesign --verify --deep --strict --verbose=2 "/Applications/Maxer.app"
spctl --assess --verbose --type exec "/Applications/Maxer.app"
xcrun stapler validate "/Applications/Maxer.app"
```

The release workflows also package the native macOS `Maxer.app` as a portable `.zip`. In the signed workflow, that app bundle must retain its Developer ID signature and notarization; in the unsigned prerelease workflow, it is deliberately unsigned and must not be represented as Gatekeeper-approved. Prefer the native signed and notarized DMG for stable macOS distribution. Older cross-built macOS `.tar.gz` files from the maintainer portable script contain a Node.js server runtime, not an Electron app bundle, and are not signed/notarized DMG equivalents.

## Upgrade and data-integrity procedure

Use a dedicated test workspace, never a user's real Maxer data directory.

1. Install the previous supported release and create realistic test data: confirmed profile, imported resume, saved builder document, tailored resume, job, application, notes, preferences, and encrypted Vault data.
2. Stop Maxer cleanly.
3. Create an encrypted database backup using the documented backup flow. Separately back up `MAXER_DATA_DIR/resumes/`; the database backup does not contain imported resume files. Keep Vault recovery material separately.
4. Copy the test workspace and backup to a disposable snapshot. Retain the original untouched.
5. Install/launch the release candidate over the copied previous-release workspace. Keep the same database key and data directory. Observe migration, worker startup, and diagnostics.
6. Verify representative records and files, search, tailoring, document preview/export, Vault unlock, browser profiles, and preferences.
7. Run `npm run test:backup-restore` on the candidate source tree. Then perform a real restore of the test backup to a new, empty data directory and restore the corresponding `resumes/` directory before launching.
8. Confirm the restored records, file hashes, and encrypted Vault behavior. Confirm that no plaintext database or secret is created in temporary or diagnostic directories.
9. Repeat on the previous supported release's database schema for every release with migrations.

Never test upgrades by overwriting the only copy of a database. Restore into an empty target; the restore script is intentionally non-destructive.

## Reliability and usability validation (workstream 1.1)

The reliability gate covers five areas. A clean typecheck alone is not evidence that the workflows behave correctly.

| Area | Required evidence |
|---|---|
| Diagnostics and recovery | Filtered severity/scope summaries; fallback NDJSON recovery after process restart; scoped and global clearing; safe recovery links from error pages |
| Accessibility | Route-level accessible-name and ARIA-reference audit; keyboard navigation and visible focus; light/dark/custom-theme contrast; responsive overflow checks |
| Performance | Batched source-health, ingestion-statistics, access-policy, and custom-feed-history reads; SQLite query-plan assertions for history and summary indexes |
| Import and document workflows | Bounded request streams without requiring Content-Length; strict CSV quoting and row/byte limits; exact-one-file multipart validation; PDF/DOCX package and parser limits |
| Integration visibility | Managed-source ingestion history and custom RSS/Atom/JSON feed history, including status, duration, job count, detected format, failures, pagination, and bounded retention |

Run the focused 1.1 checks from the release candidate:

```bash
npx vitest run \
  src/lib/server/diagnostics.test.ts \
  src/lib/server/diagnostics-summary.test.ts \
  src/lib/server/jobs-persistence.test.ts \
  src/lib/server/custom-feeds.test.ts \
  src/lib/server/source-ingestion-funnel.test.ts \
  src/lib/server/source-access.test.ts \
  src/lib/server/db-performance.test.ts \
  src/lib/server/api.resumes.test.ts \
  src/routes/api/jobs/import/bulk/bulk-import-api.test.ts \
  'src/routes/api/custom-feeds/[id]/history/custom-feed-history-api.test.ts' \
  src/lib/ui/ui-consistency.test.ts

npm run check
npm run build
npm run test:feature-journeys
```

The full `npm run check:all` remains mandatory. The feature-journey browser test requires the Playwright Chromium installation described in the CI workflow.

Manual acceptance on the release candidate. Record keyboard-only, screen-reader, and actual 200% browser-zoom results using [the accessibility acceptance worksheet](accessibility-manual-acceptance.md):

1. Generate a diagnostic event while database persistence is unavailable, restart the app, and confirm the fallback event appears in Diagnostics. Clear one subsystem and confirm other subsystem events remain; clear all and confirm the fallback file is empty.
2. Use the app without a mouse on Jobs, Resumes, Sources, Diagnostics, and the main application workflows. Confirm controls have meaningful names, focus is visible, and dialogs/disclosures can be opened and closed by keyboard.
3. Add a custom feed, run a successful preview, cause a failed check, and verify both appear in Check history. Load older checks, restart Maxer, and confirm history remains. Verify deleted feeds no longer have history.
4. Import a CSV containing embedded newlines and escaped quotes, then test malformed quoting, an oversized stream, more than 500 records, and an oversized UTF-8 payload. Upload one valid PDF and DOCX, then reject malformed archives and multipart requests with extra files/fields.
5. Compare Sources-page load time with a workspace containing many configured sources and feeds before/after the batched-query change. Use the SQLite query-plan tests to confirm the intended indexes are selected; record measurements from the same test dataset and machine.

## Final release sign-off

A release can move from draft to public only when all are true:

- [ ] Full verification suite passes on the release commit.
- [ ] Resume-tailoring quality benchmark passes and the fixed sample set receives human review.
- [ ] Profile editing/import/confirmation and evidence display pass manual testing.
- [ ] Manual accessibility worksheet is complete for each supported desktop OS/browser combination, including keyboard-only, screen-reader, and actual 200% browser zoom.
- [ ] Design system is visually reviewed at normal and compact widths, light and dark themes, and keyboard-only navigation.
- [ ] Linux, Windows, macOS ARM64, and macOS x64 native package and upgrade checks have recorded evidence.
- [ ] Backup, restore, and previous-version migration rehearsal pass; external resume files and Vault recovery are included in the procedure.
- [ ] GitHub signing secrets and Windows certificate identity variables are configured as described in [code-signing and notarization](code-signing-and-notarization.md).
- [ ] Windows installer and executables are signed and Authenticode verification passes.
- [ ] macOS app is Developer ID signed, notarized, stapled, and passes Gatekeeper verification.
- [ ] SHA-256 checksums are generated from the exact release artifacts and independently verified.
- [ ] Release notes, supported-platform matrix, known limitations, installation steps, and data-retention behavior are accurate.
- [ ] Public distribution destination is configured and verified. The current source repository is private, so its GitHub Releases are not publicly downloadable.
