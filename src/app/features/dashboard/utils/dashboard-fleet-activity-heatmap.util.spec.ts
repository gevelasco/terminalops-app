import { buildDashboardFleetActivityHeatmapModel } from '@features/dashboard/utils/dashboard-fleet-activity-heatmap.util';
import type { DashboardFleetMonthActivityPoint } from '@shared/models/api/api-dashboard-insights.model';

function span(from: string, to: string, activeTrips = 1): DashboardFleetMonthActivityPoint[] {
  const rows: DashboardFleetMonthActivityPoint[] = [];
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) {
    const d = new Date(t);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    rows.push({ date: ymd, activeTrips });
  }
  return rows;
}

describe('buildDashboardFleetActivityHeatmapModel', () => {
  it('pinta el rango del API y deja huecos sin maniobra', () => {
    const model = buildDashboardFleetActivityHeatmapModel(
      [
        ...span('2026-12-05', '2026-12-09'),
        ...span('2026-12-12', '2026-12-14'),
      ],
      '2026-12-22',
    );

    expect(model.hasActivity).toBe(true);
    expect(model.cells.find((c) => c.date === '2026-12-07')?.tripCount).toBe(1);
    expect(model.cells.find((c) => c.date === '2026-12-11')?.tripCount).toBe(0);
    expect(model.cells.find((c) => c.date === '2026-12-10')?.tripCount).toBe(0);
  });
});