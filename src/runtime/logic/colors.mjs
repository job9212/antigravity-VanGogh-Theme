function themeList(availableThemes) {
  if (Array.isArray(availableThemes)) return availableThemes;
  return availableThemes && typeof availableThemes === 'object' ? Object.values(availableThemes) : [];
}

function opaque(value, fallback) {
  return /^#[0-9A-Fa-f]{6}$/u.test(value || '') ? value : fallback;
}

function resolveActiveTheme({ config = {}, isDark = false, hostPresetLight, hostPresetDark, lastLightTheme, availableThemes = [] }) {
  const list = themeList(availableThemes);
  const byId = (id) => {
    if (typeof id !== 'string' || !id) return null;
    return list.find((entry) => entry?.theme?.id === id || entry?.id === id);
  };
  const appearance = isDark ? 'dark' : 'light';
  const explicit = byId(config.activeTheme);
  if (explicit && config.activeTheme !== 'auto') return explicit;
  const host = byId(isDark ? hostPresetDark : hostPresetLight);
  if (host) return host;
  const preferred = byId(isDark ? 'starry-night' : 'almond-blossom');
  if (preferred) return preferred;
  if (!isDark) {
    const previous = byId(lastLightTheme);
    if (previous) return previous;
  }
  return list.find((entry) => (entry.theme?.appearance || entry.appearance) === appearance) || list[0] || null;
}

function resolveTitleBarSpec(theme, rightInset, panelMode) {
  if (!theme) return null;
  const titleBar = theme.theme?.titleBar || theme.titleBar || {};
  const seeds = theme.palette?.seeds || theme.seeds || {};
  const dense = panelMode === 'dense' && rightInset > 0;
  return {
    color: opaque(dense ? titleBar.denseHex : titleBar.skyHex, opaque(seeds.background, '#000000')),
    symbolColor: opaque(dense ? titleBar.denseSymbolColor : titleBar.symbolColor, opaque(seeds.foreground, '#FFFFFF')),
  };
}

export { resolveActiveTheme, resolveTitleBarSpec };
