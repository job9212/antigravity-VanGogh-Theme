(function () {
  const PREFS_KEY = 'ag_vg_runtime_prefs';

  function mount(rt) {
    const card = rt.createNode('section', rt.document.body);
    card.setAttribute('data-ag-vg-ui', '1');
    const heading = rt.createNode('h2', card);
    heading.textContent = 'Van Gogh · Masterpieces';
    const themeLabel = rt.createNode('label', card);
    themeLabel.textContent = 'Artwork theme';
    const select = rt.createNode('select', themeLabel);
    for (const [id, entry] of Object.entries(rt.themes)) {
      const option = rt.createNode('option', select);
      option.value = id;
      option.textContent = entry.theme?.name || id;
    }
    const controls = [
      ['fullCanvas', 'Full Canvas'],
      ['editorialTypography', 'Editorial Typography'],
      ['singleLayerComposer', 'Single-Layer Composer'],
      ['titleBarSync', 'Titlebar Sync'],
    ];
    const checkboxes = new Map();
    for (const [key, label] of controls) {
      const row = rt.createNode('label', card);
      const input = rt.createNode('input', row);
      input.type = 'checkbox';
      const text = rt.createNode('span', row);
      text.textContent = label;
      checkboxes.set(key, input);
      rt.listen(input, 'change', () => {
        const config = { ...rt.config, features: { ...rt.config.features, [key]: input.checked } };
        save(rt, config);
        rt.update(config);
      });
    }
    const offRow = rt.createNode('label', card);
    const off = rt.createNode('input', offRow);
    off.type = 'checkbox';
    const offText = rt.createNode('span', offRow);
    offText.textContent = 'Off';
    rt.listen(select, 'change', () => {
      const config = { ...rt.config, activeTheme: select.value, enabled: true };
      save(rt, config);
      rt.update(config);
    });
    rt.listen(off, 'change', () => {
      const config = { ...rt.config, enabled: !off.checked };
      save(rt, config);
      rt.update(config);
    });
    rt.settings = { card, select, checkboxes, off };
    update(rt);
  }

  function save(rt, config) {
    try { rt.window.localStorage.setItem(PREFS_KEY, JSON.stringify(config)); } catch {}
  }

  function update(rt) {
    const ui = rt.settings;
    if (!ui) return;
    const path = String(rt.window.location?.pathname || '/').replace(/\/+$/u, '');
    const open = /^\/settings?(?:\/|$)/u.test(path) && (!path.includes('/') || /appearance/iu.test(path) || path === '/settings' || path === '/setting');
    ui.card.style.setProperty('display', open ? '' : 'none');
    ui.select.value = rt.state.activeTheme || rt.config.activeTheme;
    for (const [key, input] of ui.checkboxes) input.checked = rt.config.features[key] === true;
    ui.off.checked = rt.config.enabled === false;
  }

  return { mount, update, PREFS_KEY };
})
