import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeError } from './errors.mjs';
import { canonicalJsonStringify, createBuildManifest, verifyBuildManifest } from './manifest.mjs';
import { loadTheme as loadThemeData, validateTheme as validateThemeData, resolveAssets as resolveThemeAssets } from './schema.mjs';

const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#315C50"/><path d="M12 45 30 12l7 20 15-8-16 28-7-19z" fill="#F5F1E8"/></svg>\n';
const MODULE_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u;
const SAFE_OUTPUT_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/u;
const PACKAGE_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.3.0';
  } catch {
    return '0.3.0';
  }
})();

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @param {string} themeDir @returns {ReturnType<typeof loadThemeData>} */
export function loadTheme(themeDir) {
  return loadThemeData(themeDir);
}

/** @param {ReturnType<typeof loadThemeData>} loaded @param {object} [policy] @returns {ReturnType<typeof loadThemeData>} */
export function validateTheme(loaded, policy = {}) {
  return validateThemeData(loaded, policy);
}

/** @param {ReturnType<typeof loadThemeData>} loaded @returns {ReturnType<typeof resolveThemeAssets>} */
export function resolveAssets(loaded) {
  return resolveThemeAssets(loaded);
}

function jsonBuffer(value, label, limit = 65536) {
  const bytes = Buffer.from(canonicalJsonStringify(value), 'utf8');
  if (bytes.byteLength > limit) throw new ThemeError('VALIDATION_FAILED', `${label} exceeds ${limit} UTF-8 bytes`);
  return bytes;
}

function addOutput(files, relPath, source) {
  if (!SAFE_OUTPUT_PATH.test(relPath) || relPath.includes('..') || relPath.includes('\\') || relPath.startsWith('/')) {
    throw new ThemeError('VALIDATION_FAILED', `Unsafe build output path: ${relPath}`);
  }
  const bytes = Buffer.isBuffer(source) ? source : Buffer.from(source, 'utf8');
  const existing = files.get(relPath);
  if (existing && !existing.equals(bytes)) throw new ThemeError('VALIDATION_FAILED', `Conflicting build output: ${relPath}`);
  files.set(relPath, bytes);
}

/** @param {Array<ReturnType<typeof resolveThemeAssets>>} validatedThemes @param {{id?: string, name?: string, version?: string}} [pluginMeta] @returns {Map<string, Buffer>} */
export function compileOfficialPlugin(validatedThemes, pluginMeta = {}) {
  const files = new Map();
  const seen = new Set();
  const sortedThemes = [...validatedThemes].sort((a, b) => compareText(a.theme.id, b.theme.id));
  for (const loaded of sortedThemes) {
    const presetId = loaded.theme.officialPlugin?.presetId || loaded.theme.id;
    if (seen.has(presetId)) throw new ThemeError('VALIDATION_FAILED', `Duplicate official preset ID: ${presetId}`);
    seen.add(presetId);
    const wallpapers = {};
    for (const surface of Object.keys(loaded.artwork.official).sort()) {
      const slot = loaded.artwork.official[surface];
      const src = `assets/${presetId}/${slot.asset}`;
      addOutput(files, `plugin/${src}`, loaded.assets.get(`assets/${slot.asset}`));
      wallpapers[surface] = {
        src,
        rendering: slot.rendering === 'pixelated' ? 'pixelated' : 'auto',
        opacity: 1,
      };
    }
    const preset = {
      id: presetId,
      label: loaded.theme.officialPlugin?.label || loaded.theme.name,
      mode: loaded.theme.appearance,
      seeds: { ...loaded.palette.seeds },
      syntax: { ...loaded.palette.syntax },
      wallpapers,
    };
    addOutput(files, `plugin/themes/${presetId}.json`, jsonBuffer(preset, `Official theme ${presetId}`));
  }
  const metadata = {
    name: 'antigravity-vangogh-theme',
    displayName: 'Van Gogh · Masterpieces',
    version: pluginMeta.version || PACKAGE_VERSION,
    description: pluginMeta.description || 'Van Gogh masterpieces as full-viewport Antigravity themes.',
    logo: 'assets/logo.svg',
  };
  addOutput(files, 'plugin/plugin.json', jsonBuffer(metadata, 'Official plugin metadata'));
  addOutput(files, 'plugin/assets/logo.svg', LOGO_SVG);
  return files;
}

