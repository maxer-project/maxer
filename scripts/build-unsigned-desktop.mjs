import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function insertSectionValues(source, section, lines) {
  const anchor = new RegExp('^' + section + ':\\r?\\n', 'm');
  if (!anchor.test(source)) throw new Error('Missing ' + section + ' section in desktop/electron-builder.yml.');
  return source.replace(anchor, (match) => match + lines.map((line) => '  ' + line).join('\\n') + '\\n');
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

let temporaryConfig;
try {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    throw new Error('Unsigned native desktop packaging must run on Windows or macOS.');
  }

  const npmCliPath = process.env.npm_execpath;
  if (!npmCliPath) throw new Error('Run this command through npm: npm run desktop:dist:unsigned');

  let config = readFileSync('desktop/electron-builder.yml', 'utf8');
  if (process.platform === 'darwin') {
    config = insertSectionValues(config, 'mac', [
      'identity: null',
      'forceCodeSigning: false',
      'gatekeeperAssess: false'
    ]);
    config = config.replace(/^  hardenedRuntime: true\\s*$/m, '  hardenedRuntime: false');
    process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
    delete process.env.CSC_LINK;
    delete process.env.CSC_NAME;
    delete process.env.CSC_KEY_PASSWORD;
    delete process.env.APPLE_API_KEY;
    delete process.env.APPLE_API_KEY_ID;
    delete process.env.APPLE_API_ISSUER;
  } else {
    config = insertSectionValues(config, 'win', ['forceCodeSigning: false']);
    delete process.env.WIN_CSC_LINK;
    delete process.env.WIN_CSC_KEY_PASSWORD;
    delete process.env.WIN_CSC_NAME;
  }

  temporaryConfig = join('desktop', '.electron-builder.unsigned-' + process.pid + '.yml');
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
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\\n');
  process.exitCode = 1;
} finally {
  if (temporaryConfig) rmSync(temporaryConfig, { force: true });
}
