import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAll, verifyBuild, loadRuntimeSources } from '../src/shared/compiler.mjs';
import { createFixtureTheme, snapshotDirectory } from './fixtures.mjs';

function withBuild(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compiler-'));
  try {
    const themesDir = path.join(root, 'themes');
    fs.mkdirSync(themesDir);
    createFixtureTheme(themesDir);
    const distDir = path.join(root, 'dist');
    const options = {
      rootDir: root,
      themesDir,
      distDir,
      runtimeFiles: [
        { name: 'colors', source: '(function (context) { return { count: Object.keys(context.themes).length }; })' },
        { name: 'alpha', source: '(function () { return { ready: true }; })' },
      ],
    };
    return run({ root, themesDir, distDir, options });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function assertSnapshotsEqual(actual, expected) {
  assert.deepEqual([...actual.keys()], [...expected.keys()]);
  for (const [name, bytes] of actual) {
    assert.ok(bytes.equals(expected.get(name)), `${name} differs between builds`);
  }
}

test('two builds produce byte-identical manifest, bundle, and plugin files', () => {
  withBuild(({ distDir, options }) => {
    buildAll(options);
    const first = snapshotDirectory(distDir);
    buildAll(options);
    const second = snapshotDirectory(distDir);
    assertSnapshotsEqual(second, first);
    assert.ok(first.has('manifest.json'));
    assert.ok(first.has('bundle.js'));
    assert.ok([...first.keys()].some((name) => name.startsWith('plugin/themes/')));
    const manifestText = first.get('manifest.json').toString('utf8');
    assert.ok(!manifestText.includes(options.rootDir));
    assert.ok(!/"timestamp"|"builtAt"|"time"/.test(manifestText));
  });
});

test('verifyBuild passes a clean build and rejects tampering', () => {
  withBuild(({ distDir, options }) => {
    buildAll(options);
    assert.doesNotThrow(() => verifyBuild(distDir));
    const target = path.join(distDir, 'plugin', 'plugin.json');
    fs.appendFileSync(target, ' ');
    assert.throws(() => verifyBuild(distDir), /hash|manifest|tamper|mismatch/i);
  });
});

test('generated official plugin theme JSON respects the UTF-8 byte limit', () => {
  withBuild(({ distDir, options }) => {
    buildAll(options);
    const themeFiles = fs.readdirSync(path.join(distDir, 'plugin', 'themes'));
    assert.ok(themeFiles.length > 0);
    for (const file of themeFiles) {
      assert.ok(fs.readFileSync(path.join(distDir, 'plugin', 'themes', file)).byteLength <= 65536);
    }
  });
});

test('official plugin output matches the Antigravity theme schema', () => {
  withBuild(({ distDir, options }) => {
    buildAll(options);
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    const metadata = JSON.parse(fs.readFileSync(path.join(distDir, 'plugin', 'plugin.json'), 'utf8'));
    assert.deepEqual(metadata, {
      name: 'antigravity-vangogh-theme',
      displayName: 'Van Gogh · Masterpieces',
      version: pkg.version,
      description: metadata.description,
      logo: 'assets/logo.svg',
    });
    assert.equal(typeof metadata.description, 'string');
    const preset = JSON.parse(fs.readFileSync(path.join(distDir, 'plugin', 'themes', 'fixture-preset.json'), 'utf8'));
    assert.deepEqual(preset, {
      id: 'fixture-preset',
      label: 'Fixture',
      mode: 'light',
      seeds: preset.seeds,
      syntax: preset.syntax,
      wallpapers: {
        home: {
          src: 'assets/fixture-preset/blossom.svg',
          rendering: 'auto',
          opacity: 1,
        },
      },
    });
    assert.equal(preset.seeds.background, '#F5F1E8');
    assert.equal(preset.syntax.keyword, '#70452C');
  });
});

test('runtime payload embeds every canvas slot as a self-contained data URI', () => {
  withBuild(({ distDir, options }) => {
    buildAll(options);
    const bundle = fs.readFileSync(path.join(distDir, 'bundle.js'), 'utf8');
    for (const slot of ['home', 'topLeft', 'topRight', 'topRightWide', 'bottomLeft', 'bottomRight', 'bottomRightWide']) {
      assert.ok(bundle.includes(`"${slot}":{"asset":"blossom.svg","width":16,"height":16,"src":"data:image/svg+xml;base64,`), slot);
    }
    assert.ok(!bundle.includes('eval('));
    assert.ok(!bundle.includes('new Function('));
  });
});

test('the CLI runtime loader produces a syntax-valid working browser bundle', () => {
  withBuild(({ distDir, options }) => {
    const runtimeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'runtime');
    buildAll({ ...options, runtimeFiles: loadRuntimeSources(runtimeDir) });
    const bundlePath = path.join(distDir, 'bundle.js');
    const bundle = fs.readFileSync(bundlePath, 'utf8');
    assert.ok(bundle.includes('ag-vg-backdrop'));
    assert.ok(bundle.includes('createRuntime'));
    assert.ok(bundle.includes('classifyViewRoute'));
    const checked = spawnSync(process.execPath, ['--check', bundlePath], { encoding: 'utf8' });
    assert.equal(checked.status, 0, checked.stderr);
  });
});
