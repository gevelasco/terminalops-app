import type { ExpenseCalendarItem } from '@core/services/api/expenses';
import { LEDGER_SCHEDULED_EXPENSE_KIND_SET } from '@shared/catalogs/expense-form-options';
import type { Expense, ExpenseKind } from '@shared/models/logistics.models';
import type { ToIconName } from '@shared/ui/to-icon/to-icon-paths';

const OPERATIONAL_TZ = 'America/Mexico_City';

const SCHEDULED_EXPENSE_KINDS = LEDGER_SCHEDULED_EXPENSE_KIND_SET;

export interface DashboardUpcomingPaymentsRange {
  /** Hoy (MX); separa vencidos de próximos. */
  today: string;
  /** Último día del mes calendario actual (MX). */
  to: string;
  /** Inicio del rango para el API (incluye vencidos no pagados). */
  fetchFrom: string;
}

export interface DashboardUpcomingPaymentRow {
  id: string;
  source: string;
  /** Ej. «GPS — T-101», «Seguro — EQ-02», «Pago — Juan Pérez». */
  displayLabel: string;
  icon: ToIconName;
  amount: number;
  currency: string;
  dueYmd: string;
  dueLabel: string;
  overdue: boolean;
}

export function operationalTodayYmd(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: OPERATIONAL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function ymdMinusMonths(ymd: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) {
    return ymd;
  }
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1 - months,
    Number(match[3]),
    12,
    0,
    0,
    0,
  );
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Próximos: hoy → fin de mes. El API usa `fetchFrom` para incluir vencidos. */
export function dashboardUpcomingPaymentsRange(
  now = new Date(),
): DashboardUpcomingPaymentsRange {
  const today = operationalTodayYmd(now);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: OPERATIONAL_TZ,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? 0);
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 0);
  const lastDay = new Date(year, month, 0).getDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return {
    today,
    to,
    fetchFrom: ymdMinusMonths(today, 12),
  };
}

function paymentTypeMeta(source: string): { typeLabel: string; icon: ToIconName } {
  switch (source) {
    case 'insurance':
      return { typeLabel: 'Seguro', icon: 'document' };
    case 'gps':
      return { typeLabel: 'GPS', icon: 'tracking' };
    case 'verification':
      return { typeLabel: 'Verificación', icon: 'maintenance' };
    case 'operator_payment':
    case 'operator_commission':
      return { typeLabel: 'Pago operador', icon: 'person' };
    case 'tenure_payment':
      return { typeLabel: 'Pago', icon: 'settlement' };
    default:
      return { typeLabel: 'Pago', icon: 'settlement' };
  }
}

function formatDueLabel(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) {
    return ymd;
  }
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    12,
    0,
    0,
    0,
  );
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function parseAmount(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  const n = Number(String(raw).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function isCalendarItemPaid(item: ExpenseCalendarItem, expense: Expense): boolean {
  if (expense.paidAt != null) {
    return true;
  }
  return item.statusLabel.trim().toLowerCase() === 'pagado';
}

/** Calendario completo trae `expense`; upcoming-payments suele traer solo proyección plana. */
function expenseFromCalendarItem(item: ExpenseCalendarItem): Expense | null {
  if (item.expense) {
    return item.expense;
  }
  const kindRaw = (item.kind ?? '').trim();
  if (!kindRaw || !SCHEDULED_EXPENSE_KINDS.has(kindRaw)) {
    return null;
  }
  const kind = kindRaw as ExpenseKind;
  const id =
    item.expenseId != null
      ? String(item.expenseId)
      : item.id.replace(/^actual:/, '');
  return {
    id,
    tripId: '',
    category: item.conceptLabel,
    amount: parseAmount(item.amount),
    currency: item.currency || 'MXN',
    incurredAt: item.dateYmd,
    kind,
    paidAt:
      item.statusLabel.trim().toLowerCase() === 'pagado' ? item.dateYmd : null,
    description: item.description,
    relatedUnitLabel: item.relatedUnitLabel,
    relatedEquipmentLabel: item.relatedEquipmentLabel,
    relatedOperatorLabel: item.relatedOperatorLabel,
    fleetRelationLabel: item.fleetRelationLabel,
  };
}

function isOperatorPaymentKind(kind: string): boolean {
  return kind === 'operator_payment' || kind === 'operator_commission';
}

function buildLabelFromExpense(expense: {
  kind: string;
  description?: string;
  relatedUnitLabel?: string;
  relatedEquipmentLabel?: string;
  relatedOperatorLabel?: string;
  fleetRelationLabel?: string;
}): string {
  const operatorSubject =
    expense.relatedOperatorLabel?.trim() ||
    (isOperatorPaymentKind(expense.kind)
      ? expense.fleetRelationLabel?.trim()
      : undefined) ||
    '';
  const subject =
    operatorSubject ||
    expense.relatedUnitLabel?.trim() ||
    expense.relatedEquipmentLabel?.trim() ||
    expense.fleetRelationLabel?.trim() ||
    '';
  let prefix: string;
  switch (expense.kind) {
    case 'gps':
      prefix = 'GPS';
      break;
    case 'insurance':
      prefix = 'Seguro';
      break;
    case 'verification':
      prefix = 'Verificación';
      break;
    case 'tenure_payment': {
      const cycleMatch = /\((?:.*?)(\d+)\/(\d+)\)/.exec(expense.description ?? '');
      prefix = cycleMatch ? `Pago ${cycleMatch[1]}` : 'Pago';
      break;
    }
    case 'operator_payment':
    case 'operator_commission':
      prefix = 'Pago operador';
      break;
    default:
      prefix = 'Pago';
  }
  return subject ? `${prefix} - ${subject}` : prefix;
}

export function buildDashboardUpcomingPayments(
  items: readonly ExpenseCalendarItem[],
  range = dashboardUpcomingPaymentsRange(),
): DashboardUpcomingPaymentRow[] {
  const rows: DashboardUpcomingPaymentRow[] = [];

  for (const item of items) {
    if (item.entryType !== 'actual') {
      continue;
    }
    const expense = expenseFromCalendarItem(item);
    if (!expense) {
      continue;
    }
    if (!SCHEDULED_EXPENSE_KINDS.has(expense.kind)) {
      continue;
    }
    if (isCalendarItemPaid(item, expense)) {
      continue;
    }
    const dueYmd = (item.dateYmd || '').trim();
    if (!dueYmd) {
      continue;
    }
    const overdue = dueYmd < range.today;
    const upcoming = dueYmd >= range.today && dueYmd <= range.to;
    if (!overdue && !upcoming) {
      continue;
    }
    const { icon } = paymentTypeMeta(expense.kind);
    const dueLabel = overdue
      ? `Vencido · ${formatDueLabel(dueYmd)}`
      : `Próximo · ${formatDueLabel(dueYmd)}`;
    rows.push({
      id: item.id,
      source: expense.kind,
      displayLabel: buildLabelFromExpense(expense),
      icon,
      amount: parseAmount(item.amount),
      currency: item.currency || 'MXN',
      dueYmd,
      dueLabel,
      overdue,
    });
  }

  rows.sort(
    (a, b) =>
      a.dueYmd.localeCompare(b.dueYmd) ||
      a.displayLabel.localeCompare(b.displayLabel, 'es'),
  );
  return rows;
}
