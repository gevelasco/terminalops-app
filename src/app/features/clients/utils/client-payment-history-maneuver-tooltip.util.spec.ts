import { formatPaymentHistoryManeuverTooltip } from './client-payment-history-maneuver-tooltip.util';

describe('formatPaymentHistoryManeuverTooltip', () => {
  it('formats route, salida and configuración', () => {
    const text = formatPaymentHistoryManeuverTooltip({
      originCityMunicipality: 'Manzanillo, Colima',
      destinationCityMunicipality: 'Toluca, México',
      plannedDepartureAt: '2026-11-10T14:30:00.000Z',
      operationConfigurationName: 'Sencillo',
    });
    expect(text).toContain('RUTA · Manzanillo, Col. → Toluca, Mex.');
    expect(text).toContain('SALIDA ·');
    expect(text).toContain('CONFIGURACIÓN · Sencillo');
  });

  it('returns empty when there is no data', () => {
    expect(formatPaymentHistoryManeuverTooltip({})).toBe('');
  });
});