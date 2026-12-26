import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertPathInsideRoot,
  isSubpathSafe,
  isWindowsReservedName,
  sanitizeForLog,
} from '../src/shared/paths.mjs';
import { createFixtureTheme, rewriteJson } from './fixtures.mjs';
import { loadTheme, validateTheme, resolveAssets } from '../src/shared/schema.mjs';
import { DEFAULT_RUNTIME_CONFIG, loadRuntimeConfig } from '../src/shared/config.mjs';

test('safe paths support spaces and CJK directory names', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '路径 with spaces-'));
  try {
    const nested = path.join(root, '测试目录', '梵高', 'theme pack');
    fs.mkdirSync(nested, { recursive: true });
    assert.equal(isSubpathSafe(root, nested), true);
    assert.equal(assertPathInsideRoot(root, nested), fs.realpathSync(nested));
    assert.equal(isSubpathSafe(root, path.join(root, '..', 'escape')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Windows reserved names are recognized with extensions and trailing dots', () => {
  for (const name of ['CON', 'con.txt', 'PRN', 'AUX', 'NUL', 'COM1', 'com9.log', 'LPT1', 'LPT9.', 'CON ']) {
    assert.equal(isWindowsReservedName(name), true, name);
  }
  for (const name of ['console', 'COM10', 'LPT0', 'almond-blossom']) {
    assert.equal(isWindowsReservedName(name), false, name);
  }
});

test('UNC paths are rejected as theme assets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-unc-'));
  try {
    const fixture = createFixtureTheme(root);
    fixture.data.artwork.canvas.home.asset = '\\\\server\\share\\blossom.svg';
    rewriteJson(fixture.themeDir, 'artwork', fixture.data.artwork);
    assert.throws(
      () => resolveAssets(validateTheme(loadTheme(fixture.themeDir))),
      /asset|UNC|absolute|path/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('sanitizeForLog redacts usernames and absolute home paths', () => {
  const home = os.homedir();
  const username = os.userInfo().username;
  const windowsHome = 'C:\\Users\\ExamplePerson';
  const input = `${path.join(home, 'project')} ${windowsHome}\\file ${username}`;
  const output = sanitizeForLog(input);
  assert.ok(!output.includes(home));
  assert.ok(!output.includes(windowsHome));
  if (username) assert.ok(!output.includes(username));
  assert.ok(output.includes('<home>'));
  assert.ok(output.includes('<user>'));
});

test('sanitizeForLog redacts WebSocket and DevTools endpoint URLs', () => {
  const input = [
    'ws://127.0.0.1:9222/devtools/page/abc',
    'http://127.0.0.1:9222/json/list',
    'localhost:9222/devtools/browser/xyz',
  ].join(' ');
  const output = sanitizeForLog(input);
  assert.equal(output, '<redacted-cdp-url> <redacted-cdp-url> <redacted-cdp-url>');
});

test('runtime config defaults to automatic theme selection and accepts auto', () => {
  assert.equal(DEFAULT_RUNTIME_CONFIG.activeTheme, 'auto');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-config-'));
  try {
    const configPath = path.join(root, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({
      ...DEFAULT_RUNTIME_CONFIG,
      activeTheme: 'auto',
    }));
    assert.equal(loadRuntimeConfig(configPath).activeTheme, 'auto');
    assert.equal(loadRuntimeConfig(configPath).proseFont, 'lxgw-wenkai');
    // Legacy config without proseFont stays valid and defaults cleanly
    const legacy = { enabled: true, activeTheme: 'auto', features: { ...DEFAULT_RUNTIME_CONFIG.features } };
    fs.writeFileSync(configPath, JSON.stringify(legacy));
    assert.equal(loadRuntimeConfig(configPath).proseFont, 'lxgw-wenkai');
    // Explicit valid proseFont persists; invalid proseFont is rejected
    fs.writeFileSync(configPath, JSON.stringify({ ...legacy, proseFont: 'noto-serif' }));
    assert.equal(loadRuntimeConfig(configPath).proseFont, 'noto-serif');
    fs.writeFileSync(configPath, JSON.stringify({ ...legacy, proseFont: 'comic-sans' }));
    assert.throws(() => loadRuntimeConfig(configPath), /proseFont/u);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
