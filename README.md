# Maxer

**A local-first workspace for job discovery, career exploration, resume preparation, and application management.**

Maxer brings job search and application preparation into one private workspace on the user's computer. It can search configured job sources, explain role matches, support career planning, prepare job-specific documents, and organize application work.

Maxer is actively developed. Provider coverage, browser workflows, and deployment support vary by integration; a feature being recognized by the UI does not mean every employer or workflow is supported.

## What it includes

- **Job discovery:** search configured public feeds, documented APIs, and reviewed sources; save jobs and track source freshness.
- **Career planning:** explore occupations, compare requirements and labor-market context, and build learning plans.
- **Resume and cover-letter tools:** import and review profile information, tailor documents, edit designs, keep versions, and export PDF, DOCX, or TXT.
- **Application workspace:** organize applications, prepare materials, and use supported browser assistance with explicit user control.
- **Local-first storage:** keep workspace data on the device, with local backup and recovery workflows.

## Important boundaries

Reading a public job feed does not grant permission to sign in to an employer site, fill application forms, upload documents, or submit an application. Those are separate capabilities and remain subject to destination rules and user approval. Maxer must not bypass CAPTCHAs, MFA, access controls, rate limits, or explicit restrictions. Unknown or sensitive application questions require the user's review.

The supported production server is loopback-only. Maxer is not a hosted multi-user service.

## Run locally

Requirements: Node.js **26.13.0** (see `.nvmrc`) and npm **10.8.0 or newer**.

```bash
npm ci
cp .env.example .env
npm run dev
```

Open the local URL printed by Vite. To exercise scheduled ingestion and notifications during development, run the worker in a second terminal:

```bash
npm run worker
```

See the [development guide](docs/development.md) for test commands and optional tools. Do not expose the development server or production process to an untrusted network.

## Install a release

Download the native installer for your operating system and CPU architecture from the [GitHub Releases](https://github.com/maxer-project/maxer/releases) page. Review the release notes and verify the downloaded files against the published `SHA256SUMS` file before installing.

- **Windows x64:** install the NSIS `.exe` installer or extract `maxer-windows-x64-electron-portable.zip` and launch `Maxer.exe` / `Start-Maxer.cmd`. Signed releases have an Authenticode publisher identity. Unsigned prereleases are clearly labeled and may show SmartScreen or unknown-publisher warnings.
- **Linux x64:** run the AppImage after making it executable (`chmod +x ./<file>.AppImage`) or install the Arch package with `sudo pacman -U ./<file>.pacman`. The `maxer-linux-x64-electron-portable.tar.gz` contains the complete unpacked Electron application. Signed releases also include `maxer-linux-x64.tar.gz`, the separate Node.js server/worker portable build. A supported Secret Service keyring or KWallet is required for Electron desktop database-key storage.
- **macOS Apple silicon:** open the ARM64 DMG and move Maxer to Applications, or extract the matching `maxer-macos-arm64-electron-portable.zip` app bundle. Signed releases are Developer ID signed and notarized. Unsigned prereleases are not notarized and Gatekeeper may warn or block first launch.
- **macOS Intel:** open the x64 DMG and move Maxer to Applications, or extract the matching `maxer-macos-x64-electron-portable.zip` app bundle. Signed releases are Developer ID signed and notarized. Unsigned prereleases are not notarized and Gatekeeper may warn or block first launch.

Each platform release includes the complete portable app bundle and a separately attached main executable (`Maxer-windows-x64.exe`, `Maxer-macos-*`, or `Maxer-linux-x64`). The separate executable is not self-contained: it requires the companion archive's resources and runtime files. Launch it from the extracted portable bundle, not after moving it elsewhere.

The **Build unsigned Maxer prereleases** workflow produces Windows and macOS packages without Authenticode or Developer ID signing and notarization. It is restricted to prerelease tags; unsigned builds are not stable releases. All published files, including installers, portable archives, executables, and the SBOM, are listed in `SHA256SUMS`. Keep each extracted bundle intact. Maxer stores workspace data separately in the operating system's application-data directory. Back up that data before upgrading or moving to another computer.

Native desktop packages are built on their target operating systems. Signed releases verify Windows Authenticode and macOS Developer ID signing/notarization. Unsigned prereleases explicitly disclose their lack of signing; Linux packages are published with SHA-256 checksums. Do not install artifacts built for a different operating system or CPU architecture.

See [release notes and changes](CHANGELOG.md), [desktop requirements](docs/desktop.md), [backup and restore](docs/backup-restore.md), and the [pre-release validation gates](docs/pre-release-validation.md) before upgrading.

## Command-line interface

Maxer can also run headlessly through its CLI. It uses the same local database, encrypted keychain integration, worker, and authenticated API as the desktop application.

```bash
npm run cli -- help
npm run cli -- auth setup
npm run cli -- jobs list
npm run cli -- api routes
```

See the [CLI guide](docs/cli.md) for complete command discovery, scripting, uploads, exports, and database maintenance.

## Documentation

Start at the [documentation index](docs/README.md).

| Need | Guide |
| --- | --- |
| Set up a development environment | [Development](docs/development.md) |
| Use Maxer from a terminal | [CLI](docs/cli.md) |
| Run and extend the automated test suite | [Testing and verification](docs/testing.md) |
| Configure environment variables and integrations | [Configuration reference](docs/configuration.md) |
| Use or build the Electron application | [Desktop guide](docs/desktop.md) |
| Understand modules and runtime boundaries | [Architecture](docs/architecture.md) |
| Contribute code or documentation | [Contributing](CONTRIBUTING.md) |
| Report a security issue | [Security policy](SECURITY.md) |
| Configure first-run setup | [Onboarding](docs/first-run-onboarding.md) |
| Configure job sources safely | [Source access review](docs/source-access-review.md) |
| Understand application automation | [Application automation](docs/application-automation.md) |
| Back up or restore workspace data | [Backup and restore](docs/backup-restore.md) |
| Use the Chromium extension | [Browser extension](browser-extension/README.md) |
| Develop a Maxer plugin | [Plugin development](docs/plugins.md) |

## License

Maxer is licensed under the [GNU Affero General Public License v3 or later](LICENSE).

## Contributing

Bug reports, focused improvements, documentation fixes, and reviewed integrations are useful contributions. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Please do not put credentials, resumes, database files, browser profiles, or other personal data in issues or pull requests.

## Security and privacy

Read [SECURITY.md](SECURITY.md) before changing authentication, local storage, browser automation, source fetching, AI data flows, plugins, or permissions. Security reports should be made privately; do not publish vulnerability details in a public issue.
