# Release management and channel policy

This document defines how Maxer moves from development builds to public stable releases. Maxer is a local-first desktop application; a release is a set of installable artifacts and migration/recovery instructions, not a hosted-service deployment. Prereleases can be published through either the signed workflow or the explicitly unsigned workflow; stable releases require signed Windows and macOS packages and all stable acceptance gates.

## Branch and integration model

- `main` is the only permanent integration and release-candidate branch. It must remain buildable and should contain reviewed, tested changes.
- Work happens on short-lived `feat/*`, `fix/*`, `docs/*`, and `test/*` branches and is merged through pull requests.
- Do not create a permanent `develop` branch just to represent a development channel. A second integration branch would create drift and duplicate release validation without adding a deployment environment.
- Feature flags or explicit opt-ins are required for unfinished behavior that reaches users in a development or beta build.
- Keep a release candidate tied to an immutable commit SHA. Do not move a tag after publishing artifacts.

## Release channels

Use SemVer tags with these forms:

| Channel | Tag format | Audience | Distribution |
| --- | --- | --- | --- |
| Development | `vMAJOR.MINOR.PATCH-dev.N` | Maintainers and technical testers | GitHub prerelease; clearly marked experimental |
| Beta | `vMAJOR.MINOR.PATCH-beta.N` | Invited/opt-in testers | GitHub prerelease; migration and backup warnings included |
| Release candidate | `vMAJOR.MINOR.PATCH-rc.N` | Final acceptance testers | GitHub prerelease; intended to become the stable build if all gates pass |
| Stable | `vMAJOR.MINOR.PATCH` | General users | Latest GitHub release, only after every stable gate is signed off |

Example progression for one version:

```text
v0.2.0-dev.1 -> v0.2.0-dev.2 -> v0.2.0-beta.1 -> v0.2.0-rc.1 -> v0.2.0
```

The release workflow validates these tag forms. Tags containing a prerelease suffix publish as GitHub prereleases and cannot become the latest stable release. A tag without a suffix publishes as stable and becomes the latest release.

A release candidate and its stable promotion should point to the same reviewed commit whenever possible. If code changes after an RC, publish a new RC; never silently replace an existing tag or artifact. A stable hotfix increments PATCH. Backward-compatible features increment MINOR. Breaking data or behavior changes increment MAJOR and require an explicit migration/deprecation plan.

## Release workflows

Run release workflows manually from the repository's `main` branch:

- **Build downloadable Maxer releases** builds signed Windows and macOS packages and notarizes the macOS app. It requires the configured Azure Artifact Signing and Apple Developer ID/App Store Connect credentials.
- **Build unsigned Maxer prereleases** builds Windows and macOS packages without code signing or notarization. It requires explicit unsigned-release confirmation and only accepts a tag matching the current package version with a `-dev.N`, `-beta.N`, or `-rc.N` suffix. It cannot publish a stable tag.

Both workflows build Linux packages and publish the native installer, complete portable Electron bundle, main executable, SBOM, and `SHA256SUMS`. The separate executable asset is the Electron process binary, not a self-contained distribution; run it from the accompanying extracted portable bundle. Both release workflows are manually dispatched so that creating a tag for an unsigned release cannot accidentally trigger the signed workflow as well.

## Promotion gates

### Development to beta

- Main commit is identified and immutable.
- Automated CI, typecheck, tests, build, security checks, and desktop smoke tests pass.
- Known limitations and changed migrations are documented.
- No known data-loss, credential exposure, unauthorized application submission, or critical/high unresolved security defect.
- Testers are told that data formats and behavior may change; a verified backup is required before testing migrations.

### Beta to release candidate

- Beta feedback is triaged; blockers are fixed and regression-tested.
- Real backup/restore and previous-version upgrade rehearsals pass on representative workspaces.
- Supported source adapters have current permission evidence and provider-specific acceptance; disabled/unverified integrations are clearly identified.
- Human resume/cover-letter quality review is complete for the configured supported providers.
- Manual accessibility acceptance and performance measurements are recorded.
- Release notes, supported platforms, known issues, and data-retention behavior are reviewed.

