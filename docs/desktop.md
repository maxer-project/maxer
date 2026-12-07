# Electron desktop application

The Electron desktop application packages Maxer's local web interface in a native window and manages the local server, background worker, operating-system database-key storage, system tray, and desktop notifications. Distributions include native installers and platform-specific portable packages where published; see [the portable release instructions](../release/README.txt).

The desktop application remains a single-user, local-first application. Its server binds to loopback; the Electron window does not turn Maxer into a LAN-accessible or hosted service.

## Requirements

### Running a packaged application

Install a release artifact built for your operating system and architecture. The configured targets are:

| Platform | Installer packages | Complete portable app bundle |
| --- | --- | --- |
| Linux x64 | AppImage and pacman package | `maxer-linux-x64-electron-portable.tar.gz` |
| macOS ARM64 / Intel x64 | DMG | `maxer-macos-arm64-electron-portable.zip` / `maxer-macos-x64-electron-portable.zip` |
| Windows x64 | NSIS installer | `maxer-windows-x64-electron-portable.zip` |

The Electron package includes the matching Node.js runtime, Playwright Chromium runtime, and locally generated Material Symbols fonts. The icon fonts are verified as part of the production build and do not depend on Google Fonts or an internet connection at runtime. A separate system Node.js or Chromium installation is not required to run the packaged application. Linux still requires the operating-system libraries and a supported desktop keyring described below. The signed release workflow also publishes a Linux Node.js server/worker portable archive as `maxer-linux-x64.tar.gz`; it is not the Electron desktop bundle.

The signed and unsigned release workflows build on native operating-system runners for Linux x64, Windows x64, macOS Apple silicon, and macOS Intel. Each release includes the installable package, a complete portable Electron bundle, and the main platform executable extracted from that bundle. The standalone executable is not self-contained: it must remain alongside the resources/runtime directory in the extracted portable bundle. The Windows ZIP contains the complete unpacked Electron application; extract the entire folder and launch `Maxer.exe` or `Start-Maxer.cmd`.

The **Build unsigned Maxer prereleases** workflow publishes Windows and macOS prereleases without Authenticode or Developer ID signing/notarization. Those builds are explicitly labeled unsigned and may show SmartScreen or Gatekeeper warnings. The signed workflow still requires the configured signing and notarization credentials. Unsigned builds are prerelease-only and are not approved stable releases. A platform's assets are available only after its package job succeeds; check the release asset list and verify files against `SHA256SUMS` before installing.

### Building from source

Use the Node.js version pinned in `.nvmrc` (26.13.0) and npm 10.8.0 or newer. Install dependencies first:

```bash
npm ci
```

Build on the operating system for which you are producing the installer. The build prepares PDF fonts and bundles a matching Node runtime and Chromium browser.

## Development

Start the Electron shell against the local checkout:

```bash
npm run desktop:dev
```

The development launcher starts Electron, the local Vite server, and the background worker. It uses the current Node executable as the child-process runtime. The local server remains bound to loopback. Do not expose it to a network to make desktop development easier.

To run the desktop helper tests:

```bash
npm run test:desktop
```

The tests cover desktop URL policy, queue attention changes, and Linux keyring selection. They are not a replacement for testing a packaged application on each target operating system.

## Create packages

The package scripts are:

| Command | Result |
| --- | --- |
| `npm run desktop:dev` | Run the Electron application from the working tree |
| `npm run desktop:bundle-worker` | Bundle the background worker for packaging |
| `npm run desktop:runtime` | Copy the matching Node runtime and install Playwright Chromium into the desktop runtime directory |
| `npm run desktop:pack` | Build an unpacked Electron application directory |
| `npm run desktop:dist` | Build platform installer/distribution artifacts |
| `npm run desktop:dist:release` | Build native packages with mandatory Windows signing or macOS signing and notarization credentials |
| `npm run desktop:dist:win-cross` | Cross-build the unsigned Windows x64 Electron installer and a portable ZIP containing the complete `win-unpacked` application (Linux x64 + Docker required) |
| `npm run test:desktop` | Run desktop main-process/helper tests |
| `npm run test:desktop:smoke` | Launch the packaged application and verify setup, routes, PDF preview, navigation, and responsive layouts |

For a distributable build:

```bash
npm run desktop:dist
```

For an unpacked directory useful for inspecting the package:

```bash
npm run desktop:pack
```

Artifacts are written to `release-desktop/`. The runtime preparation step downloads the Playwright Chromium build if it is not already present. The packaging tool may also need network access to retrieve its pinned Electron Builder executable. Keep generated runtime and release output out of commits.

The release workflow builds and validates native packages on Windows, Linux, Apple-silicon macOS, and Intel macOS runners. For local Windows QA from Linux x64, `npm run desktop:dist:win-cross` uses Docker/Wine to build an unsigned Windows x64 installer and a portable ZIP of the complete Electron application; this cross-build is not a substitute for native Windows acceptance testing. macOS packages still require a native macOS build. The public signed-release command, `npm run desktop:dist:release`, requires Windows Azure Artifact Signing credentials/identity variables or macOS Developer ID and App Store Connect API-key secrets. Do not claim unsigned Windows builds are publisher-verified; disclose SmartScreen/unknown-publisher warnings in their release notes.

## First launch and database encryption

On first launch, the desktop application creates its local data directory and provisions a random 256-bit database key. Electron's OS-backed secure storage wraps the key before it is written to the local key-envelope file. The key is not the Credential Vault master password or recovery key.

