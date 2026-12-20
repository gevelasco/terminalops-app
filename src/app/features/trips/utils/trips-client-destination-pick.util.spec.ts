import type { Client, ClientDelivery } from '@shared/models/client.models';
import {
  TRIPS_CLIENT_DESTINATION_PICK_NEW,
  clientDestinationPickOptions,
  findClientDeliveryForDestinationPick,
  isTripsClientDestinationPickNew,
} from './trips-client-destination-pick.util';

function clientWith(deliveries: ClientDelivery[]): Client {
  return { id: '1', name: 'Acme', deliveries } as Client;
}

describe('trips-client-destination-pick.util', () => {
  it('puts Nuevo destino first', () => {
    const opts = clientDestinationPickOptions(
      clientWith([
        {
          postalCode: '44100',
          locality: 'Centro',
          cityMunicipality: 'Guadalajara, Jalisco',
        },
      ]),
      'postal_code',
    );
    expect(opts[0]?.value).toBe(TRIPS_CLIENT_DESTINATION_PICK_NEW);
    expect(opts[0]?.label).toBe('Nuevo destino');
  });

  it('resolves pick to delivery for municipality scope', () => {
    const delivery: ClientDelivery = {
      cityMunicipality: 'Salinas Victoria, Nuevo Leon',
    };
    const client = clientWith([delivery]);
    const opts = clientDestinationPickOptions(client, 'municipality');
    const key = opts.find((o) => o.delivery === delivery)?.value ?? '';
    expect(findClientDeliveryForDestinationPick(client, 'municipality', key)).toBe(
      delivery,
    );
    expect(isTripsClientDestinationPickNew(TRIPS_CLIENT_DESTINATION_PICK_NEW)).toBe(
      true,
    );
  });
});