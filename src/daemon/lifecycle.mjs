import fs from 'node:fs/promises';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';
import { sanitizeForLog } from '../shared/paths.mjs';
import { assertNoExternalConflict } from './conflict.mjs';

const LOOPBACK_HOST = '127.0.0.1';
const CHROMIUM_DEVTOOLS_PATH = /^\/devtools\/(page|browser)\/[A-Za-z0-9._-]+$/u;
const CHROMIUM_BROWSER_PATH = /^\/devtools\/browser\/[A-Za-z0-9._-]+$/u;
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function validPort(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
}

function parseActivePort(contents) {
  const lines = contents.split(/\r?\n/u);
  const portText = lines[0]?.trim();
  const secondLine = lines[1]?.trim();
  if (!portText || !secondLine) return null;
  if (!/^\d+$/u.test(portText)) throw new ThemeError('VALIDATION_FAILED', 'DevTools port is malformed');
  const port = Number(portText);
  if (!validPort(port)) throw new ThemeError('VALIDATION_FAILED', 'DevTools port is outside the valid range');
  if (secondLine === LOOPBACK_HOST) return { port, host: LOOPBACK_HOST };
  if (CHROMIUM_BROWSER_PATH.test(secondLine)) return { port, host: LOOPBACK_HOST };
  throw new ThemeError('VALIDATION_FAILED', 'DevTools host must be strict 127.0.0.1 loopback or a Chromium browser path');
}

export async function readDevToolsActivePort({ userDataDirs, retries = 5, retryDelayMs = 100 }) {
  const attempts = Math.max(1, Number.isInteger(retries) ? retries : 5);
  for (const userDataDir of userDataDirs || []) {
    const filePath = path.join(userDataDir, 'DevToolsActivePort');
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const contents = await fs.readFile(filePath, 'utf8');
        const parsed = parseActivePort(contents);
        if (parsed) return parsed;
      } catch (error) {
        if (error instanceof ThemeError) throw error;
        if (error?.code !== 'ENOENT') {
          throw new ThemeError('VALIDATION_FAILED', 'Cannot read DevTools active-port metadata');
        }
      }
      if (attempt + 1 < attempts) await sleep(Math.max(0, retryDelayMs));
    }
  }
  throw new ThemeError('TIMEOUT', 'Timed out waiting for complete DevTools active-port metadata');
}

const ALLOWED_WORKBENCH_FILENAMES = new Set([
  'workbench.html',
  'jetski.html',
  'antigravity.html',
]);

const ALLOWED_LOOPBACK_SPA_ROUTES = [
  /^\/$/u,
  /^\/(?:home|new)\/?$/u,
  /^\/c\/[a-z0-9._-]+\/?$/iu,
  /^\/(?:settings|plugins|automations|marketplace|workflows|schedules)(?:\/[a-z0-9._-]+)*\/?$/iu,
];