### Release candidate to stable

Every checkbox in [pre-release validation](pre-release-validation.md) is complete on the exact release commit, including:

- Full verification suite and green hosted CI.
- Human tailoring evaluation and profile workflow acceptance.
- Keyboard-only, screen-reader, and actual 200% browser zoom acceptance.
- Minimum hardware declaration, repeatable performance baseline, and approved budgets.
- Independent security assessment, remediation, and retest evidence.
- Successful signed Windows installer and signed/notarized macOS DMGs. Unsigned packages are acceptable only for explicitly labeled prereleases and do not satisfy stable-release signing gates.
- Linux, Windows, macOS ARM64, and macOS x64 clean install and upgrade tests.
- Real encrypted backup restore, including resume files and Vault recovery.
- SHA-256 checksums independently verified.
- Final release owner approval and reviewed release notes.

Do not waive a failed gate by changing its status to "known issue". If a gate is intentionally deferred, the release owner must explicitly narrow the supported platform/product scope and document the residual risk before publishing.

## Artifact and data safety

- Build release artifacts from the exact reviewed commit using the appropriate manually dispatched release workflow; do not upload developer-local builds as official binaries.
- Unsigned Windows/macOS assets are prerelease-only, must be identified as unsigned in the release name and notice, and must never be promoted as stable packages. SmartScreen and Gatekeeper warnings are expected without trusted signatures.
- Publish the complete portable Electron archive alongside each platform's main executable. The raw executable needs the archive's adjacent resources/runtime directory and must not be advertised as independently portable.
- Publish the generated CycloneDX dependency inventory (`SBOM.cdx.json`) alongside the platform artifacts and SHA-256 checksums. Review and retain it with each release.
- Keep signing certificates, notarization keys, publisher identities, and service credentials in protected GitHub secrets or the relevant signing service. Never commit them.
- Verify Authenticode on Windows and Developer ID signature, notarization, stapling, and Gatekeeper acceptance on macOS. Verify package metadata and checksums on Linux.
- Keep a copy of the previous stable artifacts, release notes, checksums, and migration instructions.
- Maxer stores user data locally. A software rollback is not a database rollback: do not downgrade a migrated database by installing an older binary over it. Restore a verified pre-upgrade backup into a separate data directory or ship a forward migration/fix.
- Publish a security advisory for vulnerabilities through the private reporting process; do not put exploit details in public release notes.

## Update and rollback policy

Maxer is not a hosted multi-user service, so there is no server-side blue/green deployment or fleet rollback. Each user controls their local installation and data.

For a defective release:

1. Stop further promotion and mark the release as withdrawn or superseded with a clear notice.
2. Disable or correct the affected update/release instructions; do not delete evidence or silently replace assets.
3. Publish a patched version with a new immutable tag.
4. If a migration caused a problem, provide a tested forward fix or a documented restore procedure. Never recommend restoring over the only copy.
5. State affected versions, data impact, workaround, fixed version, and whether credentials or keys need rotation.

Before claiming in-app update support, verify that the shipped application checks the intended channel, validates signed update metadata/artifacts, handles interrupted downloads, and does not silently move a beta/dev user onto stable or vice versa. Until those tests are recorded, GitHub Releases are the authoritative manual distribution channel.

## Current state

As of this policy's introduction, the repository is private and has no release tags. GitHub Releases created here are therefore not a public download channel. Before a public stable launch, choose and test a distribution destination: publish from a deliberately public release repository, or publish signed artifacts through another public distribution service. Do not change this source repository's visibility merely to make downloads available without first reviewing issues, history, Actions logs, and repository contents for confidential material.

The release workflow can build and publish platform artifacts, but this does not mean any release channel has completed its acceptance gates. No stable release is approved by this document. See [pre-release validation](pre-release-validation.md) for the live evidence checklist.
