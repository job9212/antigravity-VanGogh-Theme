import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRuntimeConfig, saveRuntimeConfig } from '../shared/config.mjs';
import { ThemeError } from '../shared/errors.mjs';
import { canonicalJsonStringify, sha256File } from '../shared/manifest.mjs';
import { isSubpathSafe } from '../shared/paths.mjs';

export const INSTALL_MANIFEST_NAME = 'install-manifest.json';
export const OWNER_ID = 'antigravity-vangogh-theme';

function listPluginFiles(sourceDir) {
  const files = [];
  function visit(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute, relPath);
      else if (entry.isFile()) files.push(relPath);
      else throw new Error(`Unsupported plugin source entry: ${relPath}`);
    }
  }
  visit(sourceDir);
  return files;
}

function listExistingFiles(pluginTargetDir) {
  const files = new Map();
  function visit(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        throw new ThemeError('OWNERSHIP_MISMATCH', 'The owned plugin directory contains a symlink or junction');
      }
      if (stat.isDirectory()) visit(absolute, relPath);
      else if (stat.isFile()) files.set(relPath, absolute);
      else throw new ThemeError('OWNERSHIP_MISMATCH', 'The owned plugin directory contains an unsupported entry');
    }
  }
  visit(pluginTargetDir);
  return files;
}

function readBuildManifest(distDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
  if (manifest.schemaVersion !== 1 || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
    throw new Error('Build manifest has an invalid schema');
  }
  return manifest;
}

function readOwnedManifest(manifestPath, pluginTargetDir) {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (cause) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'Cannot overwrite an existing plugin directory without a readable owned manifest', { cause });
  }
  if (!manifest || manifest.ownerId !== OWNER_ID || !Array.isArray(manifest.files)) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'The existing plugin directory is not owned by this installer');
  }
  const entries = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.relPath !== 'string' || typeof entry.sha256 !== 'string'
      || !Number.isInteger(entry.bytes) || typeof entry.targetPath !== 'string') {
      throw new ThemeError('OWNERSHIP_MISMATCH', 'The existing install manifest contains an invalid file entry');
    }
    const expectedPath = path.join(pluginTargetDir, ...entry.relPath.split('/'));
    if (!isSubpathSafe(pluginTargetDir, expectedPath) || path.resolve(entry.targetPath) !== path.resolve(expectedPath)) {
      throw new ThemeError('OWNERSHIP_MISMATCH', 'The existing install manifest contains a file outside the plugin directory');
    }
    entries.set(entry.relPath, entry);
  }
  return { manifest, entries };
}

function createFilePlans(distDir, pluginTargetDir) {
  const sourceDir = path.join(distDir, 'plugin');
  const buildManifest = readBuildManifest(distDir);
  return listPluginFiles(sourceDir).map((relPath) => {
    const sourcePath = path.join(sourceDir, ...relPath.split('/'));
    const targetPath = path.join(pluginTargetDir, ...relPath.split('/'));
    const expected = buildManifest.files[`plugin/${relPath}`];
    if (!expected) throw new Error(`Build manifest does not declare plugin/${relPath}`);
    const sourceBytes = fs.statSync(sourcePath).size;
    if (sourceBytes !== expected.bytes || sha256File(sourcePath) !== expected.sha256) {
      throw new Error(`Build hash mismatch for plugin/${relPath}`);
    }
    let action = 'create';
    if (fs.existsSync(targetPath)) {
      const stat = fs.statSync(targetPath);
      action = stat.isFile() && stat.size === expected.bytes && sha256File(targetPath) === expected.sha256
        ? 'unchanged'
        : 'update';
    }
    return {
      action,
      relPath,
      sourcePath,
      targetPath,
      sha256: expected.sha256,
      bytes: expected.bytes,
    };
  });
}

export async function defaultConflictDetector() {
  const modulePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'daemon', 'conflict.mjs');
  if (!fs.existsSync(modulePath)) throw new Error('External conflict detector is unavailable');
  const module = await import(pathToFileURL(modulePath).href);
  const detector = module.detectExternalConflict || module.detectConflicts || module.detectConflict || module.checkForConflicts || module.default;
  if (typeof detector !== 'function') throw new Error('External conflict detector has no supported export');
  return detector();
}