function isWorkbenchTarget(target) {
  if (!target || target.type !== 'page' || typeof target.url !== 'string') return false;
  let parsed;
  try { parsed = new URL(target.url); } catch { return false; }
  if (parsed.username || parsed.password) return false;
  const pathname = parsed.pathname.toLowerCase();
  const fullPath = `${pathname}${parsed.search.toLowerCase()}${parsed.hash.toLowerCase()}`;
  if (/(?:^|[/?#&_\s-])(?:plugin|swarm|subframe)(?:$|[/?#&_\s-])/u.test(fullPath)) return false;
  const segments = pathname.split('/').filter(Boolean);
  const filename = segments.length > 0 ? segments[segments.length - 1] : '';
  const hasAllowedFilename = ALLOWED_WORKBENCH_FILENAMES.has(filename);
  if (parsed.protocol === 'vscode-file:') {
    return parsed.hostname === 'vscode-app' && hasAllowedFilename;
  }
  if (parsed.protocol === 'file:') {
    return hasAllowedFilename;
  }
  if (parsed.protocol === 'http:') {
    if (parsed.hostname !== LOOPBACK_HOST) return false;
    if (hasAllowedFilename) return true;
    return ALLOWED_LOOPBACK_SPA_ROUTES.some((pattern) => pattern.test(pathname));
  }
  return false;
}

export async function listWorkbenchTargets({ port, fetchImpl = globalThis.fetch, timeoutMs = 3000 }) {
  if (!validPort(port)) throw new ThemeError('VALIDATION_FAILED', 'CDP discovery requires a valid port');
  if (typeof fetchImpl !== 'function') throw new ThemeError('UNSUPPORTED_ENV', 'Native fetch is unavailable');
  try {
    const response = await fetchImpl(`http://127.0.0.1:${port}/json/list`, {
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response?.ok) throw new ThemeError('UNEXPECTED', 'CDP target discovery returned an HTTP error');
    if (typeof response.url === 'string' && response.url
      && !response.url.startsWith(`http://127.0.0.1:${port}/`)) {
      throw new ThemeError('VALIDATION_FAILED', 'CDP target discovery redirected outside the loopback endpoint');
    }
    const targets = await response.json();
    if (!Array.isArray(targets)) throw new ThemeError('VALIDATION_FAILED', 'CDP target discovery returned malformed data');
    return targets.filter(isWorkbenchTarget);
  } catch (error) {
    if (error instanceof ThemeError) throw error;
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new ThemeError('TIMEOUT', 'CDP target discovery timed out');
    }
    throw new ThemeError('UNEXPECTED', `CDP target discovery failed: ${sanitizeForLog(error?.message || error)}`);
  }
}

function messageBytes(data) {
  if (typeof data === 'string') return Buffer.byteLength(data);
  if (Buffer.isBuffer(data)) return data.byteLength;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  return null;
}

export function createCdpClient({
  wsUrl,
  WebSocketImpl = globalThis.WebSocket,
  requestTimeoutMs = 5000,
  connectTimeoutMs = 5000,
  closeTimeoutMs = 2000,
  expectedPort,
  targetId,
  expectedTargetId,
  maxPending = 64,
  maxMessageBytes = 16 * 1024 * 1024,
}) {
  let parsedUrl;
  try {
    parsedUrl = new URL(wsUrl);
  } catch {
    throw new ThemeError('VALIDATION_FAILED', 'CDP websocket URL is invalid');
  }
  const expectedId = targetId ?? expectedTargetId;
  const pathId = parsedUrl.pathname.split('/').at(-1);
  if (parsedUrl.protocol !== 'ws:' || parsedUrl.hostname !== LOOPBACK_HOST
    || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash
    || !CHROMIUM_DEVTOOLS_PATH.test(parsedUrl.pathname)
    || (expectedPort !== undefined && Number(parsedUrl.port) !== expectedPort)
    || (expectedId !== undefined && pathId !== String(expectedId))) {
    throw new ThemeError('VALIDATION_FAILED', 'CDP websocket URL violates the strict loopback target boundary');
  }
  if (typeof WebSocketImpl !== 'function') throw new ThemeError('UNSUPPORTED_ENV', 'Native WebSocket is unavailable');
  if (!Number.isInteger(maxPending) || maxPending < 1 || !Number.isInteger(maxMessageBytes) || maxMessageBytes < 1
    || !Number.isInteger(connectTimeoutMs) || connectTimeoutMs < 1
    || !Number.isInteger(closeTimeoutMs) || closeTimeoutMs < 1) {
    throw new ThemeError('VALIDATION_FAILED', 'CDP client limits must be positive integers');
  }

  let socket = null;
  let connected = false;
  let connecting = null;
  let connectSettlement = null;
  let closePromise = null;
  let closeResolve = null;
  let connectTimer = null;
  let closeTimer = null;
  let terminalError = null;
  let nextId = 1;
  const pending = new Map();

  function redact(value) {
    const withoutUrls = String(value).replace(/wss?:\/\/[^\s<>"']+/giu, '<cdp>');
    return sanitizeForLog(withoutUrls).replaceAll(wsUrl, '<cdp>');
  }

  function terminate(error, closeSocket = false) {
    if (!terminalError) terminalError = error;
    const reason = terminalError;
    connected = false;
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = null;
    if (connectSettlement) {
      connectSettlement.reject(reason);
      connectSettlement = null;
      connecting = null;
    }
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(reason);
    }
    pending.clear();
    if (closeSocket && socket && socket.readyState < 2) {
      try { socket.close(); } catch {}
    }
  }

  function onOpen() {
    connected = true;
    terminalError = null;
    if (connectSettlement) {
      connectSettlement.resolve();
      connectSettlement = null;
    }
    connecting = null;
  }

  function onMessage(event) {
    const bytes = messageBytes(event.data);
    if (bytes === null || bytes > maxMessageBytes) {
      terminate(new ThemeError('VALIDATION_FAILED', 'CDP message exceeds the configured size limit or has an unsupported type'), true);
      return;
    }
    let message;
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
    } catch {
      terminate(new ThemeError('VALIDATION_FAILED', 'CDP message is not valid JSON'), true);
      return;
    }
    if (!message || typeof message !== 'object' || !Number.isInteger(message.id)) return;
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) {
      request.reject(new ThemeError('UNEXPECTED', `CDP request failed: ${redact(message.error.message || 'protocol error')}`));
    } else {
      request.resolve(message.result);
    }
  }

  function onError(event) {
    const detail = event?.error?.message || event?.message || 'socket error';
    terminate(new ThemeError('UNEXPECTED', `CDP socket error: ${redact(detail)}`), true);
  }

  function onClose() {
    terminate(terminalError || new ThemeError('UNEXPECTED', 'CDP socket closed'));
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = null;
    if (closeResolve) {
      closeResolve();
      closeResolve = null;
    }
  }

  function connect() {
    if (connected) return Promise.resolve();
    if (connecting) return connecting;
    closePromise = null;
    terminalError = null;
    connecting = new Promise((resolve, reject) => {
      connectSettlement = { resolve, reject };
      try {
        socket = new WebSocketImpl(wsUrl);
        socket.addEventListener('open', onOpen);
        socket.addEventListener('message', onMessage);
        socket.addEventListener('error', onError);
        socket.addEventListener('close', onClose);
      } catch (error) {
        terminate(new ThemeError('UNEXPECTED', `Cannot create CDP socket: ${redact(error?.message || error)}`));
      }
    });
    connectTimer = setTimeout(() => {
      terminate(new ThemeError('TIMEOUT', 'CDP socket connection timed out'), true);
    }, connectTimeoutMs);
    return connecting;
  }

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!connected || !socket || socket.readyState !== 1) {
        reject(terminalError || new ThemeError('UNEXPECTED', 'CDP client is not connected'));
        return;
      }
      if (typeof method !== 'string' || !method) {
        reject(new ThemeError('VALIDATION_FAILED', 'CDP method must be a non-empty string'));
        return;
      }
      if (pending.size >= maxPending) {
        reject(new ThemeError('VALIDATION_FAILED', 'CDP pending-request limit reached'));
        return;
      }
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        terminate(new ThemeError('TIMEOUT', `CDP request timed out: ${redact(method)}`), true);
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(new ThemeError('UNEXPECTED', `Cannot send CDP request: ${redact(error?.message || error)}`));
      }
    });
  }

  async function evaluate(expression, opts = {}) {
    const response = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      ...opts,
    });
    if (response?.exceptionDetails) {
      const detail = response.exceptionDetails.exception?.description
        || response.exceptionDetails.text
        || 'evaluation failed';
      throw new ThemeError('UNEXPECTED', `CDP evaluation failed: ${redact(detail)}`);
    }
    return response?.result?.value;
  }

  function close() {
    if (closePromise) return closePromise;
    if (!socket || socket.readyState === 3) {
      terminate(terminalError || new ThemeError('UNEXPECTED', 'CDP client closed'));
      return Promise.resolve();
    }
    closePromise = new Promise((resolve) => {
      closeResolve = resolve;
    });
    terminate(new ThemeError('UNEXPECTED', 'CDP client closed'));
    closeTimer = setTimeout(onClose, closeTimeoutMs);
    try {
      socket.close();
    } catch {
      onClose();
    }
    return closePromise;
  }

  return { connect, send, evaluate, close };
}

