import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ThemeError } from './errors.mjs';
import { assertPathInsideRoot, isSubpathSafe, isWindowsReservedName } from './paths.mjs';

export const FILE_LIMITS = Object.freeze({
  json: 65536,
  svg: 524288,
  raster: 4194304,
  dimension: 4096,
  pixels: 16777216,
});

const THEME_KEYS = ['schemaVersion', 'id', 'name', 'appearance', 'palette', 'artwork', 'provenance'];
const TITLE_BAR_KEYS = ['skyHex', 'denseHex', 'symbolColor', 'denseSymbolColor'];
const CORE_SEEDS = ['background', 'foreground', 'primary', 'primaryForeground', 'codeForeground'];
const EXTRA_SEEDS = ['sidebar', 'card', 'homeGlow', 'border', 'cardBorder', 'link', 'success', 'warning', 'error'];
const SYNTAX_KEYS = [
  'comment', 'punctuation', 'property', 'deleted', 'inserted', 'tag', 'constant', 'number',
  'string', 'attrName', 'builtin', 'operator', 'variable', 'attrValue', 'keyword', 'function',
  'className', 'regex',
];
const RUNTIME_TOKEN_KEYS = [
  'sidebar', 'shell', 'onyxWell', 'onyxFrame', 'onyxSelected', 'homeGlow', 'link', 'primary',
  'divider', 'hover', 'selected', 'raisedBg', 'raisedHover', 'titleShadow', 'denseBg',
  'composerBorder', 'composerFocusBorder', 'sendBtnBg',
];
const CANVAS_SLOTS = ['home', 'topLeft', 'topRight', 'topRightWide', 'bottomLeft', 'bottomRight', 'bottomRightWide'];
const PROVENANCE_KEYS = [
  'artworkTitle', 'artist', 'year', 'institution', 'accessionNumber', 'sourceUrl', 'licenseBasis',
  'redistributionVerified', 'processingNotes',
];
const PROVENANCE_OPTIONAL_KEYS = ['sourceSha256', 'derivedSha256', 'digitalSourceUrl', 'digitalSourceNotes'];
const OPAQUE_HEX = /^#[0-9A-Fa-f]{6}$/u;
const COLOR_HEX = /^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$/u;
const RUNTIME_COLOR_HEX = /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/u;
const THEME_ID = /^[a-z][a-z0-9-]{0,63}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

function fail(message, details = undefined) {
  throw new ThemeError('VALIDATION_FAILED', message, details);
}

