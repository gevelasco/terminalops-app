import {
  computeEstimatedDriveTimesFromPlannedSchedule,
  computePlannedScheduleSuggestionFromRate,
  estimatedDriveTimeStringsFromPlannedSchedule,
  estimatedHoursToMs,
} from './planned-schedule-from-destination-rate';

describe('planned-schedule-from-destination-rate', () => {
  it('estimatedHoursToMs converts hours', () => {
    expect(estimatedHoursToMs(2)).toBe(2 * 60 * 60 * 1000);
    expect(estimatedHoursToMs(0)).toBe(0);
  });

  it('computePlannedScheduleSuggestionFromRate uses arrival and return hours', () => {
    const result = computePlannedScheduleSuggestionFromRate('2025-06-01T08:00', {
      estimatedArrivalTimeValue: 10,
      estimatedReturnTimeValue: 10,
    });
    expect(result).not.toBeNull();
    expect(result!.arrivalLocal).toBe('2025-06-01T18:00');
    expect(result!.completionLocal).toBe('2025-06-02T04:00');
  });

  it('computeEstimatedDriveTimesFromPlannedSchedule inverts rate suggestion', () => {
    const times = computeEstimatedDriveTimesFromPlannedSchedule({
      departureLocal: '2025-06-01T08:00',
      arrivalLocal: '2025-06-01T18:00',
      completionLocal: '2025-06-02T04:00',
    });
    expect(times).toEqual({ arrivalHours: 10, returnHours: 10 });
    const strings = estimatedDriveTimeStringsFromPlannedSchedule({
      departureLocal: '2025-06-01T08:00',
      arrivalLocal: '2025-06-01T18:00',
      completionLocal: '2025-06-02T04:00',
    });
    expect(strings).toEqual({ arrival: '10', returnValue: '10' });
  });

  it('returns null when times are missing', () => {
    expect(
      computePlannedScheduleSuggestionFromRate('2025-06-01T08:00', {
        estimatedArrivalTimeValue: 10,
      }),
    ).toBeNull();
  });
});