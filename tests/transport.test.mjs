import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RUNTIME_CONFIG } from '../src/shared/config.mjs';
import { EXIT_CODES } from '../src/shared/errors.mjs';
import {
  acquireDaemonLock,
  readDaemonLock,
  OWNER_ID,
} from '../src/daemon/ownership.mjs';
import {
  readDevToolsActivePort,
  listWorkbenchTargets,
  createCdpClient,
  inspectTarget,
  injectOnce,
  teardownTarget,
} from '../src/daemon/lifecycle.mjs';
import { createDaemon } from '../src/daemon/daemon.mjs';
import { detectExternalConflict } from '../src/daemon/conflict.mjs';

class MockWebSocket extends EventTarget {
  static instances = [];

  constructor(url) {
    super();
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    MockWebSocket.instances.push(this);
  }

  send(data) {
    this.sent.push(data);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  message(data) {
    const event = new Event('message');
    Object.defineProperty(event, 'data', { value: data });
    this.dispatchEvent(event);
  }

  reply(id, result = {}) {
    this.message(JSON.stringify({ id, result }));
  }

  fail(message = 'socket failed') {
    const event = new Event('error');
    Object.defineProperty(event, 'message', { value: message });
    Object.defineProperty(event, 'error', { value: new Error(message) });
    this.dispatchEvent(event);
  }

  finish() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }

  close() {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    queueMicrotask(() => this.finish());
  }
}

class AutoWebSocket extends MockWebSocket {
  static inspection = {
    isTopWindow: true,
    pageType: 'workbench',
    hasWorkbenchAnchor: true,
    hasChuanbanFonts: false,
    hasChuanbanBridge: false,
    hasForeignBackdrop: false,
    selfStatus: null,
    disabledByUser: false,
  };

  constructor(url) {
    super(url);
    queueMicrotask(() => this.open());
  }

  send(data) {
    super.send(data);
    const request = JSON.parse(data);
    if (request.method !== 'Runtime.evaluate') return;
    const expression = request.params.expression;
    if (expression.includes('hasWorkbenchAnchor')) this.reply(request.id, { result: { value: AutoWebSocket.inspection } });
    else if (expression.includes('__ag_vg_runtime?.dispose')) this.reply(request.id, { result: { value: { disposed: true } } });
    else this.reply(request.id, { result: { value: { mounted: true } } });
  }
}

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-transport-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

async function connectedClient(options = {}) {
  MockWebSocket.instances = [];
  const client = createCdpClient({
    wsUrl: 'ws://127.0.0.1:9222/devtools/page/one',
    WebSocketImpl: MockWebSocket,
    ...options,
  });
  const connecting = client.connect();
  const socket = MockWebSocket.instances[0];
  socket.open();
  await connecting;
  return { client, socket };
}

test('daemon lock acquisition is atomic and release is idempotent', (t) => {
  const stateDir = temporaryDirectory(t);
  const lock = acquireDaemonLock({ stateDir });
  assert.equal(readDaemonLock({ stateDir }).locked, true);
  assert.equal(readDaemonLock({ stateDir }).stale, false);
  assert.equal(readDaemonLock({ stateDir }).pid, process.pid);
  assert.equal(readDaemonLock({ stateDir }).ownerId, OWNER_ID);
  assert.throws(
    () => acquireDaemonLock({ stateDir }),
    (error) => error.code === 'OWNERSHIP_MISMATCH' && error.exitCode === EXIT_CODES.OWNERSHIP_MISMATCH,
  );
  lock.release();
  lock.release();
  assert.equal(readDaemonLock({ stateDir }).locked, false);
});

test('a dead process lock is cleaned and replaced', (t) => {
  const stateDir = temporaryDirectory(t);
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'daemon.lock'), JSON.stringify({
    ownerId: OWNER_ID,
    pid: 4294967295,
    startedAt: new Date().toISOString(),
  }));
  assert.equal(readDaemonLock({ stateDir }).stale, true);
  const lock = acquireDaemonLock({ stateDir });
  assert.equal(readDaemonLock({ stateDir }).pid, process.pid);
  lock.release();
});

