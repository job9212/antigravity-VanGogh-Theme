import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRuntimeConfig } from '../shared/config.mjs';
import { sha256File } from '../shared/manifest.mjs';
import {
  resolveAntigravityPluginDir,
  resolveAntigravityUserDataDirs,
  resolveRuntimeStateDir,
  sanitizeForLog,
} from '../shared/paths.mjs';
import { INSTALL_MANIFEST_NAME, OWNER_ID } from './install.mjs';

const REQUIRED_FONTS = ['AnthropicSerif', 'AnthropicMono', 'SarasaUiSC', 'SarasaMonoSlabSC', 'LXGWWenKai'];

function supportsNode(version) {
  const [major, minor] = version.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 4);
}

function normalizeFontName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/gu, '');
}

function fontDirectories() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return [
      path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts'),
      path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
    ];
  }
  if (process.platform === 'darwin') return [path.join(home, 'Library', 'Fonts'), '/Library/Fonts'];
  return [path.join(home, '.local', 'share', 'fonts')];
}

function checkFonts() {
  let checked = false;
  const remaining = new Map(REQUIRED_FONTS.map((font) => [font, normalizeFontName(font)]));
  const foundSet = new Set();
  for (const directory of fontDirectories()) {
    if (remaining.size === 0) break;
    try {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const normalized = normalizeFontName(entry.name);
        for (const [font, needle] of remaining) {
          if (normalized.includes(needle)) {
            foundSet.add(font);
            remaining.delete(font);
          }
        }
        if (remaining.size === 0) break;
      }
      checked = true;
    } catch {
      continue;
    }
  }
  const found = REQUIRED_FONTS.filter((font) => foundSet.has(font));
  return { checked, found, missing: REQUIRED_FONTS.filter((font) => !foundSet.has(font)) };
}

function checkOfficialPlugin(pluginDir, stateDir) {
  const manifestPath = path.join(stateDir, INSTALL_MANIFEST_NAME);
  if (!fs.existsSync(manifestPath)) {
    return { installed: false, matchesManifest: false, checkedFiles: 0, missingFiles: [], mismatchedFiles: [] };
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (manifest.ownerId !== OWNER_ID || !Array.isArray(manifest.files)) {
      return { installed: false, matchesManifest: false, checkedFiles: 0, error: 'Invalid install manifest ownership or schema' };
    }
    const pluginTargetDir = path.join(pluginDir, OWNER_ID);
    const missingFiles = [];
    const mismatchedFiles = [];
    let checkedFiles = 0;
    for (const entry of manifest.files) {
      const expectedPath = path.join(pluginTargetDir, ...entry.relPath.split('/'));
      if (path.resolve(entry.targetPath) !== path.resolve(expectedPath) || !fs.existsSync(expectedPath)) {
        missingFiles.push(entry.relPath);
      } else if (!fs.lstatSync(expectedPath).isFile() || sha256File(expectedPath) !== entry.sha256) {
        mismatchedFiles.push(entry.relPath);
      } else {
        checkedFiles += 1;
      }
    }
    return {
      installed: true,
      matchesManifest: missingFiles.length === 0 && mismatchedFiles.length === 0,
      checkedFiles,
      missingFiles,
      mismatchedFiles,
    };
  } catch (error) {
    return { installed: false, matchesManifest: false, checkedFiles: 0, error: error.message };
  }
}

function checkRuntimeConfig(stateDir) {
  try {
    const { enabled, activeTheme, features } = loadRuntimeConfig(path.join(stateDir, 'config.json'));
    return { enabled, activeTheme, features };
  } catch (error) {
    return { enabled: false, activeTheme: 'unknown', features: {}, error: error.message };
  }
}

async function defaultConflictDetector() {
  const modulePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'daemon', 'conflict.mjs');
  if (!fs.existsSync(modulePath)) return { conflict: false, available: false };
  try {
    const module = await import(pathToFileURL(modulePath).href);
    const detector = module.detectExternalConflict || module.detectConflicts || module.detectConflict || module.checkForConflicts || module.default;
    if (typeof detector !== 'function') return { conflict: false, available: false };
    return await detector();
  } catch (error) {
    return { conflict: null, available: true, error: error.message };
  }
}

function processIsRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function tcpReachable(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let settled = false;
    function finish(value) {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    }
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(250, () => finish(false));
  });
}

async function readHostDevToolsPort() {
  for (const dir of resolveAntigravityUserDataDirs()) {
    const filePath = path.join(dir, 'DevToolsActivePort');
    if (!fs.existsSync(filePath)) continue;
    try {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/u);
      const portText = lines[0]?.trim();
      const secondLine = lines[1]?.trim();
      if (!portText || !secondLine || !/^\d+$/u.test(portText)) continue;
      const port = Number(portText);
      const validSecond = secondLine === '127.0.0.1' || secondLine === 'localhost'
        || (/^\/devtools\/[A-Za-z0-9._/-]+$/u.test(secondLine) && !secondLine.includes('..'));
      if (Number.isInteger(port) && port >= 1 && port <= 65535 && validSecond) return port;
    } catch {
      continue;
    }
  }
  return null;
}

