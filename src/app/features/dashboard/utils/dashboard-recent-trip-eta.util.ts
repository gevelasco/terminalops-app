const MS_PER_HOUR = 3_600_000;

function parseIsoMs(iso: string | null | undefined): number | null {
  const raw = iso?.trim();
  if (!raw) {
    return null;
  }
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Duración planificada salida → llegada origen, en horas. */
export function maneuverPlannedDurationHours(
  plannedDepartureAt: string | null | undefined,
  plannedCompletionAt: string | null | undefined,
): number | null {
  const start = parseIsoMs(plannedDepartureAt);
  const end = parseIsoMs(plannedCompletionAt);
  if (start === null || end === null || end <= start) {
    return null;
  }
  const hours = (end - start) / MS_PER_HOUR;
  if (!Number.isFinite(hours) || hours <= 0) {
    return null;
  }
  return hours;
}

/** ETA de maniobra para tablas: menos de 24 h → «18H»; 24 h o más → «1D 3H». */
export function formatManeuverEtaDurationLabel(totalHours: number | null): string {
  if (totalHours == null || !Number.isFinite(totalHours) || totalHours <= 0) {
    return '—';
  }
  const hours = Math.max(1, Math.round(totalHours));
  if (hours < 24) {
    return `${hours}H`;
  }
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  if (rem === 0) {
    return `${days}D`;
  }
  return `${days}D ${rem}H`;
}

export function formatDashboardRecentTripEtaLabel(
  plannedDepartureAt: string | null | undefined,
  plannedCompletionAt: string | null | undefined,
): string {
  return formatManeuverEtaDurationLabel(
    maneuverPlannedDurationHours(plannedDepartureAt, plannedCompletionAt),
  );
}