test('release never removes a replacement lock owned by another pid', (t) => {
  const stateDir = temporaryDirectory(t);
  const lock = acquireDaemonLock({ stateDir });
  fs.writeFileSync(path.join(stateDir, 'daemon.lock'), JSON.stringify({
    ownerId: OWNER_ID,
    pid: process.pid + 1,
    startedAt: new Date().toISOString(),
  }));
  lock.release();
  assert.equal(fs.existsSync(path.join(stateDir, 'daemon.lock')), true);
});

test('DevToolsActivePort accepts only numeric ports and loopback hosts', async (t) => {
  const userDataDir = temporaryDirectory(t);
  const activePort = path.join(userDataDir, 'DevToolsActivePort');
  fs.writeFileSync(activePort, '9222\n127.0.0.1\n');
  assert.deepEqual(
    await readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 1, retryDelayMs: 0 }),
    { port: 9222, host: '127.0.0.1' },
  );
  fs.writeFileSync(activePort, '9222\nlocalhost\n');
  await assert.rejects(
    readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 1, retryDelayMs: 0 }),
    (error) => error.code === 'VALIDATION_FAILED',
  );
  fs.writeFileSync(activePort, '55433\n/devtools/browser/11111111-2222-3333-4444-555555555555\n');
  assert.deepEqual(
    await readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 1, retryDelayMs: 0 }),
    { port: 55433, host: '127.0.0.1' },
  );
  for (const host of ['0.0.0.0', '192.168.1.2', '::1', 'http://127.0.0.1', 'example.com']) {
    fs.writeFileSync(activePort, `9222\n${host}\n`);
    await assert.rejects(
      readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 1, retryDelayMs: 0 }),
      (error) => error.code === 'VALIDATION_FAILED',
    );
  }
  for (const port of ['0', '65536', '-1', '9.2', 'port']) {
    fs.writeFileSync(activePort, `${port}\n127.0.0.1\n`);
    await assert.rejects(readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 1, retryDelayMs: 0 }));
  }
});

test('DevToolsActivePort waits for a half-written file and bounds missing files', async (t) => {
  const userDataDir = temporaryDirectory(t);
  const activePort = path.join(userDataDir, 'DevToolsActivePort');
  fs.writeFileSync(activePort, '9222\n');
  const timer = setTimeout(() => fs.writeFileSync(activePort, '9222\n127.0.0.1\n'), 15);
  t.after(() => clearTimeout(timer));
  const result = await readDevToolsActivePort({ userDataDirs: [userDataDir], retries: 5, retryDelayMs: 10 });
  assert.equal(result.port, 9222);
  await assert.rejects(
    readDevToolsActivePort({ userDataDirs: [path.join(userDataDir, 'missing')], retries: 2, retryDelayMs: 1 }),
    (error) => error.code === 'TIMEOUT' && error.exitCode === EXIT_CODES.TIMEOUT,
  );
});

test('workbench discovery uses the loopback endpoint and strictly filters targets', async (t) => {
  const targets = [
    { id: 'workbench', type: 'page', title: 'Antigravity', url: 'vscode-file://vscode-app/workbench.html', webSocketDebuggerUrl: 'ws://127.0.0.1/devtools/page/workbench' },
    { id: 'agy-chat', type: 'page', title: 'Chat - Antigravity', url: 'http://127.0.0.1:55435/c/0dd456d4-a74c-4cf4-96a5-06722150293f?project=abc', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/agy-chat' },
    { id: 'agy-home', type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:55435/home', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/agy-home' },
    { id: 'data-splash', type: 'page', title: '', url: 'data:text/html,<html></html>' },
    { id: 'title', type: 'page', title: 'My Workbench', url: 'http://127.0.0.1/editor' },
    { id: 'worker', type: 'worker', title: 'Antigravity', url: 'vscode-file://workbench.html' },
    { id: 'devtools', type: 'page', title: 'Antigravity', url: 'devtools://devtools/bundled/inspector.html' },
    { id: 'extension', type: 'page', title: 'Antigravity', url: 'chrome-extension://abc/workbench.html' },
    { id: 'blank', type: 'page', title: 'Antigravity', url: 'about:blank' },
    { id: 'plugin', type: 'page', title: 'Antigravity plugin iframe', url: 'http://127.0.0.1/plugin/frame' },
    { id: 'swarm', type: 'page', title: 'swarm subframe', url: 'http://127.0.0.1/workbench' },
    { id: 'untrusted-https', type: 'page', title: 'Antigravity', url: 'https://evil.example/antigravity/workbench.html' },
    { id: 'wrong-vscode-host', type: 'page', title: 'Antigravity', url: 'vscode-file://other-host/workbench.html' },
    { id: 'credentialed', type: 'page', title: 'Antigravity', url: 'http://user:pass@127.0.0.1/workbench.html' },
    { id: 'workbench-preview', type: 'page', title: 'Antigravity', url: 'vscode-file://vscode-app/workbench-preview.html' },
    { id: 'workbench-other', type: 'page', title: 'Antigravity', url: 'http://127.0.0.1/workbenchOther.html' },
    { id: 'plugin-workbench', type: 'page', title: 'Antigravity', url: 'vscode-file://vscode-app/plugin/workbench.html' },
    { id: 'other', type: 'page', title: 'Search', url: 'https://example.com' },
  ];
  let request;
  const result = await listWorkbenchTargets({
    port: 9222,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, url, json: async () => targets };
    },
  });
  assert.equal(request.url, 'http://127.0.0.1:9222/json/list');
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(request.options.redirect, 'error');
  assert.deepEqual(result.map((target) => target.id), ['workbench', 'agy-chat', 'agy-home']);
});