function assetDataUri(asset, bytes) {
  const extension = path.posix.extname(asset).toLowerCase();
  const mime = {
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
  }[extension];
  if (!mime) throw new ThemeError('VALIDATION_FAILED', `Unsupported canvas asset: ${asset}`);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function serializableTheme(loaded) {
  const canvas = Object.fromEntries(Object.entries(loaded.artwork.canvas).map(([slot, value]) => {
    const bytes = loaded.assets.get(`assets/${value.asset}`);
    return [slot, { ...value, src: assetDataUri(value.asset, bytes) }];
  }));
  return {
    theme: loaded.theme,
    palette: loaded.palette,
    artwork: { ...loaded.artwork, canvas },
    provenance: loaded.provenance,
  };
}

/** @param {Array<{name: string, source: string, kind?: 'logic'|'factory'}>} runtimeSources @param {Array<ReturnType<typeof resolveThemeAssets>>} validatedThemes @returns {Buffer} */
export function compileRuntimeBundle(runtimeSources, validatedThemes) {
  if (!Array.isArray(runtimeSources)) throw new TypeError('runtimeSources must be an array of factory modules');
  const factories = [...runtimeSources].sort((a, b) => compareText(a.name, b.name));
  const names = new Set();
  for (const entry of factories) {
    if (!entry || !MODULE_NAME.test(entry.name) || typeof entry.source !== 'string' || !entry.source.trim()) {
      throw new ThemeError('VALIDATION_FAILED', 'Runtime factories require safe unique names and source strings');
    }
    if (names.has(entry.name)) throw new ThemeError('VALIDATION_FAILED', `Duplicate runtime factory: ${entry.name}`);
    names.add(entry.name);
    if (/\b(?:import|export)\s/u.test(entry.source)) {
      throw new ThemeError('VALIDATION_FAILED', `Runtime factory ${entry.name} must use the deterministic factory convention`);
    }
  }
  const themes = Object.fromEntries(
    [...validatedThemes]
      .sort((a, b) => compareText(a.theme.id, b.theme.id))
      .map((loaded) => [loaded.theme.id, serializableTheme(loaded)]),
  );
  const chunks = [
    '(() => {\n',
    '  "use strict";\n',
    `  const version = ${JSON.stringify(PACKAGE_VERSION)};\n`,
    `  const themes = ${JSON.stringify(themes)};\n`,
    '  const factories = Object.create(null);\n',
  ];
  for (const entry of factories) chunks.push(`  factories[${JSON.stringify(entry.name)}] = (${entry.source});\n`);
  chunks.push(
    '  const modules = Object.create(null);\n',
    '  const logic = Object.create(null);\n',
    '  const context = { version, themes, modules, logic };\n',
  );
  for (const entry of factories.filter((item) => item.kind === 'logic')) {
    chunks.push(`  Object.assign(logic, factories[${JSON.stringify(entry.name)}]({ themes }));\n`);
  }
  for (const entry of factories.filter((item) => item.kind !== 'logic')) {
    chunks.push(`  modules[${JSON.stringify(entry.name)}] = factories[${JSON.stringify(entry.name)}](context);\n`);
  }
  chunks.push(
    '  if (modules.index && typeof modules.index.bootstrap === "function") modules.index.bootstrap();\n',
    '})();\n',
  );
  return Buffer.from(chunks.join(''), 'utf8');
}

const LOGIC_EXPORTS = Object.freeze({
  routes: ['classifyViewRoute'],
  panels: ['classifyRightPanel'],
  layout: ['computeBackdropMetrics'],
  colors: ['resolveActiveTheme', 'resolveTitleBarSpec'],
  compatibility: ['evaluateAdmission'],
});

function wrapLogicModule(source, exports, filePath) {
  const statement = `export { ${exports.join(', ')} };`;
  const trimmed = source.trim();
  if (!trimmed.endsWith(statement)) {
    throw new ThemeError('VALIDATION_FAILED', `Logic module ${filePath} has an invalid explicit export list`);
  }
  const body = trimmed.slice(0, -statement.length).trimEnd();
  if (/\b(?:import|export)\s/u.test(body)) {
    throw new ThemeError('VALIDATION_FAILED', `Logic module ${filePath} must be self-contained`);
  }
  return `(function () {\n${body}\nreturn { ${exports.join(', ')} };\n})`;
}

/** @param {string} runtimeDir @returns {Array<{name: string, source: string, kind: 'logic'|'factory'}>} */
export function loadRuntimeSources(runtimeDir) {
  const sources = [];
  for (const [name, exports] of Object.entries(LOGIC_EXPORTS)) {
    const filePath = path.join(runtimeDir, 'logic', `${name}.mjs`);
    sources.push({ name: `logic-${name}`, kind: 'logic', source: wrapLogicModule(fs.readFileSync(filePath, 'utf8'), exports, filePath) });
  }
  for (const name of ['backdrop', 'typography', 'surfaces', 'settings-ui', 'index']) {
    const filePath = path.join(runtimeDir, `${name}.js`);
    sources.push({ name, kind: 'factory', source: fs.readFileSync(filePath, 'utf8') });
  }
  return sources;
}

function writeOutputs(stagingDir, files) {
  for (const relPath of [...files.keys()].sort()) {
    const destination = path.join(stagingDir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, files.get(relPath));
  }
}

function swapDirectory(stagingDir, distDir) {
  const backup = `${distDir}.previous-${process.pid}`;
  if (fs.existsSync(backup)) throw new ThemeError('INSTALL_FAILED', 'A stale build backup blocks the output swap');
  let movedOld = false;
  try {
    if (fs.existsSync(distDir)) {
      try {
        fs.renameSync(distDir, backup);
        movedOld = true;
      } catch (renameError) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(renameError?.code)) throw renameError;
        // Fallback for Windows watchers holding handles on dist/
        const stagedFiles = readDistFiles(stagingDir);
        const existingFiles = readDistFiles(distDir);
        for (const [relPath, bytes] of stagedFiles) {
          const dest = path.join(distDir, ...relPath.split('/'));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, bytes);
        }
        for (const relPath of existingFiles.keys()) {
          if (!stagedFiles.has(relPath)) fs.rmSync(path.join(distDir, ...relPath.split('/')), { force: true });
        }
        return;
      }
    }
    fs.renameSync(stagingDir, distDir);
    if (movedOld) fs.rmSync(backup, { recursive: true, force: true });
  } catch (cause) {
    if (!fs.existsSync(distDir) && movedOld) fs.renameSync(backup, distDir);
    throw new ThemeError('INSTALL_FAILED', 'Cannot atomically swap the build directory', { cause });
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

/** @param {{rootDir: string, themesDir: string, distDir: string, runtimeFiles?: Array<{name: string, source: string}>, pluginMeta?: object}} options @returns {{distDir: string, fileCount: number, rootDir: string}} */
export function buildAll({ rootDir, themesDir, distDir, runtimeFiles = [], pluginMeta = {} }) {
  if (!rootDir || !themesDir || !distDir || !Array.isArray(runtimeFiles)) {
    throw new ThemeError('INVALID_ARGS', 'buildAll requires rootDir, themesDir, distDir, and a runtimeFiles array');
  }
  const root = path.resolve(rootDir);
  const themesRoot = path.resolve(themesDir);
  const output = path.resolve(distDir);
  const entries = fs.readdirSync(themesRoot, { withFileTypes: true }).sort((a, b) => compareText(a.name, b.name));
  const validatedThemes = entries.map((entry) => {
    if (!entry.isDirectory()) throw new ThemeError('VALIDATION_FAILED', `Unexpected file in themes directory: ${entry.name}`);
    return resolveAssets(validateTheme(loadTheme(path.join(themesRoot, entry.name))));
  });
  if (validatedThemes.length === 0) throw new ThemeError('VALIDATION_FAILED', 'No theme packs were found');
  const files = compileOfficialPlugin(validatedThemes, pluginMeta);
  addOutput(files, 'bundle.js', compileRuntimeBundle(runtimeFiles, validatedThemes));
  const manifest = createBuildManifest(files);
  addOutput(files, 'manifest.json', canonicalJsonStringify(manifest));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(output), `.${path.basename(output)}.staging-`));
  try {
    writeOutputs(staging, files);
    verifyBuild(staging);
    swapDirectory(staging, output);
  } catch (cause) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw cause;
  }
  return { distDir: output, fileCount: files.size, rootDir: root };
}