function atomicWrite(filePath, contents) {
  const temporary = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporary, contents, { mode: 0o600 });
    try {
      fs.renameSync(temporary, filePath);
    } catch (renameError) {
      if (!isLockedDirectoryRenameError(renameError)) throw renameError;
      fs.writeFileSync(filePath, contents, { mode: 0o600 });
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function publicAction(entry) {
  return { action: entry.action, relPath: entry.relPath, targetPath: entry.targetPath };
}

function copyStagedFile(sourcePath, stagedPath) {
  fs.mkdirSync(path.dirname(stagedPath), { recursive: true });
  fs.copyFileSync(sourcePath, stagedPath);
}

function isLockedDirectoryRenameError(error) {
  return Boolean(error && (error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES'));
}

function pruneEmptySubdirs(rootDir, startDir) {
  let current = path.resolve(startDir);
  const root = path.resolve(rootDir);
  while (current !== root && isSubpathSafe(root, current)) {
    if (!fs.existsSync(current)) break;
    if (fs.readdirSync(current).length > 0) break;
    fs.rmdirSync(current);
    current = path.dirname(current);
  }
}

export async function installTheme({
  distDir,
  pluginDir,
  stateDir,
  withRuntime = false,
  dryRun = false,
  conflictDetector,
  failAfterCopyForTest = false,
  renameSyncForTest,
  failAfterInPlaceSyncForTest = false,
} = {}) {
  if (!distDir || !pluginDir || !stateDir) {
    throw new ThemeError('INVALID_ARGS', 'installTheme requires distDir, pluginDir, and stateDir');
  }
  const resolvedDistDir = path.resolve(distDir);
  const pluginTargetDir = path.join(path.resolve(pluginDir), OWNER_ID);
  const resolvedStateDir = path.resolve(stateDir);
  const manifestPath = path.join(resolvedStateDir, INSTALL_MANIFEST_NAME);
  const configPath = path.join(resolvedStateDir, 'config.json');
  const stagingDir = path.join(path.resolve(pluginDir), `.${OWNER_ID}.staging-${process.pid}`);
  const backupDir = path.join(path.resolve(pluginDir), `.${OWNER_ID}.backup-${process.pid}`);
  let createdStaging = false;
  let createdBackup = false;
  if (fs.existsSync(stagingDir) || fs.existsSync(backupDir)) {
    throw new ThemeError('INSTALL_FAILED', 'A pre-existing installer staging or backup directory blocks installation');
  }

  let config;
  let plans;
  let priorEntries = new Map();
  let existingFiles = new Map();
  const preservedUserModified = [];
  const preservedUserAdded = [];
  try {
    config = loadRuntimeConfig(configPath);
    if (fs.existsSync(pluginTargetDir)) {
      if (!fs.lstatSync(pluginTargetDir).isDirectory() || fs.lstatSync(pluginTargetDir).isSymbolicLink()) {
        throw new ThemeError('OWNERSHIP_MISMATCH', 'The existing plugin target is not an owned directory');
      }
      const prior = readOwnedManifest(manifestPath, pluginTargetDir);
      priorEntries = prior.entries;
      existingFiles = listExistingFiles(pluginTargetDir);
    }
    plans = createFilePlans(resolvedDistDir, pluginTargetDir);
  } catch (cause) {
    if (cause instanceof ThemeError && cause.code === 'OWNERSHIP_MISMATCH') throw cause;
    throw new ThemeError('INSTALL_FAILED', 'Cannot prepare the official theme plugin installation', { cause });
  }

  const plannedPaths = new Set(plans.map((entry) => entry.relPath));
  for (const entry of plans) {
    const currentPath = existingFiles.get(entry.relPath);
    const priorEntry = priorEntries.get(entry.relPath);
    if (currentPath && !priorEntry) {
      entry.action = 'preservedUserAdded';
      entry.preserveFrom = currentPath;
      preservedUserAdded.push(entry.relPath);
    } else if (currentPath && priorEntry && sha256File(currentPath) !== priorEntry.sha256) {
      entry.action = 'preservedUserModified';
      entry.preserveFrom = currentPath;
      entry.manifestEntry = { ...priorEntry };
      preservedUserModified.push(entry.relPath);
    }
  }
  for (const [relPath, currentPath] of existingFiles) {
    if (plannedPaths.has(relPath)) continue;
    const priorEntry = priorEntries.get(relPath);
    if (!priorEntry) {
      preservedUserAdded.push(relPath);
      plans.push({
        action: 'preservedUserAdded',
        relPath,
        sourcePath: currentPath,
        targetPath: path.join(pluginTargetDir, ...relPath.split('/')),
        preserveFrom: currentPath,
        userAddedOnly: true,
      });
    } else if (sha256File(currentPath) !== priorEntry.sha256) {
      preservedUserModified.push(relPath);
      plans.push({
        action: 'preservedUserModified',
        relPath,
        sourcePath: currentPath,
        targetPath: path.join(pluginTargetDir, ...relPath.split('/')),
        preserveFrom: currentPath,
        manifestEntry: { ...priorEntry },
        removedButModified: true,
      });
    }
  }
  preservedUserAdded.sort();
  preservedUserModified.sort();

  if (withRuntime) {
    let conflict;
    try {
      conflict = conflictDetector ? await conflictDetector() : await defaultConflictDetector();
    } catch (cause) {
      throw new ThemeError('EXTERNAL_CONFLICT', 'Cannot verify external theming conflicts', { cause });
    }
    if (!conflict || typeof conflict !== 'object' || Array.isArray(conflict)
      || conflict.allowRuntime !== true || conflict.conflict !== false) {
      throw new ThemeError('EXTERNAL_CONFLICT', 'External conflict detection did not explicitly allow the runtime', { conflict });
    }
  }

  const actions = plans.filter((entry) => !entry.userAddedOnly).map(publicAction);
  if (withRuntime && !config.enabled) actions.push({ action: 'enableRuntime', targetPath: configPath });
  const warning = preservedUserModified.length || preservedUserAdded.length
    ? `Preserved ${preservedUserModified.length} user-modified and ${preservedUserAdded.length} user-added file(s).`
    : undefined;
  if (dryRun) {
    return { dryRun: true, actions, pluginTargetDir, manifestPath, preservedUserModified, preservedUserAdded, warning };
  }

  const nextRuntimeEnabled = withRuntime ? true : Boolean(config.enabled);
  const manifest = {
    schemaVersion: 1,
    ownerId: OWNER_ID,
    pluginTargetDir,
    runtimeEnabled: nextRuntimeEnabled,
    files: plans.filter((entry) => !entry.userAddedOnly && entry.action !== 'preservedUserAdded').map((entry) => {
      if (entry.manifestEntry) return entry.manifestEntry;
      return { relPath: entry.relPath, targetPath: entry.targetPath, sha256: entry.sha256, bytes: entry.bytes };
    }),
  };
  const configExisted = fs.existsSync(configPath);
  const originalConfig = configExisted ? fs.readFileSync(configPath) : undefined;
  const manifestExisted = fs.existsSync(manifestPath);
  const originalManifest = manifestExisted ? fs.readFileSync(manifestPath) : undefined;
  let targetSwapped = false;
  let configChanged = false;
  let manifestChanged = false;
  const inPlaceRollback = [];
  const renameDir = renameSyncForTest || fs.renameSync;

  try {
    fs.mkdirSync(path.dirname(stagingDir), { recursive: true });
    fs.mkdirSync(stagingDir);
    createdStaging = true;
    for (const entry of plans) {
      const stagedPath = path.join(stagingDir, ...entry.relPath.split('/'));
      copyStagedFile(entry.preserveFrom || entry.sourcePath, stagedPath);
      if (!entry.preserveFrom
        && (sha256File(stagedPath) !== entry.sha256 || fs.statSync(stagedPath).size !== entry.bytes)) {
        throw new Error(`Staged hash mismatch for ${entry.relPath}`);
      }
    }
    if (failAfterCopyForTest) throw new Error('Simulated failure after copying plugin files');

    let usedInPlaceSync = false;
    if (fs.existsSync(pluginTargetDir)) {
      try {
        renameDir(pluginTargetDir, backupDir);
        createdBackup = true;
      } catch (renameError) {
        if (!isLockedDirectoryRenameError(renameError)) throw renameError;
        usedInPlaceSync = true;
      }
    }

    if (usedInPlaceSync) {
      const finalRelPaths = new Set(plans.map((entry) => entry.relPath));
      for (const entry of plans) {
        if (entry.preserveFrom || entry.action === 'unchanged') continue;
        const stagedPath = path.join(stagingDir, ...entry.relPath.split('/'));
        const existed = fs.existsSync(entry.targetPath);
        inPlaceRollback.push(
          existed
            ? { targetPath: entry.targetPath, existed: true, contents: fs.readFileSync(entry.targetPath) }
            : { targetPath: entry.targetPath, existed: false },
        );
        fs.mkdirSync(path.dirname(entry.targetPath), { recursive: true });
        fs.copyFileSync(stagedPath, entry.targetPath);
        if (sha256File(entry.targetPath) !== entry.sha256 || fs.statSync(entry.targetPath).size !== entry.bytes) {
          throw new Error(`In-place hash mismatch for ${entry.relPath}`);
        }
      }
      for (const [relPath, priorEntry] of priorEntries) {
        if (finalRelPaths.has(relPath)) continue;
        if (!fs.existsSync(priorEntry.targetPath)) continue;
        inPlaceRollback.push({
          targetPath: priorEntry.targetPath,
          existed: true,
          contents: fs.readFileSync(priorEntry.targetPath),
        });
        fs.rmSync(priorEntry.targetPath, { force: true });
        pruneEmptySubdirs(pluginTargetDir, path.dirname(priorEntry.targetPath));
      }
      if (failAfterInPlaceSyncForTest) throw new Error('Simulated failure after in-place plugin sync');
      fs.rmSync(stagingDir, { recursive: true, force: true });
      createdStaging = false;
    } else {
      renameDir(stagingDir, pluginTargetDir);
      createdStaging = false;
      targetSwapped = true;
    }

    if (withRuntime && !config.enabled) {
      saveRuntimeConfig({ ...config, enabled: true }, configPath);
      configChanged = true;
    }
    fs.mkdirSync(resolvedStateDir, { recursive: true });
    atomicWrite(manifestPath, canonicalJsonStringify(manifest));
    manifestChanged = true;
  } catch (cause) {
    const rollbackErrors = [];
    if (configChanged) {
      try {
        if (configExisted) atomicWrite(configPath, originalConfig);
        else fs.rmSync(configPath, { force: true });
      } catch (error) { rollbackErrors.push(error); }
    }
    if (manifestChanged) {
      try {
        if (manifestExisted) atomicWrite(manifestPath, originalManifest);
        else fs.rmSync(manifestPath, { force: true });
      } catch (error) { rollbackErrors.push(error); }
    }
    if (inPlaceRollback.length > 0) {
      for (const record of [...inPlaceRollback].reverse()) {
        try {
          if (record.existed) {
            fs.mkdirSync(path.dirname(record.targetPath), { recursive: true });
            fs.writeFileSync(record.targetPath, record.contents);
          } else {
            fs.rmSync(record.targetPath, { force: true });
            pruneEmptySubdirs(pluginTargetDir, path.dirname(record.targetPath));
          }
        } catch (error) { rollbackErrors.push(error); }
      }
    }
    if (targetSwapped) {
      try { fs.rmSync(pluginTargetDir, { recursive: true, force: true }); } catch (error) { rollbackErrors.push(error); }
    }
    if (createdBackup && fs.existsSync(backupDir)) {
      try { fs.renameSync(backupDir, pluginTargetDir); } catch (error) { rollbackErrors.push(error); }
    }
    if (createdStaging) {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (error) { rollbackErrors.push(error); }
    }
    throw new ThemeError('INSTALL_FAILED', 'Official theme plugin installation failed and was rolled back', {
      cause,
      rollbackErrors,
    });
  }

  let cleanupWarning = warning;
  if (createdBackup) {
    try {
      fs.rmSync(backupDir, { recursive: true, force: true });
    } catch {
      const msg = 'Install succeeded, but removing the temporary backup directory failed.';
      cleanupWarning = cleanupWarning ? `${cleanupWarning} ${msg}` : msg;
    }
  }
  return {
    dryRun: false,
    actions,
    pluginTargetDir,
    manifestPath,
    runtimeEnabled: nextRuntimeEnabled,
    files: manifest.files,
    preservedUserModified,
    preservedUserAdded,
    warning: cleanupWarning,
  };
}
