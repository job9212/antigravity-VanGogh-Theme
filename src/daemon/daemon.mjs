import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRuntimeConfig } from '../shared/config.mjs';
import { ThemeError } from '../shared/errors.mjs';
import { sanitizeForLog, resolveAntigravityUserDataDirs, resolveRuntimeStateDir } from '../shared/paths.mjs';
import { acquireDaemonLock } from './ownership.mjs';
import { detectExternalConflict } from './conflict.mjs';
import {
  readDevToolsActivePort,
  listWorkbenchTargets,
  createCdpClient,
  inspectTarget,
  injectOnce,
  teardownTarget,
} from './lifecycle.mjs';

function modificationTime(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

export function createDaemon({
  stateDir,
  bundlePath,
  configPath,
  userDataDirs,
  homeDir,
  chuanbanDir,
  pollMs = 1500,
  maxRetries = 5,
  WebSocketImpl,
  fetchImpl,
  conflictDetector = detectExternalConflict,
  onFatal,
  logger = {},
}) {
  let lock = null;
  let timer = null;
  let tickPromise = null;
  let running = false;
  let retries = 0;
  const clients = new Map();
  const injected = new Map();
  const status = {
    running: false,
    enabled: false,
    conflict: false,
    reason: 'stopped',
    targets: 0,
    retries: 0,
    backoffMs: pollMs,
    bundleMtimeMs: 0,
    configMtimeMs: 0,
    lastError: null,
  };

  function log(level, message) {
    try { logger[level]?.(sanitizeForLog(message)); } catch {}
  }

  function snapshot() {
    return { ...status };
  }

  async function closeClients(teardown = false) {
    const entries = [...clients.entries()];
    clients.clear();
    injected.clear();
    status.targets = 0;
    if (teardown) {
      for (const [, client] of entries) {
        try { await teardownTarget(client); } catch {}
      }
    }
    for (const [, client] of entries) {
      try { await client.close(); } catch (error) {
        log('warn', `Cannot close CDP client: ${error?.message || error}`);
      }
    }
  }

  function succeed(reason) {
    retries = 0;
    status.retries = 0;
    status.backoffMs = pollMs;
    status.lastError = null;
    status.reason = reason;
  }

  async function fail(error) {
    const conflict = error?.code === 'EXTERNAL_CONFLICT';
    await closeClients(conflict);
    retries += 1;
    status.retries = retries;
    status.lastError = sanitizeForLog(error?.message || error);
    status.conflict = conflict;
    const exponential = Math.min(60_000, Math.max(1, pollMs) * (2 ** Math.max(0, retries - 1)));
    status.backoffMs = Math.max(1, Math.floor(exponential * (0.5 + Math.random())));
    const terminal = conflict || retries >= maxRetries;
    if (terminal) {
      running = false;
      status.running = false;
      status.reason = conflict ? 'external-conflict' : 'error';
      if (timer) clearTimeout(timer);
      timer = null;
      lock?.release();
      lock = null;
    } else {
      status.reason = 'retrying';
    }
    log('error', status.lastError);
    if (terminal) throw error;
  }

  async function discoverTargets() {
    const targets = [];
    let lastError = null;
    for (const userDataDir of userDataDirs || []) {
      try {
        const { port } = await readDevToolsActivePort({ userDataDirs: [userDataDir] });
        const found = await listWorkbenchTargets({ port, fetchImpl });
        targets.push(...found.map((target) => ({ target, port })));
      } catch (error) {
        lastError = error;
      }
    }
    if (!targets.length && lastError) throw lastError;
    return targets;
  }

  async function performTick() {
    if (!running) return;
    let config;
    try {
      config = loadRuntimeConfig(configPath);
    } catch (error) {
      await closeClients(false);
      status.enabled = false;
      throw error;
    }
    status.enabled = config.enabled === true;
    status.bundleMtimeMs = modificationTime(bundlePath);
    status.configMtimeMs = modificationTime(configPath);
    if (!status.enabled) {
      await closeClients(true);
      status.conflict = false;
      succeed('disabled');
      return;
    }

    const filesystemConflict = await conflictDetector({ homeDir, chuanbanDir });
    if (!filesystemConflict || typeof filesystemConflict !== 'object' || Array.isArray(filesystemConflict)
      || filesystemConflict.allowRuntime !== true || filesystemConflict.conflict !== false) {
      throw new ThemeError('EXTERNAL_CONFLICT', `External theme conflict: ${filesystemConflict?.reason || 'unknown'}`);
    }

    const targets = await discoverTargets();
    const activeKeys = new Set();
    let mounted = 0;
    for (const { target, port } of targets) {
      const wsUrl = target.webSocketDebuggerUrl;
      if (typeof wsUrl !== 'string') continue;
      const key = target.id || wsUrl;
      activeKeys.add(key);
      let client = clients.get(key);
      if (!client) {
        client = createCdpClient({ wsUrl, WebSocketImpl, expectedPort: port, targetId: target.id });
        clients.set(key, client);
      }
      try {
        await client.connect();
        const inspection = await inspectTarget(client);
        const verdict = await conflictDetector({
          homeDir,
          chuanbanDir,
          liveProbeResult: { ...inspection, selfOwnerId: inspection?.selfStatus?.ownerId },
        });
        if (!verdict || typeof verdict !== 'object' || Array.isArray(verdict)
          || verdict.allowRuntime !== true || verdict.conflict !== false) {
          throw new ThemeError('EXTERNAL_CONFLICT', `External theme conflict: ${verdict?.reason || 'unknown'}`);
        }
        if (!inspection?.isTopWindow || inspection?.pageType === 'plugin' || !inspection?.hasWorkbenchAnchor) continue;
        if (inspection.disabledByUser === true || inspection.selfStatus?.disabledByUser === true) continue;
        const fingerprint = `${status.bundleMtimeMs}:${status.configMtimeMs}`;
        if (injected.get(key) === fingerprint && inspection.selfStatus?.mounted) {
          mounted += 1;
          continue;
        }
        const bundleSource = fs.readFileSync(bundlePath, 'utf8');
        await injectOnce(client, { bundleSource, config, homeDir, chuanbanDir });
        injected.set(key, fingerprint);
        mounted += 1;
      } catch (error) {
        if (error?.code !== 'EXTERNAL_CONFLICT') {
          clients.delete(key);
          injected.delete(key);
          try { await client.close(); } catch {}
        }
        throw error;
      }
    }
    for (const [key, client] of [...clients]) {
      if (activeKeys.has(key)) continue;
      clients.delete(key);
      injected.delete(key);
      try { await client.close(); } catch {}
    }
    status.targets = mounted;
    status.conflict = false;
    succeed(mounted ? 'running' : 'waiting-for-workbench');
  }

  function schedule(delay = status.backoffMs) {
    if (!running || timer) return;
    timer = setTimeout(() => {
      timer = null;
      tick().catch((error) => {
        try { onFatal?.(error); } catch {}
      }).finally(() => {
        if (running) schedule();
      });
    }, Math.max(0, delay));
  }

  function tick() {
    if (!running) return Promise.resolve(snapshot());
    if (tickPromise) return tickPromise;
    tickPromise = performTick()
      .catch(fail)
      .finally(() => { tickPromise = null; })
      .then(snapshot);
    return tickPromise;
  }

  async function start() {
    if (running) return snapshot();
    lock = acquireDaemonLock({ stateDir });
    running = true;
    status.running = true;
    status.reason = 'starting';
    status.lastError = null;
    retries = 0;
    status.retries = 0;
    await tick();
    schedule();
    return snapshot();
  }

  async function stop() {
    running = false;
    status.running = false;
    if (timer) clearTimeout(timer);
    timer = null;
    if (tickPromise) {
      try { await tickPromise; } catch {}
    }
    await closeClients(true);
    lock?.release();
    lock = null;
    status.enabled = false;
    status.conflict = false;
    status.reason = 'stopped';
    status.lastError = null;
    return snapshot();
  }

  return { start, stop, tick, getStatus: snapshot };
}

async function runFromCommandLine() {
  const stateDir = resolveRuntimeStateDir();
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const daemon = createDaemon({
    stateDir,
    bundlePath: path.join(moduleDir, '..', '..', 'dist', 'bundle.js'),
    configPath: path.join(stateDir, 'config.json'),
    userDataDirs: resolveAntigravityUserDataDirs(),
    maxRetries: Infinity,
    onFatal: (error) => {
      process.exitCode = error?.exitCode || 1;
    },
    logger: {
      warn: (message) => console.warn(message),
      error: (message) => console.error(message),
    },
  });
  const shutdown = async () => {
    await daemon.stop();
    process.exitCode = 0;
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    await daemon.start();
  } catch (error) {
    console.error(sanitizeForLog(error?.message || error));
    process.exitCode = error?.exitCode || 1;
    await daemon.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runFromCommandLine();
}