const INSPECTION_EXPRESSION = `(() => {
  const doc = globalThis.document;
  const win = globalThis.window;
  if (!doc || !win) return { isTopWindow: false, pageType: null, hasWorkbenchAnchor: false, hasChuanbanFonts: false, hasChuanbanBridge: false, hasForeignBackdrop: false, selfStatus: null, disabledByUser: false };
  let selfStatus = null;
  let savedPreferences = null;
  try { selfStatus = win.__ag_vg_runtime?.getStatus?.() || null; } catch {}
  try {
    const parsed = JSON.parse(win.localStorage.getItem('ag_vg_runtime_prefs') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) savedPreferences = parsed;
  } catch {}
  const enabled = (selector) => Array.from(doc.querySelectorAll(selector)).some((node) => !node.disabled && !node.hasAttribute('disabled'));
  const disabledByUser = selfStatus?.disabledByUser === true || savedPreferences?.enabled === false;
  return {
    isTopWindow: win.top === win,
    pageType: doc.documentElement?.getAttribute('data-ag-page-type') || null,
    hasWorkbenchAnchor: Boolean(doc.querySelector('[data-main-content-body]') || doc.querySelector('[data-testid="conversation-list-sidebar"]') || doc.querySelector('.agy-titlebar')),
    hasChuanbanFonts: enabled('#ag-custom-fonts'),
    hasChuanbanBridge: enabled('#ag-theme-bridge-vars') || Boolean(win.__chuanban || win.__chuanbanBridge || win.__ag_chuanban || win.__agCustomFontsBridge),
    hasForeignBackdrop: Boolean(doc.querySelector('#ag-almond-backdrop')),
    selfStatus: selfStatus ? { ...selfStatus, disabledByUser } : null,
    disabledByUser,
  };
})()`;

