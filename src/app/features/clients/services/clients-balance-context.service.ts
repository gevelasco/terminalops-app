import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { catchError, finalize, forkJoin, map, of, Subscription, switchMap } from 'rxjs';
import {
  ClientsService,
  type ClientBalanceOverviewItem,
} from '@core/services/api/clients';
import { TripsService } from '@core/services/api/trips';
import {
  emptyClientBalanceSummary,
  type ClientBalanceSummary,
} from '@features/clients/utils/client-balance-summary';
import {
  clientBalanceTripIdsNeedingTripDetails,
  enrichClientBalancePaymentHistoryDestinations,
  type PaymentHistoryTripDetails,
} from '@features/clients/utils/enrich-client-payment-history-destinations.util';

/**
 * Overview de cartera (tab Clientes) y balance por id (drawer).
 * Al entrar al módulo solo corre `/clients/balance-overview`.
 */
@Injectable()
export class ClientsBalanceContextService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly clientsApi = inject(ClientsService);
  private readonly tripsApi = inject(TripsService);

  private overviewLoadStarted = false;
  private clientBalanceSub: Subscription | null = null;
  private disposed = false;
  private overviewFetchSub: Subscription | null = null;

  private readonly _overviewItems = signal<readonly ClientBalanceOverviewItem[]>(
    [],
  );
  private readonly _overviewLoading = signal(false);

  private readonly _clientBalance = signal<ClientBalanceSummary | null>(null);
  private readonly _clientBalanceClientId = signal<string | null>(null);
  private readonly _clientBalanceLoading = signal(false);
  private _lastPeriodKey: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.dispose());
  }

  readonly overviewItems = this._overviewItems.asReadonly();
  readonly overviewLoading = this._overviewLoading.asReadonly();
  readonly clientBalance = this._clientBalance.asReadonly();
  readonly clientBalanceClientId = this._clientBalanceClientId.asReadonly();
  readonly clientBalanceLoading = this._clientBalanceLoading.asReadonly();

  readonly resolvedClientBalance = computed(() => {
    const summary = this._clientBalance();
    return summary ?? emptyClientBalanceSummary();
  });

  ensureOverviewLoaded(): void {
    if (this.disposed || this.overviewLoadStarted) {
      return;
    }
    this.overviewLoadStarted = true;
    this.overviewFetchSub?.unsubscribe();
    this._overviewLoading.set(true);
    this.overviewFetchSub = this.clientsApi
      .getClientsBalanceOverview()
      .pipe(
        catchError(() => of({ asOf: '', items: [] as ClientBalanceOverviewItem[] })),
        finalize(() => {
          if (!this.disposed) {
            this._overviewLoading.set(false);
          }
        }),
      )
      .subscribe((response) => {
        if (this.disposed) {
          return;
        }
        this._overviewItems.set(response.items ?? []);
      });
  }

  ensureClientBalanceLoaded(
    clientId: string,
    periodFrom?: string,
    periodTo?: string,
  ): void {
    const id = clientId.trim();
    if (!id || this.disposed) {
      return;
    }
    const periodKey = periodFrom && periodTo ? `${periodFrom}:${periodTo}` : '';
    const cacheHit =
      this._clientBalanceClientId() === id &&
      this._lastPeriodKey === periodKey &&
      this._clientBalance() != null;
    if (cacheHit) return;

    const alreadyLoading =
      this._clientBalanceLoading() &&
      this._clientBalanceClientId() === id &&
      this._lastPeriodKey === periodKey;
    if (alreadyLoading) return;

    this.clientBalanceSub?.unsubscribe();
    this._clientBalanceClientId.set(id);
    this._lastPeriodKey = periodKey;
    this._clientBalance.set(null);
    this._clientBalanceLoading.set(true);
    this.clientBalanceSub = this.clientsApi
      .getClientBalance(id, periodFrom, periodTo)
      .pipe(
        switchMap((summary) => this.enrichBalancePaymentDestinations(summary)),
        catchError(() => of(emptyClientBalanceSummary())),
        finalize(() => {
          if (!this.disposed) {
            this._clientBalanceLoading.set(false);
          }
        }),
      )
      .subscribe((summary) => {
        if (this.disposed || this._clientBalanceClientId() !== id) {
          return;
        }
        this._clientBalance.set(summary);
      });
  }

  private enrichBalancePaymentDestinations(summary: ClientBalanceSummary) {
    const tripIds = clientBalanceTripIdsNeedingTripDetails(summary);
    if (tripIds.length === 0) {
      return of(summary);
    }
    return forkJoin(
      tripIds.map((tripId) =>
        this.tripsApi.getTripById(tripId).pipe(catchError(() => of(undefined))),
      ),
    ).pipe(
      map((trips) => {
        const tripsById = new Map<string, PaymentHistoryTripDetails>();
        for (const trip of trips) {
          if (!trip?.id) {
            continue;
          }
          tripsById.set(String(trip.id).trim(), trip);
        }
        return enrichClientBalancePaymentHistoryDestinations(summary, tripsById);
      }),
    );
  }

  invalidateBalances(): void {
    this.overviewLoadStarted = false;
    this._clientBalance.set(null);
    this._clientBalanceClientId.set(null);
    this._lastPeriodKey = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.overviewFetchSub?.unsubscribe();
    this.clientBalanceSub?.unsubscribe();
    this.overviewFetchSub = null;
    this.clientBalanceSub = null;
    this._overviewItems.set([]);
    this._overviewLoading.set(false);
    this._clientBalance.set(null);
    this._clientBalanceClientId.set(null);
    this._clientBalanceLoading.set(false);
    this.overviewLoadStarted = false;
  }
}
