import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeError } from './errors.mjs';

const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

/** @param {Record<string, string | undefined>} [env] @returns {string} */
export function resolveHomeDir(env = process.env) {
  return path.resolve(env.AG_VG_HOME || os.homedir());
}

/** @param {Record<string, string | undefined>} [env] @returns {string} */
export function resolveAntigravityPluginDir(env = process.env) {
  if (env.AG_VG_PLUGIN_DIR) return path.resolve(env.AG_VG_PLUGIN_DIR);
  return path.join(resolveHomeDir(env), '.gemini', 'config', 'plugins', 'antigravity-vangogh-theme');
}

/** @param {Record<string, string | undefined>} [env] @returns {string} */
export function resolveRuntimeStateDir(env = process.env) {
  if (env.AG_VG_STATE_DIR) return path.resolve(env.AG_VG_STATE_DIR);
  return path.join(resolveHomeDir(env), '.gemini', 'antigravity', 'vangogh-theme');
}

/** @param {Record<string, string | undefined>} [env] @returns {string[]} */
export function resolveAntigravityUserDataDirs(env = process.env) {
  const home = resolveHomeDir(env);
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return [path.join(appData, 'Antigravity')];
  }
  if (process.platform === 'darwin') {
    return [path.join(home, 'Library', 'Application Support', 'Antigravity')];
  }
  return [path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Antigravity')];
}

/** @param {string} rootPath @param {string} candidatePath @returns {boolean} */
export function isSubpathSafe(rootPath, candidatePath) {
  const root = path.resolve(rootPath);
  const candidate = path.resolve(candidatePath);
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/** @param {string} rootPath @param {string} candidatePath @returns {string} */
export function assertPathInsideRoot(rootPath, candidatePath) {
  let realRoot;
  let realCandidate;
  try {
    realRoot = fs.realpathSync(rootPath);
    realCandidate = fs.realpathSync(candidatePath);
  } catch (cause) {
    throw new ThemeError('VALIDATION_FAILED', 'Cannot resolve path containment', { cause });
  }
  const comparableRoot = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  const comparableCandidate = process.platform === 'win32' ? realCandidate.toLowerCase() : realCandidate;
  if (!isSubpathSafe(comparableRoot, comparableCandidate)) {
    throw new ThemeError('VALIDATION_FAILED', 'Path escapes its allowed root through a symlink or junction');
  }
  return realCandidate;
}

/** @param {string} name @returns {boolean} */
export function isWindowsReservedName(name) {
  const normalized = String(name).trim().replace(/[. ]+$/u, '');
  return WINDOWS_RESERVED.test(normalized);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** @param {*} value @param {Record<string, string | undefined>} [env] @returns {string} */
export function sanitizeForLog(value, env = process.env) {
  let result = String(value);
  const homes = new Set([os.homedir(), env.HOME, env.USERPROFILE, env.AG_VG_HOME].filter(Boolean));
  for (const home of [...homes].sort((a, b) => b.length - a.length)) {
    result = result.replaceAll(home, '<home>');
  }
  result = result
    .replace(/\b(?:ws|wss):\/\/[^\s"'<>]+/giu, '<redacted-cdp-url>')
    .replace(/\bhttps?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}(?:\/[^\s"'<>]*)?/giu, '<redacted-cdp-url>')
    .replace(/\blocalhost:\d{1,5}\/devtools\/[^\s"'<>]*/giu, '<redacted-cdp-url>')
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]+/giu, '<home>')
    .replace(/\/Users\/[^/\s]+/gu, '<home>')
    .replace(/\/home\/[^/\s]+/gu, '<home>');
  const username = os.userInfo().username;
  if (username) result = result.replace(new RegExp(escapeRegExp(username), 'giu'), '<user>');
  return result;
}
