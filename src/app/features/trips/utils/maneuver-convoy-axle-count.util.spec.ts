import { maneuverConvoyAxleCount, MANEUVER_TRACTOR_AXLE_COUNT } from './maneuver-convoy-axle-count.util';
import type { Equipment, Unit } from '@shared/models/logistics.models';

const tracto = {
  id: 'u1',
  plate: 'ABC',
  capacityKg: 1,
  status: 'available',
  transportType: 'tractocamion',
} satisfies Unit;

const eq = (axles: number, id = 'e1'): Equipment => ({
  id,
  unitId: 'u1',
  name: 'Rem',
  serialNumber: '1',
  lastServiceDate: '',
  fleetMeta: { equipmentAxleCount: axles },
});

describe('maneuverConvoyAxleCount', () => {
  it('sums tractor and one trailer', () => {
    expect(
      maneuverConvoyAxleCount({ unit: tracto, equipments: [eq(2)] }),
    ).toBe(MANEUVER_TRACTOR_AXLE_COUNT + 2);
  });

  it('defaults trailer axles when flota omits equipmentAxleCount', () => {
    const noMeta = {
      id: 'e0',
      unitId: 'u1',
      name: 'Rem',
      serialNumber: '1',
      lastServiceDate: '',
    } satisfies Equipment;
    expect(
      maneuverConvoyAxleCount({ unit: tracto, equipments: [noMeta] }),
    ).toBe(5);
  });

  it('sums tractor and double articulated trailers', () => {
    expect(
      maneuverConvoyAxleCount({
        unit: tracto,
        equipments: [eq(2, 'e1'), eq(3, 'e2')],
      }),
    ).toBe(MANEUVER_TRACTOR_AXLE_COUNT + 5);
  });

  it('returns null without unit', () => {
    expect(maneuverConvoyAxleCount({ unit: undefined, equipments: [eq(5)] })).toBeNull();
  });
});