test('workbench discovery rejects redirected response URLs', async () => {
  await assert.rejects(
    listWorkbenchTargets({
      port: 9222,
      fetchImpl: async () => ({
        ok: true,
        url: 'https://example.com/json/list',
        json: async () => [],
      }),
    }),
    (error) => error.code === 'VALIDATION_FAILED',
  );
});

test('CDP rejects non-loopback websocket hosts before constructing a socket', (t) => {
  for (const host of ['0.0.0.0', '192.168.1.2', 'example.com', '[::1]']) {
    MockWebSocket.instances = [];
    assert.throws(
      () => createCdpClient({ wsUrl: `ws://${host}:9222/devtools/page/one`, WebSocketImpl: MockWebSocket }),
      (error) => error.code === 'VALIDATION_FAILED' && !error.message.includes('devtools/page'),
    );
    assert.equal(MockWebSocket.instances.length, 0);
  }
});

test('CDP enforces exact loopback websocket alignment and Chromium target paths', () => {
  const invalidUrls = [
    'wss://127.0.0.1:9222/devtools/page/one',
    'ws://localhost:9222/devtools/page/one',
    'ws://user@127.0.0.1:9222/devtools/page/one',
    'ws://127.0.0.1:9222/devtools/page/one?query=1',
    'ws://127.0.0.1:9222/devtools/page/one#hash',
    'ws://127.0.0.1:9222/devtools/worker/one',
    'ws://127.0.0.1:9222/devtools/page/one/extra',
    'ws://127.0.0.1:9223/devtools/page/one',
    'ws://127.0.0.1:9222/devtools/page/two',
  ];
  for (const wsUrl of invalidUrls) {
    MockWebSocket.instances = [];
    assert.throws(
      () => createCdpClient({
        wsUrl,
        expectedPort: 9222,
        targetId: 'one',
        WebSocketImpl: MockWebSocket,
      }),
      (error) => error.code === 'VALIDATION_FAILED' && !error.message.includes(wsUrl),
    );
    assert.equal(MockWebSocket.instances.length, 0);
  }
  assert.doesNotThrow(() => createCdpClient({
    wsUrl: 'ws://127.0.0.1:9222/devtools/page/one',
    expectedPort: 9222,
    targetId: 'one',
    WebSocketImpl: MockWebSocket,
  }));
});

test('CDP connect and close operations have bounded timeouts', async () => {
  MockWebSocket.instances = [];
  const connectingClient = createCdpClient({
    wsUrl: 'ws://127.0.0.1:9222/devtools/page/one',
    WebSocketImpl: MockWebSocket,
    connectTimeoutMs: 10,
  });
  await assert.rejects(
    Promise.race([
      connectingClient.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('connect hung')), 100)),
    ]),
    (error) => error.code === 'TIMEOUT' && error.exitCode === EXIT_CODES.TIMEOUT,
  );

  const { client, socket } = await connectedClient({ closeTimeoutMs: 10 });
  socket.close = () => { socket.readyState = 2; };
  await Promise.race([
    client.close(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('close hung')), 100)),
  ]);
});

