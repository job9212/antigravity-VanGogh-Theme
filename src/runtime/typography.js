(function () {
  const MONO = "'Anthropic Mono', 'Anthropic Mono Web', 'Sarasa Mono Slab SC', '等距更纱黑体 Slab SC', 'Cascadia Mono', Consolas, ui-monospace, monospace";
  const instances = new WeakMap();

  function fontFaces() {
    return `@font-face {
  font-family: 'Anthropic Serif';
  src: local('AnthropicSerifWebWeb-TextRegular'), local('Anthropic Serif Web'), local('Anthropic Serif'), local('Anthropic Serif Text');
  font-style: normal;
  font-weight: 300 599;
  font-display: swap;
}
@font-face {
  font-family: 'Anthropic Serif';
  src: local('AnthropicSerifWebWeb-TextBold'), local('Anthropic Serif Web Bold'), local('Anthropic Serif Bold'), local('Anthropic Serif Text Bold');
  font-style: normal;
  font-weight: 600 900;
  font-display: swap;
}
@font-face {
  font-family: 'Anthropic Mono';
  src: local('AnthropicMonoWebWeb-Regular'), local('Anthropic Mono Web Regular'), local('Anthropic Mono');
  font-style: normal;
  font-weight: 400;
  font-display: swap;
}`;
  }

  function typographyCss(rt) {
    if (!rt.config.features.editorialTypography) return composerCss(rt);
    const platform = String(rt.capabilities.platform || rt.window.platform || rt.window.navigator?.platform || '');
    const mac = /mac|darwin/iu.test(platform);
    const normalWeight = mac ? 350 : 400;
    const uiSans = "'Google Sans Flex', 'Google Sans', 'Sarasa UI SC', '更纱黑体 UI SC', 'PingFang SC', 'Microsoft YaHei UI', system-ui, sans-serif";
    const windowsRules = mac ? '' : `:root[data-ag-vg-owner="antigravity-vangogh-theme"] body,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body * {
  text-shadow: none !important;
}`;
    const prose = ":is([data-markdown-root], [data-testid=\"user-message-content\"], .agy-user-bubble, .select-text, .prose, .markdown, article)";
    return `:root[data-ag-vg-owner="antigravity-vangogh-theme"],
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body[data-agy-theme],
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body[data-agy-theme] :where(.font-sans),
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body[data-agy-font],
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body[data-agy-font] :where(.font-sans) {
  --font-sans: ${uiSans} !important;
  --vscode-font-family: ${uiSans} !important;
  --default-font-family: ${uiSans} !important;
  --font-family: ${uiSans} !important;
  --sdk-font-family: ${uiSans} !important;
  --editor-font-family: ${MONO} !important;
  --font-mono: ${MONO} !important;
  --vscode-editor-font-family: ${MONO} !important;
  --terminal-font-family: ${MONO} !important;
  --default-mono-font-family: ${MONO} !important;
  --sdk-font-family-mono: ${MONO} !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] body,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] button,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] input,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] textarea,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] select,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] nav,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] header,
:root[data-ag-vg-owner="antigravity-vangogh-theme"] aside {
  font-family: ${uiSans} !important;
  font-variation-settings: 'wdth' 92;
  font-variant-ligatures: no-contextual;
  font-weight: ${normalWeight};
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(.font-medium, button, [role="button"]) { font-weight: 450; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(.font-semibold, [aria-selected="true"]) { font-weight: 550; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(.font-bold, strong) { font-weight: 650; }
${windowsRules}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose},
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th) {
  font-family: 'Anthropic Serif', 'Anthropic Serif Web', 'Tiempos Text', 'Sarasa Mono Slab SC', '等距更纱黑体 Slab SC', Georgia, Cambria, 'Times New Roman', 'Microsoft YaHei UI', serif !important;
  font-variation-settings: 'opsz' 16;
  font-weight: 400;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose},
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(p, li, blockquote) { line-height: 1.62 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(h1, h2, h3, h4, h5, h6, strong, b) { font-weight: 600 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(.font-medium) { font-weight: 500 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(.monaco-editor, .monaco-editor .view-lines, .monaco-editor .view-line, code, pre, kbd, samp, .font-mono, .code-block, .inline-pill, .inline-pill[data-uri], .xterm) {
  font-family: ${MONO} !important;
  font-variation-settings: normal !important;
}
${composerCss(rt)}`;
  }

  function composerCss(rt) {
    if (!rt.config.features.singleLayerComposer) return '';
    return `:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border) {
  padding: 0 !important;
  border: 2px solid var(--ag-vg-composer-border, #A3B5BA) !important;
  outline: 0 !important;
  box-shadow: 0 2px 8px -2px rgba(45, 58, 62, 0.06) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border):focus-within {
  border-color: var(--ag-vg-composer-focus-border, #3D6470) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ag-vg-composer-focus-border, #3D6470) 20%, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) > :is(.surface-composer-card, div, section) {
  border: 0 solid transparent !important;
  box-shadow: none !important;
  outline: none !important;
  border-radius: calc(var(--nux-composer-frame-radius, 21px) - 2px) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) :is(button[type="submit"], [data-send-button]) {
  background: var(--ag-vg-send-btn-bg, #3D6470) !important;
}`;
  }

  function mount(rt) {
    rt.terminalSync = new Set();
    rt.addCleanup(() => {
      for (const terminal of rt.terminalSync || []) rt.restoreWrites(terminal);
      rt.terminalSync?.clear();
      rt.terminalSync = null;
    });
    const fonts = rt.createStyle('ag-vg-font-faces');
    const typography = rt.createStyle('ag-vg-style-typography');
    instances.set(rt, { fonts, typography });
    update(rt);
  }

  function update(rt) {
    const owned = instances.get(rt);
    if (!owned) return;
    const { fonts, typography } = owned;
    const nextFonts = rt.config.features.editorialTypography ? fontFaces() : '';
    const nextTypography = typographyCss(rt);
    if (fonts && fonts.textContent !== nextFonts) fonts.textContent = nextFonts;
    if (typography && typography.textContent !== nextTypography) typography.textContent = nextTypography;
    for (const terminal of rt.terminalSync || []) {
      if (!terminal.isConnected) {
        rt.restoreWrites(terminal);
        rt.terminalSync.delete(terminal);
      }
    }
    if (!rt.config.features.editorialTypography) {
      for (const terminal of rt.terminalSync || []) rt.restoreWrites(terminal);
      rt.terminalSync?.clear();
      return;
    }
    for (const terminal of rt.queryAll('.xterm')) {
      if (terminal.hidden || terminal.getAttribute('aria-hidden') === 'true') continue;
      rt.writeStyle(terminal, 'font-family', MONO);
      rt.terminalSync.add(terminal);
    }
  }

  return { mount, update, fontFaces, typographyCss };
})
