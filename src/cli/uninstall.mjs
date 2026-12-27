import fs from 'node:fs';
import path from 'node:path';
import { loadRuntimeConfig, saveRuntimeConfig } from '../shared/config.mjs';
import { ThemeError } from '../shared/errors.mjs';
import { canonicalJsonStringify, sha256File } from '../shared/manifest.mjs';
import { assertPathInsideRoot, isSubpathSafe } from '../shared/paths.mjs';
import { INSTALL_MANIFEST_NAME, OWNER_ID } from './install.mjs';
import { restoreDesktopShortcut } from './launcher.mjs';

function readInstallManifest(manifestPath) {
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (cause) {
    throw new ThemeError('VALIDATION_FAILED', 'Cannot read the install manifest', { cause });
  }
}

function validateEntry(entry, pluginTargetDir) {
  if (!entry || typeof entry.relPath !== 'string' || typeof entry.targetPath !== 'string'
    || typeof entry.sha256 !== 'string' || !Number.isInteger(entry.bytes)) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'Install manifest contains an invalid file entry');
  }
  const expectedPath = path.join(pluginTargetDir, ...entry.relPath.split('/'));
  if (!isSubpathSafe(pluginTargetDir, expectedPath) || path.resolve(entry.targetPath) !== path.resolve(expectedPath)) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'Install manifest contains a file outside the owned plugin directory');
  }
  return expectedPath;
}

function removeEmptyOwnedDirectories(pluginTargetDir, entries) {
  const directories = new Set([pluginTargetDir]);
  for (const entry of entries) {
    let current = path.dirname(entry.targetPath);
    while (isSubpathSafe(pluginTargetDir, current)) {
      directories.add(current);
      if (current === pluginTargetDir) break;
      current = path.dirname(current);
    }
  }
  const ordered = [...directories].sort((a, b) => b.split(path.sep).length - a.split(path.sep).length || b.localeCompare(a));
  for (const directory of ordered) {
    let stat;
    try {
      stat = fs.lstatSync(directory);
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new ThemeError('OWNERSHIP_MISMATCH', 'Refusing to clean a symlink, junction, or non-directory entry');
    }
    assertPathInsideRoot(pluginTargetDir, directory);
    try {
      fs.rmdirSync(directory);
    } catch (error) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
    }
  }
}

function atomicWriteManifest(manifestPath, manifest) {
  const temporary = path.join(path.dirname(manifestPath), `.${INSTALL_MANIFEST_NAME}.${process.pid}.tmp`);
  const payload = canonicalJsonStringify(manifest);
  try {
    fs.writeFileSync(temporary, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(temporary, manifestPath);
    } catch (renameError) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(renameError?.code)) throw renameError;
      fs.writeFileSync(manifestPath, payload, { encoding: 'utf8', mode: 0o600 });
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export async function uninstallTheme({ pluginDir, stateDir, dryRun = false, force = false } = {}) {
  if (!pluginDir || !stateDir) throw new ThemeError('INVALID_ARGS', 'uninstallTheme requires pluginDir and stateDir');
  const resolvedStateDir = path.resolve(stateDir);
  const manifestPath = path.join(resolvedStateDir, INSTALL_MANIFEST_NAME);
  if (!fs.existsSync(manifestPath)) return { alreadyUninstalled: true, removed: [], preserved: [] };

  const manifest = readInstallManifest(manifestPath);
  if (manifest.ownerId !== OWNER_ID) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'The install manifest belongs to a different product');
  }
  if (!Array.isArray(manifest.files)) throw new ThemeError('OWNERSHIP_MISMATCH', 'Install manifest has no owned file list');
  const resolvedPluginParent = path.resolve(pluginDir);
  const pluginTargetDir = path.join(resolvedPluginParent, OWNER_ID);
  if (fs.existsSync(pluginTargetDir)) {
    const rootStat = fs.lstatSync(pluginTargetDir);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new ThemeError('OWNERSHIP_MISMATCH', 'Refusing to uninstall because plugin root directory is a symlink, junction, or non-directory');
    }
    assertPathInsideRoot(resolvedPluginParent, pluginTargetDir);
  }
  const toRemove = [];
  const toPreserve = [];
  const alreadyMissing = [];

  for (const entry of manifest.files) {
    const targetPath = validateEntry(entry, pluginTargetDir);
    let stat;
    try {
      stat = fs.lstatSync(targetPath);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        alreadyMissing.push(entry);
        continue;
      }
      throw error;
    }
    assertPathInsideRoot(pluginTargetDir, targetPath);
    if (!stat.isFile()) {
      if (stat.isSymbolicLink() && !force) {
        throw new ThemeError('OWNERSHIP_MISMATCH', 'Refusing to process a symlink or junction in the owned plugin directory');
      }
      (force ? toRemove : toPreserve).push(entry);
      continue;
    }
    const currentSha = sha256File(targetPath);
    if (currentSha === entry.sha256 || force) toRemove.push(entry);
    else toPreserve.push(entry);
  }

  const configPath = path.join(resolvedStateDir, 'config.json');
  const configExists = fs.existsSync(configPath);
  const config = loadRuntimeConfig(configPath);
  const willDisableRuntime = configExists && config.enabled;
  if (dryRun) return { dryRun: true, toRemove, toPreserve, alreadyMissing, willDisableRuntime };

  const removed = [];
  for (const entry of toRemove) {
    assertPathInsideRoot(pluginTargetDir, entry.targetPath);
    const stat = fs.lstatSync(entry.targetPath);
    if (!stat.isFile() && !(force && stat.isSymbolicLink())) {
      throw new ThemeError('OWNERSHIP_MISMATCH', 'Refusing to remove a non-file entry from the owned plugin directory');
    }
    fs.unlinkSync(entry.targetPath);
    removed.push(entry);
  }
  removeEmptyOwnedDirectories(pluginTargetDir, manifest.files);

  if (configExists && config.enabled) saveRuntimeConfig({ ...config, enabled: false }, configPath);
  restoreDesktopShortcut({ stateDir: resolvedStateDir });
  fs.rmSync(path.join(resolvedStateDir, 'launch-vangogh.vbs'), { force: true });
  let warning;
  if (toPreserve.length === 0) {
    fs.rmSync(manifestPath, { force: true });
  } else {
    const remainingManifest = {
      ...manifest,
      runtimeEnabled: false,
      files: toPreserve.map(({ relPath, targetPath, sha256, bytes }) => ({ relPath, targetPath, sha256, bytes })),
    };
    atomicWriteManifest(manifestPath, remainingManifest);
    warning = `${toPreserve.length} user-modified file(s) were preserved; the install manifest was retained.`;
  }
  return {
    alreadyUninstalled: false,
    removed,
    preserved: toPreserve,
    alreadyMissing,
    runtimeDisabled: willDisableRuntime,
    manifestPath,
    warning,
  };
}