test('CDP sends requests, resolves matching responses, and evaluates values', async (t) => {
  const { client, socket } = await connectedClient();
  t.after(() => client.close());
  const pending = client.send('Runtime.enable', { value: 1 });
  const request = JSON.parse(socket.sent[0]);
  assert.deepEqual(request, { id: 1, method: 'Runtime.enable', params: { value: 1 } });
  socket.reply(request.id, { enabled: true });
  assert.deepEqual(await pending, { enabled: true });
  const evaluating = client.evaluate('Promise.resolve(42)', { timeout: 100 });
  const evaluateRequest = JSON.parse(socket.sent[1]);
  assert.equal(evaluateRequest.method, 'Runtime.evaluate');
  assert.equal(evaluateRequest.params.expression, 'Promise.resolve(42)');
  assert.equal(evaluateRequest.params.awaitPromise, true);
  assert.equal(evaluateRequest.params.returnByValue, true);
  assert.equal(evaluateRequest.params.timeout, 100);
  socket.reply(evaluateRequest.id, { result: { type: 'number', value: 42 } });
  assert.equal(await evaluating, 42);
});

test('CDP protocol errors reject their request', async (t) => {
  const { client, socket } = await connectedClient();
  t.after(() => client.close());
  const pending = client.send('Bad.method');
  socket.message(JSON.stringify({ id: 1, error: { message: 'unknown method' } }));
  await assert.rejects(pending, /unknown method/);
});

test('request timeout uses the shared timeout exit code', async (t) => {
  const { client } = await connectedClient({ requestTimeoutMs: 15 });
  await assert.rejects(
    client.send('Runtime.slow'),
    (error) => error.code === 'TIMEOUT' && error.exitCode === EXIT_CODES.TIMEOUT,
  );
  await client.close();
});

test('pending request capacity is enforced', async (t) => {
  const { client } = await connectedClient({ maxPending: 1 });
  t.after(() => client.close());
  const first = client.send('Runtime.first');
  await assert.rejects(client.send('Runtime.second'), (error) => error.code === 'VALIDATION_FAILED');
  MockWebSocket.instances[0].reply(1);
  await first;
});

test('oversized and malformed messages fail closed', async (t) => {
  const { client, socket } = await connectedClient({ maxMessageBytes: 64 });
  t.after(() => client.close());
  const pending = client.send('Runtime.first');
  socket.message(JSON.stringify({ id: 1, result: { value: 'x'.repeat(100) } }));
  await assert.rejects(pending, (error) => error.code === 'VALIDATION_FAILED');

  const second = connectedClient();
  const other = await second;
  t.after(() => other.client.close());
  const waiting = other.client.send('Runtime.second');
  other.socket.message('{broken');
  await assert.rejects(waiting, (error) => error.code === 'VALIDATION_FAILED');
});

test('consecutive error and close events reject all pending requests once', async (t) => {
  const { client, socket } = await connectedClient();
  const first = client.send('Runtime.first');
  const second = client.send('Runtime.second');
  const firstAssertion = assert.rejects(first, /socket failed/);
  const secondAssertion = assert.rejects(second, /socket failed/);
  socket.fail('socket failed');
  socket.finish();
  socket.fail('socket failed again');
  socket.finish();
  await Promise.all([firstAssertion, secondAssertion]);
  await client.close();
  await client.close();
});

test('transport errors redact websocket URLs and home paths', async (t) => {
  const { client, socket } = await connectedClient();
  const pending = client.send('Runtime.first');
  const secretUrl = 'ws://127.0.0.1:9222/devtools/page/private-token';
  socket.fail(`cannot open ${secretUrl} from ${os.homedir()}`);
  await assert.rejects(pending, (error) => {
    assert.ok(!error.message.includes(secretUrl));
    assert.ok(!error.message.includes(os.homedir()));
    assert.ok(!error.message.includes('devtools/page'));
    assert.match(error.message, /<home>/);
    return true;
  });
  socket.finish();
  await client.close();
});

