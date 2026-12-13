# Changelog

All notable changes to Maxer are documented here. Entries describe user-visible changes; security fixes and migration notes are called out explicitly.

This project follows the principles of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses semantic versioning where practical.

## [Unreleased]

### Added
- Added a separate unsigned prerelease workflow for Windows and macOS when code-signing/notarization credentials are unavailable.
- Published complete portable Electron bundles for Windows, macOS, and Linux alongside native installers and their main executables.
- Added SHA-256 coverage for all release assets and an explicit unsigned-package notice.

### Changed
- Release workflows are manually dispatched to keep unsigned tag publication from starting the signed workflow.
- Unsigned packages are restricted to prerelease tags; stable releases still require signed Windows and notarized macOS packages.

## [0.1.0-beta.3] - 2026-12-12

### Added
- Expanded Find My Career into a discovery-first assessment that supports starting without a known occupation.
- Added a career decision profile for work modes, environment, collaboration, pace, priorities, training investment, preparation timeline, and dealbreakers.
- Added occupation-level work evidence and practical career-validation guidance while keeping O*NET interest scoring separate from exploratory planning prompts.

### Changed
- Expanded occupation exploration with clearer coverage indicators and detailed O*NET evidence where source data is available.
- Preserved the published 60-item O*NET Interest Profiler scoring and fit bands; supplementary task examples remain heuristic evidence and do not alter official scores.

### Fixed
- Improved compatibility when opening older career assessments and profiles that do not contain the newer activity and knowledge maps.
- Corrected CI reliability issues affecting legacy career profile loading and cross-platform desktop packaging.

### Beta notes
- Back up the local workspace before upgrading. Do not downgrade over a migrated workspace; use a verified backup for rollback.
- The supplemental career-decision prompts and keyword-based work examples are exploratory aids, not independently validated psychometric measures or proof of aptitude.


### Added
- Added a separate unsigned prerelease workflow for Windows and macOS when code-signing/notarization credentials are unavailable.
- Published complete portable Electron bundles for Windows, macOS, and Linux alongside native installers and their main executables.
- Added SHA-256 coverage for all release assets and an explicit unsigned-package notice.

### Changed
- Release workflows are manually dispatched to keep unsigned tag publication from starting the signed workflow.
- Unsigned packages are restricted to prerelease tags; stable releases still require signed Windows and notarized macOS packages.

## [0.1.0-beta.2] - 2026-12-06

### Added
- Added temporary, boot-scoped guest profiles with isolated workspaces.

### Changed
- Improved desktop startup by waiting for the local UI server before starting background work and avoiding redundant database integrity scans.
- Bundled the required Material Symbols and PDF font assets into desktop builds.

### Fixed
- Fixed Windows desktop startup and portable package assembly.
- Fixed career assessment rendering and refreshed labor-market data during worker startup.
- Hardened temporary-profile lifecycle and guest-workspace isolation.
- Fixed resume-studio responsive layout, save-flow expectations, and unauthenticated API error responses.
- Fixed public-page crawler checkpoint replay and isolated targeted job-source runs from unrelated crawls.
- Stabilized job-decision ordering, source-health history, and CI test fixtures.

### Beta notes
- Back up the local workspace before upgrading. Do not downgrade over a migrated workspace; use a verified backup for rollback.

## [0.1.0-beta.1] - 2026-12-03

### Fixed
- Corrected the Svelte conditional structure for application document selection so the Applications page can compile.
- Restored the local AI model-catalog lookup used by hardware-based model recommendations. Added a guarded lookup that fails with a clear error if a catalog ID is missing.

### Changed
- Documented native installer and portable archive installation paths in the README and desktop guide.
- Configured release builds to publish native Windows, Linux, and macOS installers alongside portable archives, with SHA-256 checksums.

### Release readiness
- Added an explicit development, beta, release-candidate, and stable promotion policy. Prerelease tags publish as prereleases; only unsuffixed SemVer tags publish as latest stable releases.
- The release workflow validates supported tag formats and separates prerelease publication from stable publication. Its quality gate now runs the full local check suite, ATS hermetic tests, API security tests, desktop tests, and a high-severity dependency audit, and attaches a CycloneDX SBOM. This configures the release process; it does not represent completed human, accessibility, performance, independent security, signing, notarization, or native install/upgrade acceptance.
