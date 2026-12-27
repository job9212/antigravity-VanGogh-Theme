import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAll } from '../src/shared/compiler.mjs';
import { DEFAULT_RUNTIME_CONFIG } from '../src/shared/config.mjs';
import { EXIT_CODES } from '../src/shared/errors.mjs';
import { sha256File } from '../src/shared/manifest.mjs';
import { createFixtureTheme } from './fixtures.mjs';
import { INSTALL_MANIFEST_NAME, OWNER_ID, installTheme } from '../src/cli/install.mjs';
import { uninstallTheme } from '../src/cli/uninstall.mjs';
import { formatDoctorReport, runDoctor } from '../src/cli/doctor.mjs';
import { buildLauncherPlan, buildWindowsLauncherVbs, checkSafeRelaunch, stopBackgroundDaemon } from '../src/cli/launcher.mjs';

const cliPath = fileURLToPath(new URL('../src/cli/index.mjs', import.meta.url));
const projectRoot = path.resolve(path.dirname(cliPath), '..', '..');

function snapshotTree(rootDir) {
  const entries = [];
  function visit(directory, relative = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relPath = relative ? `${relative}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        entries.push([relPath, 'directory']);
        visit(absolute, relPath);
      } else {
        entries.push([relPath, fs.readFileSync(absolute).toString('base64')]);
      }
    }
  }
  visit(rootDir);
  return entries;
}

async function withHarness(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-installer-'));
  try {
    const themesDir = path.join(root, 'themes');
    fs.mkdirSync(themesDir);
    createFixtureTheme(themesDir);
    const distDir = path.join(root, 'dist');
    buildAll({ rootDir: root, themesDir, distDir, runtimeFiles: [] });
    await run({
      root,
      distDir,
      pluginDir: path.join(root, 'plugins'),
      stateDir: path.join(root, 'state'),
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function installOptions(harness, extra = {}) {
  return {
    distDir: harness.distDir,
    pluginDir: harness.pluginDir,
    stateDir: harness.stateDir,
    conflictDetector: async () => ({ conflict: false, allowRuntime: true }),
    ...extra,
  };
}

test('install dry-run computes actions with zero filesystem writes', async () => {
  await withHarness(async (harness) => {
    const before = snapshotTree(harness.root);
    const result = await installTheme(installOptions(harness, { dryRun: true, withRuntime: true }));
    assert.equal(result.dryRun, true);
    assert.ok(result.actions.some((entry) => entry.action === 'create'));
    assert.ok(result.actions.some((entry) => entry.action === 'enableRuntime'));
    assert.equal(result.manifestPath, path.join(harness.stateDir, INSTALL_MANIFEST_NAME));
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('CLI install dry-run refuses a missing dist without building or writing', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dry-run-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(path.join(projectRoot, 'src'), path.join(root, 'src'), { recursive: true });
  const pluginDir = path.join(root, 'plugins');
  const stateDir = path.join(root, 'state');
  const before = snapshotTree(root);
  const result = spawnSync(process.execPath, [
    path.join(root, 'src', 'cli', 'index.mjs'),
    'install', '--dry-run', '--plugin-dir', pluginDir, '--state-dir', stateDir,
  ], { encoding: 'utf8' });
  assert.equal(result.status, EXIT_CODES.VALIDATION_FAILED);
  assert.match(result.stderr, /dist\/ is not built yet/u);
  assert.deepEqual(snapshotTree(root), before);
});

test('reinstall refuses an existing plugin directory without an owned manifest', async () => {
  await withHarness(async (harness) => {
    const pluginTargetDir = path.join(harness.pluginDir, OWNER_ID);
    fs.mkdirSync(pluginTargetDir, { recursive: true });
    const userFile = path.join(pluginTargetDir, 'user-notes.txt');
    fs.writeFileSync(userFile, 'keep me');
    const before = snapshotTree(harness.root);
    await assert.rejects(
      installTheme(installOptions(harness)),
      (error) => error.code === 'OWNERSHIP_MISMATCH' && error.exitCode === EXIT_CODES.OWNERSHIP_MISMATCH,
    );
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('reinstall preserves user-added and user-modified files', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const modifiedPath = path.join(installed.pluginTargetDir, 'plugin.json');
    const originalManifest = JSON.parse(fs.readFileSync(installed.manifestPath, 'utf8'));
    const originalEntry = originalManifest.files.find((entry) => entry.relPath === 'plugin.json');
    fs.writeFileSync(modifiedPath, '{"userModified":true}\n');
    const addedPath = path.join(installed.pluginTargetDir, 'notes', 'user.txt');
    fs.mkdirSync(path.dirname(addedPath), { recursive: true });
    fs.writeFileSync(addedPath, 'user added');

    const result = await installTheme(installOptions(harness));
    assert.equal(fs.readFileSync(modifiedPath, 'utf8'), '{"userModified":true}\n');
    assert.equal(fs.readFileSync(addedPath, 'utf8'), 'user added');
    assert.ok(result.actions.some((entry) => entry.action === 'preservedUserModified' && entry.relPath === 'plugin.json'));
    assert.ok(result.preservedUserAdded.includes('notes/user.txt'));
    const manifest = JSON.parse(fs.readFileSync(installed.manifestPath, 'utf8'));
    const preservedEntry = manifest.files.find((entry) => entry.relPath === 'plugin.json');
    assert.equal(preservedEntry.sha256, originalEntry.sha256);
    assert.equal(manifest.files.some((entry) => entry.relPath === 'notes/user.txt'), false);
    assert.match(result.warning, /preserved/iu);
  });
});

test('pre-existing staging and backup directories survive install refusal', async () => {
  await withHarness(async (harness) => {
    const stagingDir = path.join(harness.pluginDir, `.${OWNER_ID}.staging-${process.pid}`);
    const backupDir = path.join(harness.pluginDir, `.${OWNER_ID}.backup-${process.pid}`);
    fs.mkdirSync(stagingDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });
    fs.writeFileSync(path.join(backupDir, 'only-copy.txt'), 'do not delete');
    const before = snapshotTree(harness.root);
    await assert.rejects(
      installTheme(installOptions(harness, { failAfterCopyForTest: true })),
      (error) => error.code === 'INSTALL_FAILED',
    );
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('transactional install deploys only the official plugin and its ownership manifest', async () => {
  await withHarness(async (harness) => {
    const result = await installTheme(installOptions(harness));
    const pluginTargetDir = path.join(harness.pluginDir, OWNER_ID);
    assert.equal(result.pluginTargetDir, pluginTargetDir);
    assert.equal(fs.existsSync(path.join(pluginTargetDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(pluginTargetDir, 'bundle.js')), false);
    assert.equal(fs.existsSync(path.join(harness.stateDir, 'config.json')), false);
    const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.ownerId, OWNER_ID);
    assert.equal(manifest.runtimeEnabled, false);
    assert.ok(manifest.files.length > 0);
    for (const entry of manifest.files) {
      assert.equal(sha256File(entry.targetPath), entry.sha256);
      assert.equal(fs.statSync(entry.targetPath).size, entry.bytes);
    }
    assert.deepEqual(fs.readdirSync(harness.pluginDir), [OWNER_ID]);
  });
});

test('repeated install is idempotent and reports unchanged files', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness));
    const before = snapshotTree(harness.root);
    const result = await installTheme(installOptions(harness));
    assert.ok(result.actions.length > 0);
    assert.ok(result.actions.every((entry) => entry.action === 'unchanged'));
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('simulated install failure rolls back the previous installation intact', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness));
    const before = snapshotTree(harness.root);
    await assert.rejects(
      installTheme(installOptions(harness, { failAfterCopyForTest: true })),
      (error) => error.code === 'INSTALL_FAILED' && error.exitCode === EXIT_CODES.INSTALL_FAILED,
    );
    assert.deepEqual(snapshotTree(harness.root), before);
    assert.deepEqual(fs.readdirSync(harness.pluginDir), [OWNER_ID]);
  });
});

test('runtime install is refused before writes when Chuanban conflicts', async () => {
  await withHarness(async (harness) => {
    const before = snapshotTree(harness.root);
    await assert.rejects(
      installTheme(installOptions(harness, {
        withRuntime: true,
        conflictDetector: async () => ({ conflict: true, name: 'Chuanban' }),
      })),
      (error) => error.code === 'EXTERNAL_CONFLICT' && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT,
    );
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('unavailable or ambiguous conflict detection fails closed', async () => {
  await withHarness(async (harness) => {
    for (const conflictDetector of [
      async () => { throw new Error('conflict module unavailable'); },
      async () => null,
      async () => ({ conflict: false }),
      async () => ({ allowRuntime: true, conflict: true }),
    ]) {
      const before = snapshotTree(harness.root);
      await assert.rejects(
        installTheme(installOptions(harness, { withRuntime: true, conflictDetector })),
        (error) => error.code === 'EXTERNAL_CONFLICT' && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT,
      );
      assert.deepEqual(snapshotTree(harness.root), before);
    }
  });
});

test('manifest runtimeEnabled follows existing config when not enabling runtime', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness, { withRuntime: true }));
    const result = await installTheme(installOptions(harness));
    const config = JSON.parse(fs.readFileSync(path.join(harness.stateDir, 'config.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'));
    assert.equal(config.enabled, true);
    assert.equal(manifest.runtimeEnabled, true);
  });
});

test('default conflict detection uses the real daemon module before runtime writes', async () => {
  await withHarness(async (harness) => {
    const previousHome = process.env.AG_VG_HOME;
    const chuanbanConfigDir = path.join(harness.root, 'home', '.gemini', 'antigravity', 'theme-patch', 'user');
    fs.mkdirSync(chuanbanConfigDir, { recursive: true });
    fs.writeFileSync(path.join(chuanbanConfigDir, 'config.json'), '{"enabled":true}\n');
    process.env.AG_VG_HOME = path.join(harness.root, 'home');
    try {
      const before = snapshotTree(harness.root);
      await assert.rejects(
        installTheme(installOptions(harness, { withRuntime: true, conflictDetector: undefined })),
        (error) => error.code === 'EXTERNAL_CONFLICT',
      );
      const report = await runDoctor({
        distDir: harness.distDir,
        pluginDir: harness.pluginDir,
        stateDir: harness.stateDir,
        cdpProbe: async () => ({ daemonRunning: false, hostCdpReachable: false }),
      });
      assert.equal(report.conflict.conflict, true);
      assert.deepEqual(snapshotTree(harness.root), before);
    } finally {
      if (previousHome === undefined) delete process.env.AG_VG_HOME;
      else process.env.AG_VG_HOME = previousHome;
    }
  });
});

test('runtime install atomically enables the existing runtime config', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness, { withRuntime: true, conflictDetector: async () => ({ conflict: false, allowRuntime: true }) }));
    const config = JSON.parse(fs.readFileSync(path.join(harness.stateDir, 'config.json'), 'utf8'));
    assert.equal(config.enabled, true);
    assert.equal(config.activeTheme, DEFAULT_RUNTIME_CONFIG.activeTheme);
    const manifest = JSON.parse(fs.readFileSync(path.join(harness.stateDir, INSTALL_MANIFEST_NAME), 'utf8'));
    assert.equal(manifest.runtimeEnabled, true);
  });
});

test('uninstall dry-run has zero filesystem changes', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness, { withRuntime: true }));
    const before = snapshotTree(harness.root);
    const result = await uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir, dryRun: true });
    assert.equal(result.dryRun, true);
    assert.ok(result.toRemove.length > 0);
    assert.equal(result.toPreserve.length, 0);
    assert.equal(result.willDisableRuntime, true);
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('uninstall preserves a user-modified owned file and updates its manifest', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const modifiedPath = path.join(installed.pluginTargetDir, 'plugin.json');
    fs.appendFileSync(modifiedPath, ' ');
    const result = await uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir });
    assert.equal(fs.readFileSync(modifiedPath, 'utf8').endsWith(' '), true);
    assert.deepEqual(result.preserved.map((entry) => entry.targetPath), [modifiedPath]);
    assert.match(result.warning, /preserved|modified/iu);
    const manifest = JSON.parse(fs.readFileSync(installed.manifestPath, 'utf8'));
    assert.deepEqual(manifest.files.map((entry) => entry.targetPath), [modifiedPath]);
    assert.equal(fs.existsSync(path.join(installed.pluginTargetDir, 'assets', 'logo.svg')), false);
  });
});

test('force uninstall removes user-modified owned files', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const modifiedPath = path.join(installed.pluginTargetDir, 'plugin.json');
    fs.appendFileSync(modifiedPath, ' ');
    await uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir, force: true });
    assert.equal(fs.existsSync(modifiedPath), false);
    assert.equal(fs.existsSync(installed.pluginTargetDir), false);
  });
});

test('force uninstall rejects symlink and junction escapes without deleting external files', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const assetsDir = path.join(installed.pluginTargetDir, 'assets');
    const externalDir = path.join(harness.root, 'external');
    fs.mkdirSync(externalDir);
    const externalFile = path.join(externalDir, 'logo.svg');
    fs.writeFileSync(externalFile, 'external user data');
    fs.rmSync(assetsDir, { recursive: true });
    fs.symlinkSync(externalDir, assetsDir, process.platform === 'win32' ? 'junction' : 'dir');

    await assert.rejects(
      uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir, force: true }),
      (error) => ['VALIDATION_FAILED', 'OWNERSHIP_MISMATCH'].includes(error.code),
    );
    assert.equal(fs.readFileSync(externalFile, 'utf8'), 'external user data');
    assert.equal(fs.lstatSync(assetsDir).isSymbolicLink(), true);
  });
});

test('uninstall does not remove external empty directories through a junction', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const assetsDir = path.join(installed.pluginTargetDir, 'assets');
    const externalDir = path.join(harness.root, 'external');
    const externalNestedDir = path.join(externalDir, 'fixture-preset');
    fs.mkdirSync(externalNestedDir, { recursive: true });
    fs.rmSync(assetsDir, { recursive: true });
    fs.symlinkSync(externalDir, assetsDir, process.platform === 'win32' ? 'junction' : 'dir');

    await assert.rejects(
      uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir, force: true }),
      (error) => ['VALIDATION_FAILED', 'OWNERSHIP_MISMATCH'].includes(error.code),
    );
    assert.equal(fs.existsSync(externalNestedDir), true);
  });
});

test('clean uninstall removes owned files and empty directories', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness, { withRuntime: true }));
    const result = await uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir });
    assert.equal(fs.existsSync(installed.pluginTargetDir), false);
    assert.equal(fs.existsSync(installed.manifestPath), false);
    const config = JSON.parse(fs.readFileSync(path.join(harness.stateDir, 'config.json'), 'utf8'));
    assert.equal(config.enabled, false);
    assert.equal(result.preserved.length, 0);
  });
});

test('uninstall never deletes foreign unlisted files', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const foreignPath = path.join(installed.pluginTargetDir, 'user-notes.txt');
    fs.writeFileSync(foreignPath, 'keep me');
    await uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir });
    assert.equal(fs.readFileSync(foreignPath, 'utf8'), 'keep me');
    assert.equal(fs.existsSync(installed.manifestPath), false);
  });
});

test('double uninstall is idempotent', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness));
    const options = { pluginDir: harness.pluginDir, stateDir: harness.stateDir };
    await uninstallTheme(options);
    const before = snapshotTree(harness.root);
    const second = await uninstallTheme(options);
    assert.deepEqual(second, { alreadyUninstalled: true, removed: [], preserved: [] });
    assert.deepEqual(snapshotTree(harness.root), before);
  });
});

test('uninstall rejects a manifest owned by another product', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const manifest = JSON.parse(fs.readFileSync(installed.manifestPath, 'utf8'));
    manifest.ownerId = 'another-product';
    fs.writeFileSync(installed.manifestPath, JSON.stringify(manifest));
    await assert.rejects(
      uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir }),
      (error) => error.code === 'OWNERSHIP_MISMATCH' && error.exitCode === EXIT_CODES.OWNERSHIP_MISMATCH,
    );
    assert.equal(fs.existsSync(path.join(installed.pluginTargetDir, 'plugin.json')), true);
  });
});

test('doctor is strictly read-only and redacts its report', async () => {
  await withHarness(async (harness) => {
    await installTheme(installOptions(harness, { withRuntime: true }));
    const before = snapshotTree(harness.root);
    const report = await runDoctor({
      distDir: harness.distDir,
      pluginDir: harness.pluginDir,
      stateDir: harness.stateDir,
      conflictDetector: async () => ({ conflict: false, detail: harness.root }),
      cdpProbe: async () => ({ daemonRunning: true, hostCdpReachable: false, detail: os.homedir() }),
    });
    assert.equal(report.node.supported, true);
    assert.equal(report.officialPlugin.matchesManifest, true);
    assert.equal(report.runtimeConfig.enabled, true);
    assert.equal(report.cdp.daemonRunning, true);
    assert.equal(report.cdp.hostCdpReachable, false);
    assert.deepEqual(snapshotTree(harness.root), before);
    const formatted = formatDoctorReport(report);
    assert.ok(!JSON.stringify(report).includes(os.homedir()));
    assert.ok(!formatted.includes(os.homedir()));
    assert.ok(!JSON.stringify(report).includes(harness.root));
    assert.ok(!formatted.includes(harness.root));
  });
});

test('CLI JSON install and uninstall output redact local paths', async () => {
  await withHarness(async (harness) => {
    const common = ['--plugin-dir', harness.pluginDir, '--state-dir', harness.stateDir, '--json'];
    const installed = spawnSync(process.execPath, [cliPath, 'install', ...common], { encoding: 'utf8' });
    assert.equal(installed.status, 0, installed.stderr);
    assert.doesNotThrow(() => JSON.parse(installed.stdout));
    assert.equal(installed.stdout.includes(harness.root), false);
    const uninstalled = spawnSync(process.execPath, [cliPath, 'uninstall', ...common], { encoding: 'utf8' });
    assert.equal(uninstalled.status, 0, uninstalled.stderr);
    assert.doesNotThrow(() => JSON.parse(uninstalled.stdout));
    assert.equal(uninstalled.stdout.includes(harness.root), false);
  });
});

test('relaunch resolves a standard executable and CLI returns a valid plan', async () => {
  const { resolveAntigravityExecutable } = await import('../src/cli/launcher.mjs');
  assert.equal(typeof resolveAntigravityExecutable, 'function');
  if (typeof resolveAntigravityExecutable !== 'function') return;

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-launcher-'));
  try {
    const executablePath = path.join(root, 'Programs', 'Antigravity', 'Antigravity.exe');
    fs.mkdirSync(path.dirname(executablePath), { recursive: true });
    fs.writeFileSync(executablePath, '');
    assert.equal(resolveAntigravityExecutable({
      platform: 'win32',
      env: { LOCALAPPDATA: root },
    }), executablePath);

    const result = spawnSync(process.execPath, [cliPath, 'relaunch', '--allow-self-relaunch', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1234' },
    });
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(typeof plan.executablePath, 'string');
    assert.ok(plan.executablePath.length > 0);
    assert.ok(plan.args.includes('--remote-debugging-port=0'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('safe relaunch blocks active agent sessions and launcher plans use an isolated profile', () => {
  assert.doesNotThrow(() => checkSafeRelaunch({ env: {} }));
  assert.throws(
    () => checkSafeRelaunch({ env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1234' } }),
    (error) => error.code === 'EXTERNAL_CONFLICT' && error.exitCode === EXIT_CODES.EXTERNAL_CONFLICT,
  );
  assert.doesNotThrow(() => checkSafeRelaunch({
    env: { ANTIGRAVITY_CSRF_TOKEN: 'secret' },
    allowSelfRelaunch: true,
  }));
  const mergedPlan = buildLauncherPlan({
    platform: 'win32',
    executablePath: 'C:\\Tools\\Antigravity.exe',
    userDataDir: 'C:\\Tools\\VanGoghProfile',
  });
  assert.equal(mergedPlan.mutatesOfficialShortcut, true);
  assert.equal(mergedPlan.shortcutName, 'Antigravity.lnk');
  assert.ok(mergedPlan.args.includes('--remote-debugging-port=0'));
  assert.ok(mergedPlan.args.includes('--user-data-dir=C:\\Tools\\VanGoghProfile'));
  assert.ok(!mergedPlan.args.includes('--remote-allow-origins=*'));
  assert.equal(mergedPlan.args.filter((arg) => arg.startsWith('--remote-debugging-port=')).length, 1);

  const standalonePlan = buildLauncherPlan({
    platform: 'win32',
    executablePath: 'C:\\Tools\\Antigravity.exe',
    userDataDir: 'C:\\Tools\\VanGoghProfile',
    standalone: true,
  });
  assert.equal(standalonePlan.mutatesOfficialShortcut, false);
  assert.ok(standalonePlan.shortcutName.includes('Van Gogh'));
});

test('cross-version upgrade preserves a user-modified file that the new release removed', async () => {
  await withHarness(async (harness) => {
    const first = await installTheme(installOptions(harness));
    const removedRel = 'themes/legacy-theme.json';
    const removedPath = path.join(harness.pluginDir, OWNER_ID, ...removedRel.split('/'));
    fs.mkdirSync(path.dirname(removedPath), { recursive: true });
    fs.writeFileSync(removedPath, '{"id":"legacy","v":1}\n');
    const origSha = JSON.parse(fs.readFileSync(first.manifestPath, 'utf8')).files[0].sha256;
    const manifest = JSON.parse(fs.readFileSync(first.manifestPath, 'utf8'));
    manifest.files.push({
      relPath: removedRel,
      targetPath: removedPath,
      sha256: origSha,
      bytes: 23,
    });
    fs.writeFileSync(first.manifestPath, JSON.stringify(manifest, null, 2));
    // User modifies the legacy file so its hash differs from prior manifest
    fs.writeFileSync(removedPath, '{"id":"legacy","user":"customized"}\n');

    const upgraded = await installTheme(installOptions(harness));
    assert.ok(upgraded.preservedUserModified.includes(removedRel));
    assert.equal(fs.readFileSync(removedPath, 'utf8'), '{"id":"legacy","user":"customized"}\n');
  });
});

test('uninstall rejects a symlink or junction replacing the plugin root directory even with force', async () => {
  await withHarness(async (harness) => {
    const installed = await installTheme(installOptions(harness));
    const pluginTargetDir = path.join(harness.pluginDir, OWNER_ID);
    const externalDir = path.join(harness.root, 'external-root');
    fs.mkdirSync(path.join(externalDir, 'themes'), { recursive: true });
    const firstRel = installed.files[0].relPath;
    const externalVictim = path.join(externalDir, ...firstRel.split('/'));
    fs.mkdirSync(path.dirname(externalVictim), { recursive: true });
    fs.writeFileSync(externalVictim, 'DO-NOT-DELETE');

    fs.rmSync(pluginTargetDir, { recursive: true, force: true });
    fs.symlinkSync(externalDir, pluginTargetDir, process.platform === 'win32' ? 'junction' : 'dir');

    for (const force of [false, true]) {
      await assert.rejects(
        uninstallTheme({ pluginDir: harness.pluginDir, stateDir: harness.stateDir, force }),
        (error) => error.code === 'OWNERSHIP_MISMATCH' && error.exitCode === EXIT_CODES.OWNERSHIP_MISMATCH,
      );
      assert.equal(fs.readFileSync(externalVictim, 'utf8'), 'DO-NOT-DELETE');
    }
  });
});

test('reinstall falls back to transactional in-place sync when directory rename fails with EPERM', async () => {
  await withHarness(async (harness) => {
    const first = await installTheme(installOptions(harness));
    const userAdded = path.join(first.pluginTargetDir, 'notes', 'keep.txt');
    fs.mkdirSync(path.dirname(userAdded), { recursive: true });
    fs.writeFileSync(userAdded, 'user note');

    // Add a stale unmodified owned file to prior manifest so we verify removal in-place
    const staleRel = 'themes/stale.json';
    const stalePath = path.join(first.pluginTargetDir, ...staleRel.split('/'));
    fs.writeFileSync(stalePath, '{"stale":true}\n');
    const priorManifest = JSON.parse(fs.readFileSync(first.manifestPath, 'utf8'));
    priorManifest.files.push({
      relPath: staleRel,
      targetPath: stalePath,
      sha256: sha256File(stalePath),
      bytes: fs.statSync(stalePath).size,
    });
    fs.writeFileSync(first.manifestPath, JSON.stringify(priorManifest, null, 2));

    // Mutate dist/plugin/plugin.json and its manifest hash to simulate a version bump
    const distPluginJson = path.join(harness.distDir, 'plugin', 'plugin.json');
    const updatedPluginJson = `${fs.readFileSync(distPluginJson, 'utf8').trim()}\n`;
    const parsedPlugin = JSON.parse(updatedPluginJson);
    parsedPlugin.version = '0.2.1';
    const nextPluginText = `${JSON.stringify(parsedPlugin, null, 2)}\n`;
    fs.writeFileSync(distPluginJson, nextPluginText);
    const buildManifestPath = path.join(harness.distDir, 'manifest.json');
    const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, 'utf8'));
    buildManifest.files['plugin/plugin.json'] = {
      sha256: sha256File(distPluginJson),
      bytes: fs.statSync(distPluginJson).size,
    };
    fs.writeFileSync(buildManifestPath, JSON.stringify(buildManifest, null, 2));

    const epermRename = (from, to) => {
      if (path.resolve(from) === path.resolve(first.pluginTargetDir)) {
        const err = new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`);
        err.code = 'EPERM';
        throw err;
      }
      return fs.renameSync(from, to);
    };

    const upgraded = await installTheme(installOptions(harness, {
      withRuntime: true,
      renameSyncForTest: epermRename,
    }));
    assert.equal(upgraded.runtimeEnabled, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(first.pluginTargetDir, 'plugin.json'), 'utf8')).version, '0.2.1');
    assert.equal(fs.readFileSync(userAdded, 'utf8'), 'user note');
    assert.equal(fs.existsSync(stalePath), false);
    assert.deepEqual(fs.readdirSync(harness.pluginDir), [OWNER_ID]);
    const nextManifest = JSON.parse(fs.readFileSync(first.manifestPath, 'utf8'));
    assert.equal(nextManifest.runtimeEnabled, true);
    assert.equal(nextManifest.files.some((entry) => entry.relPath === staleRel), false);
  });
});

