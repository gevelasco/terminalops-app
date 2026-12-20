import {
  isoFromLocalDateInput,
  localDateInputValue,
} from '@features/trips/utils/datetime-local';

export type FleetCoveragePaymentConfirmKind = 'insurance' | 'gps' | 'tenure';

export type FleetCoveragePaymentConfirmRequest = {
  kind: FleetCoveragePaymentConfirmKind;
  dueDate: string;
};

export function fleetCoveragePaymentConfirmModalTitle(
  kind: FleetCoveragePaymentConfirmKind,
): string {
  switch (kind) {
    case 'insurance':
      return 'Confirmar pago de póliza';
    case 'gps':
      return 'Confirmar pago de GPS';
    case 'tenure':
      return 'Confirmar pago de tenencia';
  }
}

function formatPaymentDateLabel(yyyyMmDd: string): string {
  const iso = isoFromLocalDateInput(yyyyMmDd);
  if (!iso) {
    return yyyyMmDd;
  }
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'long' }).format(new Date(iso));
}

export function fleetCoveragePaymentConfirmDateHint(dateYmd: string): string {
  const selected = dateYmd.trim();
  const today = localDateInputValue();
  if (!selected || selected === today) {
    return `Fecha de pago: hoy (${formatPaymentDateLabel(today)}). Cambia la fecha si el pago fue otro día.`;
  }
  return `Fecha de pago: ${formatPaymentDateLabel(selected)}.`;
}

export function fleetCoveragePaymentConfirmSubmitDisabled(
  saving: boolean,
  hasRequest: boolean,
  dateYmd: string,
): boolean {
  if (saving || !hasRequest) {
    return true;
  }
  const iso = isoFromLocalDateInput(dateYmd);
  if (!iso) {
    return true;
  }
  return dateYmd.trim() > localDateInputValue();
}