test('inspection, guarded injection, and teardown use read-only admission first', async (t) => {
  const expressions = [];
  const inspection = {
    isTopWindow: true,
    pageType: 'workbench',
    hasWorkbenchAnchor: true,
    hasChuanbanFonts: false,
    hasChuanbanBridge: false,
    hasForeignBackdrop: false,
    selfStatus: null,
  };
  const client = {
    async evaluate(expression) {
      expressions.push(expression);
      if (expression.includes('hasWorkbenchAnchor')) return inspection;
      if (expression.includes('__ag_vg_runtime?.dispose')) return { disposed: true };
      return { mounted: true };
    },
  };
  assert.deepEqual(await inspectTarget(client), inspection);
  const root = temporaryDirectory(t);
  const result = await injectOnce(client, {
    bundleSource: 'globalThis.bundleInjected = true;',
    config: { enabled: true, activeTheme: 'almond-blossom' },
    homeDir: root,
  });
  assert.deepEqual(result, { mounted: true });
  assert.ok(expressions.at(-1).includes('globalThis.bundleInjected = true;'));
  assert.ok(expressions.at(-1).includes('ag_vg_runtime_prefs'));
  assert.deepEqual(await teardownTarget(client), { disposed: true });
});

test('inspection probes every runtime admission and conflict marker', async () => {
  let expression;
  await inspectTarget({
    async evaluate(value) {
      expression = value;
      return {};
    },
  });
  for (const marker of [
    '#ag-custom-fonts',
    '#ag-theme-bridge-vars',
    '#ag-almond-backdrop',
    '[data-main-content-body]',
    '[data-testid="conversation-list-sidebar"]',
    '.agy-titlebar',
    '__ag_vg_runtime?.getStatus?.()',
    'ag_vg_runtime_prefs',
  ]) {
    assert.ok(expression.includes(marker), `missing inspection marker ${marker}`);
  }
});

test('injection rejects incomplete admission before any page write', async (t) => {
  const root = temporaryDirectory(t);
  const baseInspection = {
    isTopWindow: true,
    pageType: 'workbench',
    hasWorkbenchAnchor: true,
    hasChuanbanFonts: false,
    hasChuanbanBridge: false,
    hasForeignBackdrop: false,
    selfStatus: null,
    disabledByUser: false,
  };
  for (const override of [
    { isTopWindow: false },
    { pageType: 'plugin' },
    { hasWorkbenchAnchor: false },
    { disabledByUser: true },
  ]) {
    let writes = 0;
    const client = {
      async evaluate(expression) {
        if (expression.includes('hasWorkbenchAnchor')) return { ...baseInspection, ...override };
        writes += 1;
        return { mounted: true };
      },
    };
    await assert.rejects(
      injectOnce(client, { bundleSource: 'globalThis.injected = true;', config: { enabled: true }, homeDir: root }),
      (error) => error.code === 'VALIDATION_FAILED',
    );
    assert.equal(writes, 0);
  }
});

test('injection requires a mounted runtime status', async (t) => {
  const root = temporaryDirectory(t);
  const client = {
    async evaluate(expression) {
      if (expression.includes('hasWorkbenchAnchor')) {
        return {
          isTopWindow: true,
          pageType: 'workbench',
          hasWorkbenchAnchor: true,
          hasChuanbanFonts: false,
          hasChuanbanBridge: false,
          hasForeignBackdrop: false,
          selfStatus: null,
        };
      }
      return { mounted: false, reason: 'disabled' };
    },
  };
  await assert.rejects(
    injectOnce(client, { bundleSource: 'globalThis.injected = true;', config: { enabled: true }, homeDir: root }),
    (error) => error.code === 'INSTALL_FAILED',
  );
});

test('CLI inject refuses disabled config before CDP discovery', async (t) => {
  const root = temporaryDirectory(t);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: false }));
  const cliPath = fileURLToPath(new URL('../src/cli/index.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cliPath, 'inject', '--state-dir', root], {
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, EXIT_CODES.VALIDATION_FAILED);
  assert.match(result.stderr, /Runtime is disabled in config/u);
});

