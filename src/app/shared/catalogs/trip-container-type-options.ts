import type { TripContainerType } from '@shared/models/logistics.models';
import type { ToSelectOption } from '@shared/ui/to-select/to-select.component';

/**
 * Tipos de contenedor ISO usados en arrastre portuario y carretera en México.
 * DC = seco estándar (GP/ST, 8′6″); HC = High Cube seco (9′6″);
 * OT = Open Top; RF = refrigerado (reefer); FR = flat rack.
 */
export const TRIP_CONTAINER_TYPE_OPTIONS: ToSelectOption[] = [
  { value: '40hc', label: "40′ HC (seco High Cube)" },
  { value: '40dc', label: "40′ DC (seco estándar / GP·ST)" },
  { value: '40ot', label: "40′ OT (Open Top)" },
  { value: '40rf', label: "40′ RF (refrigerado / reefer)" },
  { value: '40fr', label: "40′ FR (flat rack)" },
  { value: '20dc', label: "20′ DC (seco estándar / GP·ST)" },
  { value: '20hc', label: "20′ HC (seco High Cube)" },
  { value: '20ot', label: "20′ OT (Open Top)" },
  { value: '20rf', label: "20′ RF (refrigerado / reefer)" },
  { value: '20fr', label: "20′ FR (flat rack)" },
  { value: '45hc', label: "45′ HC (seco High Cube)" },
  { value: 'na', label: 'No aplica' },
];

/** Select de maniobra con tipo de carga contenedor (sin «No aplica»; vacío = opcional). */
export const TRIP_CONTAINER_ISO_TYPE_OPTIONS: ToSelectOption[] =
  TRIP_CONTAINER_TYPE_OPTIONS.filter((opt) => opt.value !== 'na');

const LABELS: Record<string, string> = {
  '20dc': "20′ DC (seco estándar / GP·ST)",
  '20hc': "20′ HC (seco High Cube)",
  '20ot': "20′ OT (Open Top)",
  '20rf': "20′ RF (refrigerado / reefer)",
  '20fr': "20′ FR (flat rack)",
  '40dc': "40′ DC (seco estándar / GP·ST)",
  '40hc': "40′ HC (seco High Cube)",
  '40ot': "40′ OT (Open Top)",
  '40rf': "40′ RF (refrigerado / reefer)",
  '40fr': "40′ FR (flat rack)",
  '45hc': "45′ HC (seco High Cube)",
  na: 'No aplica',
  /** Valores históricos (pre-normalización). */
  '20ft': "20′ DC (seco estándar / GP·ST)",
  '40ft': "40′ DC (seco estándar / GP·ST)",
};

/** Normaliza códigos del API, pedimento o historial al catálogo vigente. */
export function normalizeTripContainerType(raw: string | undefined | null): TripContainerType {
  const key = (raw ?? '').trim().toLowerCase();
  if (!key || key === 'na') {
    return 'na';
  }
  switch (key) {
    case '20st':
    case '20gp':
    case '20ft':
      return '20dc';
    case '40st':
    case '40gp':
    case '40ft':
      return '40dc';
    case '20dc':
    case '20hc':
    case '20ot':
    case '20rf':
    case '20fr':
    case '40dc':
    case '40hc':
    case '40ot':
    case '40rf':
    case '40fr':
    case '45hc':
      return key;
    default:
      return 'na';
  }
}

export function tripContainerTypeLabelMx(ct: string | undefined | null): string {
  const key = (ct ?? '').trim();
  if (!key) {
    return '—';
  }
  const normalized = normalizeTripContainerType(key);
  if (normalized !== 'na') {
    return LABELS[normalized] ?? normalized;
  }
  return LABELS[key] ?? key.toUpperCase();
}

export function isTripContainerType(value: string): value is TripContainerType {
  return TRIP_CONTAINER_TYPE_OPTIONS.some((opt) => opt.value === value);
}