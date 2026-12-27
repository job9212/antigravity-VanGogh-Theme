#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { EXIT_CODES, ThemeError } from '../shared/errors.mjs';
import {
  resolveAntigravityPluginDir,
  resolveAntigravityUserDataDirs,
  resolveRuntimeStateDir,
  sanitizeForLog,
} from '../shared/paths.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distDir = path.join(rootDir, 'dist');

function usage() {
  return [
    'Usage: ag-vangogh-theme <command> [options]',
    '',
    'Commands:',
    '  build                                     Build deterministic official plugin and runtime bundle into dist/',
    '  verify                                    Verify dist/ manifest hashes, size limits, and privacy rules',
    '  install [--dry-run] [--with-runtime] [--skip-fonts]  Transactionally install official plugin (runtime opt-in; auto-fetches missing open-source fonts with --with-runtime)',
    '  uninstall [--dry-run] [--force]           Roll back owned files using install-manifest.json and restore desktop shortcut',
    '  status [--json]                           Read-only status summary',
    '  doctor [--json]                           Read-only environment, font, conflict, and CDP diagnostics',
    '  inject [--once] [--teardown]              Attach via loopback CDP for one-shot inject or teardown',
    '  daemon                                    Run loopback CDP hot-reload daemon in foreground',
    '  start-daemon                              Start detached background daemon (requires enabled runtime)',
    '  stop-daemon                               Stop the background daemon cleanly',
    '  create-shortcut [--dry-run] [--standalone] [--executable <path>]  Merge Van Gogh CDP launcher into Antigravity desktop shortcut',
    '  install-fonts [--from <dir-or-archive>] [--dry-run] [--force]     Auto-download open-source fonts or install local .ttf/.otf/.zip/.7z fonts',
    '  relaunch [--allow-self-relaunch] [--executable <path>]  Validate guard and print launcher plan',
  ].join('\n');
}

function parseFlags(argv) {
  const flags = {
    dryRun: false,
    withRuntime: false,
    skipFonts: false,
    standalone: false,
    force: false,
    json: false,
    once: false,
    teardown: false,
    allowSelfRelaunch: false,
    pluginDir: undefined,
    stateDir: undefined,
    executable: undefined,
    from: undefined,
    outDir: undefined,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') flags.dryRun = true;
    else if (token === '--with-runtime') flags.withRuntime = true;
    else if (token === '--skip-fonts') flags.skipFonts = true;
    else if (token === '--standalone') flags.standalone = true;
    else if (token === '--force') flags.force = true;
    else if (token === '--json') flags.json = true;
    else if (token === '--once') flags.once = true;
    else if (token === '--teardown') flags.teardown = true;
    else if (token === '--allow-self-relaunch') flags.allowSelfRelaunch = true;
    else if (token === '--plugin-dir') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new ThemeError('INVALID_ARGS', '--plugin-dir requires a path value');
      flags.pluginDir = next;
    } else if (token === '--state-dir') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new ThemeError('INVALID_ARGS', '--state-dir requires a path value');
      flags.stateDir = next;
    } else if (token === '--executable') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new ThemeError('INVALID_ARGS', '--executable requires a path value');
      flags.executable = next;
    } else if (token === '--from') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new ThemeError('INVALID_ARGS', '--from requires a directory or .zip path');
      flags.from = next;
    } else if (token === '--out-dir') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new ThemeError('INVALID_ARGS', '--out-dir requires a directory path');
      flags.outDir = next;
    } else {
      throw new ThemeError('INVALID_ARGS', `Unknown option: ${token}\n${usage()}`);
    }
  }
  return flags;
}

function defaultPluginParentDir(flags) {
  if (flags.pluginDir) return path.resolve(flags.pluginDir);
  return path.dirname(resolveAntigravityPluginDir());
}

function defaultStateDir(flags) {
  if (flags.stateDir) return path.resolve(flags.stateDir);
  return resolveRuntimeStateDir();
}

function redactJson(value, privatePaths = [], seen = new Set()) {
  if (typeof value === 'string') {
    let result = sanitizeForLog(value).replace(/wss?:\/\/[^\s<>"']+/giu, '<cdp>');
    for (const privatePath of privatePaths.filter(Boolean).sort((a, b) => b.length - a.length)) {
      result = result.replaceAll(privatePath, '<path>');
    }
    return result;
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => redactJson(entry, privatePaths, seen));
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    redactJson(key, privatePaths),
    redactJson(entry, privatePaths, seen),
  ]));
}