test('injection refuses a live foreign DOM before evaluating the bundle', async (t) => {
  const root = temporaryDirectory(t);
  let bundleEvaluated = false;
  const client = {
    async evaluate(expression) {
      if (expression.includes('hasWorkbenchAnchor')) {
        return { hasChuanbanFonts: true, hasChuanbanBridge: false, hasForeignBackdrop: false };
      }
      bundleEvaluated = true;
      return null;
    },
  };
  await assert.rejects(
    injectOnce(client, { bundleSource: 'globalThis.injected = true;', config: {}, homeDir: root }),
    (error) => error.code === 'EXTERNAL_CONFLICT' && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT,
  );
  assert.equal(bundleEvaluated, false);
});

async function startAttachedDaemon(t, inspection = {}) {
  const root = temporaryDirectory(t);
  const previousHome = process.env.AG_VG_HOME;
  process.env.AG_VG_HOME = path.join(root, 'home');
  t.after(() => {
    if (previousHome === undefined) delete process.env.AG_VG_HOME;
    else process.env.AG_VG_HOME = previousHome;
  });
  const stateDir = path.join(root, 'state');
  const configPath = path.join(root, 'config.json');
  const bundlePath = path.join(root, 'bundle.js');
  const userDataDir = path.join(root, 'profile');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(bundlePath, 'globalThis.injected = true;');
  fs.writeFileSync(configPath, JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: true }));
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '9222\n127.0.0.1\n');
  MockWebSocket.instances = [];
  AutoWebSocket.inspection = {
    isTopWindow: true,
    pageType: 'workbench',
    hasWorkbenchAnchor: true,
    hasChuanbanFonts: false,
    hasChuanbanBridge: false,
    hasForeignBackdrop: false,
    selfStatus: null,
    disabledByUser: false,
    ...inspection,
  };
  const daemon = createDaemon({
    stateDir,
    bundlePath,
    configPath,
    userDataDirs: [userDataDir],
    chuanbanDir: path.join(root, 'chuanban'),
    pollMs: 60_000,
    maxRetries: 1,
    WebSocketImpl: AutoWebSocket,
    conflictDetector: (options = {}) => detectExternalConflict({ ...options, chuanbanDir: path.join(root, 'chuanban') }),
    fetchImpl: async (url) => ({
      ok: true,
      url,
      json: async () => [{
        id: 'one',
        type: 'page',
        url: 'vscode-file://vscode-app/workbench.html',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/one',
      }],
    }),
  });
  t.after(() => daemon.stop());
  await daemon.start();
  await daemon.tick();
  assert.ok(MockWebSocket.instances[0], JSON.stringify(daemon.getStatus()));
  return { daemon, root, configPath, socket: MockWebSocket.instances[0] };
}

test('daemon tears down attached targets before closing on config disable', async (t) => {
  const { daemon, configPath, socket } = await startAttachedDaemon(t);
  fs.writeFileSync(configPath, JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: false }));
  await daemon.tick();
  const expressions = socket.sent.map((data) => JSON.parse(data).params?.expression || '');
  assert.ok(expressions.some((expression) => expression.includes('__ag_vg_runtime?.dispose')));
});

test('daemon tears down attached targets and propagates external conflicts', async (t) => {
  const { daemon, root, socket } = await startAttachedDaemon(t);
  const chuanbanConfigDir = path.join(root, 'chuanban', 'user');
  fs.mkdirSync(chuanbanConfigDir, { recursive: true });
  fs.writeFileSync(path.join(chuanbanConfigDir, 'config.json'), '{"enabled":true}');
  await assert.rejects(
    daemon.tick(),
    (error) => error.code === 'EXTERNAL_CONFLICT' && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT,
  );
  const expressions = socket.sent.map((data) => JSON.parse(data).params?.expression || '');
  assert.ok(expressions.some((expression) => expression.includes('__ag_vg_runtime?.dispose')));
  assert.equal(daemon.getStatus().conflict, true);
  assert.equal(daemon.getStatus().running, false);
});

test('daemon respects page-level user opt-out without reinjecting', async (t) => {
  const { socket } = await startAttachedDaemon(t, { disabledByUser: true });
  const expressions = socket.sent.map((data) => JSON.parse(data).params?.expression || '');
  assert.equal(expressions.some((expression) => expression.includes('localStorage.setItem')), false);
});

