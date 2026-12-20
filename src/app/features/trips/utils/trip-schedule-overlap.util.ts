import type { Trip, TripStatus } from '@shared/models/logistics.models';
import { tripCompletionIso, tripDepartureIso } from '@features/trips/utils/trip-schedule-accessors';
import { resourceIdsEqual } from '@shared/utils/resource-id';

export type TripScheduleWindow = {
  startMs: number;
  endMs: number;
};

const ACTIVE: TripStatus[] = ['scheduled', 'in_transit'];

export function tripScheduleWindowFromPlannedIso(
  departureIso: string,
  completionIso: string,
): TripScheduleWindow | null {
  const startMs = Date.parse(departureIso);
  const endMs = Date.parse(completionIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return null;
  }
  return { startMs, endMs: Math.max(startMs, endMs) };
}

export function tripScheduleWindowFromTrip(trip: Trip): TripScheduleWindow | null {
  const startIso = tripDepartureIso(trip);
  const endIso = tripCompletionIso(trip);
  if (!startIso || !endIso) {
    return null;
  }
  return tripScheduleWindowFromPlannedIso(startIso, endIso);
}

export function tripScheduleWindowsOverlap(
  a: TripScheduleWindow,
  b: TripScheduleWindow,
): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

export function tripConflictsWithActiveSchedule(
  trip: Trip,
  candidate: TripScheduleWindow,
): boolean {
  if (!ACTIVE.includes(trip.status)) {
    return false;
  }
  const other = tripScheduleWindowFromTrip(trip);
  if (!other) {
    return true;
  }
  return tripScheduleWindowsOverlap(candidate, other);
}

export type ManeuverScheduleAssignmentConflicts = {
  unit: boolean;
  operator: boolean;
};

/** Solape salida→regreso con maniobras `scheduled` / `in_transit`. */
export function maneuverScheduleAssignmentConflicts(
  trips: readonly Trip[],
  candidate: TripScheduleWindow,
  resource: { unitId: string; operatorId: string },
): ManeuverScheduleAssignmentConflicts {
  const unitId = resource.unitId.trim();
  const operatorId = resource.operatorId.trim();
  let unit = false;
  let operator = false;
  for (const trip of trips) {
    if (!ACTIVE.includes(trip.status)) {
      continue;
    }
    if (!tripConflictsWithActiveSchedule(trip, candidate)) {
      continue;
    }
    if (unitId && resourceIdsEqual(trip.unitId, unitId)) {
      unit = true;
    }
    if (operatorId && resourceIdsEqual(trip.operatorId, operatorId)) {
      operator = true;
    }
    if (unit && operator) {
      break;
    }
  }
  return { unit, operator };
}

export function maneuverScheduleAssignmentConflictMessage(
  conflicts: ManeuverScheduleAssignmentConflicts,
): string | null {
  if (conflicts.unit && conflicts.operator) {
    return (
      'La unidad y el operador seleccionados ya están programados o en viaje ' +
      'entre la salida y el regreso que indicaste.'
    );
  }
  if (conflicts.unit) {
    return (
      'La unidad seleccionada ya está programada o en viaje entre la salida ' +
      'y el regreso que indicaste.'
    );
  }
  if (conflicts.operator) {
    return (
      'El operador seleccionado ya está programado o en viaje entre la salida ' +
      'y el regreso que indicaste.'
    );
  }
  return null;
}
