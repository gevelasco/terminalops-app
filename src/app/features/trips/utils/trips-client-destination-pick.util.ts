import {
  deliveryLocationKey,
  deliveryPlaceLabel,
  deliveryMunicipalityLabel,
  deliveryStateLabel,
  scopedClientDeliveryOptions,
  validClientDeliveries,
  validClientDeliveriesForScope,
} from '@features/clients/utils/client-deliveries';
import type { Client, ClientDelivery } from '@shared/models/client.models';
import {
  normalizeDestinationRateScope,
  type DestinationRateScope,
} from '@shared/models/destination-rate-scope';
import type { ToSelectOption } from '@shared/ui/to-select/to-select.component';

/** Valor del select «Lugar de destino» al capturar un destino no registrado en el cliente. */
export const TRIPS_CLIENT_DESTINATION_PICK_NEW = '__trip_new_client_destination__';

export type ClientDestinationPickOption = ToSelectOption & {
  delivery?: ClientDelivery;
};

export function isTripsClientDestinationPickNew(value: string): boolean {
  return value.trim() === TRIPS_CLIENT_DESTINATION_PICK_NEW;
}

export function clientDestinationPickOptions(
  client: Pick<Client, 'deliveries'> | null | undefined,
  scope?: DestinationRateScope | string | null,
): ClientDestinationPickOption[] {
  const normalized = normalizeDestinationRateScope(scope);
  const existing: ClientDestinationPickOption[] = [];

  if (normalized === 'postal_code') {
    const seen = new Set<string>();
    for (const row of validClientDeliveries(client)) {
      const key = deliveryLocationKey(row);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      existing.push({
        value: key,
        label: deliveryPlaceLabel(row),
        delivery: row,
      });
    }
    existing.sort((a, b) =>
      a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }),
    );
  } else {
    for (const row of scopedClientDeliveryOptions(client, normalized)) {
      existing.push({
        value: row.value,
        label: row.label,
        delivery: row.delivery,
      });
    }
  }

  return [
    { value: TRIPS_CLIENT_DESTINATION_PICK_NEW, label: 'Nuevo destino' },
    ...existing,
  ];
}

export function findClientDeliveryForDestinationPick(
  client: Pick<Client, 'deliveries'> | null | undefined,
  scope: DestinationRateScope | string | null | undefined,
  pickKey: string,
): ClientDelivery | undefined {
  const key = pickKey.trim();
  if (!key || isTripsClientDestinationPickNew(key)) {
    return undefined;
  }
  const normalized = normalizeDestinationRateScope(scope);
  if (normalized === 'postal_code') {
    return validClientDeliveries(client).find(
      (row) => deliveryLocationKey(row) === key,
    );
  }
  return scopedClientDeliveryOptions(client, normalized).find(
    (opt) => opt.value === key,
  )?.delivery;
}

export function clientHasDeliveriesForScope(
  client: Pick<Client, 'deliveries'> | null | undefined,
  scope?: DestinationRateScope | string | null,
): boolean {
  return validClientDeliveriesForScope(client, scope).length > 0;
}