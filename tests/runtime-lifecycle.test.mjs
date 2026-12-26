import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMockDom,
  snapshotDom,
  makeThemes,
  loadRuntime,
  loadRuntimeModule,
  defaultConfig,
  MockElement,
} from './runtime-dom-harness.mjs';

function setup() {
  const { document, window, anchor } = createMockDom();
  const createRuntime = loadRuntime();
  const runtime = createRuntime({
    document,
    window,
    config: defaultConfig(),
    themes: makeThemes(),
    capabilities: { platform: 'Win32', electronNative: {} },
    logger: { warn() {}, error() {} },
  });
  return { document, window, anchor, runtime };
}

test('double mount produces no duplicate nodes, styles, observers, or timers', () => {
  const { document, window, runtime } = setup();
  runtime.mount();
  const snapshot = snapshotDom(document);
  const resources = runtime.getStatus().resources;
  runtime.mount();
  assert.deepEqual(snapshotDom(document), snapshot);
  assert.deepEqual(runtime.getStatus().resources, resources);
  assert.equal(document.querySelectorAll('#ag-vg-backdrop').length, 1);
  assert.equal(document.querySelectorAll('#ag-vg-style-art').length, 1);
  assert.equal(document.querySelectorAll('[data-ag-vg-owner="antigravity-vangogh-theme"]').length, document.querySelectorAll('[data-ag-vg-owner="antigravity-vangogh-theme"]').length);
  assert.ok(resources.observers > 0);
  assert.ok(window.mutationObservers.size > 0);
});

test('mount, twenty updates, and dispose restore the exact DOM and release resources', () => {
  const { document, window, runtime } = setup();
  const baseline = snapshotDom(document);
  const originalPushState = window.history.pushState;
  const originalReplaceState = window.history.replaceState;
  runtime.mount();
  for (let index = 0; index < 20; index += 1) {
    runtime.update(defaultConfig({ activeTheme: index % 2 ? 'theme-one' : 'theme-two' }));
  }
  runtime.dispose();
  assert.deepEqual(snapshotDom(document), baseline);
  assert.equal(window.history.pushState, originalPushState);
  assert.equal(window.history.replaceState, originalReplaceState);
  assert.equal(window.timers.size, 0);
  assert.equal(window.frames.size, 0);
  assert.equal(window.mutationObservers.size, 0);
  assert.equal(window.resizeObservers.size, 0);
  assert.equal(window.__ag_vg_runtime, undefined);
  assert.deepEqual(runtime.getStatus().resources, { nodes: 0, styles: 0, observers: 0, timers: 0, animationFrames: 0 });
});

test('double dispose is idempotent', () => {
  const { runtime } = setup();
  runtime.mount();
  runtime.dispose();
  assert.doesNotThrow(() => runtime.dispose());
  assert.equal(runtime.getStatus().mounted, false);
});

test('a mid-mount initialization failure rolls back every partial resource', () => {
  const { document, window, runtime } = setup();
  const baseline = snapshotDom(document);
  const originalCreateElement = document.createElement;
  let remaining = 5;
  document.createElement = (tag) => {
    remaining -= 1;
    if (remaining === 0) throw new Error('injected mount failure');
    return originalCreateElement(tag);
  };
  assert.throws(() => runtime.mount(), /injected mount failure/);
  assert.deepEqual(snapshotDom(document), baseline);
  assert.equal(window.timers.size, 0);
  assert.equal(window.frames.size, 0);
  assert.equal(window.mutationObservers.size, 0);
  assert.equal(window.resizeObservers.size, 0);
  assert.equal(window.__ag_vg_runtime, undefined);
  assert.equal(runtime.getStatus().mounted, false);
});

test('a stale generation callback cannot mutate a newly mounted generation', () => {
  const { document, runtime } = setup();
  runtime.mount();
  const staleCallbacks = [...document.defaultView.timers.values(), ...document.defaultView.frames.values()];
  assert.ok(staleCallbacks.length > 0);
  const firstGeneration = runtime.getStatus().generation;
  runtime.dispose();
  runtime.mount();
  const snapshot = snapshotDom(document);
  assert.ok(runtime.getStatus().generation > firstGeneration);
  for (const callback of staleCallbacks) callback();
  assert.deepEqual(snapshotDom(document), snapshot);
});

