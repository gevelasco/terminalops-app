import {
  formatManeuverEtaDurationLabel,
  maneuverPlannedDurationHours,
} from '@features/dashboard/utils/dashboard-recent-trip-eta.util';

describe('dashboard recent trip ETA', () => {
  it('calculates planned duration in hours', () => {
    const hours = maneuverPlannedDurationHours(
      '2026-12-01T08:00:00.000Z',
      '2026-12-02T11:00:00.000Z',
    );
    expect(hours).toBe(27);
  });

  it('formats under and over 24 hours', () => {
    expect(formatManeuverEtaDurationLabel(18)).toBe('18H');
    expect(formatManeuverEtaDurationLabel(27)).toBe('1D 3H');
    expect(formatManeuverEtaDurationLabel(48)).toBe('2D');
    expect(formatManeuverEtaDurationLabel(null)).toBe('—');
  });
});