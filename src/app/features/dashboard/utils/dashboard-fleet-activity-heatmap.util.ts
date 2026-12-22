import {
  buildExpensesCalendarWeeks,
  expensesCalendarWeekdayLabels,
  type ExpensesCalendarWeekRow,
} from '@features/expenses/utils/expenses-calendar.util';
import { parseYmd } from '@features/reports/utils/reports-filter';
import type { DashboardFleetMonthActivityPoint } from '@shared/models/api/api-dashboard-insights.model';
import {
  dashboardChartPrimary,
  hexToRgb,
  rgbaFromHex,
} from '@features/dashboard/utils/dashboard-chart-colors';

export interface DashboardFleetActivityHeatmapCell {
  date: string;
  day: number;
  inMonth: boolean;
  /** Día del mes calendario ya transcurrido (≤ hoy operativo). */
  inRange: boolean;
  tripCount: number;
}

export interface DashboardFleetActivityHeatmapModel {
  title: string;
  weekdayLabels: readonly string[];
  weeks: ExpensesCalendarWeekRow[];
  cells: DashboardFleetActivityHeatmapCell[];
  maxTripCount: number;
  hasActivity: boolean;
}

export const DASHBOARD_FLEET_ACTIVITY_HEAT_BASE = '#E8EEF5';

function monthTitleFromYmd(ymd: string): string {
  const date = parseYmd(ymd);
  if (!date) {
    return '';
  }
  const label = new Intl.DateTimeFormat('es-MX', {
    month: 'long',
    year: 'numeric',
  }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function monthKeyFromYmd(ymd: string): string {
  return ymd.length >= 7 ? ymd.slice(0, 7) : '';
}

/**
 * Calendario del mes en curso (zona operativa vía `todayYmd`).
 * Cada punto es la cantidad de maniobras que abarcan ese día (salida → regreso; en curso hasta hoy).
 */
export function buildDashboardFleetActivityHeatmapModel(
  points: readonly DashboardFleetMonthActivityPoint[],
  todayYmd: string,
): DashboardFleetActivityHeatmapModel {
  const today = parseYmd(todayYmd);
  const monthKey = monthKeyFromYmd(todayYmd);
  const countsByDate = new Map<string, number>();

  for (const point of points) {
    if (!point.date.startsWith(monthKey)) {
      continue;
    }
    countsByDate.set(point.date, Number(point.activeTrips) || 0);
  }

  const anchor =
    today ??
    new Date(
      Number(monthKey.slice(0, 4)),
      Number(monthKey.slice(5, 7)) - 1,
      1,
      12,
      0,
      0,
      0,
    );
  const weeks = buildExpensesCalendarWeeks(anchor);
  const weekdayLabels = expensesCalendarWeekdayLabels();
  const cells: DashboardFleetActivityHeatmapCell[] = [];
  let maxTripCount = 0;

  for (const week of weeks) {
    for (const day of week.days) {
      const tripCount =
        day.inMonth && day.ymd <= todayYmd
          ? countsByDate.get(day.ymd) ?? 0
          : 0;
      if (tripCount > maxTripCount) {
        maxTripCount = tripCount;
      }
      cells.push({
        date: day.ymd,
        day: day.day,
        inMonth: day.inMonth,
        inRange: day.inMonth && day.ymd <= todayYmd,
        tripCount,
      });
    }
  }

  return {
    title: monthTitleFromYmd(`${monthKey}-01`),
    weekdayLabels,
    weeks,
    cells,
    maxTripCount,
    hasActivity: cells.some((cell) => cell.inRange && cell.tripCount > 0),
  };
}

function mixHexWithWhite(hex: string, whiteMix: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return hex;
  }
  const t = Math.min(1, Math.max(0, whiteMix));
  const r = Math.round(rgb.r + (255 - rgb.r) * t);
  const g = Math.round(rgb.g + (255 - rgb.g) * t);
  const b = Math.round(rgb.b + (255 - rgb.b) * t);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function buildDashboardFleetActivityCellStyle(
  cell: DashboardFleetActivityHeatmapCell,
  maxTripCount: number,
  primaryColor?: string,
): Record<string, string> {
  if (!cell.inMonth) {
    return {};
  }
  if (!cell.inRange) {
    return { opacity: '0.45' };
  }
  if (cell.tripCount <= 0) {
    return {};
  }

  const heat = primaryColor ?? dashboardChartPrimary();
  const max = Math.max(1, maxTripCount);
  const intensity = Math.min(1, cell.tripCount / max);
  const whiteMix = 1 - intensity * 0.82;
  const fill = mixHexWithWhite(heat, whiteMix);
  const contrast = intensity >= 0.55;
  const style: Record<string, string> = {
    background: fill,
    borderColor: rgbaFromHex(heat, 0.35),
  };
  if (contrast) {
    style['color'] = '#fff';
  }
  return style;
}

export function formatDashboardFleetActivityDayLabel(dateYmd: string): string {
  const date = parseYmd(dateYmd);
  if (!date) {
    return dateYmd;
  }
  return new Intl.DateTimeFormat('es-MX', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatDashboardFleetActivityTooltip(
  dateYmd: string,
  tripCount: number,
): string {
  const label = formatDashboardFleetActivityDayLabel(dateYmd);
  if (tripCount <= 0) {
    return `${label}\nSin movimiento de flota`;
  }
  const noun = tripCount === 1 ? 'maniobra activa' : 'maniobras activas';
  return `${label}\n${tripCount} ${noun}`;
}