test('enabled foreign font patches fail closed with zero DOM mutations', () => {
  const { document, runtime } = setup();
  const foreign = new MockElement('style', document);
  foreign.id = 'ag-custom-fonts';
  document.head.appendChild(foreign);
  const baseline = snapshotDom(document);
  runtime.mount();
  assert.deepEqual(snapshotDom(document), baseline);
  assert.equal(runtime.getStatus().conflict, true);
  assert.equal(runtime.getStatus().mounted, false);
  assert.equal(runtime.getStatus().reason, 'external-conflict');
});

test('a foreign almond backdrop fails closed with zero DOM mutations', () => {
  const { document, runtime } = setup();
  const foreign = new MockElement('div', document);
  foreign.id = 'ag-almond-backdrop';
  document.body.appendChild(foreign);
  const baseline = snapshotDom(document);
  runtime.mount();
  assert.deepEqual(snapshotDom(document), baseline);
  assert.equal(runtime.getStatus().conflict, true);
  assert.equal(runtime.getStatus().resources.nodes, 0);
});

test('switching themes updates only the active art stylesheet', () => {
  const { document, runtime } = setup();
  runtime.mount();
  const art = document.querySelector('#ag-vg-style-art');
  const base = document.querySelector('#ag-vg-style-base');
  const fonts = document.querySelector('#ag-vg-font-faces');
  const typography = document.querySelector('#ag-vg-style-typography');
  const before = [base.textContent, fonts.textContent, typography.textContent];
  const themes = makeThemes();
  const firstSource = themes['theme-one'].artwork.canvas.home.src;
  const secondSource = themes['theme-two'].artwork.canvas.home.src;
  assert.ok(art.textContent.includes(firstSource));
  assert.ok(!art.textContent.includes(secondSource));
  runtime.update(defaultConfig({ activeTheme: 'theme-two' }));
  assert.equal(document.querySelector('#ag-vg-style-art'), art);
  assert.deepEqual([base.textContent, fonts.textContent, typography.textContent], before);
  assert.ok(art.textContent.includes(secondSource));
  assert.ok(!art.textContent.includes(firstSource));
});

test('loss of admission immediately disposes owned resources', () => {
  const { document, window, runtime } = setup();
  runtime.mount();
  document.documentElement.setAttribute('data-ag-page-type', 'plugin');
  for (const observer of [...window.mutationObservers]) observer.trigger([]);
  assert.equal(runtime.getStatus().mounted, false);
  assert.equal(document.querySelector('#ag-vg-backdrop'), null);
  assert.equal(window.timers.size, 0);
  assert.equal(window.mutationObservers.size, 0);
});

test('an active duplicate foreign font patch cannot hide behind a disabled one', () => {
  const { document, runtime } = setup();
  const disabled = new MockElement('style', document);
  disabled.id = 'ag-custom-fonts';
  disabled.disabled = true;
  const active = new MockElement('style', document);
  active.id = 'ag-custom-fonts';
  document.head.appendChild(disabled);
  document.head.appendChild(active);
  const baseline = snapshotDom(document);
  runtime.mount();
  assert.equal(runtime.getStatus().conflict, true);
  assert.deepEqual(snapshotDom(document), baseline);
});

test('terminal font disposal restores the original value and important priority', () => {
  const { document, anchor, runtime } = setup();
  const terminal = new MockElement('div', document);
  terminal.className = 'xterm';
  terminal.style.setProperty('font-family', 'Original Mono', 'important');
  anchor.appendChild(terminal);
  runtime.mount();
  assert.ok(terminal.style.getPropertyValue('font-family').includes('Anthropic Mono'));
  runtime.dispose();
  assert.equal(terminal.style.getPropertyValue('font-family'), 'Original Mono');
  assert.equal(terminal.style.getPropertyPriority('font-family'), 'important');
});

test('a stylesheet-hidden dense panel is classified as none', () => {
  const { document, anchor, runtime } = setup();
  const panel = new MockElement('aside', document);
  panel.setAttribute('data-right-panel', '');
  panel.computedStyle = { display: 'none' };
  const editor = new MockElement('div', document);
  editor.className = 'monaco-editor';
  panel.appendChild(editor);
  anchor.appendChild(panel);
  runtime.mount();
  assert.equal(runtime.getStatus().rightMode, 'none');
});

