import { formatEstimatedTimeValueNumber } from '@features/clients/utils/destination-rate-estimated-time';
import { dateTimeLocalValueToIso } from '@features/trips/utils/datetime-local';
import type { DestinationRate } from '@shared/models/destination-rate.models';

type DestinationRateEstimatedTimeFields = Pick<
  DestinationRate,
  'estimatedArrivalTimeValue' | 'estimatedReturnTimeValue'
>;

function hasEstimatedTimeFields(rate: DestinationRateEstimatedTimeFields): boolean {
  return (
    rate.estimatedArrivalTimeValue != null &&
    rate.estimatedArrivalTimeValue > 0 &&
    rate.estimatedReturnTimeValue != null &&
    rate.estimatedReturnTimeValue > 0
  );
}

export function estimatedHoursToMs(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value * 60 * 60 * 1000;
}

/** Convierte `Date` local a valor `datetime-local` (`yyyy-mm-ddTHH:mm`). */
export function dateToDateTimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Sugiere cita cliente y llegada origen a partir de salida + tiempos referenciales de tarifa (horas).
 * Solo UX — no operativo.
 */
export function computePlannedScheduleSuggestionFromRate(
  departureLocal: string,
  rate: DestinationRateEstimatedTimeFields,
): { arrivalLocal: string; completionLocal: string } | null {
  if (!hasEstimatedTimeFields(rate)) {
    return null;
  }
  const departureIso = dateTimeLocalValueToIso(departureLocal);
  if (!departureIso) {
    return null;
  }
  const arrivalMs =
    new Date(departureIso).getTime() +
    estimatedHoursToMs(rate.estimatedArrivalTimeValue!);
  const completionMs =
    arrivalMs + estimatedHoursToMs(rate.estimatedReturnTimeValue!);
  const arrivalDate = new Date(arrivalMs);
  const completionDate = new Date(completionMs);
  if (
    Number.isNaN(arrivalDate.getTime()) ||
    Number.isNaN(completionDate.getTime())
  ) {
    return null;
  }
  return {
    arrivalLocal: dateToDateTimeLocalValue(arrivalDate),
    completionLocal: dateToDateTimeLocalValue(completionDate),
  };
}

function msToEstimatedDriveHours(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) {
    return 0;
  }
  const hours = ms / (60 * 60 * 1000);
  return Math.round(hours * 100) / 100;
}

/**
 * Inverso de `computePlannedScheduleSuggestionFromRate`: horas de manejo (ida / retorno)
 * desde salida, cita cliente y llegada origen del formulario de maniobra.
 */
export function computeEstimatedDriveTimesFromPlannedSchedule(params: {
  departureLocal: string;
  arrivalLocal: string;
  completionLocal: string;
}): { arrivalHours: number; returnHours: number } | null {
  const departureIso = dateTimeLocalValueToIso(params.departureLocal.trim());
  const arrivalIso = dateTimeLocalValueToIso(params.arrivalLocal.trim());
  const completionIso = dateTimeLocalValueToIso(params.completionLocal.trim());
  if (!departureIso || !arrivalIso || !completionIso) {
    return null;
  }
  const depMs = new Date(departureIso).getTime();
  const arrMs = new Date(arrivalIso).getTime();
  const compMs = new Date(completionIso).getTime();
  if (
    !Number.isFinite(depMs) ||
    !Number.isFinite(arrMs) ||
    !Number.isFinite(compMs)
  ) {
    return null;
  }
  const arrivalHours = msToEstimatedDriveHours(arrMs - depMs);
  const returnHours = msToEstimatedDriveHours(compMs - arrMs);
  if (arrivalHours <= 0 || returnHours <= 0) {
    return null;
  }
  return { arrivalHours, returnHours };
}

/** Cadenas para `buildCreateDestinationRatePayload` (`estimated*TimeValue`). */
export function estimatedDriveTimeStringsFromPlannedSchedule(params: {
  departureLocal: string;
  arrivalLocal: string;
  completionLocal: string;
}): { arrival: string; returnValue: string } | null {
  const computed = computeEstimatedDriveTimesFromPlannedSchedule(params);
  if (!computed) {
    return null;
  }
  return {
    arrival: formatEstimatedTimeValueNumber(computed.arrivalHours),
    returnValue: formatEstimatedTimeValueNumber(computed.returnHours),
  };
}