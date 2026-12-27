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

export function buildLauncherPlan({ platform = process.platform, executablePath, userDataDir, standalone = false } = {}) {
  if (typeof executablePath !== 'string' || !executablePath.trim()
    || typeof userDataDir !== 'string' || !userDataDir.trim()) {
    throw new ThemeError('INVALID_ARGS', 'buildLauncherPlan requires executablePath and userDataDir');
  }
  const suffix = platform === 'win32' ? '.lnk' : platform === 'darwin' ? '.command' : '.desktop';
  const name = standalone ? 'Antigravity - Van Gogh Theme' : 'Antigravity';
  return {
    name,
    platform,
    executablePath,
    userDataDir,
    args: [`--user-data-dir=${userDataDir}`, '--remote-debugging-port=0'],
    shortcutName: `${name}${suffix}`,
    mutatesOfficialShortcut: !standalone,
  };
}

export function resolveDesktopDir({ platform = process.platform, env = process.env } = {}) {
  const fallback = path.join(env.AG_VG_HOME || os.homedir(), 'Desktop');
  if (platform !== 'win32' || env.AG_VG_HOME) return fallback;
  try {
    const resolved = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath("Desktop")'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    ).trim();
    if (resolved) return path.resolve(resolved);
  } catch {}
  return fallback;
}

function escapeVbsString(value) {
  return String(value).replace(/"/gu, '""');
}

export function buildWindowsLauncherVbs({ executablePath, nodePath, cliPath, stateDir }) {
  const daemonCmd = `"${nodePath}" "${path.resolve(cliPath)}" start-daemon --state-dir "${path.resolve(stateDir)}"`;
  const appCmd = `"${executablePath}" --remote-debugging-port=0`;
  const vbs = [
    'Set sh = CreateObject("WScript.Shell")',
    'extraArgs = ""',
    'For Each arg In WScript.Arguments',
    '  extraArgs = extraArgs & " """ & Replace(arg, """", """""") & """"',
    'Next',
    `sh.Run "${escapeVbsString(appCmd)}" & extraArgs, 1, False`,
    `sh.Run "${escapeVbsString(daemonCmd)}", 0, False`,
    '',
  ].join('\r\n');
  return Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(vbs, 'utf16le')]);
}

export const SHORTCUT_BACKUP_NAME = 'shortcut-backup.json';

function readWindowsShortcut(shortcutPath) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$ws = New-Object -ComObject WScript.Shell',
    '$sc = $ws.CreateShortcut($env:AG_VG_SC_PATH)',
    '[pscustomobject]@{ targetPath = $sc.TargetPath; arguments = $sc.Arguments; workingDirectory = $sc.WorkingDirectory; iconLocation = $sc.IconLocation; description = $sc.Description } | ConvertTo-Json -Compress',
  ].join('; ');
  const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, AG_VG_SC_PATH: shortcutPath },
  }).trim();
  return JSON.parse(raw);
}

function writeWindowsShortcut({ shortcutPath, targetPath, argumentsText, workingDirectory, iconLocation, description }) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$ws = New-Object -ComObject WScript.Shell',
    '$sc = $ws.CreateShortcut($env:AG_VG_SC_PATH)',
    '$sc.TargetPath = $env:AG_VG_SC_TARGET',
    '$sc.Arguments = $env:AG_VG_SC_ARGS',
    '$sc.WorkingDirectory = $env:AG_VG_SC_WORKDIR',
    '$sc.IconLocation = $env:AG_VG_SC_ICON',
    '$sc.Description = $env:AG_VG_SC_DESC',
    '$sc.Save()',
  ].join('; ');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'pipe',
    windowsHide: true,
    env: {
      ...process.env,
      AG_VG_SC_PATH: shortcutPath,
      AG_VG_SC_TARGET: targetPath || '',
      AG_VG_SC_ARGS: argumentsText || '',
      AG_VG_SC_WORKDIR: workingDirectory || '',
      AG_VG_SC_ICON: iconLocation || '',
      AG_VG_SC_DESC: description || '',
    },
  });
}

export function restoreDesktopShortcut({ stateDir, platform = process.platform } = {}) {
  if (!stateDir || platform !== 'win32') return { restored: false };
  const backupPath = path.join(path.resolve(stateDir), SHORTCUT_BACKUP_NAME);
  if (!fs.existsSync(backupPath)) return { restored: false };
  try {
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    if (backup && typeof backup.shortcutPath === 'string' && typeof backup.targetPath === 'string') {
      writeWindowsShortcut({
        shortcutPath: backup.shortcutPath,
        targetPath: backup.targetPath,
        argumentsText: backup.arguments || '',
        workingDirectory: backup.workingDirectory || '',
        iconLocation: backup.iconLocation || '',
        description: backup.description || '',
      });
    }
    fs.rmSync(backupPath, { force: true });
    return { restored: true, shortcutPath: backup?.shortcutPath };
  } catch {
    return { restored: false };
  }
}