function assertObject(value, label, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(`${label} contains unknown field ${key}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${label} is missing required field ${key}`);
  }
}

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${label} must be a non-empty string`);
}

function validateDataReference(value, label) {
  nonEmptyString(value, label);
  if (value.includes('\\') || value.includes('\0') || path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) {
    fail(`${label} must be a relative POSIX-style path`);
  }
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    fail(`${label} contains unsafe path segments`);
  }
}

function readJson(filePath, label) {
  let bytes;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) fail(`${label} must be a regular file`);
    if (stat.size > FILE_LIMITS.json) fail(`${label} exceeds the 65536-byte UTF-8 limit`);
    bytes = fs.readFileSync(filePath);
  } catch (cause) {
    if (cause instanceof ThemeError) throw cause;
    fail(`Cannot read required ${label}`, { cause });
  }
  if (bytes.byteLength > FILE_LIMITS.json) fail(`${label} exceeds the 65536-byte UTF-8 limit`);
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(text);
  } catch (cause) {
    fail(`${label} is not valid UTF-8 JSON`, { cause });
  }
}

function readReferencedJson(themeDir, reference, label) {
  validateDataReference(reference, label);
  const realThemeDir = fs.realpathSync(themeDir);
  const filePath = path.join(themeDir, ...reference.split('/'));
  if (!isSubpathSafe(themeDir, filePath)) fail(`${label} escapes the theme directory`);
  assertPathInsideRoot(realThemeDir, filePath);
  return readJson(filePath, label);
}

/** @param {string} themeDir @returns {{themeDir: string, theme: object, palette: object, artwork: object, provenance: object}} */
export function loadTheme(themeDir) {
  const resolvedThemeDir = path.resolve(themeDir);
  if (!fs.statSync(resolvedThemeDir, { throwIfNoEntry: false })?.isDirectory()) {
    fail(`Theme directory does not exist: ${path.basename(resolvedThemeDir)}`);
  }
  const assetsPath = path.join(resolvedThemeDir, 'assets');
  if (!fs.statSync(assetsPath, { throwIfNoEntry: false })?.isDirectory()) fail('Required assets/ directory is missing');
  assertPathInsideRoot(resolvedThemeDir, assetsPath);
  const themePath = path.join(resolvedThemeDir, 'theme.json');
  assertPathInsideRoot(resolvedThemeDir, themePath);
  const theme = readJson(themePath, 'theme.json');
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) fail('theme.json must contain an object');
  for (const key of ['palette', 'artwork', 'provenance']) nonEmptyString(theme[key], `theme.${key}`);
  return {
    themeDir: resolvedThemeDir,
    theme,
    palette: readReferencedJson(resolvedThemeDir, theme.palette, 'palette JSON'),
    artwork: readReferencedJson(resolvedThemeDir, theme.artwork, 'artwork JSON'),
    provenance: readReferencedJson(resolvedThemeDir, theme.provenance, 'provenance JSON'),
  };
}

function validateThemeDocument(theme, themeDir) {
  assertObject(theme, 'theme.json', THEME_KEYS, ['titleBar', 'officialPlugin']);
  if (theme.schemaVersion !== 1) fail('theme.schemaVersion must be 1');
  if (!THEME_ID.test(theme.id || '') || isWindowsReservedName(theme.id)) fail('theme.id is invalid or Windows-reserved');
  if (theme.id !== path.basename(themeDir)) fail('theme.id must match the theme directory name');
  nonEmptyString(theme.name, 'theme.name');
  if (!['light', 'dark'].includes(theme.appearance)) fail('theme.appearance must be light or dark');
  for (const key of ['palette', 'artwork', 'provenance']) validateDataReference(theme[key], `theme.${key}`);
  if (theme.titleBar !== undefined) {
    assertObject(theme.titleBar, 'theme.titleBar', TITLE_BAR_KEYS);
    for (const key of TITLE_BAR_KEYS) {
      if (!OPAQUE_HEX.test(theme.titleBar[key])) fail(`theme.titleBar.${key} must be opaque #RRGGBB`);
    }
  }
  if (theme.officialPlugin !== undefined) {
    assertObject(theme.officialPlugin, 'theme.officialPlugin', ['presetId', 'label']);
    if (!THEME_ID.test(theme.officialPlugin.presetId) || isWindowsReservedName(theme.officialPlugin.presetId)) {
      fail('theme.officialPlugin.presetId is invalid');
    }
    nonEmptyString(theme.officialPlugin.label, 'theme.officialPlugin.label');
  }
}

function isRuntimeColor(value) {
  if (RUNTIME_COLOR_HEX.test(value)) return true;
  const match = /^(rgba?)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0(?:\.\d+)?|1(?:\.0+)?|\.\d+)\s*)?\)$/u.exec(value);
  if (!match || (match[1] === 'rgb') !== (match[5] === undefined)) return false;
  return match.slice(2, 5).every((channel) => Number(channel) <= 255);
}

function isTitleShadow(value) {
  const length = String.raw`(?:0|-?(?:\d+(?:\.\d+)?|\.\d+)px)`;
  const match = new RegExp(`^${length}\\s+${length}\\s+${length}(?:\\s+${length})?\\s+(.+)$`, 'u').exec(value);
  return match !== null && isRuntimeColor(match[1]);
}

function validatePalette(palette) {
  assertObject(palette, 'palette.json', ['seeds'], ['syntax', 'runtimeTokens']);
  const strongSeeds = Object.keys(palette.seeds).filter((key) => /^[a-z][A-Za-z0-9]*Strong$/u.test(key));
  assertObject(palette.seeds, 'palette.seeds', CORE_SEEDS, [...EXTRA_SEEDS, ...strongSeeds]);
  for (const [key, value] of Object.entries(palette.seeds)) {
    const allowed = CORE_SEEDS.includes(key) || EXTRA_SEEDS.includes(key) || /^[a-z][A-Za-z0-9]*Strong$/u.test(key);
    if (!allowed) fail(`palette.seeds contains unknown field ${key}`);
    const pattern = CORE_SEEDS.includes(key) ? OPAQUE_HEX : COLOR_HEX;
    if (!pattern.test(value)) fail(`palette.seeds.${key} has an invalid color`);
  }
  if (palette.syntax !== undefined) {
    assertObject(palette.syntax, 'palette.syntax', [], SYNTAX_KEYS);
    for (const [key, value] of Object.entries(palette.syntax)) {
      if (!COLOR_HEX.test(value)) fail(`palette.syntax.${key} has an invalid color`);
    }
  }
  if (palette.runtimeTokens !== undefined) {
    assertObject(palette.runtimeTokens, 'palette.runtimeTokens', [], RUNTIME_TOKEN_KEYS);
    for (const [key, value] of Object.entries(palette.runtimeTokens)) {
      nonEmptyString(value, `palette.runtimeTokens.${key}`);
      const valid = key === 'titleShadow' ? isTitleShadow(value) : isRuntimeColor(value);
      if (!valid) fail(`palette.runtimeTokens.${key} must use the strict color or title shadow grammar`);
    }
  }
}

