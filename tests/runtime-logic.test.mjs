import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyViewRoute } from '../src/runtime/logic/routes.mjs';
import { classifyRightPanel } from '../src/runtime/logic/panels.mjs';
import { computeBackdropMetrics } from '../src/runtime/logic/layout.mjs';
import { resolveActiveTheme, resolveTitleBarSpec } from '../src/runtime/logic/colors.mjs';
import { evaluateAdmission } from '../src/runtime/logic/compatibility.mjs';

function route(pathname, overrides = {}) {
  return classifyViewRoute({
    pathname,
    search: '',
    hash: '',
    hasHomeWallpaper: true,
    hasHomeSplash: false,
    hasConversationView: false,
    hasMessages: false,
    ...overrides,
  });
}

test('home accepts only canonical home routes with a home surface', () => {
  for (const pathname of ['/', '/home', '/home/', '/home///']) {
    assert.equal(route(pathname, { search: '?x=1', hash: '#chat' }), 'home');
  }
  assert.equal(route('/home', { hasHomeSplash: true, hasHomeWallpaper: false }), 'home');
});

test('conversation content and non-home or unknown routes select chat', () => {
  assert.equal(route('/', { hasConversationView: true }), 'chat');
  assert.equal(route('/home', { hasMessages: true }), 'chat');
  assert.equal(route('/home', { hasHomeWallpaper: false }), 'chat');
  for (const pathname of ['/c/123', '/automation', '/plugin/1', '/marketplace', '/extension', '/settings', '/workflow', '/schedule', '/unknown']) {
    assert.equal(route(pathname), 'chat', pathname);
  }
});

test('right panel classification is strictly four-way and dense wins', () => {
  const base = { visible: true, hasBrowserHole: false, hasMonaco: false, hasXterm: false, hasLightMarker: false, hasKnownHeader: false };
  assert.equal(classifyRightPanel({ ...base, visible: false, hasMonaco: true }), 'none');
  assert.equal(classifyRightPanel({ ...base, hasKnownHeader: true }), 'light');
  assert.equal(classifyRightPanel({ ...base, hasLightMarker: true }), 'light');
  for (const key of ['hasBrowserHole', 'hasMonaco', 'hasXterm']) {
    assert.equal(classifyRightPanel({ ...base, [key]: true, hasKnownHeader: true }), 'dense');
  }
  assert.equal(classifyRightPanel(base), 'unknown');
});

test('backdrop metrics handle all panel modes and wide light layers', () => {
  const input = { viewportWidth: 1600, mainRight: 1000, sidePanelRect: { left: 1100, width: 500 }, panelMode: 'light' };
  assert.deepEqual(computeBackdropMetrics(input), {
    rightInset: 500,
    effectiveInset: 500,
    cornerScale: 1,
    useWideRight: true,
    applyDenseMask: false,
  });
  assert.equal(computeBackdropMetrics({ ...input, panelMode: 'dense' }).applyDenseMask, true);
  assert.deepEqual(computeBackdropMetrics({ ...input, panelMode: 'none' }), {
    rightInset: 0,
    effectiveInset: 0,
    cornerScale: 1,
    useWideRight: false,
    applyDenseMask: false,
  });
  assert.equal(computeBackdropMetrics({ ...input, panelMode: 'unknown' }).useWideRight, false);
});

test('corner scaling preserves aspect ratio within narrow-window bounds', () => {
  const narrow = computeBackdropMetrics({ viewportWidth: 500, mainRight: 500, sidePanelRect: null, panelMode: 'none' });
  const tiny = computeBackdropMetrics({ viewportWidth: 100, mainRight: 100, sidePanelRect: null, panelMode: 'none' });
  assert.ok(narrow.cornerScale < 1);
  assert.equal(tiny.cornerScale, 0.56);
  assert.equal(computeBackdropMetrics({ viewportWidth: 4000, mainRight: 4000, sidePanelRect: null, panelMode: 'none' }).cornerScale, 1);
});