test('the sidebar container receives the ownership tag required by the sticky rule', () => {
  const { document, anchor, runtime } = setup();
  const container = new MockElement('nav', document);
  const sidebar = new MockElement('div', document);
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  container.appendChild(sidebar);
  anchor.appendChild(container);
  runtime.mount();
  assert.equal(container.getAttribute('data-ag-vg-sidebar'), '1');
  const base = document.querySelector('#ag-vg-style-base').textContent;
  assert.ok(base.includes('[data-ag-vg-sidebar="1"] [data-testid="conversation-list-sidebar"] :is(.sticky, [class*="sticky"], [style*="sticky"]) { position: static !important; }'));
});

test('failed native titlebar calls are not cached as successful', () => {
  const { document, window } = createMockDom();
  let calls = 0;
  const createRuntime = loadRuntime();
  const runtime = createRuntime({
    document,
    window,
    config: defaultConfig({ features: { ...defaultConfig().features, titleBarSync: true } }),
    themes: makeThemes(),
    capabilities: { electronNative: { setTitleBarOverlay() { calls += 1; throw new Error('IPC unavailable'); } } },
  });
  runtime.mount();
  assert.equal(calls, 1);
  runtime.update(defaultConfig({ features: { ...defaultConfig().features, titleBarSync: true } }));
  assert.equal(calls, 2);
  runtime.dispose();
});

test('a persisted null preference falls back to defaults during bootstrap', () => {
  const { document, window } = createMockDom();
  window.localStorage.values.set('ag_vg_runtime_prefs', 'null');
  let runtime;
  assert.doesNotThrow(() => {
    runtime = loadRuntimeModule().bootstrap({ document, window });
  });
  assert.equal(runtime.getStatus().mounted, true);
  runtime.dispose();
});

test('stale observer callbacks cannot refresh a new generation', () => {
  const { document, window, runtime } = setup();
  runtime.mount();
  const staleObservers = [...window.mutationObservers, ...window.resizeObservers];
  runtime.dispose();
  runtime.mount();
  const snapshot = snapshotDom(document);
  for (const observer of staleObservers) observer.callback([], observer);
  assert.deepEqual(snapshotDom(document), snapshot);
  assert.equal(window.frames.size, 0);
});

test('light panel crossfades use 220ms independently of artwork metadata', () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  themes['theme-one'].artwork.transitionMs = 240;
  const runtime = loadRuntime(themes)({ document, window, config: defaultConfig(), themes });
  runtime.mount();
  assert.equal(document.documentElement.style.getPropertyValue('--ag-vg-transition'), '220ms');
  runtime.dispose();
});


test('canvas layers are mutually exclusive across home, chat, and light-right modes', () => {
  const { document, runtime } = setup();
  runtime.mount();
  const base = document.querySelector('#ag-vg-style-base').textContent;
  const layers = [...document.querySelector('#ag-vg-backdrop').children];
  assert.deepEqual(layers.map((layer) => layer.getAttribute('data-slot')), [
    'home', 'topLeft', 'topRight', 'topRightWide', 'bottomLeft', 'bottomRight', 'bottomRightWide',
  ]);
  assert.ok(layers.every((layer) => layer.classList.contains('ag-vg-layer')));
  assert.ok(base.includes('#ag-vg-backdrop > .ag-vg-layer {'));
  assert.ok(base.includes(':root[data-ag-vg-view="home"] #ag-vg-backdrop > .ag-vg-layer[data-slot="home"] { opacity: 1; }'));
  assert.ok(base.includes(':root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="topLeft"]'));
  assert.ok(base.includes(':root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRight"] { opacity: 1; }'));
  assert.ok(base.includes(':root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="topRightWide"]'));
  assert.ok(base.includes(':root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRightWide"] { opacity: 1; }'));
  assert.ok(!base.includes(':nth-child(n+2)'));
  runtime.dispose();
});

