(function (context) {
  const OWNER_ID = 'antigravity-vangogh-theme';
  const VERSION = '0.2.0';

  function baseCss() {
    return `:root[data-ag-vg-owner="antigravity-vangogh-theme"] {
  --ag-vg-right-inset: 0px;
  --ag-vg-corner-scale: 1;
  --ag-vg-transition: 220ms;
  --ag-vg-dense-fade: 68px;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] {
  background-color: var(--ag-vg-shell-bg, var(--background, #F4F1EA)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] body:not([data-has-browser-hole="true"]):not([data-has-drawer-browser-hole="true"]):not([data-has-three-layer-browser-hole="true"]) {
  background-color: transparent !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-plugin-theme-wallpaper] {
  opacity: 0 !important;
  pointer-events: none !important;
}
#ag-vg-backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  contain: strict;
  background-color: var(--ag-vg-shell-bg, var(--background, #F4F1EA));
}
#ag-vg-backdrop > .ag-vg-layer {
  position: absolute;
  pointer-events: none;
  user-select: none;
  background-repeat: no-repeat;
  opacity: 0;
  transition: opacity var(--ag-vg-transition) cubic-bezier(0.16, 1, 0.3, 1), right 200ms cubic-bezier(0.16, 1, 0.3, 1), transform 200ms cubic-bezier(0.16, 1, 0.3, 1);
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="home"] {
  top: 0; left: 0; right: var(--ag-vg-right-inset, 0px); bottom: 0;
  background-position: center top;
  background-size: max(100vw, 178vh) auto;
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="topLeft"] {
  left: 0; top: 0; width: 640px; height: 320px;
  background-position: top left; background-size: 640px 320px;
  transform-origin: top left; transform: scale(var(--ag-vg-corner-scale));
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="topRight"] {
  right: var(--ag-vg-right-inset); top: 0; width: 540px; height: 380px;
  background-position: top right; background-size: 540px 380px;
  transform-origin: top right; transform: scale(var(--ag-vg-corner-scale));
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="topRightWide"] {
  right: 0; top: 0; width: 720px; height: 380px;
  background-position: top right; background-size: 720px 380px;
  transform-origin: top right; transform: scale(var(--ag-vg-corner-scale));
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="bottomLeft"] {
  left: 0; bottom: 0; width: 580px; height: 250px;
  background-position: bottom left; background-size: 580px 250px;
  transform-origin: bottom left; transform: scale(var(--ag-vg-corner-scale));
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRight"] {
  right: var(--ag-vg-right-inset); bottom: 0; width: 360px; height: 230px;
  background-position: bottom right; background-size: 360px 230px;
  transform-origin: bottom right; transform: scale(var(--ag-vg-corner-scale));
}
#ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRightWide"] {
  right: 0; bottom: 0; width: 640px; height: 250px;
  background-position: bottom right; background-size: 640px 250px;
  transform-origin: bottom right; transform: scale(var(--ag-vg-corner-scale));
}
:root[data-ag-vg-view="home"] #ag-vg-backdrop > .ag-vg-layer[data-slot="home"] { opacity: 1; }
:root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="topLeft"],
:root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomLeft"],
:root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="topRight"],
:root[data-ag-vg-view="chat"]:not([data-ag-vg-right-mode="light"]) #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRight"] { opacity: 1; }
:root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="topLeft"],
:root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomLeft"],
:root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="topRightWide"],
:root[data-ag-vg-view="chat"][data-ag-vg-right-mode="light"] #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRightWide"] { opacity: 1; }
:root[data-ag-vg-right-mode="dense"] #ag-vg-backdrop > .ag-vg-layer[data-slot="home"],
:root[data-ag-vg-right-mode="dense"] #ag-vg-backdrop > .ag-vg-layer[data-slot="topRight"],
:root[data-ag-vg-right-mode="dense"] #ag-vg-backdrop > .ag-vg-layer[data-slot="bottomRight"] {
  -webkit-mask-image: linear-gradient(to left, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.55) 28px, rgba(0, 0, 0, 1) var(--ag-vg-dense-fade));
  mask-image: linear-gradient(to left, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.55) 28px, rgba(0, 0, 0, 1) var(--ag-vg-dense-fade));
}
:root[data-ag-vg-active="0"] #ag-vg-backdrop { display: none; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-shell="1"]:not([data-ag-vg-sidebar="1"]):not([role="dialog"]):not([role="menu"]):not([data-side-panel-body]),
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-trans="1"]:not(.agy-sidebar-raised):not(button):not([role="button"]):not([data-testid="conversation-row-sidebar"]):not([data-selected="true"]):not([aria-selected="true"]) {
  background-color: transparent !important;
  background-image: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] .agy-titlebar,
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-testid="custom-window-controls"],
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-topctrl="1"]:not(:hover) {
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] .agy-titlebar :is(button, [role="button"]):not(:hover),
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-topctrl="1"]:is(button, [role="button"]):not(:hover) {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] .agy-titlebar :is(button, [role="button"]):not([data-testid="window-control-close"]):hover,
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-topctrl="1"]:is(button, [role="button"]):not([data-testid="window-control-close"]):hover {
  background-color: var(--ag-vg-hover, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"],
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"].bg-sidebar,
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] [data-testid="conversation-list-sidebar"] {
  background-color: transparent !important;
  background-image: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] {
  border-right: 1px solid var(--ag-vg-divider, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] :is(.bg-sidebar, [class*="bg-sidebar"], .bg-shell, [class*="bg-shell"], .bg-background, .sticky, [class*="sticky"], [data-testid="conversation-list-sidebar"], button[data-testid="project-header"], button[data-project-card="true"], header, footer, nav):not(.agy-sidebar-raised):not([data-selected="true"]):not([aria-selected="true"]) {
  background-color: transparent !important;
  background-image: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  border-bottom-color: transparent !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] :is([data-testid="conversation-row-sidebar"], [data-testid="conversation-row-history"]):not([data-selected="true"]):not([aria-selected="true"]) {
  background-color: transparent !important;
  --row-bg: transparent !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] .agy-sidebar-raised {
  background-color: var(--ag-vg-raised-bg, rgba(250, 248, 243, 0.56)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] .agy-sidebar-raised:hover {
  background-color: var(--ag-vg-raised-hover, rgba(252, 250, 246, 0.80)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] :is([data-testid="conversation-row-sidebar"], [data-testid="conversation-row-history"], button[data-testid="project-header"], button[data-project-card="true"]):hover:not([data-selected="true"]):not([aria-selected="true"]) {
  background-color: var(--ag-vg-hover, rgba(186, 128, 92, 0.08)) !important;
  --row-bg: var(--ag-vg-hover, rgba(186, 128, 92, 0.08)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sidebar="1"] :is([data-testid="conversation-row-sidebar"][data-selected="true"], [data-testid="conversation-row-history"][data-selected="true"], .agy-sidebar-row[data-selected="true"], [aria-selected="true"]) {
  background-color: var(--ag-vg-selected, rgba(226, 214, 200, 0.50)) !important;
  --row-bg: var(--ag-vg-selected, rgba(226, 214, 200, 0.50)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] .agy-sheet[data-sheet-inset] [data-main-content-body]:not([data-has-browser-hole="true"]),
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-main-content-body]:not([data-has-browser-hole="true"]) {
  background-color: transparent !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] .agy-sheet[data-sheet-inset] [data-main-content-body]:not([data-has-browser-hole="true"])::after {
  box-shadow: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] :is([data-testid="conversation-view"], [data-testid="home-splash-content"]) {
  background-color: transparent !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-sp-trans="1"]:not([data-has-browser-hole="true"]),
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"][data-ag-vg-right-mode="light"] [data-side-panel-body]:not([data-has-browser-hole="true"]) {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  border-left: 1px solid var(--ag-vg-divider, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"][data-ag-vg-right-mode="light"] .agy-inset-shell [data-side-panel-body]:not([data-has-browser-hole="true"])::after {
  box-shadow: none !important;
}
:root[data-ag-vg-right-mode="dense"] [data-ag-vg-sp-clean="1"],
:root[data-ag-vg-right-mode="unknown"] [data-ag-vg-sp-clean="1"] {
  background-color: var(--ag-vg-dense-bg, var(--ag-vg-shell-bg)) !important;
  background-image: none !important;
  border-left: 1px solid var(--ag-vg-divider, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-side-panel-strip] {
  background-color: transparent !important;
  border-bottom-color: var(--ag-vg-divider, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"]:not([data-ag-vg-theme="starry-night"]) [data-ag-vg-pill="1"] {
  background-color: transparent !important;
  background-image: radial-gradient(ellipse 76% 72% at 50% 50%, rgba(244, 241, 234, 0.62) 0%, rgba(244, 241, 234, 0.28) 54%, rgba(244, 241, 234, 0) 100%) !important;
  border: 1px solid transparent !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  padding: 12px 38px !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"][data-ag-vg-theme="starry-night"] [data-ag-vg-pill="1"] {
  background-color: transparent !important;
  background-image: radial-gradient(ellipse 78% 74% at 50% 50%, rgba(16, 20, 23, 0.72) 0%, rgba(16, 20, 23, 0.36) 54%, rgba(16, 20, 23, 0) 100%) !important;
  border: 1px solid transparent !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  padding: 12px 38px !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-active="1"] [data-ag-vg-pill="1"] > * {
  background-color: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
[data-ag-vg-sidebar="1"] [data-testid="conversation-list-sidebar"] :is(.sticky, [class*="sticky"], [style*="sticky"]) { position: static !important; }
[data-ag-vg-ui="1"] {
  display: grid;
  gap: 12px;
  margin: 16px;
  padding: 20px;
  border: 1px solid var(--ag-vg-divider, #C9C1B2);
  border-radius: 12px;
  background: var(--ag-vg-raised-bg, #FFFDF8);
  color: var(--ag-vg-foreground, inherit);
}
[data-ag-vg-ui="1"] h2 { margin: 0; font-size: 18px; }
[data-ag-vg-ui="1"] label { display: flex; align-items: center; gap: 8px; }
[data-ag-vg-ui="1"] select { min-width: 220px; padding: 6px; }
@media (prefers-reduced-motion: reduce) {
  #ag-vg-backdrop > .ag-vg-layer { transition: none !important; }
}
@media (forced-colors: active) {
  #ag-vg-backdrop { display: none !important; }
}`;
  }

  function createRuntime({ document, window, config = {}, themes = context.themes, capabilities = {}, logger = {} }) {
    if (!document || !window) throw new TypeError('createRuntime requires document and window');
    const registry = {
      ownerId: OWNER_ID,
      version: VERSION,
      generation: 0,
      abortController: null,
      ownedNodes: new Set(),
      ownedStyles: new Set(),
      observers: new Set(),
      timers: new Set(),
      animationFrames: new Set(),
      originalProperties: new Map(),
    };
    const cleanups = [];
    let mounted = false;
    let currentConfig = normalizeConfig(config);
    let scheduledFrame = null;
    let lastLightTheme = null;
    let handle = null;
    const state = { activeTheme: null, view: 'chat', rightMode: 'none', metrics: null };
    const status = { reason: 'idle', conflict: false, error: null };

    function normalizeConfig(next) {
      const features = next?.features || {};
      return {
        enabled: next?.enabled !== false,
        activeTheme: next?.activeTheme || 'auto',
        features: {
          fullCanvas: features.fullCanvas !== false,
          editorialTypography: features.editorialTypography !== false,
          singleLayerComposer: features.singleLayerComposer !== false,
          titleBarSync: features.titleBarSync === true,
          reducedMotion: ['auto', 'reduce', 'no-preference'].includes(features.reducedMotion) ? features.reducedMotion : 'auto',
        },
      };
    }

    function isCurrent(generation = registry.generation) {
      return generation === registry.generation && !registry.abortController?.signal.aborted;
    }

    function queryAll(selector) {
      try { return [...document.querySelectorAll(selector)]; } catch { return []; }
    }

    function admission() {
      const externalPatches = [
        ...queryAll('#ag-custom-fonts').map((element) => ({ id: 'ag-custom-fonts', present: true, disabled: element.disabled === true || element.hasAttribute('disabled') })),
        ...queryAll('#ag-theme-bridge-vars').map((element) => ({ id: 'ag-theme-bridge-vars', present: true, disabled: element.disabled === true || element.hasAttribute('disabled') })),
        ...queryAll('#ag-almond-backdrop').map(() => ({ id: 'ag-almond-backdrop', present: true })),
      ];
      return context.logic.evaluateAdmission({
        isTopWindow: window.top === window,
        pageType: document.documentElement?.getAttribute('data-ag-page-type'),
        hasWorkbenchAnchor: Boolean(document.querySelector('[data-main-content-body]') || document.querySelector('[data-testid="conversation-list-sidebar"]') || document.querySelector('.agy-titlebar')),
        externalPatches,
      });
    }

    function createNode(tag, parent) {
      const node = document.createElement(tag);
      node.setAttribute('data-ag-vg-owner', OWNER_ID);
      registry.ownedNodes.add(node);
      if (parent) parent.appendChild(node);
      return node;
    }

    function createStyle(id) {
      const style = createNode('style', document.head);
      style.id = id;
      registry.ownedStyles.add(style);
      return style;
    }

    function record(element, property, hadAttr, prevValue) {
      if (!registry.originalProperties.has(element)) {
        const properties = new Map();
        properties.hadStyleAttr = element.hasAttribute('style');
        registry.originalProperties.set(element, properties);
      }
      const properties = registry.originalProperties.get(element);
      if (!properties.has(property)) properties.set(property, { hadAttr, prevValue, lastWritten: undefined });
      return properties.get(property);
    }

    function writeAttribute(element, name, value) {
      if (!element) return;
      const previous = element.getAttribute(name);
      const entry = record(element, `attr:${name}`, element.hasAttribute(name), previous);
      const next = value == null ? null : String(value);
      if (previous !== next) {
        if (next == null) element.removeAttribute(name);
        else element.setAttribute(name, next);
      }
      entry.lastWritten = next;
    }

    function writeStyle(element, name, value) {
      if (!element) return;
      const previous = element.style.getPropertyValue(name);
      const previousPriority = element.style.getPropertyPriority?.(name) || '';
      const entry = record(element, `style:${name}`, previous !== '', previous);
      if (!Object.hasOwn(entry, 'prevPriority')) entry.prevPriority = previousPriority;
      const next = value == null ? '' : String(value);
      if (previous !== next || previousPriority !== '') {
        if (next === '') element.style.removeProperty(name);
        else element.style.setProperty(name, next, '');
      }
      entry.lastWritten = element.style.getPropertyValue(name) || next;
      entry.lastPriority = '';
    }

    function restoreWrites(element) {
      const properties = registry.originalProperties.get(element);
      if (!properties) return;
      for (const [property, entry] of [...properties.entries()].reverse()) {
        if (property.startsWith('attr:')) {
          const name = property.slice(5);
          if (element.getAttribute(name) !== entry.lastWritten) continue;
          if (entry.hadAttr) element.setAttribute(name, entry.prevValue);
          else element.removeAttribute(name);
        } else {
          const name = property.slice(6);
          const currentPriority = element.style.getPropertyPriority?.(name) || '';
          if (element.style.getPropertyValue(name) !== entry.lastWritten || currentPriority !== entry.lastPriority) continue;
          if (entry.hadAttr) element.style.setProperty(name, entry.prevValue, entry.prevPriority || '');
          else element.style.removeProperty(name);
        }
      }
      registry.originalProperties.delete(element);
      if (properties.hadStyleAttr === false && element.style.length === 0 && !element.getAttribute('style')) {
        element.removeAttribute('style');
      }
    }

    function pruneDisconnected() {
      for (const element of [...registry.originalProperties.keys()]) {
        if (!element.isConnected) restoreWrites(element);
      }
    }

    function guard(callback) {
      const generation = registry.generation;
      return (...args) => { if (isCurrent(generation)) callback(...args); };
    }

    function listen(target, type, callback) {
      const guarded = guard(callback);
      target.addEventListener(type, guarded);
      cleanups.push(() => target.removeEventListener(type, guarded));
    }

    function observe(observer) {
      registry.observers.add(observer);
      return observer;
    }

    function setTimer(callback, delay) {
      const generation = registry.generation;
      const id = window.setTimeout(() => {
        registry.timers.delete(id);
        if (isCurrent(generation)) callback();
      }, delay);
      registry.timers.add(id);
      return id;
    }

    function requestFrame(callback) {
      const generation = registry.generation;
      const id = window.requestAnimationFrame(() => {
        registry.animationFrames.delete(id);
        if (isCurrent(generation)) callback();
      });
      registry.animationFrames.add(id);
      return id;
    }

    function addCleanup(cleanup) { cleanups.push(cleanup); }

    function resourceStatus() {
      return {
        nodes: registry.ownedNodes.size,
        styles: registry.ownedStyles.size,
        observers: registry.observers.size,
        timers: registry.timers.size,
        animationFrames: registry.animationFrames.size,
      };
    }

    function getStatus() {
      return {
        ownerId: OWNER_ID,
        version: VERSION,
        generation: registry.generation,
        mounted,
        conflict: status.conflict,
        reason: status.reason,
        error: status.error,
        activeTheme: state.activeTheme,
        view: state.view,
        rightMode: state.rightMode,
        resources: resourceStatus(),
      };
    }

    function hostPreset(name) {
      let value;
      try {
        const mirror = window.__ag_native_storage_mirror;
        value = typeof mirror?.getItem === 'function' ? mirror.getItem(name) : mirror?.[name];
        if (value == null) value = window.localStorage.getItem(name);
      } catch {}
      if (typeof value !== 'string') return undefined;
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed === 'string') return parsed;
      } catch {}
      return value;
    }

    function applyTheme(snapshot) {
      const isDark = typeof capabilities.isDark === 'function' ? capabilities.isDark() : capabilities.isDark === true;
      const active = context.logic.resolveActiveTheme({
        config: currentConfig,
        isDark,
        hostPresetLight: capabilities.hostPresetLight ?? hostPreset('theme-preset-light'),
        hostPresetDark: capabilities.hostPresetDark ?? hostPreset('theme-preset-dark'),
        lastLightTheme,
        availableThemes: themes,
      });
      if (!active) throw new Error('No compiled themes are available');
      state.activeTheme = active.theme.id;
      if (!isDark) lastLightTheme = state.activeTheme;
      state.view = snapshot.view;
      state.rightMode = snapshot.panelMode;
      state.metrics = snapshot.metrics;
      const root = document.documentElement;
      writeAttribute(root, 'data-ag-vg-owner', OWNER_ID);
      writeAttribute(root, 'data-ag-vg-active', currentConfig.features.fullCanvas ? '1' : '0');
      writeAttribute(root, 'data-ag-vg-theme', state.activeTheme);
      writeAttribute(root, 'data-ag-vg-view', state.view);
      writeAttribute(root, 'data-ag-vg-right-mode', state.rightMode);
      writeStyle(root, '--ag-vg-right-inset', `${snapshot.metrics.effectiveInset}px`);
      writeStyle(root, '--ag-vg-corner-scale', String(snapshot.metrics.cornerScale));
      writeStyle(root, '--ag-vg-transition', currentConfig.features.reducedMotion === 'reduce' ? '0ms' : '220ms');
      const tokens = active.palette?.runtimeTokens || {};
      const seeds = active.palette?.seeds || {};
      const values = {
        '--ag-vg-sidebar': tokens.sidebar || seeds.sidebar || seeds.background,
        '--ag-vg-shell-bg': tokens.shell || seeds.background,
        '--ag-vg-dense-bg': tokens.denseBg || seeds.background,
        '--ag-vg-divider': tokens.divider || seeds.border || 'transparent',
        '--ag-vg-hover': tokens.hover || tokens.raisedHover || 'rgba(186, 128, 92, 0.08)',
        '--ag-vg-selected': tokens.selected || 'rgba(226, 214, 200, 0.50)',
        '--ag-vg-raised-bg': tokens.raisedBg || seeds.card || seeds.background,
        '--ag-vg-raised-hover': tokens.raisedHover || tokens.hover || seeds.card || seeds.background,
        '--ag-vg-foreground': seeds.foreground,
        '--ag-vg-composer-border': tokens.composerBorder || '#A3B5BA',
        '--ag-vg-composer-focus-border': tokens.composerFocusBorder || '#3D6470',
        '--ag-vg-send-btn-bg': tokens.sendBtnBg || '#3D6470',
      };
      for (const [name, value] of Object.entries(values)) if (value) writeStyle(root, name, value);
      context.modules.backdrop.update(rt);
      context.modules.typography.update(rt);
      context.modules.surfaces.update(rt, snapshot);
      context.modules['settings-ui'].update(rt);
      context.modules.surfaces.syncTitleBar(rt, context.logic.resolveTitleBarSpec(active, snapshot.metrics.rightInset, state.rightMode));
    }

    function rollbackError(error) {
      dispose();
      status.reason = 'error';
      status.error = error instanceof Error ? error.message : String(error);
      return error;
    }

    function refresh({ throwOnError = false } = {}) {
      if (!mounted || !isCurrent()) return;
      try {
        const verdict = admission();
        if (!verdict.allowed) {
          dispose();
          status.reason = verdict.reason;
          status.conflict = verdict.conflict;
          return;
        }
        pruneDisconnected();
        applyTheme(context.modules.surfaces.detect(rt));
      } catch (error) {
        rollbackError(error);
        if (throwOnError) throw error;
        try { logger.error?.('Van Gogh runtime refresh failed', error); } catch {}
      }
    }

    function scheduleRefresh() {
      if (!mounted || !isCurrent() || scheduledFrame !== null) return;
      const verdict = admission();
      if (!verdict.allowed) {
        refresh();
        return;
      }
      scheduledFrame = requestFrame(() => {
        scheduledFrame = null;
        refresh();
      });
    }

    const rt = {
      document,
      window,
      capabilities,
      logger,
      themes,
      logic: context.logic,
      modules: context.modules,
      state,
      get config() { return currentConfig; },
      isCurrent,
      getGeneration: () => registry.generation,
      guard,
      queryAll,
      createNode,
      createStyle,
      writeAttribute,
      writeStyle,
      restoreWrites,
      listen,
      observe,
      setTimer,
      requestFrame,
      addCleanup,
      refresh,
      scheduleRefresh,
      update,
      settings: null,
    };

    function mount() {
      if (mounted) return getStatus();
      if (!currentConfig.enabled) {
        status.reason = 'disabled';
        return getStatus();
      }
      const verdict = admission();
      if (!verdict.allowed) {
        status.reason = verdict.reason;
        status.conflict = verdict.conflict;
        return getStatus();
      }
      registry.generation += 1;
      registry.abortController = new AbortController();
      status.reason = 'mounting';
      status.conflict = false;
      status.error = null;
      try {
        const base = createStyle('ag-vg-style-base');
        base.textContent = baseCss();
        context.modules.backdrop.mount(rt);
        context.modules.typography.mount(rt);
        context.modules.surfaces.mount(rt);
        context.modules['settings-ui'].mount(rt);
        mounted = true;
        refresh({ throwOnError: true });
        if (!mounted) return getStatus();
        handle = Object.freeze({
          ownerId: OWNER_ID,
          version: VERSION,
          generation: registry.generation,
          getStatus,
          dispose,
        });
        window.__ag_vg_runtime = handle;
        status.reason = 'mounted';
        return getStatus();
      } catch (error) {
        throw rollbackError(error);
      }
    }

    function update(nextConfig) {
      try {
        currentConfig = normalizeConfig({ ...nextConfig, features: { ...nextConfig?.features } });
        if (!currentConfig.enabled) {
          if (mounted) dispose();
          status.reason = 'disabled';
          return getStatus();
        }
        if (!mounted) return mount();
        refresh({ throwOnError: true });
        return getStatus();
      } catch (error) {
        throw rollbackError(error);
      }
    }

    function dispose() {
      if (mounted || registry.abortController || registry.ownedNodes.size) registry.generation += 1;
      mounted = false;
      if (registry.abortController) registry.abortController.abort();
      registry.abortController = null;
      if (scheduledFrame !== null) scheduledFrame = null;
      for (const id of registry.timers) window.clearTimeout(id);
      registry.timers.clear();
      for (const id of registry.animationFrames) window.cancelAnimationFrame(id);
      registry.animationFrames.clear();
      for (const observer of registry.observers) observer.disconnect();
      registry.observers.clear();
      for (const cleanup of cleanups.splice(0).reverse()) {
        try { cleanup(); } catch {}
      }
      for (const node of [...registry.ownedNodes].reverse()) node.remove();
      registry.ownedNodes.clear();
      registry.ownedStyles.clear();
      for (const element of [...registry.originalProperties.keys()].reverse()) restoreWrites(element);
      if (window.__ag_vg_runtime === handle) delete window.__ag_vg_runtime;
      handle = null;
      status.reason = 'disposed';
      status.conflict = false;
      status.error = null;
      return getStatus();
    }

    return { mount, update, getStatus, dispose };
  }

  function bootstrap({ document = globalThis.document, window = globalThis.window, capabilities = {}, logger = {} } = {}) {
    if (!document || !window) return null;
    try { window.__ag_vg_runtime?.dispose(); } catch {}
    let saved = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem('ag_vg_runtime_prefs') || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
    } catch {}
    const runtime = createRuntime({
      document,
      window,
      config: { enabled: saved.enabled !== false, ...saved },
      themes: context.themes,
      capabilities: {
        platform: window.navigator?.platform,
        electronNative: window.electronNative,
        isDark: () => {
          const root = document.documentElement;
          const body = document.body;
          return Boolean(
            root?.getAttribute?.('data-theme') === 'dark'
            || root?.getAttribute?.('data-ag-theme-mode') === 'dark'
            || root?.classList?.contains?.('dark')
            || body?.classList?.contains?.('dark')
            || body?.classList?.contains?.('theme-dark'),
          );
        },
        ...capabilities,
      },
      logger,
    });
    runtime.mount();
    return runtime;
  }

  return { createRuntime, bootstrap };
})
