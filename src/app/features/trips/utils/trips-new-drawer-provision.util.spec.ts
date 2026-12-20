import { localDateInputValue } from '@features/trips/utils/datetime-local';
import {
  buildClientPayloadFromManeuverForm,
  clientCatalogHasName,
  clientNameDuplicateConflict,
  willCreateNewClientFromManeuverInput,
} from './trips-new-drawer-provision.util';

describe('trips-new-drawer-provision.util', () => {
  const catalog = [{ name: 'Acme SA' }, { name: '  Beta Corp  ' }];

  it('detects duplicate names case-insensitively', () => {
    expect(clientCatalogHasName(catalog, 'acme sa')).toBe(true);
    expect(clientCatalogHasName(catalog, 'Beta Corp')).toBe(true);
    expect(clientCatalogHasName(catalog, 'Nuevo')).toBe(false);
  });

  it('flags duplicate when name exists but no clientId', () => {
    expect(
      clientNameDuplicateConflict({
        clientName: 'ACME SA',
        clientId: '',
        catalog,
      }),
    ).toBe(true);
    expect(
      clientNameDuplicateConflict({
        clientName: 'Nuevo',
        clientId: '',
        catalog,
      }),
    ).toBe(false);
  });

  it('willCreateNewClient when billing on and unknown name', () => {
    expect(
      willCreateNewClientFromManeuverInput({
        includeClientBilling: true,
        clientName: 'Cliente X',
        clientId: '',
        catalog,
      }),
    ).toBe(true);
    expect(
      willCreateNewClientFromManeuverInput({
        includeClientBilling: true,
        clientName: 'Acme SA',
        clientId: '',
        catalog,
      }),
    ).toBe(false);
  });

  it('buildClientPayloadFromManeuverForm maps payment and credit', () => {
    const payload = buildClientPayloadFromManeuverForm({
      name: 'Nuevo',
      creditDaysRaw: '30',
      paymentMethod: 'transfer',
    });
    expect(payload.payment?.hasCredit).toBe(true);
    expect(payload.payment?.creditDays).toBe(30);
    expect(payload.payment?.defaultPaymentMethod).toBe('transfer');
    expect(payload.relationshipStartedOn).toBe(localDateInputValue());
  });

  it('buildClientPayloadFromManeuverForm includes delivery', () => {
    const payload = buildClientPayloadFromManeuverForm({
      name: '  Nuevo  ',
      creditDaysRaw: '',
      paymentMethod: 'cash',
      delivery: { postalCode: '44100', cityMunicipality: 'Guadalajara, Jal.' },
    });
    expect(payload.name).toBe('Nuevo');
    expect(payload.deliveries?.length).toBe(1);
    expect(payload.payment?.hasCredit).toBe(false);
  });
});