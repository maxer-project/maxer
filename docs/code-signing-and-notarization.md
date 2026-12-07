# Maxer release code-signing and notarization strategy

## Decision

For public desktop distribution, Maxer should use:

- **macOS:** Apple Developer ID Application signing, Hardened Runtime, App Store Connect API-key authentication, notarization, and stapling on native macOS runners.
- **Windows:** Microsoft Azure Artifact Signing using a **Public Trust** certificate profile, with the signing identity held in Azure and short-lived CI authentication. Keep the same validated publisher identity across releases.
- **Linux:** publish the native packages with checksums and release provenance. There is no equivalent platform Gatekeeper/Authenticode workflow for AppImage/pacman; do not call a checksum a code signature.

Maxer currently pins Electron Builder 26.18.1. The Windows configuration described below uses the v26 `win.azureSignOptions` shape. Do not copy v27's `win.sign` migration examples without first upgrading and validating Electron Builder.

## macOS

### Required account and certificate

1. Enroll in the Apple Developer Program.
2. Create a **Developer ID Application** certificate for direct distribution (not an Apple Distribution / Mac App Store certificate).
3. Export the signing identity as a password-protected `.p12`.
4. In App Store Connect, create an API key with a role that can submit notarization requests. Securely store its `.p8` private key; Apple provides the file only once.
5. Record the API Key ID and Issuer ID.

The CI environment should receive these GitHub Actions secrets:

| Secret | Contents |
|---|---|
| `MAC_CSC_LINK` | Base64-encoded Developer ID `.p12` |
| `MAC_CSC_KEY_PASSWORD` | Password for the `.p12` |
| `APPLE_API_KEY` | Base64-encoded `.p8` file contents, one line |
| `APPLE_API_KEY_ID` | App Store Connect API key ID |
| `APPLE_API_ISSUER` | App Store Connect issuer ID |

Map them on macOS build jobs to:

- `CSC_LINK` = `MAC_CSC_LINK`
- `CSC_KEY_PASSWORD` = `MAC_CSC_KEY_PASSWORD`
- `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` = corresponding secrets

electron-builder v26's notarization configuration supports this API-key credential set. For a public release, the macOS build must fail rather than silently continue if signing or notarization credentials are absent. After a signed build, verify the .app signature, Gatekeeper assessment, and stapled ticket as described in [pre-release validation gates](pre-release-validation.md).

Hardened Runtime is enabled in `desktop/electron-builder.yml`. Electron Builder 26 expects explicit entitlement files for notarized Electron apps. Maxer keeps these tracked outside the generated SvelteKit `build/` directory so a production build cannot delete them:

- `desktop/entitlements.mac.plist`
- `desktop/entitlements.mac.inherit.plist`

Both currently contain only `com.apple.security.cs.allow-jit`, the required V8 JIT entitlement for modern Electron. The inherited file applies to child helpers. The legacy `allow-unsigned-executable-memory` exception is intentionally omitted because modern Electron does not require it. Do not add broader entitlements such as disabled library validation, DYLD environment access, or app sandbox exceptions without a reproduced runtime need and a security review. Any changes must pass native macOS launch, browser, local Node runtime, and notarization checks.

## Windows

### Selected option: Azure Artifact Signing Public Trust

For an individual developer distributing outside the Microsoft Store, Microsoft currently recommends Azure Artifact Signing for non-Store code signing where available. Individual account availability is geographically limited; confirm eligibility in the Azure portal before creating the release workflow.

Create:

1. An Azure Artifact Signing account.
2. A validated **Public Trust** certificate profile (not a test profile).
3. An Entra ID app registration/service principal for CI.
4. The minimum certificate-profile signing role for that principal.
5. A client secret or another approved non-interactive credential with rotation and expiry tracking.

The Electron Builder 26.18.1 `win.azureSignOptions` configuration needs four non-secret values:

| Configuration value | Source |
|---|---|
| `publisherName` | Exact certificate Common Name (CN) |
| `endpoint` | Regional Artifact Signing endpoint |
| `certificateProfileName` | Public Trust certificate profile name |
| `codeSigningAccountName` | Artifact Signing account name |

The GitHub Actions environment needs these secrets:

- `AZURE_TENANT_ID`
- `AZURE_CLIENT_ID`
- `AZURE_CLIENT_SECRET`

Keep account/profile names and the exact publisher CN as reviewed repository or environment variables, not hard-coded credentials. They must be inserted into the v26 `win.azureSignOptions` object after the Azure account is created. The current repository does not yet contain those account-specific values, so it intentionally does not guess or commit them.

The v26 Azure integration uses the legacy `Invoke-TrustedSigning` PowerShell integration. Validate this integration against the current Artifact Signing account and the pinned Electron Builder version before enabling it on the release workflow. Do not silently switch to Electron Builder v27 configuration: v27 changes the Azure integration and config schema.

### Alternative: certificate file

If Azure Artifact Signing is unavailable, use an Authenticode code-signing certificate from a trusted CA and configure `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` as GitHub secrets. Keep the private key out of the repository and runner logs. A self-signed certificate is not appropriate for public distribution.

### Verification

On the final installer and application executable:

```powershell
Get-AuthenticodeSignature .\Maxer-0.1.0-Setup.exe | Format-List Status, StatusMessage, SignerCertificate
Get-AuthenticodeSignature .\win-unpacked\Maxer.exe | Format-List Status, StatusMessage, SignerCertificate
```

