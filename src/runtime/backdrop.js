(function (context) {
  const SLOTS = ['home', 'topLeft', 'topRight', 'topRightWide', 'bottomLeft', 'bottomRight', 'bottomRightWide'];
  const artCache = new Map();
  const instances = new WeakMap();

  function safeSource(value) {
    return typeof value === 'string' && /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/iu.test(value) ? value : '';
  }

  function artCss(theme) {
    if (!theme) return '';
    const id = theme.theme?.id || theme.id;
    if (id && artCache.has(id)) return artCache.get(id);
    const canvas = theme.artwork?.canvas;
    const css = SLOTS.map((slot) => {
      const source = safeSource(canvas?.[slot]?.src);
      return source ? `#ag-vg-backdrop > .ag-vg-layer[data-slot="${slot}"] { background-image: url(${JSON.stringify(source)}); }` : '';
    }).filter(Boolean).join('\n');
    if (id) artCache.set(id, css);
    return css;
  }

  function mount(rt) {
    const backdrop = rt.createNode('div', null);
    backdrop.id = 'ag-vg-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    if (rt.document.body) {
      if (typeof rt.document.body.prepend === 'function') rt.document.body.prepend(backdrop);
      else rt.document.body.appendChild(backdrop);
    }
    for (const slot of SLOTS) {
      const layer = rt.createNode('div', backdrop);
      layer.className = 'ag-vg-layer';
      layer.setAttribute('data-slot', slot);
    }
    const style = rt.createStyle('ag-vg-style-art');
    instances.set(rt, { style, lastKey: null });
    rt.addCleanup(() => instances.delete(rt));
    update(rt);
  }

  function update(rt) {
    const owned = instances.get(rt);
    if (!owned) return;
    const enabled = rt.config.features.fullCanvas;
    const themeId = rt.state.activeTheme || '';
    const nextKey = `${enabled ? '1' : '0'}:${themeId}`;
    if (owned.lastKey === nextKey) return;
    const theme = rt.themes[themeId];
    const next = enabled ? artCss(theme) : '';
    if (owned.style.textContent !== next) owned.style.textContent = next;
    owned.lastKey = nextKey;
  }

  return { mount, update, artCss };
})