function validateOfficialSlot(slot, label) {
  assertObject(slot, label, ['asset'], ['rendering', 'opacity']);
  validateDataReference(slot.asset, `${label}.asset`);
  if (slot.rendering !== undefined) nonEmptyString(slot.rendering, `${label}.rendering`);
  if (slot.opacity !== undefined && (typeof slot.opacity !== 'number' || !Number.isFinite(slot.opacity) || slot.opacity < 0 || slot.opacity > 1)) {
    fail(`${label}.opacity must be between 0 and 1`);
  }
}

function validateArtwork(artwork) {
  assertObject(artwork, 'artwork.json', ['official', 'canvas', 'denseFadePx', 'transitionMs']);
  assertObject(artwork.official, 'artwork.official', [], ['home', 'chat', 'chatColumn']);
  for (const [key, slot] of Object.entries(artwork.official)) validateOfficialSlot(slot, `artwork.official.${key}`);
  assertObject(artwork.canvas, 'artwork.canvas', CANVAS_SLOTS);
  for (const key of CANVAS_SLOTS) {
    const slot = artwork.canvas[key];
    assertObject(slot, `artwork.canvas.${key}`, ['asset'], ['width', 'height']);
    validateDataReference(slot.asset, `artwork.canvas.${key}.asset`);
    for (const dimension of ['width', 'height']) {
      if (slot[dimension] !== undefined && (!Number.isSafeInteger(slot[dimension]) || slot[dimension] <= 0 || slot[dimension] > 4096)) {
        fail(`artwork.canvas.${key}.${dimension} must be an integer from 1 to 4096`);
      }
    }
  }
  if (!Number.isInteger(artwork.denseFadePx) || artwork.denseFadePx < 0 || artwork.denseFadePx > 240) {
    fail('artwork.denseFadePx must be an integer from 0 to 240');
  }
  if (!Number.isInteger(artwork.transitionMs) || artwork.transitionMs < 0 || artwork.transitionMs > 1000) {
    fail('artwork.transitionMs must be an integer from 0 to 1000');
  }
}

function validateProvenance(provenance) {
  assertObject(provenance, 'provenance.json', PROVENANCE_KEYS, PROVENANCE_OPTIONAL_KEYS);
  for (const key of PROVENANCE_KEYS.filter((key) => !['year', 'redistributionVerified'].includes(key))) {
    nonEmptyString(provenance[key], `provenance.${key}`);
  }
  if (!(typeof provenance.year === 'string' && provenance.year.trim())
    && !(Number.isInteger(provenance.year) && provenance.year >= 0)) {
    fail('provenance.year must be a non-empty string or non-negative integer');
  }
  if (typeof provenance.redistributionVerified !== 'boolean') fail('provenance.redistributionVerified must be boolean');
  if (!provenance.sourceSha256 && !provenance.derivedSha256) {
    fail('provenance requires sourceSha256 or derivedSha256');
  }
  for (const key of ['sourceSha256', 'derivedSha256']) {
    if (provenance[key] !== undefined && !SHA256.test(provenance[key])) {
      fail(`provenance.${key} must be 64 lowercase hex characters`);
    }
  }
  for (const key of ['digitalSourceUrl', 'digitalSourceNotes']) {
    if (provenance[key] !== undefined) nonEmptyString(provenance[key], `provenance.${key}`);
  }
}

function parseColor(hex) {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
    a: hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1,
  };
}

