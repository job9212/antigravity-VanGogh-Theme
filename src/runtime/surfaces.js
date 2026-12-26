(function () {
  const titleBarCache = new WeakMap();
  const titleBarPending = new WeakMap();
  const titleBarModified = new WeakMap();
  const surfaceState = new WeakMap();
  const LIGHT_PANEL_RE = /(?:Overview|Artifacts|Subagents|Files|Review|Open File|Branch|Plugins|Background Tasks|Search or enter URL|Changes|概览|产物|文件|子智能体|审查|打开文件|支线提问|插件|后台任务|搜索或输入)/iu;

  function getSurfaceState(rt) {
    let entry = surfaceState.get(rt);
    if (!entry) {
      entry = {
        structuralDirty: true,
        lastKey: '',
        lastMain: null,
        lastSidebar: null,
        lastTitlebar: null,
        lastViewportWidth: 0,
        panelScope: null,
        panelObserver: null,
      };
      surfaceState.set(rt, entry);
    }
    return entry;
  }

  function ensurePanelScopeObserver(rt) {
    if (!rt.window.MutationObserver) return;
    const cache = getSurfaceState(rt);
    const scope = first(rt, ['[data-side-panel-open]']);
    if (scope === cache.panelScope) return;
    if (cache.panelObserver) {
      try { cache.panelObserver.disconnect(); } catch {}
      cache.panelObserver = null;
    }
    cache.panelScope = scope || null;
    if (!scope) return;
    const panelObserver = rt.observe(new rt.window.MutationObserver(rt.guard(() => {
      rt.scheduleRefresh();
    })));
    panelObserver.observe(scope, {
      attributes: true,
      attributeFilter: ['data-side-panel-open'],
      subtree: false,
    });
    cache.panelObserver = panelObserver;
  }

  function first(rt, selectors) {
    for (const selector of selectors) {
      const element = rt.document.querySelector(selector);
      if (element) return element;
    }
    return null;
  }

  function visible(rt, element) {
    if (!element || element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
    const openScope = element.closest?.('[data-side-panel-open]');
    if (openScope) {
      const openVal = openScope.getAttribute('data-side-panel-open');
      if (openVal === 'false') return false;
      // When Antigravity flips data-side-panel-open="true", classify on frame 0 even before slide-in begins
      if (openVal === 'true') {
        const computed = rt.window.getComputedStyle?.(element);
        if (computed && (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse')) return false;
        return true;
      }
    }
    const computed = rt.window.getComputedStyle?.(element);
    if (computed && (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse')) return false;
    if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false;
    if (typeof element.getBoundingClientRect === 'function') {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return false;
      const vw = rt.window.innerWidth;
      if (Number.isFinite(vw) && vw > 0 && rect.left >= vw - 2) return false;
    }
    return true;
  }

  function detect(rt) {
    const location = rt.window.location || { pathname: '/' };
    const pathname = location.pathname || '/';
    const normalized = `/${String(pathname).replace(/^\/+|\/+$/gu, '')}`;
    const homeRoute = normalized === '/' || normalized === '/home' || normalized === '/new';
    const hasConversationView = Boolean(first(rt, ['[data-conversation-view]', '[data-testid="conversation-view"]']));
    const hasMessages = Boolean(first(rt, ['[data-markdown-root]', '[data-testid="user-message-content"]', '[data-testid="agent-response"]', '[data-testid="user-message"]', '.agy-user-bubble']));
    const view = rt.logic.classifyViewRoute({
      pathname,
      search: location.search,
      hash: location.hash,
      hasHomeWallpaper: homeRoute || Boolean(first(rt, ['[data-plugin-theme-wallpaper="home"]', '[data-home-wallpaper]', '.home-wallpaper'])),
      hasHomeSplash: Boolean(first(rt, ['[data-testid="home-splash-content"]', '[data-testid="home-greeting"]', '[data-home-splash]', '.home-splash'])),
      hasConversationView,
      hasMessages,
    });
    const panel = first(rt, ['[data-side-panel-body]', '[data-right-panel]', '[data-testid="right-panel"]', '.agent-right-panel', '.agy-right-panel']);
    const panelVisible = visible(rt, panel);
    let panelMode = 'none';
    if (panelVisible && panel) {
      const panelDoc = { ...rt, document: panel };
      const hasBrowserHole = Boolean(
        panel.getAttribute('data-has-browser-hole') === 'true'
        || first(panelDoc, ['[data-has-browser-hole="true"]', '[data-browser-hole]', '.browser-hole', 'webview']),
      );
      const hasMonaco = !hasBrowserHole && Boolean(panel.querySelector('.monaco-editor, .monaco-diff-editor'));
      const hasXterm = !hasBrowserHole && !hasMonaco && Boolean(panel.querySelector('.xterm'));
      const hasLightMarker = !hasBrowserHole && !hasMonaco && !hasXterm && Boolean(
        first(panelDoc, ['[data-light-panel]', '[data-panel-kind="overview"]', '[data-panel-kind="artifacts"]', '[data-panel-kind="subagents"]', '[data-panel-kind="files"]', 'input[placeholder*="URL" i]', 'input[placeholder*="搜索"]']),
      );
      let hasKnownHeader = false;
      if (!hasBrowserHole && !hasMonaco && !hasXterm && !hasLightMarker) {
        const rawText = panel.textContent || '';
        const sample = rawText.length > 2048 ? rawText.slice(0, 2048) : rawText;
        hasKnownHeader = LIGHT_PANEL_RE.test(sample);
      }
      panelMode = rt.logic.classifyRightPanel({
        visible: true,
        hasBrowserHole,
        hasMonaco,
        hasXterm,
        hasLightMarker,
        hasKnownHeader,
      });
    } else {
      panelMode = rt.logic.classifyRightPanel({ visible: false });
    }
    const sidePanelRect = panelVisible ? panel.getBoundingClientRect() : null;
    const anchor = first(rt, ['[data-main-content-body]']);
    const mainRect = anchor?.getBoundingClientRect();
    const metrics = rt.logic.computeBackdropMetrics({
      viewportWidth: rt.window.innerWidth,
      mainRight: mainRect?.right || rt.window.innerWidth,
      sidePanelRect,
      panelMode,
    });
    return { view, panelMode, metrics, panel, anchor };
  }

  function restoreTitleBar(rt) {
    const window = rt.window;
    const cached = titleBarCache.get(window);
    const pending = titleBarPending.get(window);
    const modified = titleBarModified.get(window);
    if (cached?.rt === rt) titleBarCache.delete(window);
    if (pending?.rt === rt) titleBarPending.delete(window);
    if (modified?.rt !== rt) return;
    titleBarModified.delete(window);
    const electronNative = rt.capabilities.electronNative || window.electronNative;
    if (!electronNative || electronNative.customWindowControls === true || typeof electronNative.setTitleBarOverlay !== 'function') return;
    const gen = rt.getGeneration();
    const isDark = typeof rt.capabilities.isDark === 'function' ? rt.capabilities.isDark() : rt.capabilities.isDark === true;
    const spec = isDark
      ? { color: '#101417', symbolColor: '#E4E8E9' }
      : { color: '#E9E7DF', symbolColor: '#24221F' };
    try {
      const result = electronNative.setTitleBarOverlay(spec);
      if (result && typeof result.then === 'function') {
        result.then(() => {
          if (gen !== rt.getGeneration()) return;
        }, () => {
          if (gen !== rt.getGeneration()) return;
        });
      }
    } catch {}
  }

  function syncTitleBar(rt, spec) {
    if (!rt.config.features.titleBarSync) {
      restoreTitleBar(rt);
      return;
    }
    if (!spec) return;
    const electronNative = rt.capabilities.electronNative || rt.window.electronNative;
    if (!electronNative || electronNative.customWindowControls === true || typeof electronNative.setTitleBarOverlay !== 'function') return;
    const key = `${spec.color}|${spec.symbolColor}`;
    if (titleBarCache.get(rt.window)?.key === key || titleBarPending.get(rt.window)?.key === key) return;
    const gen = rt.getGeneration();
    try {
      const result = electronNative.setTitleBarOverlay({ color: spec.color, symbolColor: spec.symbolColor });
      titleBarModified.set(rt.window, { rt, generation: gen });
      if (result && typeof result.then === 'function') {
        const pending = { key, rt, generation: gen };
        titleBarPending.set(rt.window, pending);
        result.then(() => {
          if (gen !== rt.getGeneration()) return;
          if (titleBarPending.get(rt.window) !== pending) return;
          titleBarPending.delete(rt.window);
          titleBarCache.set(rt.window, { key, rt, generation: gen });
        }, () => {
          if (gen !== rt.getGeneration()) return;
          if (titleBarPending.get(rt.window) !== pending) return;
          titleBarPending.delete(rt.window);
        });
      } else {
        titleBarCache.set(rt.window, { key, rt, generation: gen });
      }
    } catch {}
  }

  function tag(rt, element, name, value = '1') {
    if (element) rt.writeAttribute(element, name, value);
  }

  function findOuterSidebar(rt) {
    const listEl = first(rt, ['[data-testid="conversation-list-sidebar"]']);
    if (!listEl) return null;
    const vw = rt.window.innerWidth || 1280;
    const vh = rt.window.innerHeight || 800;
    let best = listEl.parentNode && listEl.parentNode !== rt.document.body ? listEl.parentNode : listEl;
    let cur = listEl.parentElement;
    for (let depth = 0; cur && depth < 10; depth += 1) {
      if (cur === rt.document.body || cur === rt.document.documentElement) break;
      const r = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : null;
      if (r && r.width > 120 && r.width < vw * 0.48 && r.left < 40 && r.height >= vh * 0.65) {
        best = cur;
      } else if (r && r.width >= vw * 0.48) {
        break;
      }
      cur = cur.parentElement;
    }
    return best;
  }

  function hasOpaqueBackground(rt, el) {
    const cs = rt.window.getComputedStyle?.(el);
    if (!cs) return false;
    const bg = cs.backgroundColor;
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return true;
    return Boolean(cs.backgroundImage && cs.backgroundImage !== 'none');
  }

  function isInteractiveLeaf(el) {
    if (!el || el.nodeType !== 1) return true;
    const tagName = String(el.tagName || '').toUpperCase();
    if (['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SVG'].includes(tagName)) return true;
    return Boolean(el.matches?.(
      '.agy-sidebar-raised, [role="button"], [role="dialog"], [role="menu"], [role="listbox"], [data-testid="conversation-row-sidebar"], [data-testid="conversation-row-history"], [data-selected="true"], [aria-selected="true"], .surface-composer, .surface-composer-card, [data-side-panel-body], [data-radix-popper-content-wrapper], .agy-overlay, [data-ag-vg-ui="1"]',
    ));
  }

  function tagLayoutShells(rt, snapshot) {
    const cache = getSurfaceState(rt);
    const titlebar = first(rt, ['.agy-titlebar']);
    const main = snapshot?.anchor || first(rt, ['[data-main-content-body]']);
    const sidebarOuter = findOuterSidebar(rt);
    const key = `${rt.window.innerWidth || 0}x${rt.window.innerHeight || 0}|${snapshot?.view || ''}|${snapshot?.panelMode || ''}`;
    const sameAnchors = main === cache.lastMain && sidebarOuter === cache.lastSidebar && titlebar === cache.lastTitlebar;
    if (!cache.structuralDirty && sameAnchors && cache.lastKey === key) return;
    cache.structuralDirty = false;
    cache.lastKey = key;
    cache.lastMain = main;
    cache.lastSidebar = sidebarOuter;
    cache.lastTitlebar = titlebar;

    // Batch layout reads before DOM attribute writes to eliminate forced synchronous reflows
    const transCandidates = [];
    if (main && typeof main.getBoundingClientRect === 'function') {
      const mRect = main.getBoundingClientRect();
      const minWidth = mRect.width * 0.62;
      const queue = [{ el: main, depth: 0 }];
      let head = 0;
      let visited = 0;
      while (head < queue.length && visited < 160) {
        const { el, depth } = queue[head];
        head += 1;
        visited += 1;
        const kids = el.children || [];
        for (let i = 0; i < kids.length; i += 1) {
          const ch = kids[i];
          if (isInteractiveLeaf(ch)) continue;
          if (ch.matches?.('.bg-card, [class*="bg-card"], .agy-user-bubble, pre, code, [data-plugin-theme-wallpaper], [data-ag-vg-pill="1"], [role="tablist"], [role="search"], input, textarea')) continue;
          const r = typeof ch.getBoundingClientRect === 'function' ? ch.getBoundingClientRect() : null;
          if (r && r.width >= minWidth && r.height >= 36) {
            if (ch.getAttribute('data-ag-vg-trans') === '1' || hasOpaqueBackground(rt, ch)) {
              transCandidates.push(ch);
            }
            if (depth < 8) queue.push({ el: ch, depth: depth + 1 });
          }
        }
      }
    }

    tag(rt, sidebarOuter, 'data-ag-vg-sidebar');
    tag(rt, sidebarOuter, 'data-ag-vg-trans');
    tag(rt, titlebar, 'data-ag-vg-shell');
    tag(rt, titlebar, 'data-ag-vg-topctrl');
    const winControlsReserve = first(rt, ['[data-testid="window-controls-reserve"]']);
    if (winControlsReserve) {
      tag(rt, winControlsReserve, 'data-ag-vg-topctrl');
      if (winControlsReserve.previousElementSibling) {
        tag(rt, winControlsReserve.previousElementSibling, 'data-ag-vg-topctrl');
      }
    }
    const sidePanelStrip = first(rt, ['[data-side-panel-strip]']);
    if (sidePanelStrip) tag(rt, sidePanelStrip, 'data-ag-vg-topctrl');
    tag(rt, main, 'data-ag-vg-shell');
    tag(rt, main, 'data-ag-vg-trans');

    const anchors = [
      titlebar,
      sidebarOuter,
      main,
      first(rt, ['[data-testid="conversation-view"]']),
      first(rt, ['[data-testid="home-splash-content"]']),
    ];
    for (const anchor of anchors) {
      let cur = anchor?.parentElement || null;
      let steps = 0;
      while (cur && cur !== rt.document.body && cur !== rt.document.documentElement && steps < 14) {
        if (!cur.matches?.('[role="dialog"], [role="menu"], [data-side-panel-body], .surface-composer, [data-has-browser-hole="true"]')) {
          tag(rt, cur, 'data-ag-vg-shell');
        }
        cur = cur.parentElement;
        steps += 1;
      }
    }

    for (let i = 0; i < transCandidates.length; i += 1) {
      tag(rt, transCandidates[i], 'data-ag-vg-trans');
    }

    const greeting = first(rt, ['[data-testid="home-greeting"]']);
    if (greeting) tag(rt, greeting, 'data-ag-vg-pill');
  }

  function isIgnoredMutationTarget(target) {
    if (!target || target.nodeType !== 1) return false;
    if (target.id === 'ag-vg-backdrop' || target.getAttribute?.('data-ag-vg-ui') === '1') return true;
    return Boolean(target.closest?.('#ag-vg-backdrop, [data-ag-vg-ui="1"], .ProseMirror, [data-lexical-editor="true"], textarea, pre, code'));
  }

  function shouldProcessMutations(records) {
    if (!Array.isArray(records) || records.length === 0) return true;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) return true;
      if (rec.type === 'attributes') return true;
      if (!isIgnoredMutationTarget(rec.target)) return true;
    }
    return false;
  }

  function readHostSeedFingerprint(root) {
    const style = root?.style;
    if (!style || typeof style.getPropertyValue !== 'function') return '';
    return `${style.getPropertyValue('--primary')}|${style.getPropertyValue('--link')}|${style.getPropertyValue('--code-foreground')}|${style.getPropertyValue('--sidebar')}|${style.getPropertyValue('--background')}`;
  }

  function mount(rt) {
    const cache = getSurfaceState(rt);
    cache.structuralDirty = true;
    rt.addCleanup(() => {
      restoreTitleBar(rt);
      surfaceState.delete(rt);
    });
    tagLayoutShells(rt, null);
    const main = first(rt, ['[data-main-content-body]']);

    const refresh = rt.guard(() => {
      cache.structuralDirty = true;
      rt.scheduleRefresh();
    });
    const onResize = rt.guard(() => {
      const vw = rt.window.innerWidth || 0;
      const viewportChanged = vw !== cache.lastViewportWidth;
      if (viewportChanged) cache.lastViewportWidth = vw;
      // During the 500ms light sidebar slide animation, main resizes at 60fps: skip redundant BFS & root writes
      if (!viewportChanged && rt.state.rightMode === 'light') return;
      if (!viewportChanged && rt.state.rightMode === 'none') {
        const openScope = first(rt, ['[data-side-panel-open="true"]']);
        if (!openScope) return;
      }
      rt.scheduleRefresh();
    });
    const onMutations = rt.guard((records) => {
      if (!shouldProcessMutations(records)) return;
      cache.structuralDirty = true;
      rt.scheduleRefresh();
    });
    rt.listen(rt.window, 'popstate', refresh);
    rt.listen(rt.window, 'resize', onResize);
    rt.listen(rt.document, 'visibilitychange', refresh);
    if (rt.window.history) {
      for (const method of ['pushState', 'replaceState']) {
        const original = rt.window.history[method];
        if (typeof original !== 'function') continue;
        const wrapped = function (...args) {
          const result = original.apply(this, args);
          if (rt.isCurrent()) refresh();
          return result;
        };
        rt.window.history[method] = wrapped;
        rt.addCleanup(() => {
          if (rt.window.history[method] === wrapped) rt.window.history[method] = original;
        });
      }
    }
    if (rt.window.MutationObserver) {
      const observer = rt.observe(new rt.window.MutationObserver(onMutations));
      observer.observe(rt.document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'data-ag-page-type', 'data-ag-theme-mode', 'data-has-browser-hole', 'data-ag-preset'],
        childList: true,
        subtree: true,
      });
      // Lightweight root-only style observer for instant (<16ms) host theme preset switching
      let lastSeedFingerprint = readHostSeedFingerprint(rt.document.documentElement);
      const styleObserver = rt.observe(new rt.window.MutationObserver(rt.guard(() => {
        const nextSeed = readHostSeedFingerprint(rt.document.documentElement);
        if (nextSeed === lastSeedFingerprint) return;
        lastSeedFingerprint = nextSeed;
        rt.scheduleRefresh();
      })));
      styleObserver.observe(rt.document.documentElement, {
        attributes: true,
        attributeFilter: ['style'],
        subtree: false,
      });
      ensurePanelScopeObserver(rt);
    }
    if (rt.window.ResizeObserver) {
      const observer = rt.observe(new rt.window.ResizeObserver(onResize));
      if (main) observer.observe(main);
      observer.observe(rt.document.body);
    }
    const heartbeat = () => {
      if (!rt.isCurrent()) return;
      if (rt.document.visibilityState !== 'hidden') rt.refresh();
      rt.setTimer(heartbeat, 4000);
    };
    rt.setTimer(heartbeat, 4000);
  }

  function update(rt, snapshot) {
    ensurePanelScopeObserver(rt);
    tagLayoutShells(rt, snapshot);
    const panel = snapshot.panel;
    if (!panel) return;
    tag(rt, panel, 'data-ag-vg-sp-clean');
    if (snapshot.panelMode === 'light') {
      tag(rt, panel, 'data-ag-vg-sp-trans', '1');
      tag(rt, panel, 'data-ag-vg-sp-dense', null);
    } else if (snapshot.panelMode === 'dense' || snapshot.panelMode === 'unknown') {
      tag(rt, panel, 'data-ag-vg-sp-trans', null);
      tag(rt, panel, 'data-ag-vg-sp-dense', '1');
    }
    // When panelMode === 'none' (closing/sliding out), preserve sp-trans / sp-dense so light panels never flash solid!
  }

  return { mount, update, detect, syncTitleBar };
})
