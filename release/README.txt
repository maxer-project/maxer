MAXER — PORTABLE LOCAL RELEASE

The release workflow builds native Electron packages for Windows x64, Linux x64, macOS Apple silicon, and macOS Intel. Signed Windows/macOS releases require the corresponding signing credentials. An explicitly confirmed unsigned prerelease is also available when those credentials are not configured; unsigned Windows builds may trigger SmartScreen warnings, and unsigned macOS builds may be blocked by Gatekeeper. Each platform release includes its application executable as a separate asset, but that binary is not self-contained: use the matching portable ZIP/TAR or native installer for a complete application. A separate Linux x64 portable server/runtime archive is also published. This guide applies only to that portable server/runtime archive, not the Electron desktop packages. For Electron installation, development, packaging, keyring requirements, and desktop troubleshooting, see:

https://github.com/AllenRogers6/maxer/blob/main/docs/desktop.md

For the full environment-variable reference, see:

https://github.com/AllenRogers6/maxer/blob/main/docs/configuration.md

START

1. Extract the complete archive to a normal folder. Do not launch it from a ZIP preview.
2. Windows: double-click Start-Maxer.cmd.
3. macOS: double-click Start-Maxer.command.
4. Linux: open a terminal in the extracted folder and run ./start-maxer.sh. On some desktops, you may need to allow the file to run as a program.

Maxer opens at:

http://127.0.0.1:4173

Keep the launcher window open while using Maxer. Close it (or press Ctrl+C in its terminal) to stop the local server and scheduled worker.

FIRST RUN AND DATABASE KEY

The portable production archive uses an encrypted SQLite database. It requires a stable 256-bit MAXER_DATABASE_KEY, represented as exactly 64 hexadecimal characters.

1. Generate a key once:
   Linux/macOS: openssl rand -hex 32
   Windows PowerShell:
   $bytes = [byte[]]::new(32)
   [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
   $key = [Convert]::ToHexString($bytes).ToLowerInvariant()
   $key

2. Save the generated key in a password manager or another secure secret manager.
3. Set MAXER_DATABASE_KEY before launching Maxer:
   Linux/macOS:
   export MAXER_DATABASE_KEY="your-saved-64-hex-character-key"
   Windows PowerShell:
   $env:MAXER_DATABASE_KEY = "your-saved-64-hex-character-key"
4. Start the platform launcher.

Use the same key on every launch, backup, and restore for this workspace. Do not generate a new key for an existing database. Losing the key makes the encrypted database unrecoverable. Do not put the key in a shared script, issue, screenshot, or support request.

Electron desktop builds use a separate OS-keyring-backed key-provisioning flow. Do not copy Electron's database-key sidecar instructions to the portable archive.

LOCAL DATA

- Windows: %LOCALAPPDATA%\Maxer
- Linux: $XDG_DATA_HOME/maxer, or ~/.local/share/maxer when XDG_DATA_HOME is unset
- macOS: ~/Library/Application Support/Maxer

The archive includes its matching Node.js runtime, Chromium runtime, production dependencies, and scheduled worker. You do not need to install Node.js, Chromium, or npm dependencies. The launcher binds only to 127.0.0.1; it does not expose the server to your local network.

BACKUP AND RESTORE

The archive includes encrypted database backup and restore scripts. Stop Maxer before running maintenance commands. Use the same MAXER_DATABASE_KEY and data directory that belong to the workspace.

Create a backup outside the live data directory:

Linux/macOS:
mkdir -p "$HOME/Backups"
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" ./runtime/node ./scripts/backup.mjs "$HOME/Backups/maxer-backup.sqlite"

Windows PowerShell:
New-Item -ItemType Directory -Force "$HOME\Backups" | Out-Null
& .\runtime\node.exe .\scripts\backup.mjs "$HOME\Backups\maxer-backup.sqlite"

The Windows command inherits MAXER_DATABASE_KEY from the current PowerShell process. The backup must be stored outside the live Maxer data directory. Keep the key separately; a portable archive backup is not protected by Electron's OS keyring.

Restore is non-destructive and refuses to overwrite an existing database or key file. Restore only when the target Maxer data directory is empty, and ensure the same MAXER_DATABASE_KEY is set before running:

Linux/macOS:
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" ./runtime/node ./scripts/restore.mjs "/path/to/maxer-backup.sqlite"

Windows PowerShell:
& .\runtime\node.exe .\scripts/restore.mjs "C:\path\to\maxer-backup.sqlite"

If the normal data directory already contains a workspace, stop Maxer and move that directory to a safe location before restoring. Never delete or overwrite a workspace as a shortcut. See the source repository's backup guide for additional safeguards:
https://github.com/AllenRogers6/maxer/blob/main/docs/backup-restore.md

TROUBLESHOOTING

- If port 4173 is already in use, stop the other local Maxer process and start again.
- If a browser session reports a missing Chromium shared library, install the Playwright Chromium runtime libraries required by your Linux distribution. The job-search pages and local server may still work without browser assistance.
- Keep the extracted application folder intact; it contains the Node runtime, Chromium browser, production dependencies, worker, and launcher scripts.
- If Maxer cannot open the database, verify that MAXER_DATABASE_KEY is set to the matching 64-character hexadecimal key. Do not delete the database or generate a replacement key.

Do not share your owner password, database key, credential-vault master password, recovery key, workspace backup, or browser profile.