function luminance(color) {
  const channels = [color.r, color.g, color.b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function composite(foreground, background) {
  return {
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
  };
}

/** @param {string} foregroundHex @param {string} backgroundHex @returns {number} */
export function contrastRatio(foregroundHex, backgroundHex) {
  const background = parseColor(backgroundHex);
  const foreground = composite(parseColor(foregroundHex), background);
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function checkContrast(foreground, background, minimum, label) {
  if (contrastRatio(foreground, background) + Number.EPSILON < minimum) {
    fail(`WCAG contrast failure: ${label} is below ${minimum}:1`);
  }
}

function validateContrast(loaded) {
  const { seeds } = loaded.palette;
  const card = seeds.card || seeds.background;
  checkContrast(seeds.foreground, seeds.background, 4.5, 'foreground over background');
  checkContrast(seeds.foreground, card, 4.5, 'foreground over card');
  checkContrast(seeds.primaryForeground, seeds.primary, 4.5, 'primaryForeground over primary');
  const secondary = [
    ['codeForeground', seeds.codeForeground],
    ['link', seeds.link],
    ['success', seeds.success],
    ['warning', seeds.warning],
    ['error', seeds.error],
    ...Object.entries(loaded.palette.syntax || {}).map(([key, value]) => [`syntax.${key}`, value]),
  ];
  for (const [label, color] of secondary) {
    if (!color) continue;
    checkContrast(color, seeds.background, 4.5, `${label} over background`);
    checkContrast(color, card, 4.5, `${label} over card`);
  }
  if (loaded.theme.titleBar) {
    const title = loaded.theme.titleBar;
    checkContrast(title.symbolColor, title.skyHex, 4.5, 'title bar symbolColor');
    checkContrast(title.denseSymbolColor, title.denseHex, 4.5, 'title bar denseSymbolColor');
  }
}

/** @param {ReturnType<typeof loadTheme>} loaded @param {object} [_policy] @returns {ReturnType<typeof loadTheme>} */
export function validateTheme(loaded, _policy = {}) {
  validateThemeDocument(loaded.theme, loaded.themeDir);
  validatePalette(loaded.palette);
  validateArtwork(loaded.artwork);
  validateProvenance(loaded.provenance);
  validateContrast(loaded);
  return loaded;
}

function validateAssetReference(asset) {
  validateDataReference(asset, 'asset path');
  if (asset.startsWith('//') || asset.startsWith('\\\\')) fail('UNC asset paths are forbidden');
  for (const segment of asset.split('/')) {
    if (isWindowsReservedName(segment)) fail(`Asset path contains Windows-reserved name ${segment}`);
  }
  const extension = path.posix.extname(asset).toLowerCase();
  if (!['.svg', '.png', '.jpg', '.jpeg', '.webp'].includes(extension)) fail(`Unsupported asset extension: ${extension}`);
  return extension;
}

function checkDimensions(width, height, label) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    fail(`${label} has invalid dimensions`);
  }
  if (width > FILE_LIMITS.dimension || height > FILE_LIMITS.dimension || width * height > FILE_LIMITS.pixels) {
    fail(`${label} exceeds raster dimension or pixel limits`);
  }
}

function parseRasterDimensions(bytes, extension) {
  if (extension === '.png') {
    if (bytes.byteLength < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') fail('PNG is missing its IHDR header');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (extension === '.webp') {
    let offset = 12;
    while (offset + 8 <= bytes.byteLength) {
      const type = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      const data = offset + 8;
      if (data + size > bytes.byteLength) fail('WebP contains a truncated chunk');
      if (type === 'VP8X' && size >= 10) {
        return [1 + bytes.readUIntLE(data + 4, 3), 1 + bytes.readUIntLE(data + 7, 3)];
      }
      if (type === 'VP8L' && size >= 5 && bytes[data] === 0x2f) {
        const bits = bytes.readUInt32LE(data + 1);
        return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
      }
      if (type === 'VP8 ' && size >= 10 && bytes[data + 3] === 0x9d && bytes[data + 4] === 0x01 && bytes[data + 5] === 0x2a) {
        return [bytes.readUInt16LE(data + 6) & 0x3fff, bytes.readUInt16LE(data + 8) & 0x3fff];
      }
      offset = data + size + (size % 2);
    }
    fail('WebP has no supported dimension header');
  }
  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    if (bytes[offset] !== 0xff) fail('JPEG contains an invalid marker');
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.byteLength) fail('JPEG contains a truncated segment');
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.byteLength) fail('JPEG contains an invalid segment length');
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) fail('JPEG SOF segment is truncated');
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += length;
  }
  fail('JPEG has no supported SOF dimension header');
}

function validateEmbeddedSvgImages(text, label, depth) {
  let totalBytes = 0;
  const images = /data:image\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})/giu;
  for (const match of text.matchAll(images)) {
    const extension = { png: '.png', jpeg: '.jpg', jpg: '.jpg', webp: '.webp', 'svg+xml': '.svg' }[match[1].toLowerCase()];
    if (!extension) fail(`${label} contains an unsupported embedded image format`);
    const bytes = Buffer.from(match[2], 'base64');
    totalBytes += bytes.byteLength;
    if (totalBytes > FILE_LIMITS.svg) fail(`${label} exceeds the embedded image byte budget`);
    validateAssetBytes(bytes, extension, `${label} embedded image`, depth + 1);
  }
}