async function defaultCdpProbe(stateDir) {
  let lock = null;
  for (const name of ['daemon-lock.json', 'daemon.lock', 'cdp.json']) {
    const candidate = path.join(stateDir, name);
    if (!fs.existsSync(candidate)) continue;
    try {
      lock = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      break;
    } catch {
      continue;
    }
  }
  const daemonRunning = lock && typeof lock === 'object'
    ? (typeof lock.daemonRunning === 'boolean'
      ? lock.daemonRunning
      : processIsRunning(Number(lock.pid ?? lock.daemonPid)))
    : false;
  const lockPort = lock && typeof lock === 'object'
    ? Number(lock.port ?? lock.cdpPort ?? lock.debuggingPort)
    : NaN;
  const port = Number.isInteger(lockPort) && lockPort > 0 && lockPort <= 65535
    ? lockPort
    : await readHostDevToolsPort();
  const hostCdpReachable = Number.isInteger(port) && port > 0 && port <= 65535
    ? await tcpReachable(port)
    : false;
  return { daemonRunning, hostCdpReachable };
}

function redactDeep(value, additionalPaths = [], seen = new Set()) {
  if (typeof value === 'string') {
    let result = sanitizeForLog(value);
    for (const privatePath of additionalPaths.filter(Boolean).sort((a, b) => b.length - a.length)) {
      result = result.replaceAll(privatePath, '<path>');
    }
    return result;
  }
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Error) return { message: redactDeep(value.message, additionalPaths, seen) };
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => redactDeep(entry, additionalPaths, seen));
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, redactDeep(entry, additionalPaths, seen)]));
}

export async function runDoctor({ distDir, pluginDir, stateDir, conflictDetector, cdpProbe } = {}) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const resolvedDistDir = path.resolve(distDir || path.join(rootDir, 'dist'));
  const resolvedPluginDir = path.resolve(pluginDir || path.dirname(resolveAntigravityPluginDir()));
  const resolvedStateDir = path.resolve(stateDir || resolveRuntimeStateDir());
  const conflict = conflictDetector ? await conflictDetector() : await defaultConflictDetector();
  let cdp;
  try {
    cdp = cdpProbe ? await cdpProbe({ stateDir: resolvedStateDir }) : await defaultCdpProbe(resolvedStateDir);
  } catch (error) {
    cdp = { daemonRunning: false, hostCdpReachable: false, error: error.message };
  }
  const report = {
    node: { version: process.versions.node, supported: supportsNode(process.versions.node) },
    fonts: checkFonts(),
    officialPlugin: checkOfficialPlugin(resolvedPluginDir, resolvedStateDir),
    runtimeConfig: checkRuntimeConfig(resolvedStateDir),
    conflict: conflict ?? { conflict: false },
    cdp: {
      daemonRunning: Boolean(cdp?.daemonRunning),
      hostCdpReachable: Boolean(cdp?.hostCdpReachable ?? cdp?.reachable),
      ...(cdp && typeof cdp === 'object' ? Object.fromEntries(Object.entries(cdp).filter(([key]) => !['daemonRunning', 'hostCdpReachable', 'reachable'].includes(key))) : {}),
    },
  };
  return redactDeep(report, [resolvedDistDir, resolvedPluginDir, resolvedStateDir, path.dirname(resolvedDistDir)]);
}

export function formatDoctorReport(report) {
  const lines = [
    `Node.js ${report.node.version}: ${report.node.supported ? 'supported' : 'unsupported; Node.js 22.4.0 or newer is required'}`,
    `Fonts: ${report.fonts.found.length ? `found ${report.fonts.found.join(', ')}` : 'no preferred fonts found'}; missing ${report.fonts.missing.join(', ') || 'none'}`,
    `Official plugin: ${report.officialPlugin.installed ? 'installed' : 'not installed'}; manifest ${report.officialPlugin.matchesManifest ? 'matches' : 'does not match'}`,
    `Runtime config: ${report.runtimeConfig.enabled ? 'enabled' : 'disabled'}; active theme ${report.runtimeConfig.activeTheme}`,
    `External conflict: ${report.conflict?.conflict ? 'detected' : report.conflict?.conflict === null ? 'unknown' : 'none detected'}`,
    `CDP: daemon ${report.cdp.daemonRunning ? 'running' : 'not running'}; host CDP ${report.cdp.hostCdpReachable ? 'reachable' : 'not reachable'}`,
  ];
  return `${sanitizeForLog(lines.join('\n'))}\n`;
}