The normal data directories are:

| Platform | Default directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%\\Maxer` |
| macOS | `~/Library/Application Support/Maxer` |
| Linux | `$XDG_DATA_HOME/maxer`, or `~/.local/share/maxer` |

Set `MAXER_DATA_DIR` in the environment of the desktop process to use another location. The selected directory must be private to the local user and writable by Maxer. Keep it stable between launches; pointing Maxer at a different empty directory creates a separate workspace.

The database encryption control is in Maxer's Preferences. Enabling encryption provisions or reuses an OS-protected key and takes effect after the application restarts. Disabling encryption first creates and verifies an encrypted recovery copy, then rekeys the active database. Do not delete the retained recovery copy until you have verified the new database and completed a separate backup.

Database encryption protects the SQLite database and its journal files. It does not encrypt every file in the workspace, every exported document, or all operating-system memory. Use full-disk encryption and a private operating-system account as additional protections.

For backup, restore, key recovery, and the files not included in a database backup, read [Backup and restore](backup-restore.md) before moving or replacing a workspace.

## Linux keyring requirements

Linux desktop startup requires Electron secure storage backed by GNOME Keyring/Secret Service or KWallet. The weaker `basic_text` and `unknown` backends are rejected; Maxer does not fall back to plaintext key storage.

On GNOME-based desktops, ensure a Secret Service provider is installed and running. On KDE Plasma, configure KWallet. If the selected backend is wrong for the desktop environment, `MAXER_LINUX_KEYRING_BACKEND` can select one of:

- `gnome-libsecret`
- `kwallet`
- `kwallet5`
- `kwallet6`

Do not set this variable to an unsupported backend. The detailed Linux setup and troubleshooting steps are in [Linux keyring setup](security/linux-keyring-setup.md).

## Window, tray, and worker lifecycle

The main window starts after the local server responds. The application uses a single-instance lock; opening it again focuses the existing instance.

Closing the window hides Maxer rather than immediately terminating it. The system tray remains available to show the application, open the **Needs you** view, or quit Maxer. The tray summarizes paused and uncertain application work alongside prepared and submitted counts. New items requiring attention can trigger desktop notifications when notifications are supported by the operating system.

Choose **Quit Maxer** from the tray to close the application and stop its managed server and worker processes. On macOS, the application can remain active after the window closes, following the normal macOS application lifecycle.

If a job-application session needs user input or verification, open the Needs you view or return to the relevant application session. A desktop notification is an attention indicator, not proof that an employer received or accepted an application.

## Browser and desktop security boundaries

The desktop main process owns server and worker lifecycle. The renderer runs with context isolation and sandboxing enabled, Node integration disabled, and a restricted preload bridge. New windows and navigation outside the trusted Maxer origin are denied in the application window and eligible external HTTPS links are opened through the operating system.

The packaged application uses Playwright-managed Chromium by default. Browser assistance remains subject to the same host allowlists, source and employer permissions, explicit user review, and CAPTCHA/MFA/access-denial stop conditions documented in [Application automation](application-automation.md). The experimental Nodriver worker is not made production-approved by packaging the desktop app.

The production server is loopback-only. Do not add reverse-proxy headers, a Unix socket listener, a non-loopback bind address, or remote access as a desktop workaround.

## Automatic updates

Automatic desktop updates are disabled unless the distributor configures an HTTPS update feed and the user enables automatic updates in Preferences. The optional `MAXER_UPDATE_FEED_URL` environment variable supplies the feed URL to supported packaged desktop builds.

Linux updates are delivered by the package manager used to install Maxer; the Electron auto-updater is not used on Linux. A build without a configured update feed reports that automatic updates are unavailable. Follow the release channel used to install the application rather than downloading an unrelated installer over an existing installation.

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| Maxer reports that the OS key store is unavailable | Start the Secret Service or KWallet provider for the logged-in desktop session, then restart Maxer. On Linux, follow [the keyring guide](security/linux-keyring-setup.md). |
| The database key cannot be decrypted | Sign in to the same OS account/keychain that created the workspace. Restore the matching database and wrapped-key backup; do not delete the key envelope or generate a replacement key for an existing database. |
| The app cannot start its local server | Close another Maxer process and check for a process already using the selected local port. Inspect the terminal output when using a development build. |
| A packaged browser cannot launch on Linux | Verify the release artifact's Chromium runtime dependencies are installed for the distribution. Missing browser libraries can affect browser assistance even when the local job-search UI starts. |
| Automatic updates are unavailable | Confirm that the distributor configured an HTTPS feed and that automatic updates are enabled in Preferences. Linux updates come from the package manager. |
| The app appears to stay open after closing its window | Use the tray menu's **Quit Maxer** action to stop the server and worker. |

Do not send database keys, vault passwords, recovery keys, browser profiles, workspace backups, or real resumes in a support request. Share sanitized logs only.

## Related guides

- [Configuration reference](configuration.md)
- [Architecture and runtime boundaries](architecture.md)
- [Linux keyring setup](security/linux-keyring-setup.md)
- [Database encryption](security/database-at-rest-encryption.md)
- [Backup and restore](backup-restore.md)
- [Portable release instructions](../release/README.txt)
- [Pre-release validation gates](pre-release-validation.md)
- [Code-signing and notarization strategy](code-signing-and-notarization.md)
- [Security policy](../SECURITY.md)