Both signatures must report valid and the expected publisher identity. Also inspect all shipped PE executables/native binaries and verify that they are covered by the signing policy.

A valid signature does not guarantee that SmartScreen warnings disappear immediately. Reputation builds over repeated releases using a consistent signing identity. Do not promise instant warning-free installs.

## Repository setup

The guarded local command is `npm run desktop:dist:release`. It requires signing material for Windows and macOS builds and deliberately fails before building if required values are missing. The ordinary `npm run desktop:dist` command remains available for unsigned development/test packages and is used by the unsigned prerelease workflow.

The release workflow reads these GitHub Actions secrets:

| Platform | GitHub secret | Purpose |
|---|---|---|
| macOS | `MAC_CSC_LINK` | Base64 Developer ID certificate |
| macOS | `MAC_CSC_KEY_PASSWORD` | Certificate password |
| macOS | `APPLE_API_KEY` | Base64 App Store Connect `.p8` key |
| macOS | `APPLE_API_KEY_ID` | App Store Connect key ID |
| macOS | `APPLE_API_ISSUER` | App Store Connect issuer ID |
| Windows | `AZURE_TENANT_ID` | Entra tenant ID |
| Windows | `AZURE_CLIENT_ID` | App registration client ID |
| Windows | `AZURE_CLIENT_SECRET` | App registration client secret |

The release workflow reads these GitHub Actions repository/environment variables for the signing identities:

| Variable | Purpose |
|---|---|
| `MAXER_WIN_SIGN_PUBLISHER_NAME` | Exact Azure certificate Common Name |
| `MAXER_WIN_SIGN_ENDPOINT` | Azure Artifact Signing regional endpoint |
| `MAXER_WIN_SIGN_CERTIFICATE_PROFILE` | Public Trust certificate profile |
| `MAXER_WIN_SIGN_ACCOUNT_NAME` | Azure Artifact Signing account name |
| `MAC_SIGNING_TEAM_ID` | Apple Developer Team ID expected in the signed app bundle |

On macOS, the workflow maps `MAC_CSC_LINK` and `MAC_CSC_KEY_PASSWORD` to electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD`. It sets `mac.notarize=true` and `mac.forceCodeSigning=true`. On Windows, it provides the Azure values to the v26 `win.azureSignOptions` configuration and sets `win.forceCodeSigning=true`. The script does not print secret values.

The signed release workflow publishes native Windows, macOS, and Linux installers. It also publishes complete Electron portable bundles (`.zip` for Windows/macOS and `.tar.gz` for Linux) and the matching main executable from each bundle. The main executable is not self-contained; it requires the adjacent resources/runtime directory from the portable archive.

The separate **Build unsigned Maxer prereleases** workflow builds the same native targets without Authenticode or Developer ID signing/notarization. It is deliberately limited to SemVer prerelease tags, requires an explicit unsigned-release acknowledgement, publishes a visible unsigned notice, and never marks the release as latest. Windows may display SmartScreen/unknown-publisher warnings; macOS Gatekeeper may warn or block launch. These packages are for evaluation only and do not satisfy stable-release signing requirements. The signed and unsigned workflows are manually dispatched to prevent a tag created for an unsigned prerelease from also starting the signed workflow.

The older portable cross-build scripts remain available for maintainer testing; their output is not a substitute for the native per-platform portable app bundles produced by the release workflows.

## CI release policy

Do not add certificate files, `.p8` files, client secrets, signing passwords, or private keys to source control or release archives.

The release workflow now enforces the release policy:

1. The quality job must pass before any platform package job starts.
2. Windows signing credentials are exposed only to the Windows runner. The guarded builder requires the Azure tenant, app registration, client secret, publisher name, endpoint, certificate profile, and account name.
3. macOS signing/notarization credentials are exposed only to macOS runners. The guarded builder requires the Developer ID certificate, certificate password, and App Store Connect API-key credentials.
4. Electron Builder's platform-level `forceCodeSigning` and macOS `notarize` options are enabled in a temporary configuration file that is deleted after packaging.
5. Windows Authenticode signatures are checked for validity and the expected publisher Common Name. macOS app signatures are checked for the expected Developer Team ID, Gatekeeper acceptance, and a stapled notarization ticket.
6. Linux packages are published without a platform code signature and are protected by SHA-256 checksums.
7. The publish job runs only after every required platform package job succeeds, and it generates checksums from the exact uploaded artifacts.

A missing or invalid signing credential fails the matching platform build; it must never silently produce an unsigned Windows or macOS release. Do not weaken this gate to publish unsigned binaries.

## macOS portable tarballs

The current macOS `.tar.gz` portable distribution is a shell launcher plus a bundled Node runtime, production server, Chromium runtime, and native modules. It is not an Electron `.app` bundle. The native DMG is the preferred stable macOS distribution.

Do not describe the tarballs as Developer ID signed or notarized. Before publishing them as stable assets, define and verify a separate process that signs all Mach-O executables/native libraries and submits an Apple-supported container to notarization. Otherwise, omit them from the stable macOS release.

## Official references

- [electron-builder v26 macOS notarization](https://www.electron.build/v26/docs/notarization/)
- [electron-builder v26 Windows code signing](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/)
- [Microsoft Artifact Signing integrations](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations)
- [Microsoft Windows code-signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
