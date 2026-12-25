import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPrivacyClean, buildAll, verifyBuild } from '../src/shared/compiler.mjs';
import { createFixtureTheme, snapshotDirectory } from './fixtures.mjs';

const FORBIDDEN_LITERALS = [
  'process.env.USERPROFILE',
  'process.env.HOME',
  'os.userInfo().username',
  'C:\\Users\\',
  '/Users/',
  'ws://127.0.0.1',
  'DevToolsActivePort',
];

test('compiled artifacts contain no environment, path, CDP, or DevTools leaks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-privacy-'));
  try {
    const themesDir = path.join(root, 'themes');
    fs.mkdirSync(themesDir);
    createFixtureTheme(themesDir);
    const distDir = path.join(root, 'dist');
    buildAll({ rootDir: root, themesDir, distDir, runtimeFiles: [] });
    const snapshot = snapshotDirectory(distDir);
    assert.ok(snapshot.size > 0);
    for (const [name, bytes] of snapshot) {
      if (/\.(?:webp|png|jpe?g)$/iu.test(name)) continue;
      const content = bytes.toString('utf8').replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gu, '<image-data>');
      for (const literal of FORBIDDEN_LITERALS) {
        assert.ok(!content.includes(literal), `${name} leaked ${literal}`);
      }
      assert.ok(!content.includes(os.homedir()), `${name} leaked the home directory`);
      assert.ok(!content.includes(root), `${name} leaked the build directory`);
      const username = os.userInfo().username;
      if (username) assert.ok(!content.includes(username), `${name} leaked the username`);
    }
    assert.doesNotThrow(() => verifyBuild(distDir));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('privacy checks do not decode binary images as UTF-8', () => {
  const username = os.userInfo().username || 'ExampleLocalUser';
  const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe]), Buffer.from(`${os.homedir()} ${username}`)]);
  assert.equal(assertPrivacyClean('plugin/assets/preset/image.png', bytes), true);
});

test('numeric usernames inside embedded image payloads are ignored', () => {
  const username = os.userInfo().username || 'ExampleLocalUser';
  const bundle = Buffer.from(`const image = "data:image/webp;base64,AA${username}BB==";`);
  assert.equal(assertPrivacyClean('bundle.js', bundle), true);
  assert.throws(() => assertPrivacyClean('bundle.js', Buffer.from(`const user = ${JSON.stringify(username)};`)), /username|privacy/i);
});

test('forbidden paths outside image payloads remain fail-closed', () => {
  assert.throws(() => assertPrivacyClean('bundle.js', Buffer.from('const source = "file:///tmp/theme";')), /file:\/\/|privacy/i);
  assert.throws(() => assertPrivacyClean('plugin/plugin.json', Buffer.from('{"path":"/home/example/theme"}')), /path|privacy/i);
});

test('repository sources and docs contain no resolved local paths or usernames', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files = [];
  function visit(target) {
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      const absolute = path.join(target, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else files.push(absolute);
    }
  }
  for (const directory of ['src', 'tests', 'tools']) visit(path.join(root, directory));
  for (const name of ['README.md', 'SECURITY.md', 'ARTWORK_SOURCES.md', 'NOTICE']) files.push(path.join(root, name));
  const username = os.userInfo().username;
  const home = os.homedir();
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const relative = path.relative(root, file);
    assert.ok(!content.includes(home), `${relative} contains the resolved home directory`);
    if (username) assert.ok(!content.toLowerCase().includes(username.toLowerCase()), `${relative} contains the local username`);
    if (username) {
      const escaped = username.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      const privatePath = new RegExp(`(?:[A-Za-z]:[\\\\/]Users[\\\\/]|/Users/)${escaped}(?:[\\\\/]|$)`, 'iu');
      assert.ok(!privatePath.test(content), `${relative} contains a local user path`);
    }
  }
});
