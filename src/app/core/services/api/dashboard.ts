import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, Observable, throwError } from 'rxjs';
import type { ExpenseCalendarItem } from '@core/services/api/expenses';
import {
  DashboardInsights,
  mapApiDashboardInsights,
} from '@shared/models/api/api-dashboard-insights.model';
import {
  DashboardSummary,
  mapApiDashboardSummary,
} from '@shared/models/api/api-dashboard-summary.model';
import { SessionService } from '../state/session';
import { companyResourceUrl } from './api-url';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  getSummary(): Observable<DashboardSummary> {
    const companyId = this.session.companyId()?.trim();
    if (!companyId) {
      return throwError(() => new Error('No hay empresa en sesión'));
    }
    return this.http
      .get<Record<string, unknown>>(companyResourceUrl(companyId, 'dashboard/summary'))
      .pipe(map((raw) => mapApiDashboardSummary(raw)));
  }

  getInsights(): Observable<DashboardInsights> {
    const companyId = this.session.companyId()?.trim();
    if (!companyId) {
      return throwError(() => new Error('No hay empresa en sesión'));
    }
    return this.http
      .get<Record<string, unknown>>(companyResourceUrl(companyId, 'dashboard/insights'))
      .pipe(map((raw) => mapApiDashboardInsights(raw)));
  }

  getPageData(): Observable<{ summary: DashboardSummary; insights: DashboardInsights }> {
    return forkJoin({
      summary: this.getSummary(),
      insights: this.getInsights(),
    });
  }

  getUpcomingPaymentCalendarItems(
    from: string,
    to: string,
  ): Observable<ExpenseCalendarItem[]> {
    const companyId = this.session.companyId()?.trim();
    if (!companyId) {
      return throwError(() => new Error('No hay empresa en sesión'));
    }
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http
      .get<{ items: unknown[] }>(
        companyResourceUrl(companyId, 'dashboard/upcoming-payments'),
        { params },
      )
      .pipe(map((res) => (res.items ?? []) as ExpenseCalendarItem[]));
  }
}
