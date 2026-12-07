import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function requireEnvironment(names) {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length) {
    throw new Error('Signed release packaging is blocked. Configure these environment variables: ' + missing.join(', '));
  }
}

function runNpm(npmCliPath, args) {
  const result = spawnSync(process.execPath, [npmCliPath, ...args], {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
    shell: false
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error('npm ' + args.join(' ') + ' exited with status ' + String(result.status ?? result.signal ?? 'unknown'));
  }
}

function insertSectionValues(source, section, lines) {
  const anchor = new RegExp('^' + section + ':\r?\n', 'm');
  if (!anchor.test(source)) throw new Error('Missing ' + section + ' section in desktop/electron-builder.yml.');
  return source.replace(anchor, (match) => match + lines.map((line) => '  ' + line).join('\n') + '\n');
}

let temporaryConfig;
try {
  const npmCliPath = process.env.npm_execpath;
  if (!npmCliPath) throw new Error('Run this command through npm: npm run desktop:dist:release');

  let config = readFileSync('desktop/electron-builder.yml', 'utf8');

  if (process.platform === 'win32') {
    requireEnvironment([
      'AZURE_TENANT_ID',
      'AZURE_CLIENT_ID',
      'AZURE_CLIENT_SECRET',
      'MAXER_WIN_SIGN_PUBLISHER_NAME',
      'MAXER_WIN_SIGN_ENDPOINT',
      'MAXER_WIN_SIGN_CERTIFICATE_PROFILE',
      'MAXER_WIN_SIGN_ACCOUNT_NAME'
    ]);
    config = insertSectionValues(config, 'win', [
      'forceCodeSigning: true',
      'azureSignOptions:',
      '  publisherName: ' + JSON.stringify(process.env.MAXER_WIN_SIGN_PUBLISHER_NAME),
      '  endpoint: ' + JSON.stringify(process.env.MAXER_WIN_SIGN_ENDPOINT),
      '  certificateProfileName: ' + JSON.stringify(process.env.MAXER_WIN_SIGN_CERTIFICATE_PROFILE),
      '  codeSigningAccountName: ' + JSON.stringify(process.env.MAXER_WIN_SIGN_ACCOUNT_NAME)
    ]);
  } else if (process.platform === 'darwin') {
    requireEnvironment([
      'CSC_LINK',
      'CSC_KEY_PASSWORD',
      'APPLE_API_KEY',
      'APPLE_API_KEY_ID',
      'APPLE_API_ISSUER',
      'MAC_SIGNING_TEAM_ID'
    ]);
    config = insertSectionValues(config, 'mac', [
      'forceCodeSigning: true',
      'notarize: true'
    ]);
  }

  temporaryConfig = join('desktop', '.electron-builder.signed-' + process.pid + '.yml');
  writeFileSync(temporaryConfig, config, { mode: 0o600 });

  runNpm(npmCliPath, ['run', 'build']);
  runNpm(npmCliPath, ['run', 'desktop:bundle-worker']);
  runNpm(npmCliPath, ['run', 'desktop:runtime']);
  runNpm(npmCliPath, [
    'exec',
    '--yes',
    '--package=electron-builder@26.18.1',
    '--',
    'electron-builder',
    '--config',
    temporaryConfig,
    '--publish',
    'never'
  ]);
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
} finally {
  if (temporaryConfig) rmSync(temporaryConfig, { force: true });
}