test('an update failure disposes resources and restores the baseline DOM', () => {
  const { document, runtime } = setup();
  const baseline = snapshotDom(document);
  runtime.mount();
  const setProperty = document.documentElement.style.setProperty.bind(document.documentElement.style);
  document.documentElement.style.setProperty = (name, value, priority) => {
    if (name === '--ag-vg-transition' && value === '0ms') throw new Error('injected update failure');
    setProperty(name, value, priority);
  };
  assert.throws(() => runtime.update(defaultConfig({
    features: { ...defaultConfig().features, reducedMotion: 'reduce' },
  })), /injected update failure/);
  assert.equal(runtime.getStatus().mounted, false);
  assert.equal(runtime.getStatus().reason, 'error');
  assert.equal(runtime.getStatus().error, 'injected update failure');
  assert.deepEqual(snapshotDom(document), baseline);
  assert.deepEqual(runtime.getStatus().resources, { nodes: 0, styles: 0, observers: 0, timers: 0, animationFrames: 0 });
});

test('an observer refresh failure logs and rolls back without escaping the callback', () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  const errors = [];
  const runtime = loadRuntime(themes)({
    document,
    window,
    config: defaultConfig(),
    themes,
    logger: { error(...args) { errors.push(args); } },
  });
  const baseline = snapshotDom(document);
  runtime.mount();
  themes['theme-one'].palette.runtimeTokens.sidebar = '#000000';
  const setProperty = document.documentElement.style.setProperty.bind(document.documentElement.style);
  document.documentElement.style.setProperty = (name, value, priority) => {
    if (name === '--ag-vg-sidebar' && value === '#000000') throw new Error('injected observer failure');
    setProperty(name, value, priority);
  };
  assert.doesNotThrow(() => {
    for (const observer of [...window.mutationObservers]) observer.trigger([]);
    for (const callback of [...window.frames.values()]) callback();
  });
  assert.equal(runtime.getStatus().mounted, false);
  assert.equal(runtime.getStatus().reason, 'error');
  assert.equal(errors.length, 1);
  assert.deepEqual(snapshotDom(document), baseline);
});

test('style updates use owned references and restore CSSOM-normalized values exactly', () => {
  const { document, anchor, runtime } = setup();
  const terminal = new MockElement('div', document);
  terminal.className = 'xterm';
  anchor.appendChild(terminal);
  const setProperty = terminal.style.setProperty.bind(terminal.style);
  terminal.style.setProperty = (name, value, priority) => setProperty(name, String(value).replaceAll("'", '"'), priority);
  runtime.mount();
  assert.equal(terminal.style.getPropertyValue('font-family').includes('"Anthropic Mono"'), true);
  const querySelector = document.querySelector;
  document.querySelector = (selector) => {
    if (['#ag-vg-style-art', '#ag-vg-font-faces', '#ag-vg-style-typography'].includes(selector)) {
      throw new Error(`unexpected style re-query: ${selector}`);
    }
    return querySelector(selector);
  };
  assert.doesNotThrow(() => runtime.update(defaultConfig()));
  runtime.dispose();
  assert.equal(terminal.style.getPropertyValue('font-family'), '');
  assert.equal(terminal.style.length, 0);
  assert.equal(terminal.hasAttribute('style'), false);
});

test('disconnected terminal tracking is pruned and original inline style is restored', () => {
  const { anchor, runtime } = setup();
  const terminal = new MockElement('div', anchor.ownerDocument);
  terminal.className = 'xterm';
  terminal.style.setProperty('font-family', 'Original Mono');
  anchor.appendChild(terminal);
  runtime.mount();
  terminal.remove();
  runtime.update(defaultConfig());
  assert.equal(terminal.style.getPropertyValue('font-family'), 'Original Mono');
  assert.equal(terminal.isConnected, false);
  runtime.dispose();
});

test('art CSS is cached by theme id across repeated refreshes', () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  const artwork = themes['theme-one'].artwork;
  let artworkReads = 0;
  Object.defineProperty(themes['theme-one'], 'artwork', {
    get() { artworkReads += 1; return artwork; },
  });
  const runtime = loadRuntime(themes)({ document, window, config: defaultConfig(), themes });
  runtime.mount();
  const readsAfterMount = artworkReads;
  for (let index = 0; index < 4; index += 1) runtime.update(defaultConfig());
  assert.equal(artworkReads, readsAfterMount);
  runtime.dispose();
});

