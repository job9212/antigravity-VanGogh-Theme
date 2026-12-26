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
  updateConfigOnce,
  teardownTarget,
} from './lifecycle.mjs';

function fileFingerprint(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return { mtimeMs: stat.mtimeMs, key: `${stat.mtimeMs}:${stat.size}` };
  } catch {
    return { mtimeMs: 0, key: '0:0' };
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
  watchFiles = false,
  WebSocketImpl,
  fetchImpl,
  conflictDetector = detectExternalConflict,
  onFatal,
  logger = {},
}) {
  let lock = null;
  let timer = null;
  let wakeTimer = null;
  let tickPromise = null;
  let running = false;
  let retries = 0;
  let cachedBundleKey = null;
  let cachedBundleSource = null;
  const watchers = [];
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

  function closeWatchers() {
    if (wakeTimer) {
      clearTimeout(wakeTimer);
      wakeTimer = null;
    }
    for (const watcher of watchers.splice(0)) {
      try { watcher.close(); } catch {}
    }
  }

  function triggerFastWake() {
    if (!running || wakeTimer) return;
    wakeTimer = setTimeout(() => {
      wakeTimer = null;
      if (!running) return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      tick().catch((error) => {
        try { onFatal?.(error); } catch {}
      }).finally(() => {
        if (running) schedule();
      });
    }, 120);
    wakeTimer.unref?.();
  }

  function startWatchers() {
    if (!watchFiles || watchers.length > 0) return;
    const dirs = new Set([
      ...(userDataDirs || []),
      configPath ? path.dirname(path.resolve(configPath)) : null,
      bundlePath ? path.dirname(path.resolve(bundlePath)) : null,
    ].filter(Boolean));
    const interesting = new Set([
      'DevToolsActivePort',
      configPath ? path.basename(configPath) : '',
      bundlePath ? path.basename(bundlePath) : '',
    ]);
    for (const dir of dirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        const watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
          if (!filename || interesting.has(String(filename))) triggerFastWake();
        });
        watcher.on('error', () => {});
        watchers.push(watcher);
      } catch {}
    }
  }

  function readBundleCached(bundleKey) {
    if (cachedBundleKey === bundleKey && cachedBundleSource !== null) return cachedBundleSource;
    const source = fs.readFileSync(bundlePath, 'utf8');
    cachedBundleKey = bundleKey;
    cachedBundleSource = source;
    return source;
  }

  async function closeClients(teardown = false) {
    const entries = [...clients.entries()];
    clients.clear();
    injected.clear();
    status.targets = 0;
    if (teardown) {
      await Promise.all(entries.map(async ([, client]) => {
        try { await teardownTarget(client); } catch {}
      }));
    }
    await Promise.all(entries.map(async ([, client]) => {
      try { await client.close(); } catch (error) {
        log('warn', `Cannot close CDP client: ${error?.message || error}`);
      }
    }));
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
    const capMs = error?.code === 'TIMEOUT' ? Math.max(pollMs, 5_000) : 60_000;
    const exponential = Math.min(capMs, Math.max(1, pollMs) * (2 ** Math.max(0, retries - 1)));
    status.backoffMs = Math.max(1, Math.floor(exponential * (0.5 + Math.random())));
    const terminal = conflict || retries >= maxRetries;
    if (terminal) {
      running = false;
      status.running = false;
      status.reason = conflict ? 'external-conflict' : 'error';
      if (timer) clearTimeout(timer);
      timer = null;
      closeWatchers();
      lock?.release();
      lock = null;
    } else {
      status.reason = 'retrying';
    }
    log('error', status.lastError);
    if (terminal) throw error;
  }

  async function discoverTargets() {
    const dirs = userDataDirs || [];
    if (!dirs.length) return [];
    const results = await Promise.all(dirs.map(async (userDataDir) => {
      try {
        const { port } = await readDevToolsActivePort({ userDataDirs: [userDataDir] });
        const found = await listWorkbenchTargets({ port, fetchImpl });
        return { targets: found.map((target) => ({ target, port })), error: null };
      } catch (error) {
        return { targets: [], error };
      }
    }));
    const targets = [];
    let lastError = null;
    for (const entry of results) {
      if (entry.targets.length) targets.push(...entry.targets);
      if (entry.error) lastError = entry.error;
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
    const bundleInfo = fileFingerprint(bundlePath);
    const configInfo = fileFingerprint(configPath);
    const configKey = `${configInfo.key}:${JSON.stringify(config)}`;
    status.bundleMtimeMs = bundleInfo.mtimeMs;
    status.configMtimeMs = configInfo.mtimeMs;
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
    const targetJobs = targets.map(async ({ target, port }) => {
      const wsUrl = target.webSocketDebuggerUrl;
      if (typeof wsUrl !== 'string') return false;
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
        if (!inspection?.isTopWindow || inspection?.pageType === 'plugin' || !inspection?.hasWorkbenchAnchor) return false;
        if (inspection.disabledByUser === true || inspection.selfStatus?.disabledByUser === true) return false;
        const prev = injected.get(key);
        if (prev && prev.bundleKey === bundleInfo.key && prev.configKey === configKey && inspection.selfStatus?.mounted) {
          return true;
        }
        if (prev && prev.bundleKey === bundleInfo.key && inspection.selfStatus?.mounted) {
          const updated = await updateConfigOnce(client, config);
          if (updated && updated.mounted === true) {
            injected.set(key, { bundleKey: bundleInfo.key, configKey });
            return true;
          }
        }
        const bundleSource = readBundleCached(bundleInfo.key);
        await injectOnce(client, { bundleSource, config, homeDir, chuanbanDir, inspection });
        injected.set(key, { bundleKey: bundleInfo.key, configKey });
        return true;
      } catch (error) {
        if (error?.code !== 'EXTERNAL_CONFLICT') {
          clients.delete(key);
          injected.delete(key);
          try { await client.close(); } catch {}
        }
        throw error;
      }
    });
    const settled = await Promise.allSettled(targetJobs);
    let firstConflict = null;
    let firstError = null;
    let succeededTargets = 0;
    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        succeededTargets += 1;
        if (outcome.value) mounted += 1;
      } else {
        const err = outcome.reason;
        if (err?.code === 'EXTERNAL_CONFLICT' && !firstConflict) firstConflict = err;
        else if (!firstError) firstError = err;
      }
    }
    if (firstConflict) throw firstConflict;
    if (firstError && succeededTargets === 0) throw firstError;
    if (firstError) log('warn', `Isolated CDP target error: ${firstError?.message || firstError}`);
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
    startWatchers();
    await tick();
    schedule();
    return snapshot();
  }

  async function stop() {
    running = false;
    status.running = false;
    if (timer) clearTimeout(timer);
    timer = null;
    closeWatchers();
    if (tickPromise) {
      try { await tickPromise; } catch {}
    }
    await closeClients(true);
    cachedBundleKey = null;
    cachedBundleSource = null;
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
    watchFiles: true,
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
