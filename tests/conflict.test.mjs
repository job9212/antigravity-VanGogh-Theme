import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXIT_CODES } from '../src/shared/errors.mjs';
import {
  detectExternalConflict,
  assertNoExternalConflict,
} from '../src/daemon/conflict.mjs';
import { OWNER_ID } from '../src/daemon/ownership.mjs';

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-conflict-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function installChuanban(root, config = { enabled: true }) {
  const chuanbanDir = path.join(root, 'theme-patch');
  fs.mkdirSync(path.join(chuanbanDir, 'user'), { recursive: true });
  if (config !== null) {
    fs.writeFileSync(path.join(chuanbanDir, 'user', 'config.json'), JSON.stringify(config));
  }
  return chuanbanDir;
}

function detect(chuanbanDir, liveProbeResult = undefined) {
  return detectExternalConflict({ chuanbanDir, liveProbeResult });
}

test('an absent external patch allows plugin installation and runtime', (t) => {
  assert.deepEqual(detect(path.join(os.tmpdir(), 'ag-not-installed')), {
    conflict: false,
    allowPluginInstall: true,
    allowRuntime: true,
    reason: 'no-external-patch',
  });
});

test('an enabled Chuanban installation fails closed while allowing the official plugin', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(installChuanban(root, { enabled: true }));
  assert.equal(result.conflict, true);
  assert.equal(result.allowPluginInstall, true);
  assert.equal(result.allowRuntime, false);
  assert.equal(result.code, 'EXTERNAL_CONFLICT');
});

test('a missing enabled field is treated as enabled', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(installChuanban(root, { theme: 'default' }));
  assert.equal(result.allowRuntime, false);
  assert.equal(result.code, 'EXTERNAL_CONFLICT');
});

test('a missing Chuanban config is unknown and fails closed', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(installChuanban(root, null));
  assert.equal(result.conflict, true);
  assert.equal(result.allowPluginInstall, true);
  assert.equal(result.allowRuntime, false);
  assert.match(result.reason, /unknown|unreadable|config/i);
});

test('a corrupt Chuanban config is unknown and fails closed', (t) => {
  const root = temporaryDirectory(t);
  const chuanbanDir = installChuanban(root);
  fs.writeFileSync(path.join(chuanbanDir, 'user', 'config.json'), '{not-json');
  const result = detect(chuanbanDir);
  assert.equal(result.conflict, true);
  assert.equal(result.allowPluginInstall, true);
  assert.equal(result.allowRuntime, false);
  assert.match(result.reason, /unknown|unreadable|config/i);
});

test('an explicitly disabled Chuanban installation allows runtime', (t) => {
  const root = temporaryDirectory(t);
  assert.deepEqual(detect(installChuanban(root, { enabled: false })), {
    conflict: false,
    allowPluginInstall: true,
    allowRuntime: true,
    reason: 'chuanban-disabled',
  });
});

test('active foreign fonts override a disabled Chuanban config', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(installChuanban(root, { enabled: false }), { hasChuanbanFonts: true });
  assert.equal(result.conflict, true);
  assert.equal(result.allowPluginInstall, true);
  assert.equal(result.allowRuntime, false);
  assert.equal(result.code, 'EXTERNAL_CONFLICT');
});

test('a live Chuanban bridge fails closed without filesystem markers', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(path.join(root, 'absent'), { hasChuanbanBridge: true });
  assert.equal(result.conflict, true);
  assert.equal(result.allowRuntime, false);
  assert.equal(result.allowPluginInstall, true);
});

test('a foreign backdrop fails closed and preserves probe details', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(path.join(root, 'absent'), {
    hasForeignBackdrop: true,
    foreignOwnerId: 'another-theme',
  });
  assert.equal(result.conflict, true);
  assert.equal(result.allowRuntime, false);
  assert.equal(result.details.foreignOwnerId, 'another-theme');
  assert.equal(result.allowPluginInstall, true);
});

test('a live external daemon marker fails closed even when config is disabled', (t) => {
  const root = temporaryDirectory(t);
  const chuanbanDir = installChuanban(root, { enabled: false });
  fs.writeFileSync(path.join(chuanbanDir, 'daemon.lock'), JSON.stringify({ pid: process.pid }));
  const result = detect(chuanbanDir);
  assert.equal(result.conflict, true);
  assert.equal(result.allowRuntime, false);
  assert.match(result.reason, /daemon|pid|live/i);
});

test('a stale external daemon marker does not block a disabled installation', (t) => {
  const root = temporaryDirectory(t);
  const chuanbanDir = installChuanban(root, { enabled: false });
  fs.writeFileSync(path.join(chuanbanDir, 'daemon.pid'), '4294967295\n');
  const result = detect(chuanbanDir);
  assert.equal(result.reason, 'chuanban-disabled');
  assert.equal(result.allowRuntime, true);
});

test('a same-owner runtime can be updated when no foreign patch is active', (t) => {
  const root = temporaryDirectory(t);
  const result = detect(path.join(root, 'absent'), {
    selfOwnerId: OWNER_ID,
    hasChuanbanFonts: false,
    hasChuanbanBridge: false,
    hasForeignBackdrop: false,
  });
  assert.deepEqual(result, {
    conflict: false,
    allowPluginInstall: true,
    allowRuntime: true,
    reason: 'self-owned',
  });
});

test('conflict assertion uses the external-conflict exit code', (t) => {
  const root = temporaryDirectory(t);
  const options = { chuanbanDir: installChuanban(root), liveProbeResult: { hasChuanbanFonts: true } };
  assert.throws(
    () => assertNoExternalConflict(options),
    (error) => error.code === 'EXTERNAL_CONFLICT'
      && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT
      && error.details.result.allowPluginInstall === true,
  );
});

test('conflict detection never mutates external files', (t) => {
  const root = temporaryDirectory(t);
  const chuanbanDir = installChuanban(root, { enabled: false });
  const configPath = path.join(chuanbanDir, 'user', 'config.json');
  const before = fs.readFileSync(configPath, 'utf8');
  detect(chuanbanDir, { hasChuanbanBridge: true });
  assert.throws(() => assertNoExternalConflict({ chuanbanDir, liveProbeResult: { hasChuanbanBridge: true } }));
  assert.equal(fs.readFileSync(configPath, 'utf8'), before);
});