test('in-place fallback rolls back modified files if a later step fails', async () => {
  await withHarness(async (harness) => {
    const first = await installTheme(installOptions(harness));
    const distPluginJson = path.join(harness.distDir, 'plugin', 'plugin.json');
    const parsedPlugin = JSON.parse(fs.readFileSync(distPluginJson, 'utf8'));
    parsedPlugin.version = '0.2.2';
    fs.writeFileSync(distPluginJson, `${JSON.stringify(parsedPlugin, null, 2)}\n`);
    const buildManifestPath = path.join(harness.distDir, 'manifest.json');
    const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, 'utf8'));
    buildManifest.files['plugin/plugin.json'] = {
      sha256: sha256File(distPluginJson),
      bytes: fs.statSync(distPluginJson).size,
    };
    fs.writeFileSync(buildManifestPath, JSON.stringify(buildManifest, null, 2));

    const beforePlugin = snapshotTree(harness.pluginDir);
    const beforeState = snapshotTree(harness.stateDir);
    const epermRename = (from, to) => {
      if (path.resolve(from) === path.resolve(first.pluginTargetDir)) {
        const err = new Error('EPERM: locked directory');
        err.code = 'EPERM';
        throw err;
      }
      return fs.renameSync(from, to);
    };

    await assert.rejects(
      installTheme(installOptions(harness, {
        withRuntime: true,
        renameSyncForTest: epermRename,
        failAfterInPlaceSyncForTest: true,
      })),
      (error) => error.code === 'INSTALL_FAILED' && error.exitCode === EXIT_CODES.INSTALL_FAILED,
    );
    assert.deepEqual(snapshotTree(harness.pluginDir), beforePlugin);
    assert.deepEqual(snapshotTree(harness.stateDir), beforeState);
  });
});

test('Windows launcher VBS writes UTF-16 LE BOM with Chinese path safety and state-dir', () => {
  const buf = buildWindowsLauncherVbs({
    executablePath: 'C:\\Users\\测试用户\\Antigravity.exe',
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    cliPath: 'D:\\工作区\\src\\cli\\index.mjs',
    stateDir: 'C:\\Users\\测试用户\\.gemini\\antigravity\\vangogh-theme',
  });
  assert.equal(buf[0], 0xFF);
  assert.equal(buf[1], 0xFE);
  const decoded = buf.subarray(2).toString('utf16le');
  assert.ok(decoded.includes('测试用户'));
  assert.ok(decoded.includes('--remote-debugging-port=0'));
  assert.ok(decoded.includes('--state-dir'));
});

test('stopBackgroundDaemon cleans up stale daemon locks safely', (t) => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-stop-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const lockPath = path.join(stateDir, 'daemon.lock');
  fs.writeFileSync(lockPath, JSON.stringify({ ownerId: OWNER_ID, pid: 4294967295 }));
  const res = stopBackgroundDaemon({ stateDir });
  assert.equal(res.stopped, true);
  assert.equal(fs.existsSync(lockPath), false);
});