function validateSvg(bytes, label, depth = 0) {
  if (depth > 4) fail(`${label} exceeds the embedded SVG nesting limit`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    fail(`${label} is not valid UTF-8`);
  }
  const trimmed = text.replace(/^\uFEFF/u, '').trim();
  const withoutDeclaration = trimmed.replace(/^<\?xml[^?]*\?>\s*/u, '');
  const root = /^<svg\b[^>]*>/iu.exec(withoutDeclaration);
  if (!root || !/\sxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/iu.test(root[0])) {
    fail(`${label} must have an svg root with the SVG namespace`);
  }
  if (!/<\/svg>\s*$/iu.test(withoutDeclaration)) fail(`${label} must have an explicit closing svg tag`);
  const withoutNamespaces = text.replace(/xmlns(?::[a-z]+)?\s*=\s*["']http:\/\/(?:www\.w3\.org\/2000\/svg|www\.w3\.org\/1999\/xlink)["']/giu, '');
  const forbidden = [
    /<!DOCTYPE/iu, /<!ENTITY/iu, /<script/iu, /<foreignObject/iu, /<iframe/iu, /<object/iu,
    /<embed/iu, /<audio/iu, /<video/iu, /<animate/iu, /<set\b/iu, /on[a-z]+\s*=/iu,
    /javascript\s*:/iu, /<use[^>]+href\s*=\s*["']https?:/iu, /https?:\/\//iu,
  ];
  if (forbidden.some((pattern) => pattern.test(withoutNamespaces))) fail(`${label} contains forbidden SVG content`);
  validateEmbeddedSvgImages(text, label, depth);
}

function validateAssetBytes(bytes, extension, label, depth = 0) {
  const limit = extension === '.svg' ? FILE_LIMITS.svg : FILE_LIMITS.raster;
  if (bytes.byteLength > limit) fail(`${label} exceeds the ${limit}-byte limit`);
  if (extension === '.svg') {
    validateSvg(bytes, label, depth);
    return;
  }
  const validMagic = extension === '.png'
    ? bytes.byteLength >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : extension === '.webp'
      ? bytes.byteLength >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
      : bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!validMagic) fail(`${label} magic bytes do not match its extension`);
  const [width, height] = parseRasterDimensions(bytes, extension);
  checkDimensions(width, height, label);
}

/** @param {ReturnType<typeof loadTheme>} loaded @returns {ReturnType<typeof loadTheme> & {assets: Map<string, Buffer>}} */
export function resolveAssets(loaded) {
  const realAssetsDir = assertPathInsideRoot(loaded.themeDir, path.join(loaded.themeDir, 'assets'));
  const references = new Set();
  for (const slot of Object.values(loaded.artwork.official)) references.add(slot.asset);
  for (const slot of Object.values(loaded.artwork.canvas)) references.add(slot.asset);
  const assets = new Map();
  for (const asset of [...references].sort()) {
    const extension = validateAssetReference(asset);
    const absolute = path.join(realAssetsDir, ...asset.split('/'));
    if (!isSubpathSafe(realAssetsDir, absolute)) fail(`Asset path escapes assets/: ${asset}`);
    const realAsset = assertPathInsideRoot(realAssetsDir, absolute);
    const stat = fs.statSync(realAsset);
    if (!stat.isFile()) fail(`Asset is not a regular file: ${asset}`);
    const limit = extension === '.svg' ? FILE_LIMITS.svg : FILE_LIMITS.raster;
    if (stat.size > limit) fail(`${asset} exceeds the ${limit}-byte limit`);
    const bytes = fs.readFileSync(realAsset);
    validateAssetBytes(bytes, extension, asset);
    assets.set(`assets/${asset}`, bytes);
  }
  if (loaded.provenance.derivedSha256) {
    const officialSlots = Object.values(loaded.artwork.official);
    const primary = officialSlots.find((slot) => /^official-home\.[^/]+$/u.test(path.posix.basename(slot.asset))) || officialSlots[0];
    const primaryBytes = primary && assets.get(`assets/${primary.asset}`);
    if (!primaryBytes) fail('derivedSha256 requires a primary official asset');
    const actual = crypto.createHash('sha256').update(primaryBytes).digest('hex');
    if (actual !== loaded.provenance.derivedSha256) {
      fail(`provenance.derivedSha256 does not match the primary official asset: ${primary.asset}`);
    }
  }
  return { ...loaded, assets };
}
