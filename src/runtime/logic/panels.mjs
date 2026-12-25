function classifyRightPanel({ visible = false, hasBrowserHole = false, hasMonaco = false, hasXterm = false, hasLightMarker = false, hasKnownHeader = false }) {
  if (!visible) return 'none';
  if (hasBrowserHole || hasMonaco || hasXterm) return 'dense';
  if (hasLightMarker || hasKnownHeader) return 'light';
  return 'unknown';
}

export { classifyRightPanel };