test('mutation observation is limited to relevant host attributes', () => {
  const { window, runtime } = setup();
  runtime.mount();
  const observer = [...window.mutationObservers][0];
  assert.deepEqual(observer.options.attributeFilter, [
    'class', 'data-theme', 'data-ag-page-type', 'data-ag-theme-mode', 'data-has-browser-hole', 'data-ag-preset',
  ]);
  runtime.dispose();
});

test('typography covers prose containers, Monaco lines, and file pills', () => {
  const { document, runtime } = setup();
  runtime.mount();
  const css = document.querySelector('#ag-vg-style-typography').textContent;
  assert.ok(css.includes('.monaco-editor .view-lines'));
  assert.ok(css.includes('.monaco-editor .view-line'));
  assert.ok(css.includes('.inline-pill, .inline-pill[data-uri]'));
  const proseRule = css.split('\n').find((line) => line.includes(':is(p, li, blockquote) { line-height: 1.62 !important; }'));
  assert.ok(proseRule.includes('[data-markdown-root]'));
  assert.ok(proseRule.includes('[data-testid="user-message-content"]'));
  assert.ok(proseRule.includes('.agy-user-bubble'));
  assert.ok(proseRule.includes('.prose'));
  assert.ok(proseRule.includes('.markdown'));
  assert.ok(proseRule.includes('article'));
  runtime.dispose();
});

test('a stale titlebar promise cannot overwrite a newer generation cache', async () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  themes['theme-two'].theme.titleBar.skyHex = '#112233';
  const pending = [];
  const calls = [];
  const runtime = loadRuntime(themes)({
    document,
    window,
    config: defaultConfig({ features: { ...defaultConfig().features, titleBarSync: true } }),
    themes,
    capabilities: {
      electronNative: {
        setTitleBarOverlay(spec) {
          calls.push(spec);
          return new Promise((resolve) => pending.push({ spec, resolve }));
        },
      },
    },
  });
  runtime.mount();
  const oldCall = pending.find((entry) => entry.spec.color === '#E8E1D3');
  runtime.dispose();
  runtime.update(defaultConfig({ activeTheme: 'theme-two', features: { ...defaultConfig().features, titleBarSync: true } }));
  const newCall = pending.find((entry) => entry.spec.color === '#112233');
  newCall.resolve();
  await Promise.resolve();
  oldCall.resolve();
  await Promise.resolve();
  runtime.update(defaultConfig({ activeTheme: 'theme-two', features: { ...defaultConfig().features, titleBarSync: true } }));
  assert.equal(calls.filter((spec) => spec.color === '#112233').length, 1);
  runtime.dispose();
});

test('disabling titlebar sync and disposing restore defaults only after modification', () => {
  const { document, window } = createMockDom();
  const calls = [];
  const createRuntime = loadRuntime();
  const capabilities = { isDark: false, electronNative: { setTitleBarOverlay(spec) { calls.push(spec); } } };
  const disabled = createRuntime({ document, window, config: defaultConfig(), themes: makeThemes(), capabilities });
  disabled.mount();
  disabled.dispose();
  assert.deepEqual(calls, []);

  const enabled = createRuntime({
    document,
    window,
    config: defaultConfig({ features: { ...defaultConfig().features, titleBarSync: true } }),
    themes: makeThemes(),
    capabilities,
  });
  enabled.mount();
  enabled.update(defaultConfig({ features: { ...defaultConfig().features, titleBarSync: false } }));
  assert.deepEqual(calls.at(-1), { color: '#E9E7DF', symbolColor: '#24221F' });
  enabled.update(defaultConfig({ features: { ...defaultConfig().features, titleBarSync: true } }));
  enabled.dispose();
  assert.deepEqual(calls.at(-1), { color: '#E9E7DF', symbolColor: '#24221F' });
});

