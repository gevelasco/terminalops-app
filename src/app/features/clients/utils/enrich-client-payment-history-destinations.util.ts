import type {
  ClientBalanceSummary,
  ClientPaymentHistoryRow,
} from '@features/clients/utils/client-balance-summary';
import type { Trip } from '@shared/models/logistics.models';

export type PaymentHistoryTripDetails = Pick<
  Trip,
  | 'originLocality'
  | 'originCityMunicipality'
  | 'destinationLocality'
  | 'destinationCityMunicipality'
  | 'departureAt'
  | 'plannedDepartureAt'
  | 'operationType'
  | 'operationConfigurationName'
>;

function paymentHistoryTripIds(rows: readonly ClientPaymentHistoryRow[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    const tripId = row.tripId.trim();
    if (tripId) {
      ids.add(tripId);
    }
  }
  return [...ids];
}

export function clientBalancePaymentHistoryTripIds(
  summary: ClientBalanceSummary,
): string[] {
  const ids = new Set<string>();
  for (const id of paymentHistoryTripIds(summary.paymentHistory)) {
    ids.add(id);
  }
  for (const id of paymentHistoryTripIds(summary.period?.paymentHistory ?? [])) {
    ids.add(id);
  }
  return [...ids];
}

/** Mantener nombre usado por el contexto de balance. */
export const clientBalanceTripIdsNeedingDestinationEnrichment =
  clientBalancePaymentHistoryTripIds;

function rowHasManeuverTooltipSource(row: ClientPaymentHistoryRow): boolean {
  const hasOrigin =
    Boolean(row.originCityMunicipality?.trim()) ||
    Boolean(row.originLocality?.trim());
  const hasDestination =
    Boolean(row.destinationCityMunicipality?.trim()) ||
    Boolean(row.destinationLocality?.trim());
  const hasDeparture =
    Boolean(row.departureAt?.trim()) || Boolean(row.plannedDepartureAt?.trim());
  const hasConfig =
    Boolean(row.operationConfigurationName?.trim()) ||
    Boolean(row.operationType?.trim());
  return hasOrigin && hasDestination && hasDeparture && hasConfig;
}

export function clientBalanceTripIdsNeedingTripDetails(
  summary: ClientBalanceSummary,
): string[] {
  const allRows = [
    ...summary.paymentHistory,
    ...(summary.period?.paymentHistory ?? []),
  ];
  const byTrip = new Map<string, ClientPaymentHistoryRow[]>();
  for (const row of allRows) {
    const tripId = row.tripId.trim();
    if (!tripId) {
      continue;
    }
    const list = byTrip.get(tripId) ?? [];
    list.push(row);
    byTrip.set(tripId, list);
  }
  return [...byTrip.entries()]
    .filter(([, rows]) => rows.some((row) => !rowHasManeuverTooltipSource(row)))
    .map(([tripId]) => tripId);
}

function patchRowFromTrip(
  row: ClientPaymentHistoryRow,
  trip: PaymentHistoryTripDetails,
): ClientPaymentHistoryRow {
  const next: ClientPaymentHistoryRow = { ...row };
  const originLocality = trip.originLocality?.trim();
  const originCityMunicipality = trip.originCityMunicipality?.trim();
  const destinationLocality = trip.destinationLocality?.trim();
  const destinationCityMunicipality = trip.destinationCityMunicipality?.trim();
  const departureAt = trip.departureAt?.trim() || null;
  const plannedDepartureAt = trip.plannedDepartureAt?.trim();
  const operationType = trip.operationType?.trim();
  const operationConfigurationName = trip.operationConfigurationName?.trim() || null;

  if (originLocality) {
    next.originLocality = originLocality;
  }
  if (originCityMunicipality) {
    next.originCityMunicipality = originCityMunicipality;
  }
  if (destinationLocality) {
    next.destinationLocality = destinationLocality;
  }
  if (destinationCityMunicipality) {
    next.destinationCityMunicipality = destinationCityMunicipality;
  }
  if (departureAt) {
    next.departureAt = departureAt;
  }
  if (plannedDepartureAt) {
    next.plannedDepartureAt = plannedDepartureAt;
  }
  if (operationType) {
    next.operationType = operationType;
  }
  if (operationConfigurationName) {
    next.operationConfigurationName = operationConfigurationName;
  }
  return next;
}

function patchPaymentHistoryRows(
  rows: readonly ClientPaymentHistoryRow[],
  tripsById: ReadonlyMap<string, PaymentHistoryTripDetails>,
): ClientPaymentHistoryRow[] {
  return rows.map((row) => {
    const trip = tripsById.get(row.tripId.trim());
    if (!trip) {
      return row;
    }
    return patchRowFromTrip(row, trip);
  });
}

export function enrichClientBalancePaymentHistoryDestinations(
  summary: ClientBalanceSummary,
  tripsById: ReadonlyMap<string, PaymentHistoryTripDetails>,
): ClientBalanceSummary {
  if (tripsById.size === 0) {
    return summary;
  }
  const paymentHistory = patchPaymentHistoryRows(summary.paymentHistory, tripsById);
  const period = summary.period;
  if (!period) {
    return { ...summary, paymentHistory };
  }
  return {
    ...summary,
    paymentHistory,
    period: {
      ...period,
      paymentHistory: patchPaymentHistoryRows(period.paymentHistory, tripsById),
    },
  };
}