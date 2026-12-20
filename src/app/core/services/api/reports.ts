import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, Observable } from 'rxjs';
import type { ReportsFilter } from '@features/reports/models/reports-view.models';
import {
  mapApiReportsBalance,
  mapApiReportsBalanceCollectionActivity,
  type ReportsBalanceDailyActivityDay,
  type ReportsBalanceData,
} from '@shared/models/api/api-reports-balance.model';
import {
  mapApiReportsManiobras,
  type ReportsManiobrasData,
} from '@shared/models/api/api-reports-maniobras.model';
import {
  mapApiReportsFleet,
  type ReportsFleetData,
} from '@shared/models/api/api-reports-fleet.model';
import { SessionService } from '../state/session';
import { companyResourceUrl, requireCompanyId } from './api-url';

@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  getBalance(filter: ReportsFilter): Observable<ReportsBalanceData> {
    const companyId = requireCompanyId(this.session.companyId());
    const query: Record<string, string | undefined> = {
      from: filter.from,
      to: filter.to,
      clientIds: filter.clientIds.length > 0 ? filter.clientIds.join(',') : undefined,
      paymentMethods:
        filter.clientPaymentMethods.length > 0
          ? filter.clientPaymentMethods.join(',')
          : undefined,
    };
    return this.http
      .get<Record<string, unknown>>(
        companyResourceUrl(companyId, 'reports/balance', query),
      )
      .pipe(map((raw) => mapApiReportsBalance(raw)));
  }

  getBalanceCollectionActivity(
    filter: Pick<ReportsFilter, 'from' | 'to'>,
  ): Observable<ReportsBalanceDailyActivityDay[]> {
    const companyId = requireCompanyId(this.session.companyId());
    const query = { from: filter.from, to: filter.to };
    return this.http
      .get<Record<string, unknown>>(
        companyResourceUrl(companyId, 'reports/balance/collection-activity', query),
      )
      .pipe(map((raw) => mapApiReportsBalanceCollectionActivity(raw)));
  }

  getManiobras(filter: ReportsFilter): Observable<ReportsManiobrasData> {
    const companyId = requireCompanyId(this.session.companyId());
    const query: Record<string, string | undefined> = {
      from: filter.from,
      to: filter.to,
      clientIds: filter.clientIds.length > 0 ? filter.clientIds.join(',') : undefined,
      paymentMethods:
        filter.clientPaymentMethods.length > 0
          ? filter.clientPaymentMethods.join(',')
          : undefined,
    };
    return this.http
      .get<Record<string, unknown>>(
        companyResourceUrl(companyId, 'reports/maniobras', query),
      )
      .pipe(map((raw) => mapApiReportsManiobras(raw)));
  }

  getFleet(filter: ReportsFilter): Observable<ReportsFleetData> {
    const companyId = requireCompanyId(this.session.companyId());
    const query: Record<string, string | undefined> = {
      from: filter.from,
      to: filter.to,
      clientIds: filter.clientIds.length > 0 ? filter.clientIds.join(',') : undefined,
      paymentMethods:
        filter.clientPaymentMethods.length > 0
          ? filter.clientPaymentMethods.join(',')
          : undefined,
    };
    return this.http
      .get<Record<string, unknown>>(
        companyResourceUrl(companyId, 'reports/fleet', query),
      )
      .pipe(map((raw) => mapApiReportsFleet(raw)));
  }
}