const themes = [
  { theme: { id: 'light-one', appearance: 'light' } },
  { theme: { id: 'dark-one', appearance: 'dark' } },
  { theme: { id: 'light-two', appearance: 'light' } },
];

test('active theme resolves explicit choice, host presets, and last light theme', () => {
  assert.equal(resolveActiveTheme({ config: { activeTheme: 'light-two' }, isDark: true, availableThemes: themes }).theme.id, 'light-two');
  assert.equal(resolveActiveTheme({ config: { activeTheme: 'auto' }, isDark: true, hostPresetDark: 'dark-one', availableThemes: themes }).theme.id, 'dark-one');
  assert.equal(resolveActiveTheme({ config: { activeTheme: 'auto' }, isDark: false, hostPresetLight: 'missing', lastLightTheme: 'light-two', availableThemes: themes }).theme.id, 'light-two');
  assert.equal(resolveActiveTheme({ config: {}, isDark: false, availableThemes: themes }).theme.id, 'light-one');
});

test('title bar uses opaque dense colors only for an occupied dense panel', () => {
  const theme = {
    theme: {
      titleBar: { skyHex: '#E8E1D3', denseHex: '#315C50', symbolColor: '#26332F', denseSymbolColor: '#FFFFFF' },
    },
    palette: { seeds: { background: '#F5F1E8', foreground: '#26332F' } },
  };
  assert.deepEqual(resolveTitleBarSpec(theme, 400, 'dense'), { color: '#315C50', symbolColor: '#FFFFFF' });
  assert.deepEqual(resolveTitleBarSpec(theme, 0, 'dense'), { color: '#E8E1D3', symbolColor: '#26332F' });
  assert.deepEqual(resolveTitleBarSpec(theme, 400, 'light'), { color: '#E8E1D3', symbolColor: '#26332F' });
});

test('admission rejects iframes, plugin pages, missing anchors, and conflicts', () => {
  const valid = { isTopWindow: true, pageType: 'main', hasWorkbenchAnchor: true, externalPatches: [] };
  assert.deepEqual(evaluateAdmission(valid), { allowed: true, reason: 'ok', conflict: false });
  assert.equal(evaluateAdmission({ ...valid, isTopWindow: false }).reason, 'iframe');
  assert.equal(evaluateAdmission({ ...valid, pageType: 'plugin' }).reason, 'plugin-page');
  assert.equal(evaluateAdmission({ ...valid, hasWorkbenchAnchor: false }).reason, 'no-workbench');
});

test('external patch ownership fails closed before mounting', () => {
  const valid = { isTopWindow: true, pageType: 'main', hasWorkbenchAnchor: true };
  for (const externalPatches of [
    ['ag-custom-fonts'],
    [{ id: 'ag-theme-bridge-vars', disabled: false }],
    [{ id: 'ag-almond-backdrop', present: true }],
    { customFonts: true },
  ]) {
    assert.deepEqual(evaluateAdmission({ ...valid, externalPatches }), { allowed: false, reason: 'external-conflict', conflict: true });
  }
  assert.equal(evaluateAdmission({ ...valid, externalPatches: [{ id: 'ag-custom-fonts', disabled: true }] }).allowed, true);
});


test('auto theme prefers the named dark and light fallbacks before generic entries', () => {
  const namedThemes = [
    ...themes,
    { theme: { id: 'starry-night', appearance: 'dark' } },
    { theme: { id: 'almond-blossom', appearance: 'light' } },
  ];
  assert.equal(resolveActiveTheme({ config: { activeTheme: 'auto' }, isDark: true, availableThemes: namedThemes }).theme.id, 'starry-night');
  assert.equal(resolveActiveTheme({ config: { activeTheme: 'auto' }, isDark: false, lastLightTheme: 'light-two', availableThemes: namedThemes }).theme.id, 'almond-blossom');
});