test('auto theme reads the host preset mirror and falls back by appearance', () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  themes['starry-night'] = {
    ...themes['theme-one'],
    theme: { ...themes['theme-one'].theme, id: 'starry-night', appearance: 'dark' },
  };
  themes['almond-blossom'] = {
    ...themes['theme-one'],
    theme: { ...themes['theme-one'].theme, id: 'almond-blossom', appearance: 'light' },
  };
  window.__ag_native_storage_mirror = { 'theme-preset-dark': 'starry-night' };
  themes['theme-two'].theme.appearance = 'dark';
  const runtime = loadRuntime(themes)({
    document,
    window,
    config: defaultConfig({ activeTheme: 'auto' }),
    themes,
    capabilities: { isDark: true },
  });
  runtime.mount();
  assert.equal(runtime.getStatus().activeTheme, 'starry-night');
  runtime.dispose();
  delete window.__ag_native_storage_mirror;
  const fallback = loadRuntime(themes)({
    document,
    window,
    config: defaultConfig({ activeTheme: 'auto' }),
    themes,
    capabilities: { isDark: false },
  });
  fallback.mount();
  assert.equal(fallback.getStatus().activeTheme, 'almond-blossom');
  fallback.dispose();
});

test('settings Off persists enabled false and prevents bootstrap remount', () => {
  const { document, window, runtime } = setup();
  const baseline = snapshotDom(document);
  runtime.mount();
  const card = document.querySelector('[data-ag-vg-ui="1"]');
  const off = card.querySelectorAll('input').at(-1);
  off.checked = true;
  off.dispatchEvent({ type: 'change', target: off });
  assert.equal(JSON.parse(window.localStorage.getItem('ag_vg_runtime_prefs')).enabled, false);
  assert.equal(runtime.getStatus().mounted, false);
  assert.equal(runtime.getStatus().reason, 'disabled');
  assert.deepEqual(snapshotDom(document), baseline);
  const rebooted = loadRuntimeModule().bootstrap({ document, window });
  assert.equal(rebooted.getStatus().mounted, false);
  assert.equal(rebooted.getStatus().reason, 'disabled');
  assert.deepEqual(snapshotDom(document), baseline);
});

test('root style observer switches themes immediately on host CSS var changes including rgb()', () => {
  const { document, window } = createMockDom();
  const themes = makeThemes();
  themes['theme-one'].palette.seeds = { primary: '#A25035', link: '#3D6470', codeForeground: '#24221F', background: '#F4F1EA' };
  themes['theme-two'].palette.seeds = { primary: '#8E6B32', link: '#4A6B4A', codeForeground: '#24221F', background: '#F4F1EA' };
  const runtime = loadRuntime(themes)({
    document,
    window,
    config: defaultConfig({ activeTheme: 'auto' }),
    themes,
    capabilities: { isDark: false },
  });
  runtime.mount();
  assert.equal(runtime.getStatus().activeTheme, 'theme-one');
  const styleObserver = [...window.mutationObservers].find((obs) => obs.options.attributeFilter?.includes('style'));
  assert.ok(styleObserver, 'expected root style MutationObserver');
  assert.equal(styleObserver.options.subtree, false);
  // Switch host --primary using CSSOM rgb() form
  document.documentElement.style.setProperty('--primary', 'rgb(142, 107, 50)');
  styleObserver.trigger([{ type: 'attributes', attributeName: 'style', target: document.documentElement }]);
  assert.equal(window.frames.size, 1);
  for (const cb of [...window.frames.values()]) cb();
  assert.equal(runtime.getStatus().activeTheme, 'theme-two');
  // Our own --ag-vg-* writes should not re-trigger another frame
  window.frames.clear();
  styleObserver.trigger([{ type: 'attributes', attributeName: 'style', target: document.documentElement }]);
  assert.equal(window.frames.size, 0);
  runtime.dispose();
});

test('runtime handle exposes in-place update and starry-night hover shadow avoids light glow', () => {
  const { document, window, runtime } = setup();
  runtime.mount();
  assert.equal(typeof window.__ag_vg_runtime.update, 'function');
  const nextStatus = window.__ag_vg_runtime.update(defaultConfig({ activeTheme: 'theme-two' }));
  assert.equal(nextStatus.activeTheme, 'theme-two');
  const base = document.querySelector('#ag-vg-style-base').textContent;
  assert.ok(base.includes('[data-ag-vg-theme="starry-night"] [data-ag-vg-sidebar="1"] .agy-sidebar-raised:hover'));
  runtime.dispose();
});

