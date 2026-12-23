import {
  tripArrivalIso,
  tripCompletionIso,
  tripDepartureIso,
} from '@features/trips/utils/trip-schedule-accessors';
import type { FleetOverviewTripDto } from '@shared/models/api/fleet-overview.model';

export type FleetOverviewManeuverEquipmentPair = {
  equipmentCode: string;
  containerNumber: string;
};

export type FleetOverviewManeuverRowView = {
  label: string;
  value: string;
  wrap?: boolean;
  span?: boolean;
  valueTone?: 'eta' | 'update';
};

function maneuverEquipmentLabel(index: number, total: number): string {
  return total <= 1 ? 'Equipo' : `Equipo ${index + 1}`;
}

function maneuverContainerNumberLabel(index: number, total: number): string {
  return total <= 1 ? 'Número de contenedor' : `Número de contenedor ${index + 1}`;
}

export function overviewManeuverEquipmentRows(
  equipmentCodes: readonly string[],
  containerNumbers: readonly string[] | undefined,
): FleetOverviewManeuverEquipmentPair[] {
  const numbers = containerNumbers ?? [];
  if (equipmentCodes.length === 0) {
    return [{ equipmentCode: '—', containerNumber: '—' }];
  }
  return equipmentCodes.map((equipmentCode, index) => ({
    equipmentCode,
    containerNumber: numbers[index]?.trim() || '—',
  }));
}

export type FleetOverviewManeuverAsideView = {
  rows: FleetOverviewManeuverRowView[];
};

export function formatManeuverScheduleDisplay(
  iso: string | null | undefined,
): string {
  if (!iso?.trim()) {
    return '—';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const date = new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
  return `${date} · ${time}`;
}

export function buildOverviewManeuverAsideView(input: {
  trip: FleetOverviewTripDto;
  equipmentRows: readonly FleetOverviewManeuverEquipmentPair[];
  operatorName: string;
  etaDays: string;
  etaKm: string;
  showAssignment: boolean;
}): FleetOverviewManeuverAsideView {
  const maneuverCode = input.trip.maneuverCode?.trim() || '—';
  const rows: FleetOverviewManeuverRowView[] = [
    { label: 'Maniobra', value: maneuverCode },
    {
      label: 'Salida',
      value: formatManeuverScheduleDisplay(tripDepartureIso(input.trip)),
    },
    {
      label: 'Cita cliente',
      value: formatManeuverScheduleDisplay(tripArrivalIso(input.trip)),
    },
    {
      label: 'Llegada origen',
      value: formatManeuverScheduleDisplay(tripCompletionIso(input.trip)),
    },
    { label: 'ETA viaje', value: input.etaDays, valueTone: 'eta' },
    { label: 'ETA kms', value: input.etaKm, valueTone: 'eta' },
  ];

  if (input.showAssignment) {
    const total = input.equipmentRows.length;
    for (let i = 0; i < total; i++) {
      const pair = input.equipmentRows[i]!;
      rows.push({ label: maneuverEquipmentLabel(i, total), value: pair.equipmentCode });
      rows.push({
        label: maneuverContainerNumberLabel(i, total),
        value: pair.containerNumber,
      });
    }
  }

  rows.push({
    label: 'Operador',
    value: input.operatorName,
    span: true,
    wrap: true,
  });

  return { rows };
}