export async function inspectTarget(client) {
  return client.evaluate(INSPECTION_EXPRESSION);
}

export async function injectOnce(client, { bundleSource, config, homeDir, chuanbanDir, inspection: precomputedInspection }) {
  const inspection = precomputedInspection ?? await inspectTarget(client);
  assertNoExternalConflict({
    homeDir,
    chuanbanDir,
    liveProbeResult: { ...inspection, selfOwnerId: inspection?.selfStatus?.ownerId },
  });
  if (!inspection || inspection.isTopWindow !== true || inspection.pageType === 'plugin'
    || inspection.hasWorkbenchAnchor !== true) {
    throw new ThemeError('VALIDATION_FAILED', 'CDP target failed workbench admission; no page changes were made');
  }
  if (inspection.disabledByUser === true || inspection.selfStatus?.disabledByUser === true) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime was disabled by the user in this page; no page changes were made');
  }
  const serializedConfig = JSON.stringify(config);
  const expression = `(() => {
  try {
    let prev = {};
    try { prev = JSON.parse(window.localStorage.getItem('ag_vg_runtime_prefs') || '{}') || {}; } catch {}
    const next = ${serializedConfig};
    const merged = prev.proseFont && !next.proseFont ? { ...next, proseFont: prev.proseFont } : next;
    window.localStorage.setItem('ag_vg_runtime_prefs', JSON.stringify(merged));
  } catch {}
  ${bundleSource}
  return window.__ag_vg_runtime?.getStatus?.() ?? null;
})()`;
  const status = await client.evaluate(expression);
  if (!status || status.mounted !== true) {
    throw new ThemeError('INSTALL_FAILED', 'Runtime injection did not reach a mounted state', { status });
  }
  return status;
}

export async function updateConfigOnce(client, config) {
  const serializedConfig = JSON.stringify(config);
  const expression = `(() => {
  let prev = {};
  try { prev = JSON.parse(window.localStorage.getItem('ag_vg_runtime_prefs') || '{}') || {}; } catch {}
  const base = ${serializedConfig};
  const next = prev.proseFont && !base.proseFont ? { ...base, proseFont: prev.proseFont } : base;
  try { window.localStorage.setItem('ag_vg_runtime_prefs', JSON.stringify(next)); } catch {}
  if (typeof window.__ag_vg_runtime?.update === 'function') {
    return window.__ag_vg_runtime.update(next);
  }
  return null;
})()`;
  return client.evaluate(expression);
}

export async function teardownTarget(client) {
  return client.evaluate('(() => { window.__ag_vg_runtime?.dispose?.(); return { disposed: true }; })()');
}
