import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';
import { OWNER_ID, readDaemonLock } from '../daemon/ownership.mjs';

export const ANTIGRAVITY_EXECUTABLE_PLACEHOLDER = 'Antigravity executable not found; use --executable <path>';

export function resolveAntigravityExecutable({ platform = process.platform, env = process.env } = {}) {
  let candidates;
  if (platform === 'win32') {
    candidates = [
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(env.PROGRAMFILES || 'C:\\Program Files', 'Antigravity', 'Antigravity.exe'),
    ];
  } else if (platform === 'darwin') {
    candidates = ['/Applications/Antigravity.app/Contents/MacOS/Antigravity'];
  } else {
    candidates = ['/usr/bin/antigravity', '/usr/local/bin/antigravity'];
  }
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || ANTIGRAVITY_EXECUTABLE_PLACEHOLDER;
}

export function checkSafeRelaunch({ env = process.env, allowSelfRelaunch = false } = {}) {
  const activeSession = Boolean(env.ANTIGRAVITY_LS_ADDRESS || env.ANTIGRAVITY_CSRF_TOKEN);
  if (activeSession && !allowSelfRelaunch) {
    throw new ThemeError(
      'EXTERNAL_CONFLICT',
      'Refusing to relaunch Antigravity from inside an active Antigravity session. Close and reopen manually or run from an external terminal.',
    );
  }
  return { safe: true, activeSession };
}

export function buildLauncherPlan({ platform = process.platform, executablePath, userDataDir } = {}) {
  if (typeof executablePath !== 'string' || !executablePath.trim()
    || typeof userDataDir !== 'string' || !userDataDir.trim()) {
    throw new ThemeError('INVALID_ARGS', 'buildLauncherPlan requires executablePath and userDataDir');
  }
  const suffix = platform === 'win32' ? '.lnk' : platform === 'darwin' ? '.command' : '.desktop';
  return {
    name: 'Antigravity - Van Gogh Theme',
    platform,
    executablePath,
    userDataDir,
    args: [`--user-data-dir=${userDataDir}`, '--remote-debugging-port=0'],
    shortcutName: `Antigravity - Van Gogh Theme${suffix}`,
    mutatesOfficialShortcut: false,
  };
}

export function createStandaloneShortcut({
  platform = process.platform,
  executablePath,
  userDataDir,
  outputDir,
  dryRun = false,
} = {}) {
  const plan = buildLauncherPlan({ platform, executablePath, userDataDir });
  if (plan.executablePath === ANTIGRAVITY_EXECUTABLE_PLACEHOLDER || !fs.existsSync(plan.executablePath)) {
    throw new ThemeError('VALIDATION_FAILED', 'Antigravity executable not found; pass --executable <path>');
  }
  const destDir = path.resolve(outputDir || path.join(os.homedir(), 'Desktop'));
  const shortcutPath = path.join(destDir, plan.shortcutName);
  if (dryRun) {
    return { dryRun: true, shortcutPath, plan };
  }
  fs.mkdirSync(destDir, { recursive: true });
  if (platform === 'win32') {
    const script = [
      '$ErrorActionPreference = "Stop"',
      '$ws = New-Object -ComObject WScript.Shell',
      '$sc = $ws.CreateShortcut($env:AG_VG_SC_PATH)',
      '$sc.TargetPath = $env:AG_VG_SC_TARGET',
      '$sc.Arguments = $env:AG_VG_SC_ARGS',
      '$sc.WorkingDirectory = $env:AG_VG_SC_WORKDIR',
      '$sc.Description = "Launch Antigravity with Van Gogh Canvas CDP loopback support"',
      '$sc.Save()',
    ].join('; ');
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: 'pipe',
      windowsHide: true,
      env: {
        ...process.env,
        AG_VG_SC_PATH: shortcutPath,
        AG_VG_SC_TARGET: plan.executablePath,
        AG_VG_SC_ARGS: '--remote-debugging-port=0',
        AG_VG_SC_WORKDIR: path.dirname(plan.executablePath),
      },
    });
  } else if (platform === 'darwin') {
    const content = `#!/usr/bin/env bash\nexec ${JSON.stringify(plan.executablePath)} --remote-debugging-port=0 "$@"\n`;
    fs.writeFileSync(shortcutPath, content, { mode: 0o755 });
  } else {
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${plan.name}`,
      `Exec="${plan.executablePath}" --remote-debugging-port=0`,
      'Terminal=false',
      'Categories=Development;',
      '',
    ].join('\n');
    fs.writeFileSync(shortcutPath, content, { mode: 0o755 });
  }
  return { dryRun: false, shortcutPath, plan };
}

export function startBackgroundDaemon({ daemonScriptPath, stateDir, env = process.env } = {}) {
  const existing = readDaemonLock({ stateDir });
  if (existing.locked && !existing.stale) {
    return { started: false, alreadyRunning: true, pid: existing.pid };
  }
  const child = spawn(process.execPath, [daemonScriptPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...env, AG_VG_STATE_DIR: stateDir },
  });
  child.unref();
  return { started: true, alreadyRunning: false, pid: child.pid };
}

export function stopBackgroundDaemon({ stateDir } = {}) {
  const lock = readDaemonLock({ stateDir });
  if (!lock.locked) return { stopped: false, alreadyStopped: true };
  if (lock.ownerId !== OWNER_ID) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'Daemon lock belongs to another product');
  }
  if (!lock.stale && Number.isInteger(lock.pid) && lock.pid > 0) {
    try {
      process.kill(lock.pid, 'SIGTERM');
    } catch (error) {
      if (error?.code !== 'ESRCH') throw error;
    }
  }
  return { stopped: true, alreadyStopped: false, pid: lock.pid };
}