function readDistFiles(distDir) {
  const files = new Map();
  function visit(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute, relPath);
      else if (entry.isFile()) files.set(relPath, fs.readFileSync(absolute));
      else throw new ThemeError('VALIDATION_FAILED', `Build output contains a non-file entry: ${relPath}`);
    }
  }
  visit(distDir);
  return files;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function assertPrivacyClean(relPath, bytes) {
  if (/\.(?:webp|png|jpe?g)$/iu.test(relPath)) return true;
  const content = bytes.toString('utf8').replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gu, '<image-data>');
  const forbidden = [
    'process.env.USERPROFILE',
    'process.env.HOME',
    'os.userInfo().username',
    'ws://127.0.0.1',
    'DevToolsActivePort',
    'file://',
  ];
  for (const literal of forbidden) {
    if (content.includes(literal)) throw new ThemeError('VALIDATION_FAILED', `Privacy leak in ${relPath}: ${literal}`);
  }
  const pathPatterns = [
    /[A-Za-z]:[\\/]+Users[\\/]+/iu,
    /\/Users\//u,
    /\/home\//u,
    /\/var\/folders\//u,
  ];
  if (pathPatterns.some((pattern) => pattern.test(content))) {
    throw new ThemeError('VALIDATION_FAILED', `Absolute user path leaked in ${relPath}`);
  }
  const homes = new Set([os.homedir(), process.env.HOME, process.env.USERPROFILE].filter(Boolean));
  for (const home of homes) {
    if (content.includes(home)) throw new ThemeError('VALIDATION_FAILED', `Home directory leaked in ${relPath}`);
  }
  const username = os.userInfo().username;
  if (username && new RegExp(escapeRegExp(username), 'iu').test(content)) {
    throw new ThemeError('VALIDATION_FAILED', `Username leaked in ${relPath}`);
  }
  return true;
}

/** @param {string} distDir @returns {true} */
export function verifyBuild(distDir) {
  const files = readDistFiles(path.resolve(distDir));
  verifyBuildManifest(distDir, files);
  for (const [relPath, bytes] of files) {
    if (relPath.startsWith('plugin/') && relPath.endsWith('.json') && bytes.byteLength > 65536) {
      throw new ThemeError('VALIDATION_FAILED', `Generated plugin JSON exceeds 65536 bytes: ${relPath}`);
    }
    assertPrivacyClean(relPath, bytes);
  }
  return true;
}
