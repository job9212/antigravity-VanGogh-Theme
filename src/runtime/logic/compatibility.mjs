const PATCH_IDS = new Set(['ag-custom-fonts', 'ag-theme-bridge-vars', 'ag-almond-backdrop']);
const PATCH_KEYS = {
  customFonts: 'ag-custom-fonts',
  fontFaces: 'ag-custom-fonts',
  bridgeVars: 'ag-theme-bridge-vars',
  almondBackdrop: 'ag-almond-backdrop',
  'ag-custom-fonts': 'ag-custom-fonts',
  'ag-theme-bridge-vars': 'ag-theme-bridge-vars',
  'ag-almond-backdrop': 'ag-almond-backdrop',
};

function activePatch(id, patch) {
  if (!PATCH_IDS.has(id) || patch === false || patch == null) return false;
  if (typeof patch === 'object') {
    if (patch.present === false || patch.active === false) return false;
    if (id !== 'ag-almond-backdrop' && patch.disabled === true) return false;
  }
  return true;
}

function hasConflict(externalPatches) {
  if (Array.isArray(externalPatches)) {
    return externalPatches.some((patch) => activePatch(typeof patch === 'string' ? patch : patch?.id, patch));
  }
  if (!externalPatches || typeof externalPatches !== 'object') return false;
  if (externalPatches.id) return activePatch(externalPatches.id, externalPatches);
  return Object.entries(externalPatches).some(([key, patch]) => activePatch(PATCH_KEYS[key], patch));
}

function evaluateAdmission({ isTopWindow, pageType, hasWorkbenchAnchor, externalPatches = [] }) {
  const conflict = hasConflict(externalPatches);
  if (conflict) return { allowed: false, reason: 'external-conflict', conflict: true };
  if (!isTopWindow) return { allowed: false, reason: 'iframe', conflict: false };
  if (pageType === 'plugin') return { allowed: false, reason: 'plugin-page', conflict: false };
  if (!hasWorkbenchAnchor) return { allowed: false, reason: 'no-workbench', conflict: false };
  return { allowed: true, reason: 'ok', conflict: false };
}

export { evaluateAdmission };
