import { formatTripDestinationShortBadge } from './trip-destination-short-badge.util';

describe('formatTripDestinationShortBadge', () => {
  it('keeps municipality and abbreviates state (Monterrey, Nuevo León)', () => {
    expect(
      formatTripDestinationShortBadge({
        destinationCityMunicipality: 'Monterrey, Nuevo León',
      }),
    ).toBe('Monterrey, NL.');
  });

  it('uses locality when municipality line is missing', () => {
    expect(
      formatTripDestinationShortBadge({
        destinationLocality: 'Zapopan',
        destinationCityMunicipality: 'Zapopan, Jalisco',
      }),
    ).toBe('Zapopan, Jal.');
  });

  it('returns empty when no destination fields', () => {
    expect(formatTripDestinationShortBadge({})).toBe('');
  });

  it('keeps Toluca and abbreviates Estado de México', () => {
    expect(
      formatTripDestinationShortBadge({
        destinationCityMunicipality: 'Toluca, México',
      }),
    ).toBe('Toluca, Mex.');
  });
});