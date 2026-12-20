import type { ToSelectOption } from '@shared/ui/to-select/to-select.component';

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

/** Valor canónico para guardar y mostrar (p. ej. CDMX, no «Distrito Federal»). */
export function canonicalMexicanStateLabel(stateLabel: string): string {
  return displayMexicanStateLabel(stateLabel.trim());
}

/** Opciones de estado: etiqueta y valor «Ciudad de México», sin duplicar DF/geo. */
export function mexicanStateSelectOptionsFromGeoFeatureNames(
  names: readonly string[],
): ToSelectOption[] {
  const byKey = new Map<string, ToSelectOption>();
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const label = canonicalMexicanStateLabel(trimmed);
    const key = normalizeMexicanStateKey(label);
    if (!key || byKey.has(key)) {
      continue;
    }
    byKey.set(key, { value: label, label });
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

export function mexicanStateSelectValuesMatch(a: string, b: string): boolean {
  const ta = a.trim();
  const tb = b.trim();
  if (!ta || !tb) {
    return ta === tb;
  }
  if (ta === tb) {
    return true;
  }
  return normalizeMexicanStateKey(ta) === normalizeMexicanStateKey(tb);
}