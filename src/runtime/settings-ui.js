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
    const autoOption = rt.createNode('option', select);
    autoOption.value = 'auto';
    autoOption.textContent = 'Auto (Follow Host)';
    for (const [id, entry] of Object.entries(rt.themes)) {
      const option = rt.createNode('option', select);
      option.value = id;
      option.textContent = entry.theme?.name || id;
    }
    const fontLabel = rt.createNode('label', card);
    fontLabel.textContent = 'Chinese prose font';
    const fontSelect = rt.createNode('select', fontLabel);
    for (const [value, label] of [
      ['noto-serif', '思源宋体 (Noto Serif SC)'],
      ['noto-sans', '思源黑体 (Noto Sans SC)'],
      ['lxgw-wenkai', '霞鹜文楷 (LXGW WenKai)'],
    ]) {
      const option = rt.createNode('option', fontSelect);
      option.value = value;
      option.textContent = label;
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
    rt.listen(fontSelect, 'change', () => {
      const config = { ...rt.config, proseFont: fontSelect.value };
      save(rt, config);
      rt.update(config);
    });
    rt.listen(off, 'change', () => {
      const config = { ...rt.config, enabled: !off.checked };
      save(rt, config);
      rt.update(config);
    });
    rt.settings = { card, select, fontSelect, checkboxes, off };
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
    const nextDisplay = open ? '' : 'none';
    if (ui.card.style.getPropertyValue('display') !== nextDisplay) {
      ui.card.style.setProperty('display', nextDisplay);
    }
    const nextSelectValue = rt.config.activeTheme === 'auto' ? 'auto' : (rt.state.activeTheme || rt.config.activeTheme);
    if (ui.select.value !== nextSelectValue) ui.select.value = nextSelectValue;
    const nextFontValue = rt.config.proseFont || 'lxgw-wenkai';
    if (ui.fontSelect && ui.fontSelect.value !== nextFontValue) ui.fontSelect.value = nextFontValue;
    for (const [key, input] of ui.checkboxes) {
      const checked = rt.config.features[key] === true;
      if (input.checked !== checked) input.checked = checked;
    }
    const offChecked = rt.config.enabled === false;
    if (ui.off.checked !== offChecked) ui.off.checked = offChecked;
  }

  return { mount, update, PREFS_KEY };
})
