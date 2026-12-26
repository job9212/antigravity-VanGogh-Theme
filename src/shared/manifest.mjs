import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ThemeError } from './errors.mjs';

/** @param {Buffer | Uint8Array} buffer @returns {string} */
export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** @param {string} filePath @returns {string} */
export function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

/** @param {*} value @returns {string} */
export function canonicalJsonStringify(value) {
  function normalize(item) {
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === 'object') {
      return Object.fromEntries(
        Object.keys(item).sort().map((key) => [key, normalize(item[key])]),
      );
    }
    return item;
  }
  return `${JSON.stringify(normalize(value), null, 2)}\n`;
}

/** @param {Map<string, Buffer> | Record<string, Buffer>} files @returns {object} */
export function createBuildManifest(files) {
  const entries = files instanceof Map ? files : new Map(Object.entries(files));
  const manifest = { schemaVersion: 1, files: {} };
  for (const relPath of [...entries.keys()].sort()) {
    if (relPath === 'manifest.json') continue;
    const bytes = entries.get(relPath);
    if (!Buffer.isBuffer(bytes)) throw new TypeError(`Manifest entry ${relPath} must be a Buffer`);
    manifest.files[relPath] = { bytes: bytes.byteLength, sha256: sha256Buffer(bytes) };
  }
  return manifest;
}

/** @param {string} distDir @param {Iterable<string>} [expectedFiles] @returns {true} */
export function verifyBuildManifest(distDir, expectedFiles = undefined) {
  const manifestPath = path.join(distDir, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (cause) {
    throw new ThemeError('VALIDATION_FAILED', 'Build manifest is missing or invalid', { cause });
  }
  if (manifest.schemaVersion !== 1 || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
    throw new ThemeError('VALIDATION_FAILED', 'Build manifest has an invalid schema');
  }
  const preloaded = expectedFiles instanceof Map ? expectedFiles : null;
  const actualFiles = preloaded ? new Set(preloaded.keys()) : (expectedFiles ? new Set(expectedFiles) : listFiles(distDir));
  actualFiles.delete('manifest.json');
  const declaredFiles = new Set(Object.keys(manifest.files));
  if (actualFiles.size !== declaredFiles.size || [...actualFiles].some((name) => !declaredFiles.has(name))) {
    throw new ThemeError('VALIDATION_FAILED', 'Build manifest file list does not match dist contents');
  }
  for (const [relPath, expected] of Object.entries(manifest.files)) {
    const bytes = preloaded?.get(relPath) ?? fs.readFileSync(path.join(distDir, ...relPath.split('/')));
    if (bytes.byteLength !== expected.bytes || sha256Buffer(bytes) !== expected.sha256) {
      throw new ThemeError('VALIDATION_FAILED', `Build hash mismatch for ${relPath}`);
    }
  }
  return true;
}

function listFiles(rootDir) {
  const files = new Set();
  function visit(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(path.join(directory, entry.name), relPath);
      else if (entry.isFile()) files.add(relPath);
      else throw new ThemeError('VALIDATION_FAILED', `Unsupported build output type: ${relPath}`);
    }
  }
  visit(rootDir);
  return files;
}
