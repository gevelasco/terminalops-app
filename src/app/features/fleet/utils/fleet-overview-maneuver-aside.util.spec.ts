import {
  buildOverviewManeuverAsideView,
  overviewManeuverEquipmentRows,
} from './fleet-overview-maneuver-aside.util';
import type { FleetOverviewTripDto } from '@shared/models/api/fleet-overview.model';

describe('overviewManeuverEquipmentRows', () => {
  it('pairs each equipment with container by index', () => {
    expect(
      overviewManeuverEquipmentRows(
        ['STE-1', 'STE-2'],
        ['HLBU1111111', ''],
      ),
    ).toEqual([
      { equipmentCode: 'STE-1', containerNumber: 'HLBU1111111' },
      { equipmentCode: 'STE-2', containerNumber: '—' },
    ]);
  });

  it('shows dashes when there is no equipment', () => {
    expect(overviewManeuverEquipmentRows([], undefined)).toEqual([
      { equipmentCode: '—', containerNumber: '—' },
    ]);
  });
});

describe('buildOverviewManeuverAsideView', () => {
  const trip = {
    tripId: 1,
    maneuverCode: 'M-1',
    clientName: 'C',
    origin: 'A',
    destination: 'B',
    status: 'scheduled',
  } satisfies FleetOverviewTripDto;

  it('adds Número de contenedor as its own labeled row', () => {
    const view = buildOverviewManeuverAsideView({
      trip,
      equipmentRows: [{ equipmentCode: 'STE-1', containerNumber: 'FSCU8723491' }],
      operatorName: 'Op',
      etaDays: '~1d',
      etaKm: '~100 km',
      showAssignment: true,
    });
    expect(view.rows[0]).toEqual({ label: 'Maniobra', value: 'M-1' });
    expect(view.rows.map((r) => r.label)).not.toContain('Unidad');
    const labels = view.rows.map((r) => r.label);
    expect(labels).toContain('Número de contenedor');
    const containerRow = view.rows.find((r) => r.label === 'Número de contenedor');
    expect(containerRow?.value).toBe('FSCU8723491');
  });
});