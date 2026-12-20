import type { MxPostalSettlement } from '@shared/services/mexico-postal-code.service';
import { canonicalMexicanStateLabel } from '@shared/utils/mexico-state-display.util';

/** CP mexicano: solo dígitos, máximo 5. */
export function normalizeMxPostalCodeDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 5);
}

/** Clave estable para filas SEPOMex (select / búsqueda por localidad). */
export function normalizeMxSettlementName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type MxAdminTerritoryHint = {
  municipality?: string;
  state?: string;
};

/** Municipio/estado SEPOMex alineados con Photon u otra fuente administrativa. */
export function mxAdminTerritoryMatches(
  row: MxPostalSettlement,
  admin: MxAdminTerritoryHint | null | undefined,
): boolean {
  const adminMuni = normalizeMxSettlementName(admin?.municipality ?? '');
  const adminState = normalizeMxSettlementName(admin?.state ?? '');
  if (!adminMuni && !adminState) {
    return true;
  }
  const rowMuni = normalizeMxSettlementName(
    row.municipality.trim() || row.city.trim(),
  );
  const rowState = normalizeMxSettlementName(row.state);
  if (adminState && rowState) {
    if (!rowState.includes(adminState) && !adminState.includes(rowState)) {
      return false;
    }
  }
  if (!adminMuni) {
    return true;
  }
  if (!rowMuni) {
    return false;
  }
  return rowMuni.includes(adminMuni) || adminMuni.includes(rowMuni);
}

function settlementNamesSimilar(hint: string, settlement: string): boolean {
  const n = normalizeMxSettlementName(settlement);
  const h = normalizeMxSettlementName(hint);
  if (!n || !h) {
    return false;
  }
  if (n === h) {
    return true;
  }
  if (h.length < 6 || n.length < 6) {
    return false;
  }
  if (n.startsWith(h) || h.startsWith(n)) {
    return true;
  }
  const hWords = h.split(' ').filter((w) => w.length >= 4);
  const nWords = n.split(' ').filter((w) => w.length >= 4);
  return hWords.some((w) => nWords.includes(w));
}

/** Elige fila SEPOMex usando nombres de colonia / localidad (Photon, etiqueta, etc.). */
export function findMxPostalSettlementByHints(
  rows: readonly MxPostalSettlement[],
  hints: readonly string[],
  admin?: MxAdminTerritoryHint | null,
): MxPostalSettlement | undefined {
  const scoped = admin
    ? rows.filter((r) => mxAdminTerritoryMatches(r, admin))
    : [...rows];
  const normalizedHints = hints
    .map((h) => normalizeMxSettlementName(h))
    .filter((h) => h.length > 0);
  if (normalizedHints.length === 0 || scoped.length === 0) {
    return undefined;
  }
  for (const hint of normalizedHints) {
    const exact = scoped.find((r) => normalizeMxSettlementName(r.settlement) === hint);
    if (exact) {
      return exact;
    }
    const byLabel = scoped.find(
      (r) => normalizeMxSettlementName(formatSettlementOptionLabel(r)) === hint,
    );
    if (byLabel) {
      return byLabel;
    }
  }
  for (const hint of normalizedHints) {
    const partial = scoped.find((r) =>
      settlementNamesSimilar(hint, r.settlement),
    );
    if (partial) {
      return partial;
    }
  }
  return undefined;
}

export function localityKey(s: MxPostalSettlement): string {
  if (s.settlementConsId) {
    return s.settlementConsId;
  }
  return `${s.postalCode}|${s.settlement}|${s.municipality}`;
}

/** Etiqueta de opción: tipo de asentamiento + nombre. */
export function formatSettlementOptionLabel(s: MxPostalSettlement): string {
  const t = s.settlementType.trim();
  const n = s.settlement;
  return t ? `${t} ${n}` : n;
}

/** Línea de ciudad/municipio + estado (solo lectura en formulario / snapshot). */
/** Municipio (o ciudad) SEPOMex para un CP, alineado con la localidad guardada. */
export function municipalityFromSepomexSettlements(
  rows: readonly MxPostalSettlement[],
  locality: string,
): string {
  if (rows.length === 0) {
    return '';
  }
  const loc = locality.trim().toLowerCase();
  const match =
    (loc
      ? rows.find((r) => r.settlement.trim().toLowerCase() === loc)
      : undefined) ??
    (loc
      ? rows.find((r) =>
          formatSettlementOptionLabel(r).trim().toLowerCase() === loc,
        )
      : undefined) ??
    rows[0]!;
  return (match.municipality.trim() || match.city.trim());
}

export function cityMunicipalityLineFromSettlement(s: MxPostalSettlement): string {
  const left = s.city.trim() || s.municipality.trim();
  const state = canonicalMexicanStateLabel(s.state);
  if (left && state) {
    return `${left}, ${state}`;
  }
  return left || state;
}

/** Texto de ruta legible a partir de asentamiento SEPOMex (formulario). */
export function formatLocationLabelFromSettlement(
  s: MxPostalSettlement,
  cpDigits: string,
): string {
  const parts = [s.settlement, s.city || s.municipality, s.state, 'México'].filter(
    (p) => !!p && p.trim() !== '',
  );
  return `${parts.join(', ')} (CP ${cpDigits})`;
}

/** Cadena enviada a Photon para geocodificar un asentamiento SEPOMex. */
export function geocodeQueryFromSettlement(s: MxPostalSettlement, cpDigits: string): string {
  const city = (s.city || '').trim();
  const muni = s.municipality.trim();
  const parts: string[] = [s.settlement.trim(), muni];
  const cityLc = city.toLowerCase();
  const muniLc = muni.toLowerCase();
  if (
    city &&
    cityLc !== muniLc &&
    !cityLc.includes(muniLc) &&
    !muniLc.includes(cityLc)
  ) {
    parts.push(city);
  }
  parts.push(s.state.trim(), 'México', `CP ${cpDigits}`);
  return parts.join(', ');
}
