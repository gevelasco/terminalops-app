/** Normaliza para comparar nombres de entidad federativa (SEPOMex, geo, Photon). */
export function normalizeMexicanStateKey(label: string): string {
  const n = label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s*\(.*\)\s*$/, '');
  if (
    n === 'distrito federal' ||
    n === 'ciudad de mexico' ||
    n === 'cdmx' ||
    n === 'mexico city'
  ) {
    return 'ciudad de mexico';
  }
  if (n === 'estado de mexico' || n === 'mexico') {
    return 'mexico';
  }
  return n;
}

/** Etiqueta en UI (el polígono geo sigue siendo «Distrito Federal»). */
export function displayMexicanStateLabel(geoOrUiName: string): string {
  const key = normalizeMexicanStateKey(geoOrUiName);
  if (key === 'ciudad de mexico') {
    return 'Ciudad de México';
  }
  return geoOrUiName.trim() || geoOrUiName;
}

export function mexicanStateNamesEquivalent(a: string, b: string): boolean {
  const ka = normalizeMexicanStateKey(a);
  const kb = normalizeMexicanStateKey(b);
  if (ka && kb && ka === kb) {
    return true;
  }
  const ra = a.trim().toLowerCase();
  const rb = b.trim().toLowerCase();
  if (!ra || !rb) {
    return false;
  }
  return ra.includes(rb) || rb.includes(ra);
}