test('closing a light right panel preserves transparency during slide-out without flashing solid', () => {
  const { document, anchor, runtime } = setup();
  const scope = new MockElement('div', document);
  scope.setAttribute('data-side-panel-open', 'true');
  const panel = new MockElement('aside', document);
  panel.setAttribute('data-side-panel-body', 'true');
  const marker = new MockElement('div', document);
  marker.setAttribute('data-light-panel', '1');
  panel.appendChild(marker);
  panel.rect = { left: 800, top: 46, width: 480, height: 700, right: 1280, bottom: 746 };
  panel.closest = (sel) => (scope.matches(sel) ? scope : null);
  scope.appendChild(panel);
  anchor.appendChild(scope);
  runtime.mount();
  assert.equal(runtime.getStatus().rightMode, 'light');
  assert.equal(panel.getAttribute('data-ag-vg-sp-trans'), '1');
  // Simulate Antigravity flipping data-side-panel-open="false" at start of 500ms slide-out
  scope.setAttribute('data-side-panel-open', 'false');
  runtime.update(defaultConfig());
  assert.equal(runtime.getStatus().rightMode, 'none');
  // Must stay transparent while sliding out instead of flashing solid beige
  assert.equal(panel.getAttribute('data-ag-vg-sp-trans'), '1');
  assert.equal(panel.getAttribute('data-ag-vg-sp-dense'), null);
  runtime.dispose();
});

test('proseFont presets pair sans with sans, serif/wenkai with Anthropic Serif, and define heading scale', () => {
  const { document, runtime } = setup();
  runtime.mount();
  assert.equal(runtime.getStatus().proseFont, 'lxgw-wenkai');
  let css = document.querySelector('#ag-vg-style-typography').textContent;
  assert.ok(css.includes('LXGW WenKai Screen'));
  assert.ok(css.includes("'Anthropic Serif'"));
  assert.ok(css.includes('h3 { font-size: 1.12em !important;'));
  assert.ok(css.includes('color-mix(in srgb, #FFFFFF 14%, var(--ag-vg-send-btn-bg'));

  runtime.update(defaultConfig({ proseFont: 'noto-sans' }));
  css = document.querySelector('#ag-vg-style-typography').textContent;
  const proseLine = css.split('\n').find((line) => line.includes('font-family:') && line.includes('Noto Sans SC') && !line.includes('--font-sans'));
  assert.ok(proseLine, 'expected Noto Sans SC prose font-family rule');
  assert.equal(proseLine.includes('Anthropic Serif'), false);

  const base = document.querySelector('#ag-vg-style-base').textContent;
  assert.ok(base.includes('::selection'));
  assert.ok(base.includes('position: fixed;'));
  assert.ok(base.includes('[data-ag-vg-theme="starry-night"] [data-ag-vg-ui="1"] select'));
  runtime.dispose();
});

test('side panel observer dynamically binds when panel scope mounts after initial mount', () => {
  const { document, window, anchor, runtime } = setup();
  runtime.mount();
  const initialCount = window.mutationObservers.size;
  const scope = new MockElement('div', document);
  scope.setAttribute('data-side-panel-open', 'false');
  anchor.appendChild(scope);
  runtime.update(defaultConfig());
  assert.equal(window.mutationObservers.size, initialCount + 1);
  const panelObs = [...window.mutationObservers].find((obs) => obs.options.attributeFilter?.includes('data-side-panel-open'));
  assert.ok(panelObs, 'expected dynamically bound side-panel-open observer');
  runtime.dispose();
});

test('maximized light side panel hides overlaid chat and clears shell-canvas backdrop with translucent menus', () => {
  const { document, runtime } = setup();
  runtime.mount();
  const base = document.querySelector('#ag-vg-style-base').textContent;
  assert.ok(base.includes('[data-testid="aux-pane-split"] > [data-split-overlaid="true"]'));
  assert.ok(base.includes('.agy-sheet[data-side-panel-maximized="true"]'));
  assert.ok(base.includes('ag-vg-restore-fade'));
  assert.ok(base.includes('[data-testid="overview-panel-host-overlay"]'));
  assert.ok(base.includes('#ag-usage-monitor-portal'));
  runtime.dispose();
});
