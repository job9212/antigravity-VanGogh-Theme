import fs from 'node:fs';
import path from 'node:path';
import { canonicalJsonStringify } from './manifest.mjs';
import { resolveRuntimeStateDir } from './paths.mjs';
import { ThemeError } from './errors.mjs';

export const DEFAULT_RUNTIME_CONFIG = Object.freeze({
  enabled: false,
  activeTheme: 'auto',
  features: Object.freeze({
    fullCanvas: true,
    editorialTypography: true,
    singleLayerComposer: true,
    titleBarSync: false,
    reducedMotion: 'auto',
  }),
});

function cloneDefaults() {
  return { ...DEFAULT_RUNTIME_CONFIG, features: { ...DEFAULT_RUNTIME_CONFIG.features } };
}

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime config must be an object');
  }
  if (Object.keys(config).sort().join(',') !== 'activeTheme,enabled,features') {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime config contains missing or unknown fields');
  }
  if (typeof config.enabled !== 'boolean' || typeof config.activeTheme !== 'string' || !config.activeTheme) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime config has invalid enabled or activeTheme values');
  }
  const expectedFeatures = Object.keys(DEFAULT_RUNTIME_CONFIG.features).sort();
  if (!config.features || typeof config.features !== 'object' || Array.isArray(config.features)
    || Object.keys(config.features).sort().join(',') !== expectedFeatures.join(',')) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime config features contain missing or unknown fields');
  }
  for (const key of ['fullCanvas', 'editorialTypography', 'singleLayerComposer', 'titleBarSync']) {
    if (typeof config.features[key] !== 'boolean') {
      throw new ThemeError('VALIDATION_FAILED', `Runtime feature ${key} must be boolean`);
    }
  }
  if (!['auto', 'reduce', 'no-preference'].includes(config.features.reducedMotion)) {
    throw new ThemeError('VALIDATION_FAILED', 'Runtime reducedMotion must be auto, reduce, or no-preference');
  }
  return config;
}

/** @param {string} [configPath] @returns {typeof DEFAULT_RUNTIME_CONFIG} */
export function loadRuntimeConfig(configPath = path.join(resolveRuntimeStateDir(), 'config.json')) {
  if (!fs.existsSync(configPath)) return cloneDefaults();
  try {
    return validateConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')));
  } catch (cause) {
    if (cause instanceof ThemeError) throw cause;
    throw new ThemeError('VALIDATION_FAILED', 'Cannot read runtime config', { cause });
  }
}

/** @param {typeof DEFAULT_RUNTIME_CONFIG} config @param {string} [configPath] @returns {void} */
export function saveRuntimeConfig(config, configPath = path.join(resolveRuntimeStateDir(), 'config.json')) {
  validateConfig(config);
  const directory = path.dirname(configPath);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(configPath)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporary, canonicalJsonStringify(config), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, configPath);
  } catch (cause) {
    fs.rmSync(temporary, { force: true });
    throw new ThemeError('INSTALL_FAILED', 'Cannot save runtime config', { cause });
  }
}
