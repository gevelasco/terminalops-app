import type { ClientPaymentHistoryRow } from '@features/clients/utils/client-balance-summary';
import { formatTripDestinationShortBadge } from '@features/trips/utils/trip-destination-short-badge.util';
import { tripDepartureIso } from '@features/trips/utils/trip-schedule-accessors';
import type { Trip } from '@shared/models/logistics.models';

export type PaymentHistoryManeuverTooltipRow = Pick<
  ClientPaymentHistoryRow,
  | 'originLocality'
  | 'originCityMunicipality'
  | 'destinationLocality'
  | 'destinationCityMunicipality'
  | 'departureAt'
  | 'plannedDepartureAt'
  | 'operationType'
  | 'operationConfigurationName'
>;

function formatRouteEndpoint(
  locality: string | undefined,
  cityMunicipality: string | undefined,
): string {
  return formatTripDestinationShortBadge({
    destinationLocality: locality,
    destinationCityMunicipality: cityMunicipality,
  });
}

function formatSalidaLabel(row: PaymentHistoryManeuverTooltipRow): string {
  const schedule: Pick<Trip, 'departureAt' | 'plannedDepartureAt'> = {
    departureAt: row.departureAt ?? null,
    plannedDepartureAt: row.plannedDepartureAt?.trim() ?? '',
  };
  const iso = tripDepartureIso(schedule)?.trim() ?? '';
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

function formatConfigurationLabel(row: PaymentHistoryManeuverTooltipRow): string {
  const name = row.operationConfigurationName?.trim();
  if (name) {
    return name;
  }
  const code = row.operationType?.trim();
  if (!code) {
    return '—';
  }
  if (code === 'doble-articulado') {
    return 'Doble articulado';
  }
  if (code === 'plana') {
    return 'Plana';
  }
  if (code === 'sencillo') {
    return 'Sencillo';
  }
  if (code === 'full') {
    return 'Full';
  }
  return code
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');
}

/** Tooltip multilínea bajo hover del código de maniobra en cobros registrados. */
export function formatPaymentHistoryManeuverTooltip(
  row: PaymentHistoryManeuverTooltipRow,
): string {
  const origin = formatRouteEndpoint(
    row.originLocality,
    row.originCityMunicipality,
  );
  const destination = formatRouteEndpoint(
    row.destinationLocality,
    row.destinationCityMunicipality,
  );
  const route =
    origin && destination
      ? `${origin} → ${destination}`
      : origin || destination || '';
  const salida = formatSalidaLabel(row);
  const config = formatConfigurationLabel(row);

  if (!route && salida === '—' && config === '—') {
    return '';
  }

  const line = (label: string, value: string) =>
    `${label.toUpperCase()} · ${value}`;
  return [
    line('Ruta', route || '—'),
    line('Salida', salida),
    line('Configuración', config),
  ].join('\n');
}