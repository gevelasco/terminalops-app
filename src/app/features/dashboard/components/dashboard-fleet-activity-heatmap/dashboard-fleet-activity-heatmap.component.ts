import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import {
  buildDashboardFleetActivityCellStyle,
  buildDashboardFleetActivityHeatmapModel,
  DASHBOARD_FLEET_ACTIVITY_HEAT_BASE,
  formatDashboardFleetActivityTooltip,
  type DashboardFleetActivityHeatmapCell,
} from '@features/dashboard/utils/dashboard-fleet-activity-heatmap.util';
import type { DashboardFleetMonthActivityPoint } from '@shared/models/api/api-dashboard-insights.model';
import { dashboardChartPrimary } from '@features/dashboard/utils/dashboard-chart-colors';

interface DashboardFleetActivityTooltip {
  text: string;
  x: number;
  y: number;
}

@Component({
  selector: 'app-dashboard-fleet-activity-heatmap',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-fleet-activity-heatmap.component.html',
  styleUrl: './dashboard-fleet-activity-heatmap.component.scss',
  host: {
    '[style.--fleet-heat-base]': 'heatBase',
    '[style.--fleet-heat]': 'heatColor()',
  },
})
export class DashboardFleetActivityHeatmapComponent {
  protected readonly heatBase = DASHBOARD_FLEET_ACTIVITY_HEAT_BASE;

  readonly fleetMonthActivity = input<readonly DashboardFleetMonthActivityPoint[]>([]);
  readonly todayYmd = input('');
  readonly primaryColor = input('');

  readonly heatColor = computed(
    () => this.primaryColor().trim() || dashboardChartPrimary(),
  );

  readonly model = computed(() =>
    buildDashboardFleetActivityHeatmapModel(
      this.fleetMonthActivity(),
      this.todayYmd().trim(),
    ),
  );

  readonly cellsByDate = computed(() => {
    const map = new Map<string, DashboardFleetActivityHeatmapCell>();
    for (const cell of this.model().cells) {
      map.set(cell.date, cell);
    }
    return map;
  });

  readonly tooltip = signal<DashboardFleetActivityTooltip | null>(null);

  calendarCell(ymd: string, day: number, inMonth: boolean): DashboardFleetActivityHeatmapCell {
    const existing = this.cellsByDate().get(ymd);
    if (existing) {
      return existing;
    }
    return {
      date: ymd,
      day,
      inMonth,
      inRange: false,
      tripCount: 0,
    };
  }

  cellClasses(cell: DashboardFleetActivityHeatmapCell): string {
    const parts = ['dashboard-fleet-activity-cell'];
    if (!cell.inMonth) {
      parts.push('dashboard-fleet-activity-cell--pad');
      return parts.join(' ');
    }
    if (cell.inRange && cell.tripCount > 0) {
      parts.push('dashboard-fleet-activity-cell--hot');
    }
    if (!cell.inRange) {
      parts.push('dashboard-fleet-activity-cell--future');
    }
    return parts.join(' ');
  }

  cellStyle(cell: DashboardFleetActivityHeatmapCell): Record<string, string> {
    const color = this.heatColor() || undefined;
    return buildDashboardFleetActivityCellStyle(
      cell,
      this.model().maxTripCount,
      color,
    );
  }

  showTooltip(event: MouseEvent, cell: DashboardFleetActivityHeatmapCell): void {
    if (!cell.inMonth || !cell.inRange) {
      this.tooltip.set(null);
      return;
    }
    const host = (event.currentTarget as HTMLElement).closest(
      '.dashboard-fleet-activity-heatmap',
    );
    const hostRect = host?.getBoundingClientRect();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (!hostRect) {
      return;
    }
    this.tooltip.set({
      text: formatDashboardFleetActivityTooltip(cell.date, cell.tripCount),
      x: rect.left - hostRect.left + rect.width / 2,
      y: rect.top - hostRect.top - 6,
    });
  }

  hideTooltip(): void {
    this.tooltip.set(null);
  }
}