export function createStandaloneShortcut({
  platform = process.platform,
  executablePath,
  userDataDir,
  outputDir,
  cliPath,
  stateDir,
  nodePath = process.execPath,
  standalone = false,
  dryRun = false,
} = {}) {
  const plan = buildLauncherPlan({ platform, executablePath, userDataDir, standalone });
  if (plan.executablePath === ANTIGRAVITY_EXECUTABLE_PLACEHOLDER || !fs.existsSync(plan.executablePath)) {
    throw new ThemeError('VALIDATION_FAILED', 'Antigravity executable not found; pass --executable <path>');
  }
  const destDir = path.resolve(outputDir || resolveDesktopDir({ platform }));
  const shortcutPath = path.join(destDir, plan.shortcutName);
  if (dryRun) {
    return { dryRun: true, shortcutPath, merged: !standalone, plan };
  }
  fs.mkdirSync(destDir, { recursive: true });
  if (platform === 'win32') {
    let targetPath = plan.executablePath;
    let shortcutArgs = '--remote-debugging-port=0';
    let launcherScriptPath = null;
    if (cliPath && stateDir) {
      fs.mkdirSync(stateDir, { recursive: true });
      launcherScriptPath = path.join(stateDir, 'launch-vangogh.vbs');
      fs.writeFileSync(launcherScriptPath, buildWindowsLauncherVbs({
        executablePath: plan.executablePath,
        nodePath,
        cliPath,
        stateDir,
      }));
      targetPath = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe');
      shortcutArgs = `//B //Nologo "${launcherScriptPath}"`;
    }
    if (!standalone && stateDir && fs.existsSync(shortcutPath)) {
      const backupPath = path.join(path.resolve(stateDir), SHORTCUT_BACKUP_NAME);
      if (!fs.existsSync(backupPath)) {
        try {
          const existing = readWindowsShortcut(shortcutPath);
          if (!String(existing.arguments || '').toLowerCase().includes('launch-vangogh.vbs')) {
            fs.mkdirSync(stateDir, { recursive: true });
            fs.writeFileSync(backupPath, `${JSON.stringify({ shortcutPath, ...existing }, null, 2)}\n`, 'utf8');
          }
        } catch {}
      }
    }
    writeWindowsShortcut({
      shortcutPath,
      targetPath,
      argumentsText: shortcutArgs,
      workingDirectory: path.dirname(plan.executablePath),
      iconLocation: `${plan.executablePath},0`,
      description: 'Launch Antigravity with Van Gogh Canvas CDP loopback support',
    });
    if (!standalone) {
      const legacyDuplicate = path.join(destDir, 'Antigravity - Van Gogh Theme.lnk');
      if (path.resolve(legacyDuplicate) !== path.resolve(shortcutPath)) {
        fs.rmSync(legacyDuplicate, { force: true });
      }
    }
    return { dryRun: false, shortcutPath, launcherScriptPath, merged: !standalone, plan };
  } else if (platform === 'darwin') {
    const daemonLine = cliPath && stateDir
      ? `${JSON.stringify(nodePath)} ${JSON.stringify(path.resolve(cliPath))} start-daemon --state-dir ${JSON.stringify(path.resolve(stateDir))} >/dev/null 2>&1 &\n`
      : '';
    const content = `#!/usr/bin/env bash\n${daemonLine}exec ${JSON.stringify(plan.executablePath)} --remote-debugging-port=0 "$@"\n`;
    fs.writeFileSync(shortcutPath, content, { mode: 0o755 });
  } else {
    const execLine = cliPath && stateDir
      ? `/bin/sh -c '${nodePath.replace(/'/gu, "'\\''")} "${path.resolve(cliPath)}" start-daemon --state-dir "${path.resolve(stateDir)}" >/dev/null 2>&1 & exec "${plan.executablePath}" --remote-debugging-port=0 "$@"' -- %U`
      : `"${plan.executablePath}" --remote-debugging-port=0`;
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${plan.name}`,
      `Exec=${execLine}`,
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
  // On Windows TerminateProcess bypasses SIGTERM handlers, and stale locks should also be cleaned up
  if (lock.stale || process.platform === 'win32') {
    const lockPath = path.join(path.resolve(stateDir), 'daemon.lock');
    try {
      const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (current?.ownerId === OWNER_ID && current?.pid === lock.pid) {
        let alive = false;
        try {
          process.kill(lock.pid, 0);
          alive = true;
        } catch (error) {
          alive = error?.code === 'EPERM';
        }
        if (!alive) fs.unlinkSync(lockPath);
      }
    } catch {}
  }
  return { stopped: true, alreadyStopped: false, pid: lock.pid };
}