function writeJson(value, privatePaths = []) {
  process.stdout.write(`${JSON.stringify(redactJson(value, privatePaths), null, 2)}\n`);
}

async function runInject(flags) {
  const [{ loadRuntimeConfig }, {
    createCdpClient,
    injectOnce,
    listWorkbenchTargets,
    readDevToolsActivePort,
    teardownTarget,
  }] = await Promise.all([
    import('../shared/config.mjs'),
    import('../daemon/lifecycle.mjs'),
  ]);
  const stateDir = defaultStateDir(flags);
  const config = loadRuntimeConfig(path.join(stateDir, 'config.json'));
  if (!flags.teardown && !config.enabled) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime is disabled in config. Run "install --with-runtime" first.');
  }
  const bundlePath = path.join(distDir, 'bundle.js');
  if (!flags.teardown && !fs.existsSync(bundlePath)) {
    throw new ThemeError('VALIDATION_FAILED', 'dist/bundle.js is missing. Run "build" first.');
  }
  const userDataDirs = resolveAntigravityUserDataDirs();
  const { port } = await readDevToolsActivePort({ userDataDirs });
  const targets = await listWorkbenchTargets({ port });
  if (targets.length === 0) {
    throw new ThemeError('UNSUPPORTED_ENV', 'No Antigravity workbench target found on loopback CDP.');
  }
  const bundleSource = flags.teardown ? '' : fs.readFileSync(bundlePath, 'utf8');
  const results = await Promise.all(targets.map(async (target) => {
    const client = createCdpClient({ wsUrl: target.webSocketDebuggerUrl, expectedPort: port, targetId: target.id });
    try {
      await client.connect();
      if (flags.teardown) {
        const res = await teardownTarget(client);
        return { id: target.id, action: 'teardown', result: res };
      }
      const res = await injectOnce(client, { bundleSource, config });
      return { id: target.id, action: 'inject', result: res };
    } finally {
      await client.close();
    }
  }));
  if (flags.json) {
    writeJson({ ok: true, targets: results }, [rootDir, stateDir]);
  } else {
    process.stdout.write(`${flags.teardown ? 'Teardown' : 'Injection'} completed across ${results.length} target(s).\n`);
  }
}

