import { buildClientApiWriteBody, clientContactsEqual } from './client-payload';
import type { Client } from '@shared/models/client.models';

describe('clientContactsEqual', () => {
  it('treats equivalent lists as equal regardless of id and order', () => {
    expect(
      clientContactsEqual(
        [{ id: 'a', name: ' Ana ', role: 'Compras', phone: '55', email: 'a@x.com' }],
        [{ id: 'b', name: 'Ana', role: 'Compras', phone: '55', email: 'a@x.com' }],
      ),
    ).toBe(true);
    expect(
      clientContactsEqual(
        [
          { id: '1', name: 'A' },
          { id: '2', name: 'B' },
        ],
        [
          { id: '9', name: 'B' },
          { id: '8', name: 'A' },
        ],
      ),
    ).toBe(true);
  });

  it('detects added or removed contacts', () => {
    const base = [{ id: '1', name: 'Ana' }];
    expect(clientContactsEqual(base, [...base, { id: '2', name: 'Luis' }])).toBe(false);
    expect(clientContactsEqual([], base)).toBe(false);
  });
});

describe('buildClientApiWriteBody deliveries', () => {
  it('sends only the deliveries array', () => {
    const client: Client = {
      id: '1',
      name: 'Agencia',
      deliveries: [
        {
          postalCode: '77560',
          locality: 'Centro',
          cityMunicipality: 'Cancún, Quintana Roo',
          destinationRateId: 'rate-1',
        },
        {
          postalCode: '44100',
          locality: 'Americana',
          cityMunicipality: 'Guadalajara, Jalisco',
        },
      ],
    };
    const body = buildClientApiWriteBody(client);
    expect(body['deliveries']).toEqual([
      {
        postalCode: '77560',
        locality: 'Centro',
        cityMunicipality: 'Cancún, Quintana Roo',
      },
      {
        postalCode: '44100',
        locality: 'Americana',
        cityMunicipality: 'Guadalajara, Jalisco',
      },
    ]);
    expect(body['delivery']).toBeUndefined();
  });
});
