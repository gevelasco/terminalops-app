import { parseMexicanCityMunicipalityLine } from '@features/clients/utils/destination-rate-state-resolve.util';
import {
  canonicalMexicanStateLabel,
  normalizeMexicanStateKey,
} from '@shared/utils/mexico-state-display.util';

const MEXICAN_STATE_SHORT: Readonly<Record<string, string>> = {
  aguascalientes: 'Ags.',
  'baja california': 'BC',
  'baja california sur': 'BCS',
  campeche: 'Camp.',
  chiapas: 'Chis.',
  chihuahua: 'Chih.',
  'ciudad de mexico': 'CDMX',
  coahuila: 'Coah.',
  'coahuila de zaragoza': 'Coah.',
  colima: 'Col.',
  durango: 'Dgo.',
  guanajuato: 'Gto.',
  guerrero: 'Gro.',
  hidalgo: 'Hgo.',
  jalisco: 'Jal.',
  mexico: 'Mex.',
  'estado de mexico': 'Mex.',
  michoacan: 'Mich.',
  'michoacan de ocampo': 'Mich.',
  morelos: 'Mor.',
  nayarit: 'Nay.',
  'nuevo leon': 'NL.',
  oaxaca: 'Oax.',
  puebla: 'Pue.',
  queretaro: 'Qro.',
  'quintana roo': 'Q. Roo',
  'san luis potosi': 'SLP',
  sinaloa: 'Sin.',
  sonora: 'Son.',
  tabasco: 'Tab.',
  tamaulipas: 'Tamps.',
  tlaxcala: 'Tlax.',
  veracruz: 'Ver.',
  'veracruz de ignacio de la llave': 'Ver.',
  yucatan: 'Yuc.',
  zacatecas: 'Zac.',
};

function abbreviateMexicanState(stateLabel: string): string {
  const canonical = canonicalMexicanStateLabel(stateLabel.trim());
  if (!canonical) {
    return '';
  }
  const key = normalizeMexicanStateKey(canonical);
  const mapped = key ? MEXICAN_STATE_SHORT[key] : undefined;
  if (mapped) {
    return mapped;
  }
  return canonical.length <= 12 ? canonical : `${canonical.slice(0, 11)}…`;
}

function municipalityLabel(placeLabel: string): string {
  const trimmed = placeLabel.trim();
  if (!trimmed) {
    return '';
  }
  const primary = (trimmed.split(',')[0]?.trim() ?? trimmed).trim();
  return primary;
}

/** Ej. «Monterrey, Nuevo León» → «Monterrey, NL.» */
export type TripDestinationShortBadgeSource = {
  destinationLocality?: string | null;
  destinationCityMunicipality?: string | null;
};

export function formatTripDestinationShortBadge(
  trip: TripDestinationShortBadgeSource,
): string {
  const cityLine = (trip.destinationCityMunicipality ?? '').trim();
  const { municipality, state } = parseMexicanCityMunicipalityLine(cityLine);
  let place = municipality.trim();
  if (!place) {
    place = (trip.destinationLocality ?? '').trim() || cityLine;
  }
  const stateTrim = state.trim();
  if (!place && !stateTrim) {
    return '';
  }

  const cityLabel = place ? municipalityLabel(place) : '';
  const stateShort = stateTrim ? abbreviateMexicanState(stateTrim) : '';

  if (cityLabel && stateShort) {
    return `${cityLabel}, ${stateShort}`;
  }
  return cityLabel || stateShort;
}