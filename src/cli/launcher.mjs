import fs from 'node:fs';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';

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
