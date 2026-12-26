import fs from 'node:fs';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';
import { resolveHomeDir } from '../shared/paths.mjs';
import { OWNER_ID } from './ownership.mjs';

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === 'EPERM') return true;
    if (error?.code === 'ESRCH' || error?.code === 'EINVAL' || error?.code === 'ERR_INVALID_ARG_TYPE') return false;
    return true;
  }
}

function allowed(reason) {
  return { conflict: false, allowPluginInstall: true, allowRuntime: true, reason };
}

function conflict(reason, details = undefined) {
  return {
    conflict: true,
    allowPluginInstall: true,
    allowRuntime: false,
    code: 'EXTERNAL_CONFLICT',
    reason,
    ...(details ? { details } : {}),
  };
}

function readChuanbanConfig(chuanbanDir) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(chuanbanDir, 'user', 'config.json'), 'utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config)) return { enabled: null };
    return { enabled: config.enabled === false ? false : true };
  } catch {
    return { enabled: null };
  }
}

function readDaemonMarker(chuanbanDir) {
  for (const name of ['daemon.lock', 'chuanban.lock', 'daemon.pid', 'chuanban.pid']) {
    const markerPath = path.join(chuanbanDir, name);
    let contents;
    try {
      contents = fs.readFileSync(markerPath, 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      return { unknown: true, live: false, pid: null };
    }
    let pid = null;
    if (name.endsWith('.pid')) {
      const parsed = Number(contents.trim());
      if (Number.isInteger(parsed)) pid = parsed;
    } else {
      try {
        const marker = JSON.parse(contents);
        if (Number.isInteger(marker?.pid)) pid = marker.pid;
      } catch {}
    }
    if (pid === null) return { unknown: true, live: false, pid: null };
    if (processIsAlive(pid)) return { unknown: false, live: true, pid };
  }
  return { unknown: false, live: false, pid: null };
}

export function detectExternalConflict({ homeDir, chuanbanDir, liveProbeResult = {} } = {}) {
  const patchDir = chuanbanDir ?? path.join(resolveHomeDir(homeDir ? { AG_VG_HOME: homeDir } : process.env), '.gemini', 'antigravity', 'theme-patch');
  const probe = liveProbeResult && typeof liveProbeResult === 'object' ? liveProbeResult : {};
  const foreignActive = probe.hasChuanbanFonts === true
    || probe.hasChuanbanBridge === true
    || probe.hasForeignBackdrop === true;
  if (foreignActive) return conflict('active-foreign-patch', { ...probe });

  let installed = false;
  try {
    installed = fs.statSync(patchDir).isDirectory();
  } catch (error) {
    if (error?.code !== 'ENOENT') return conflict('chuanban-installation-unknown');
  }

  if (installed) {
    const config = readChuanbanConfig(patchDir);
    if (config.enabled === null) return conflict('chuanban-config-unknown', { installed: true });
    const daemon = readDaemonMarker(patchDir);
    if (daemon.unknown) return conflict('chuanban-daemon-state-unknown', { installed: true });
    if (daemon.live) return conflict('chuanban-daemon-live', { installed: true, pid: daemon.pid });
    if (config.enabled) return conflict('chuanban-enabled', { installed: true });
    return allowed('chuanban-disabled');
  }

  if (probe.selfOwnerId === OWNER_ID) return allowed('self-owned');
  return allowed('no-external-patch');
}

export function assertNoExternalConflict(options) {
  const result = detectExternalConflict(options);
  if (!result.allowRuntime) {
    throw new ThemeError('EXTERNAL_CONFLICT', `External theme conflict: ${result.reason}`, { result });
  }
  return result;
}
