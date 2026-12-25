function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function computeBackdropMetrics({ viewportWidth = 0, mainRight = 0, sidePanelRect = null, panelMode = 'none' }) {
  const width = Math.max(0, finite(viewportWidth));
  if (panelMode === 'none') {
    return {
      rightInset: 0,
      effectiveInset: 0,
      cornerScale: Math.min(1, Math.max(0.56, width / 1280)),
      useWideRight: false,
      applyDenseMask: false,
    };
  }
  const measuredInset = sidePanelRect
    ? Number.isFinite(sidePanelRect.left)
      ? width - sidePanelRect.left
      : sidePanelRect.width
    : 0;
  const rightInset = Math.max(0, Math.min(width, finite(measuredInset)));
  const mainSpace = Math.max(0, width - Math.max(0, finite(mainRight)));
  const effectiveInset = Math.min(rightInset, mainSpace);
  return {
    rightInset,
    effectiveInset,
    cornerScale: Math.min(1, Math.max(0.56, width / 1280)),
    useWideRight: panelMode === 'light',
    applyDenseMask: panelMode === 'dense',
  };
}

export { computeBackdropMetrics };
