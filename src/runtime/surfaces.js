(function () {
  const titleBarCache = new WeakMap();
  const titleBarPending = new WeakMap();
  const titleBarModified = new WeakMap();

  function first(rt, selectors) {
    for (const selector of selectors) {
      const element = rt.document.querySelector(selector);
      if (element) return element;
    }
    return null;
  }

  function visible(rt, element) {
    if (!element || element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
    const computed = rt.window.getComputedStyle?.(element);
    if (computed && (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse')) return false;
    if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false;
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
    const panelMode = rt.logic.classifyRightPanel({
      visible: panelVisible,
      hasBrowserHole: Boolean(panel && (panel.getAttribute('data-has-browser-hole') === 'true' || first({ ...rt, document: panel }, ['[data-has-browser-hole="true"]', '[data-browser-hole]', '.browser-hole', 'webview']))),
      hasMonaco: Boolean(panel && panel.querySelector('.monaco-editor, .monaco-diff-editor')),
      hasXterm: Boolean(panel && panel.querySelector('.xterm')),
      hasLightMarker: Boolean(panel && first({ ...rt, document: panel }, ['[data-light-panel]', '[data-panel-kind="overview"]', '[data-panel-kind="artifacts"]', '[data-panel-kind="subagents"]', '[data-panel-kind="files"]'])),
      hasKnownHeader: Boolean(panel && /(?:^|\s)(?:Overview|Artifacts|Subagents|Files|概览|产物|文件|子智能体)(?:\s|$)/u.test(panel.textContent || '')),
    });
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
    const titlebar = first(rt, ['.agy-titlebar']);
    const main = snapshot?.anchor || first(rt, ['[data-main-content-body]']);
    const sidebarOuter = findOuterSidebar(rt);
    tag(rt, sidebarOuter, 'data-ag-vg-sidebar');
    tag(rt, sidebarOuter, 'data-ag-vg-trans');
    tag(rt, titlebar, 'data-ag-vg-shell');
    tag(rt, titlebar, 'data-ag-vg-topctrl');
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

    if (main && typeof main.getBoundingClientRect === 'function') {
      const mRect = main.getBoundingClientRect();
      const queue = [{ el: main, depth: 0 }];
      let visited = 0;
      while (queue.length > 0 && visited < 160) {
        const { el, depth } = queue.shift();
        visited += 1;
        const kids = el.children || [];
        for (let i = 0; i < kids.length; i += 1) {
          const ch = kids[i];
          if (isInteractiveLeaf(ch)) continue;
          if (ch.matches?.('.bg-card, [class*="bg-card"], .agy-user-bubble, pre, code, [data-plugin-theme-wallpaper], [data-ag-vg-pill="1"], [role="tablist"], [role="search"], input, textarea')) continue;
          const r = typeof ch.getBoundingClientRect === 'function' ? ch.getBoundingClientRect() : null;
          if (r && r.width >= mRect.width * 0.62 && r.height >= 36) {
            if (ch.getAttribute('data-ag-vg-trans') === '1' || hasOpaqueBackground(rt, ch)) tag(rt, ch, 'data-ag-vg-trans');
            if (depth < 8) queue.push({ el: ch, depth: depth + 1 });
          }
        }
      }
    }

    const greeting = first(rt, ['[data-testid="home-greeting"]']);
    if (greeting) tag(rt, greeting, 'data-ag-vg-pill');
  }

  function mount(rt) {
    rt.addCleanup(() => restoreTitleBar(rt));
    tagLayoutShells(rt, null);
    const main = first(rt, ['[data-main-content-body]']);

    const refresh = rt.guard(() => rt.scheduleRefresh());
    rt.listen(rt.window, 'popstate', refresh);
    rt.listen(rt.window, 'resize', refresh);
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
      const observer = rt.observe(new rt.window.MutationObserver(refresh));
      observer.observe(rt.document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'data-ag-page-type', 'data-ag-theme-mode', 'data-has-browser-hole', 'data-ag-preset'],
        childList: true,
        subtree: true,
      });
    }
    if (rt.window.ResizeObserver) {
      const observer = rt.observe(new rt.window.ResizeObserver(refresh));
      if (main) observer.observe(main);
      observer.observe(rt.document.body);
    }
    const heartbeat = () => {
      if (!rt.isCurrent()) return;
      if (rt.document.visibilityState !== 'hidden') rt.refresh();
      rt.setTimer(heartbeat, 1200);
    };
    rt.setTimer(heartbeat, 1200);
  }

  function update(rt, snapshot) {
    tagLayoutShells(rt, snapshot);
    const panel = snapshot.panel;
    if (!panel) return;
    tag(rt, panel, 'data-ag-vg-sp-clean');
    tag(rt, panel, 'data-ag-vg-sp-trans', snapshot.panelMode === 'light' ? '1' : null);
  }

  return { mount, update, detect, syncTitleBar };
})
