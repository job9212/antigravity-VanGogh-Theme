(function () {
  const MONO = "'Anthropic Mono', 'Anthropic Mono Web', 'Sarasa Mono Slab SC', '等距更纱黑体 Slab SC', 'Cascadia Mono', Consolas, ui-monospace, monospace";
  const instances = new WeakMap();

  function fontFaces() {
    return `@font-face {
  font-family: 'Anthropic Serif';
  src: local('AnthropicSerifWebWeb-TextRegular'), local('AnthropicSerifWebWeb-TextLight'), local('Anthropic Serif Web Display Light'), local('Anthropic Serif Web Text Light'), local('Anthropic Serif Web'), local('Anthropic Serif'), local('Anthropic Serif Text'), local('Anthropic Serif Text Regular'), local('AnthropicSerifText-Regular');
  font-style: normal;
  font-weight: 300 599;
  font-display: swap;
}
@font-face {
  font-family: 'Anthropic Serif';
  src: local('AnthropicSerifWebWeb-TextSemibold'), local('AnthropicSerifWebWeb-TextBold'), local('Anthropic Serif Bold'), local('Anthropic Serif Web Bold'), local('Anthropic Serif Text Bold'), local('AnthropicSerifText-Bold'), local('Anthropic Serif Web Display Light'), local('AnthropicSerifWebWeb-TextRegular'), local('AnthropicSerifWebWeb-TextLight'), local('Anthropic Serif Web Text Light'), local('Anthropic Serif Web');
  font-style: normal;
  font-weight: 600 900;
  font-display: swap;
}
@font-face {
  font-family: 'Anthropic Mono';
  src: local('AnthropicMonoWebWeb-Regular'), local('Anthropic Mono Web Regular'), local('Anthropic Mono Web'), local('Anthropic Mono');
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
}
@font-face {
  font-family: 'AgSarasaUI';
  src: local('Sarasa-UI-SC-Light'), local('Sarasa UI SC Light'), local('更纱黑体 UI SC Light'), local('Sarasa-UI-SC-Regular'), local('Sarasa UI SC');
  font-weight: 100 299;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'AgSarasaUI';
  src: local('Sarasa-UI-SC-Regular'), local('Sarasa UI SC'), local('更纱黑体 UI SC');
  font-weight: 300 499;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'AgSarasaUI';
  src: local('Sarasa-UI-SC-SemiBold'), local('Sarasa UI SC SemiBold'), local('更纱黑体 UI SC SemiBold'), local('Sarasa-UI-SC-Bold'), local('Sarasa UI SC Bold');
  font-weight: 500 639;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'AgSarasaUI';
  src: local('Sarasa-UI-SC-Bold'), local('Sarasa UI SC Bold'), local('更纱黑体 UI SC Bold');
  font-weight: 640 900;
  font-style: normal;
  font-display: swap;
}`;
  }

  const PROSE_PRESETS = {
    'noto-serif': {
      proseStack: "'Anthropic Serif', 'Anthropic Serif Web Display Light', 'Anthropic Serif Web', 'Anthropic Serif Web Text Light', 'Tiempos Text', 'Noto Serif SC', 'Source Han Serif SC', '思源宋体 CN', 'STZhongsong', 'Songti SC', Georgia, Cambria, 'Times New Roman', 'Microsoft YaHei UI', serif",
      composerStack: "'Anthropic Serif', 'Anthropic Serif Web Display Light', 'Anthropic Serif Web', 'Noto Serif SC', 'Source Han Serif SC', 'Microsoft YaHei UI', serif",
      size: '14px',
      bodyWght: 450,
      medWght: 520,
      boldWght: 680,
      tracking: '0.01em',
      useOpsz: true,
    },
    'noto-sans': {
      proseStack: "'Google Sans Flex', 'Google Sans', 'Noto Sans SC', 'Source Han Sans SC', 'AgSarasaUI', 'Sarasa UI SC', '更纱黑体 UI SC', 'PingFang SC', 'Microsoft YaHei UI', system-ui, sans-serif",
      composerStack: "'Google Sans Flex', 'Google Sans', 'Noto Sans SC', 'AgSarasaUI', 'Sarasa UI SC', 'Microsoft YaHei UI', system-ui, sans-serif",
      size: '14px',
      bodyWght: 410,
      medWght: 500,
      boldWght: 640,
      tracking: '0.004em',
      useOpsz: false,
    },
    'lxgw-wenkai': {
      proseStack: "'Anthropic Serif', 'Anthropic Serif Web Display Light', 'Anthropic Serif Web', 'Anthropic Serif Web Text Light', 'Tiempos Text', 'LXGW WenKai Screen', 'LXGW WenKai', '霞鹜文楷 屏幕阅读版', '霞鹜文楷', 'Noto Serif SC', 'STKaiTi', Georgia, Cambria, 'Times New Roman', 'Microsoft YaHei UI', serif",
      composerStack: "'Anthropic Serif', 'Anthropic Serif Web Display Light', 'Anthropic Serif Web', 'LXGW WenKai Screen', 'LXGW WenKai', 'Noto Serif SC', serif",
      size: '14.5px',
      bodyWght: 450,
      medWght: 540,
      boldWght: 650,
      tracking: '0.01em',
      useOpsz: true,
    },
  };

  function typographyCss(rt) {
    if (!rt.config.features.editorialTypography) return composerCss(rt);
    const platform = String(rt.capabilities.platform || rt.window.platform || rt.window.navigator?.platform || '');
    const mac = /mac|darwin/iu.test(platform);
    const normalWeight = mac ? 350 : 400;
    const preset = PROSE_PRESETS[rt.config.proseFont] || PROSE_PRESETS['lxgw-wenkai'];
    const uiSans = "'Google Sans Flex', 'Google Sans', 'Noto Sans SC', 'AgSarasaUI', 'Sarasa UI SC', '更纱黑体 UI SC', 'PingFang SC', 'Microsoft YaHei UI', system-ui, sans-serif";
    const prose = ":is([data-markdown-root], [data-testid=\"user-message-content\"], .agy-user-bubble, .prose, .markdown, article)";
    const proseContainer = ":is([data-markdown-root], [data-testid=\"user-message-content\"], .agy-user-bubble, .prose, .markdown)";
    const bodyFvs = preset.useOpsz ? `'wght' ${preset.bodyWght}, 'opsz' 16` : `'wght' ${preset.bodyWght}`;
    const medFvs = preset.useOpsz ? `'wght' ${preset.medWght}, 'opsz' 16` : `'wght' ${preset.medWght}`;
    const boldFvs = preset.useOpsz ? `'wght' ${preset.boldWght}, 'opsz' 16` : `'wght' ${preset.boldWght}`;
    const macInkCss = mac
      ? `:root[data-ag-vg-owner="antigravity-vangogh-theme"]:not([data-ag-vg-theme="starry-night"]) ${proseContainer},
:root[data-ag-vg-owner="antigravity-vangogh-theme"]:not([data-ag-vg-theme="starry-night"]) ${proseContainer} :is(p, li, blockquote, td, a, em, i) {
  text-shadow: 0 0 0.34px color-mix(in srgb, currentColor 38%, transparent);
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"]:not([data-ag-vg-theme="starry-night"]) ${proseContainer} :is(h1, h2, h3, h4, h5, h6, th, strong, b, .font-semibold, .font-bold) {
  text-shadow: 0 0 0.44px color-mix(in srgb, currentColor 48%, transparent);
}\n`
      : '';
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
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose},
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th) {
  font-family: ${preset.proseStack} !important;
  font-variation-settings: ${bodyFvs} !important;
  font-variant-numeric: lining-nums;
  letter-spacing: ${preset.tracking};
  font-weight: ${preset.bodyWght};
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer},
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer} :is(p, li, blockquote, td):not(.text-xs) {
  font-size: ${preset.size} !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer} h1 { font-size: 1.48em !important; line-height: 1.32 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer} h2 { font-size: 1.26em !important; line-height: 1.36 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer} h3 { font-size: 1.12em !important; line-height: 1.4 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${proseContainer} h4 { font-size: 1.04em !important; line-height: 1.42 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose},
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(p, li, blockquote) { line-height: 1.62 !important; }
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(h1, h2, h3, h4, h5, h6, th, strong, b, .font-semibold, .font-bold) {
  font-weight: ${preset.boldWght} !important;
  font-variation-settings: ${boldFvs} !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :is(.font-medium) {
  font-weight: ${preset.medWght} !important;
  font-variation-settings: ${medFvs} !important;
}
${macInkCss}:root[data-ag-vg-owner="antigravity-vangogh-theme"] ${prose} :not(pre) > code {
  background-color: color-mix(in srgb, var(--foreground) 6.5%, var(--card)) !important;
  border: 1px solid color-mix(in srgb, var(--border) 75%, transparent) !important;
  color: var(--code-foreground, var(--foreground)) !important;
  text-shadow: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(.monaco-editor, .monaco-editor .view-lines, .monaco-editor .view-line, code, pre, kbd, samp, .font-mono, .code-block, .inline-pill, .inline-pill[data-uri], .inline-pill[data-uri] .select-text, [data-uri^="file:"], [data-uri^="file:"] .select-text, [data-uri^="vscode-"], [data-uri^="vscode-"] .select-text, a.inline-pill[href^="file:"], a.inline-pill[href^="file:"] .select-text, .xterm) {
  font-family: ${MONO} !important;
  font-variation-settings: normal !important;
  text-shadow: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(div[contenteditable="true"], textarea, [data-lexical-editor="true"], [data-composer], .ProseMirror),
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(div[contenteditable="true"], [data-lexical-editor="true"], .ProseMirror) :is(p, span, div) {
  font-family: ${preset.composerStack} !important;
  font-variation-settings: 'wght' ${preset.bodyWght} !important;
}
${composerCss(rt)}`;
  }

  function composerCss(rt) {
    if (!rt.config.features.singleLayerComposer) return '';
    return `:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border) {
  padding: 0 !important;
  border: 2px solid var(--ag-vg-composer-border, #B0C2B4) !important;
  outline: 0 !important;
  box-shadow: 0 2px 8px -2px rgba(45, 58, 62, 0.06) !important;
  transition: border-color 160ms ease, box-shadow 180ms ease !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-theme="starry-night"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border) {
  box-shadow: 0 4px 14px -2px rgba(0, 0, 0, 0.36) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border):hover:not(:focus-within) {
  border-color: color-mix(in srgb, var(--ag-vg-composer-focus-border, #386B4B) 55%, var(--ag-vg-composer-border, #B0C2B4)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer.bg-card-border):focus-within {
  border-color: var(--ag-vg-composer-focus-border, #386B4B) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ag-vg-composer-focus-border, #386B4B) 20%, transparent) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) > :is(.surface-composer-card, div, section) {
  border: 0 solid transparent !important;
  box-shadow: none !important;
  outline: none !important;
  border-radius: calc(var(--nux-composer-frame-radius, 21px) - 2px) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer-card) > div.pointer-events-none:has(> canvas),
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer, .surface-composer-card) canvas {
  display: none !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) :is(button[type="submit"], [data-send-button], button[data-testid="send-button"], .agy-send-button, [data-testid="voice-live-pill"]) {
  background: var(--ag-vg-send-btn-bg, #386B4B) !important;
  color: var(--ag-vg-primary-fg, #FAF8F3) !important;
  transition: background-color 140ms ease !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"]:not([data-ag-vg-theme="starry-night"]) :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) :is(button[type="submit"], [data-send-button], button[data-testid="send-button"], .agy-send-button, [data-testid="voice-live-pill"]):hover {
  background: color-mix(in srgb, #000000 12%, var(--ag-vg-send-btn-bg, #386B4B)) !important;
}
:root[data-ag-vg-owner="antigravity-vangogh-theme"][data-ag-vg-theme="starry-night"] :is(#antigravity\\.agentSidePanelInputBox, .surface-composer) :is(button[type="submit"], [data-send-button], button[data-testid="send-button"], .agy-send-button, [data-testid="voice-live-pill"]):hover {
  background: color-mix(in srgb, #FFFFFF 14%, var(--ag-vg-send-btn-bg, #6F96B8)) !important;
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
    instances.set(rt, { fonts, typography, lastKey: null });
    update(rt);
  }

  function update(rt) {
    const owned = instances.get(rt);
    if (!owned) return;
    const { fonts, typography } = owned;
    const platform = String(rt.capabilities.platform || rt.window.platform || rt.window.navigator?.platform || '');
    const key = `${rt.config.features.editorialTypography ? '1' : '0'}:${rt.config.features.singleLayerComposer ? '1' : '0'}:${rt.config.proseFont || 'lxgw-wenkai'}:${/mac|darwin/iu.test(platform) ? 'm' : 'o'}`;
    if (owned.lastKey !== key) {
      const nextFonts = rt.config.features.editorialTypography ? fontFaces() : '';
      const nextTypography = typographyCss(rt);
      if (fonts && fonts.textContent !== nextFonts) fonts.textContent = nextFonts;
      if (typography && typography.textContent !== nextTypography) typography.textContent = nextTypography;
      owned.lastKey = key;
    }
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
      if (!rt.terminalSync.has(terminal)) {
        rt.writeStyle(terminal, 'font-family', MONO);
        rt.terminalSync.add(terminal);
      }
    }
  }

  return { mount, update, fontFaces, typographyCss };
})