test('daemon propagates terminal retry exhaustion', async (t) => {
  const root = temporaryDirectory(t);
  const configPath = path.join(root, 'config.json');
  const bundlePath = path.join(root, 'bundle.js');
  const userDataDir = path.join(root, 'profile');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(bundlePath, '');
  fs.writeFileSync(configPath, JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: true }));
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '9222\n127.0.0.1\n');
  const daemon = createDaemon({
    stateDir: path.join(root, 'state'),
    bundlePath,
    configPath,
    userDataDirs: [userDataDir],
    maxRetries: 1,
    pollMs: 60_000,
    conflictDetector: (options = {}) => detectExternalConflict({ ...options, chuanbanDir: path.join(root, 'absent') }),
    fetchImpl: async () => { throw new Error('discovery unavailable'); },
  });
  t.after(() => daemon.stop());
  await assert.rejects(async () => {
    await daemon.start();
    await daemon.tick();
  }, (error) => error.code === 'UNEXPECTED');
  assert.equal(daemon.getStatus().running, false);
});

test('daemon reports background retry exhaustion to the CLI', async (t) => {
  const root = temporaryDirectory(t);
  const configPath = path.join(root, 'config.json');
  const bundlePath = path.join(root, 'bundle.js');
  const userDataDir = path.join(root, 'profile');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(bundlePath, '');
  fs.writeFileSync(configPath, JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: true }));
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '9222\n127.0.0.1\n');
  let reportFatal;
  const fatal = new Promise((resolve) => { reportFatal = resolve; });
  const daemon = createDaemon({
    stateDir: path.join(root, 'state'),
    bundlePath,
    configPath,
    userDataDirs: [userDataDir],
    maxRetries: 2,
    pollMs: 1,
    conflictDetector: (options = {}) => detectExternalConflict({ ...options, chuanbanDir: path.join(root, 'absent') }),
    fetchImpl: async () => { throw new Error('discovery unavailable'); },
    onFatal: reportFatal,
  });
  t.after(() => daemon.stop());
  await daemon.start();
  const error = await Promise.race([
    fatal,
    new Promise((_, reject) => setTimeout(() => reject(new Error('fatal error was not reported')), 200)),
  ]);
  assert.equal(error.code, 'UNEXPECTED');
  assert.equal(daemon.getStatus().running, false);
});

test('daemon starts disabled without discovery and releases its lock on stop', async (t) => {
  const root = temporaryDirectory(t);
  const stateDir = path.join(root, 'state');
  const configPath = path.join(root, 'config.json');
  const bundlePath = path.join(root, 'bundle.js');
  fs.writeFileSync(bundlePath, '');
  fs.writeFileSync(configPath, JSON.stringify({
    enabled: false,
    activeTheme: 'almond-blossom',
    features: {
      fullCanvas: true,
      editorialTypography: true,
      singleLayerComposer: true,
      titleBarSync: false,
      reducedMotion: 'auto',
    },
  }));
  let fetched = false;
  const daemon = createDaemon({
    stateDir,
    bundlePath,
    configPath,
    userDataDirs: [],
    pollMs: 60_000,
    fetchImpl: async () => { fetched = true; throw new Error('unexpected fetch'); },
  });
  await daemon.start();
  await daemon.tick();
  assert.equal(daemon.getStatus().enabled, false);
  assert.equal(daemon.getStatus().running, true);
  assert.equal(fetched, false);
  await daemon.stop();
  await daemon.stop();
  assert.equal(daemon.getStatus().running, false);
  assert.equal(readDaemonLock({ stateDir }).locked, false);
});

test('daemon hot-updates config in place without re-sending the full bundle', async (t) => {
  const { daemon, configPath, socket } = await startAttachedDaemon(t);
  AutoWebSocket.inspection = {
    ...AutoWebSocket.inspection,
    selfStatus: { ownerId: OWNER_ID, mounted: true },
  };
  const sentBefore = socket.sent.length;
  fs.writeFileSync(configPath, JSON.stringify({ ...DEFAULT_RUNTIME_CONFIG, enabled: true, activeTheme: 'wheatfield-cypresses' }));
  await daemon.tick();
  const newExpressions = socket.sent.slice(sentBefore).map((data) => JSON.parse(data).params?.expression || '');
  assert.ok(newExpressions.some((expr) => expr.includes('__ag_vg_runtime?.update')));
  assert.equal(newExpressions.some((expr) => expr.includes('globalThis.injected = true;')), false);
});