async function run(command, rawFlags) {
  const flags = parseFlags(rawFlags);

  if (command === 'build') {
    const { buildAll, loadRuntimeSources } = await import('../shared/compiler.mjs');
    const result = buildAll({
      rootDir,
      themesDir: path.join(rootDir, 'themes'),
      distDir,
      runtimeFiles: loadRuntimeSources(path.join(rootDir, 'src', 'runtime')),
    });
    process.stdout.write(`Built ${result.fileCount} deterministic files in dist/.\n`);
    return;
  }

  if (command === 'verify') {
    const { verifyBuild } = await import('../shared/compiler.mjs');
    verifyBuild(distDir);
    process.stdout.write('Verified dist/ hashes, size limits, and privacy checks.\n');
    return;
  }

  if (command === 'install') {
    if (flags.dryRun && !fs.existsSync(path.join(distDir, 'manifest.json'))) {
      throw new ThemeError('VALIDATION_FAILED', 'dist/ is not built yet. Run "build" first before "install --dry-run".');
    }
    if (!fs.existsSync(path.join(distDir, 'manifest.json'))) {
      const { buildAll, loadRuntimeSources } = await import('../shared/compiler.mjs');
      buildAll({
        rootDir,
        themesDir: path.join(rootDir, 'themes'),
        distDir,
        runtimeFiles: loadRuntimeSources(path.join(rootDir, 'src', 'runtime')),
      });
    }
    const { installTheme } = await import('./install.mjs');
    const result = await installTheme({
      distDir,
      pluginDir: defaultPluginParentDir(flags),
      stateDir: defaultStateDir(flags),
      withRuntime: flags.withRuntime,
      dryRun: flags.dryRun,
    });
    let fontResult = null;
    if (flags.withRuntime && !flags.dryRun && !flags.skipFonts) {
      try {
        const { downloadAndInstallOpenSourceFonts } = await import('./fonts.mjs');
        fontResult = await downloadAndInstallOpenSourceFonts({
          onProgress: (msg) => {
            if (!flags.json) process.stdout.write(`${msg}\n`);
          },
        });
      } catch (fontErr) {
        fontResult = { error: fontErr.message };
      }
    }
    if (flags.json) {
      writeJson({ ...result, ...(fontResult ? { fonts: fontResult } : {}) }, [rootDir, defaultPluginParentDir(flags), defaultStateDir(flags)]);
    } else if (flags.dryRun) {
      process.stdout.write(`Dry-run: ${result.actions.length} planned action(s) (no files modified).\n`);
    } else {
      process.stdout.write(
        `Installed official theme plugin (${result.actions.length} action(s), runtime=${result.runtimeEnabled ? 'enabled' : 'disabled'}).\n`,
      );
      if (fontResult?.installedCount > 0) {
        process.stdout.write(`Auto-installed ${fontResult.installedCount} open-source font file(s). Reopen Antigravity to apply.\n`);
      } else if (fontResult?.error) {
        process.stdout.write(`Warning: automatic open-source font download skipped (${fontResult.error}). Run "install-fonts" later when online.\n`);
      }
    }
    return;
  }

  if (command === 'uninstall') {
    const { uninstallTheme } = await import('./uninstall.mjs');
    const result = await uninstallTheme({
      pluginDir: defaultPluginParentDir(flags),
      stateDir: defaultStateDir(flags),
      dryRun: flags.dryRun,
      force: flags.force,
    });
    if (flags.json) {
      writeJson(result, [rootDir, defaultPluginParentDir(flags), defaultStateDir(flags)]);
    } else if (result.alreadyUninstalled) {
      process.stdout.write('Already uninstalled (no install manifest found).\n');
    } else if (flags.dryRun) {
      process.stdout.write(
        `Dry-run: would remove ${result.toRemove.length} owned file(s) and preserve ${result.toPreserve.length} modified file(s).\n`,
      );
    } else {
      process.stdout.write(
        `Uninstalled: removed ${result.removed.length} owned file(s), preserved ${result.preserved.length} modified file(s).\n`,
      );
    }
    return;
  }

  if (command === 'doctor' || command === 'status') {
    const { formatDoctorReport, runDoctor } = await import('./doctor.mjs');
    const report = await runDoctor({
      distDir,
      pluginDir: defaultPluginParentDir(flags),
      stateDir: defaultStateDir(flags),
    });
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatDoctorReport(report));
    }
    if (command === 'doctor' && !report.node.supported) {
      throw new ThemeError('UNSUPPORTED_ENV', 'Node.js 22.4.0 or newer is required');
    }
    return;
  }

  if (command === 'inject') {
    await runInject(flags);
    return;
  }

  if (command === 'daemon') {
    const { createDaemon } = await import('../daemon/daemon.mjs');
    const stateDir = defaultStateDir(flags);
    const daemon = createDaemon({
      stateDir,
      bundlePath: path.join(distDir, 'bundle.js'),
      configPath: path.join(stateDir, 'config.json'),
      userDataDirs: resolveAntigravityUserDataDirs(),
      maxRetries: Infinity,
      watchFiles: true,
      onFatal: (error) => {
        process.exitCode = error instanceof ThemeError ? error.exitCode : EXIT_CODES.UNEXPECTED;
      },
    });
    await daemon.start();
    const shutdown = async () => {
      await daemon.stop();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return;
  }

  if (command === 'start-daemon') {
    const [{ loadRuntimeConfig }, { assertNoExternalConflict }, { startBackgroundDaemon }] = await Promise.all([
      import('../shared/config.mjs'),
      import('../daemon/conflict.mjs'),
      import('./launcher.mjs'),
    ]);
    const stateDir = defaultStateDir(flags);
    const config = loadRuntimeConfig(path.join(stateDir, 'config.json'));
    if (!config.enabled) {
      throw new ThemeError('VALIDATION_FAILED', 'Runtime is disabled in config. Run "install --with-runtime" first.');
    }
    assertNoExternalConflict();
    const res = startBackgroundDaemon({
      daemonScriptPath: path.join(rootDir, 'src', 'daemon', 'daemon.mjs'),
      stateDir,
    });
    if (flags.json) writeJson(res, [rootDir, stateDir]);
    else if (res.alreadyRunning) process.stdout.write(`Background daemon is already running (pid ${res.pid}).\n`);
    else process.stdout.write(`Started background daemon (pid ${res.pid}).\n`);
    return;
  }

  if (command === 'stop-daemon') {
    const { stopBackgroundDaemon } = await import('./launcher.mjs');
    const stateDir = defaultStateDir(flags);
    const res = stopBackgroundDaemon({ stateDir });
    if (flags.json) writeJson(res, [rootDir, stateDir]);
    else if (res.alreadyStopped) process.stdout.write('Background daemon is not running.\n');
    else process.stdout.write(`Stopped background daemon (pid ${res.pid}).\n`);
    return;
  }

  if (command === 'create-shortcut') {
    const { createStandaloneShortcut, resolveAntigravityExecutable } = await import('./launcher.mjs');
    const res = createStandaloneShortcut({
      executablePath: flags.executable ? path.resolve(flags.executable) : resolveAntigravityExecutable(),
      userDataDir: resolveAntigravityUserDataDirs()[0],
      outputDir: flags.outDir,
      cliPath: fileURLToPath(import.meta.url),
      stateDir: defaultStateDir(flags),
      standalone: flags.standalone,
      dryRun: flags.dryRun,
    });
    if (flags.json) writeJson(res, [rootDir, defaultStateDir(flags)]);
    else if (res.dryRun) process.stdout.write(`Dry-run: would ${res.merged ? 'update' : 'create'} shortcut "${res.plan.shortcutName}".\n`);
    else if (res.merged) process.stdout.write(`Merged Van Gogh launcher into desktop shortcut "${res.plan.shortcutName}" (backup saved for uninstall).\n`);
    else process.stdout.write(`Created standalone shortcut "${res.plan.shortcutName}" (official shortcuts untouched).\n`);
    return;
  }

  if (command === 'install-fonts') {
    if (flags.from) {
      const { installFontsFromPath } = await import('./fonts.mjs');
      const res = installFontsFromPath({ fromPath: flags.from, dryRun: flags.dryRun });
      if (flags.json) writeJson(res, [rootDir]);
      else if (res.dryRun) process.stdout.write(`Dry-run: found ${res.plannedCount} font file(s) and ${res.zipCount} archive(s).\n`);
      else process.stdout.write(`Installed and registered ${res.installedCount} font file(s). Reopen Antigravity to apply.\n`);
      return;
    }
    const { downloadAndInstallOpenSourceFonts } = await import('./fonts.mjs');
    const res = await downloadAndInstallOpenSourceFonts({
      dryRun: flags.dryRun,
      force: flags.force,
      onProgress: (msg) => {
        if (!flags.json) process.stdout.write(`${msg}\n`);
      },
    });
    if (flags.json) writeJson(res, [rootDir]);
    else if (res.alreadyInstalled) process.stdout.write('All open-source fonts (LXGWWenKai, SarasaUiSC, SarasaMonoSlabSC) are already installed.\n');
    else if (res.dryRun) process.stdout.write(`Dry-run: would download and install missing open-source font(s): ${res.toDownload.join(', ')}.\n`);
    else process.stdout.write(`Downloaded, installed, and registered ${res.installedCount} open-source font file(s). Reopen Antigravity to apply.\n`);
    return;
  }

  if (command === 'relaunch') {
    const { buildLauncherPlan, checkSafeRelaunch, resolveAntigravityExecutable } = await import('./launcher.mjs');
    checkSafeRelaunch({ allowSelfRelaunch: flags.allowSelfRelaunch });
    const plan = buildLauncherPlan({
      executablePath: flags.executable ? path.resolve(flags.executable) : resolveAntigravityExecutable(),
      userDataDir: resolveAntigravityUserDataDirs()[0],
    });
    if (flags.json) {
      writeJson(plan, [rootDir]);
    } else {
      process.stdout.write(
        `Relaunch guard passed. Isolated launcher plan (${plan.platform}): ${plan.args.join(' ')}\n`,
      );
    }
    return;
  }

  if (command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  throw new ThemeError('INVALID_ARGS', usage());
}

try {
  const args = process.argv.slice(2);
  if (args.length === 0) throw new ThemeError('INVALID_ARGS', usage());
  await run(args[0], args.slice(1));
} catch (error) {
  const exitCode = error instanceof ThemeError ? error.exitCode : EXIT_CODES.UNEXPECTED;
  process.stderr.write(`${sanitizeForLog(error.message).replace(/wss?:\/\/[^\s<>"']+/giu, '<cdp>')}\n`);
  process.exitCode = exitCode;
}
