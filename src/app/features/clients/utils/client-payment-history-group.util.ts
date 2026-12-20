import type { ClientPaymentHistoryRow } from '@features/clients/utils/client-balance-summary';

export type ClientPaymentHistoryEntry = ClientPaymentHistoryRow;

export type ClientPaymentHistoryGroup = {
  tripId: string;
  maneuverCode: string;
  dueYmd: string;
  dueLabel: string;
  entries: ClientPaymentHistoryEntry[];
};

/** Una fila de maniobra con varios cobros (abonos + liquidación). */
export function groupClientPaymentHistoryByTrip(
  rows: readonly ClientPaymentHistoryRow[],
): ClientPaymentHistoryGroup[] {
  const order: string[] = [];
  const map = new Map<string, ClientPaymentHistoryGroup>();

  for (const row of rows) {
    const tripId = row.tripId.trim();
    if (!tripId) {
      continue;
    }
    let group = map.get(tripId);
    if (!group) {
      group = {
        tripId,
        maneuverCode: row.maneuverCode,
        dueYmd: row.dueYmd,
        dueLabel: row.dueLabel,
        entries: [],
      };
      map.set(tripId, group);
      order.push(tripId);
    }
    group.entries.push(row);
  }

  return order.map((id) => map.get(id)!);
}