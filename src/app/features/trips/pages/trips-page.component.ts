import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  model,
  OnInit,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { firstValueFrom, fromEvent, of, takeUntil } from 'rxjs';
import { ToastService } from '@core/notifications/toast.service';
import { SessionService } from '@core/services/state/session';
import { PlanEntitlementService } from '@shared/billing/plan-entitlement.service';
import { APP_MODULE_CODES } from '@shared/models/app-modules.models';
import {
  TripsService as TripsApiService,
  type TripsListParams,
  type TripsListResponse,
} from '@services/api/trips';
import { isOperationalTripStatus } from '@core/services/state/operational-fleet-sync.service';
import {
  readTripsOperationalSummaryCache,
  writeTripsOperationalSummaryCache,
  invalidateTripsOperationalSummaryCache,
} from '@features/trips/utils/trips-operational-summary-cache';
import { maniobraListRowFromTrip } from '@features/trips/utils/maniobra-list-row';
import { maniobraListExportRowFromTableRow } from '@features/trips/utils/maniobra-list-export.util';
import {
  buildManiobrasCsv,
  downloadManiobrasCsv,
} from '@features/trips/utils/trips-export-csv';
import { debouncedTrimmedSearchQuery } from '@features/expenses/utils/expenses-search-query.util';
import { TRIP_EVALUATION_PROVIDERS } from '@shared/services/trip-evaluation.providers';
import { Trip, TripStatus } from '@shared/models/logistics.models';
import { tripStatusUiLabel } from '@shared/utils/trip-status-ui';
import { injectIsMobileViewport } from '@shared/utils/viewport';
import {
  ToSegmentControlComponent,
  type ToSegmentTab,
} from '@shared/ui/to-segment-control/to-segment-control.component';
import { ToButtonComponent } from '@shared/ui/to-button/to-button.component';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToFilterTabsComponent } from '@shared/ui/to-filter-tabs/to-filter-tabs.component';
import type { ToFilterTab } from '@shared/ui/to-filter-tabs/to-filter-tabs.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToPageHeaderComponent } from '@shared/ui/to-page-header/to-page-header.component';
import { ToModuleSkeletonComponent } from '@shared/ui/to-module-skeleton/to-module-skeleton.component';
import {
  ToTableColumn,
  ToTableComponent,
} from '@shared/ui/to-table/to-table.component';
import { TripsDetailDrawerComponent } from '@features/trips/components/trips-detail-drawer/trips-detail-drawer.component';
import { ManiobraRouteMapComponent } from '@features/trips/components/maniobra-route-map/maniobra-route-map.component';
import { TripsNewDrawerComponent } from '@features/trips/components/trips-new-drawer/trips-new-drawer.component';
import { OperationalCentersFeatureService } from '@features/clients/services/operational-centers.service';
import { OperationConfigurationsFeatureService } from '@features/clients/services/operation-configurations.service';
import { TripsMapService } from '@features/trips/services/trips-map.service';
import { TripsMapStateFleetService } from '@features/trips/services/trips-map-state-fleet.service';
import { TripsFormCatalogService } from '@features/trips/services/trips-form-catalog.service';
import { TripLoadPlacesFeatureService } from '@features/trips/services/trip-load-places.service';
import { TripsFeatureService } from '@features/trips/services/trips.service';
import { OPERATION_CONFIGURATION_PROVIDERS } from '@shared/services/operation-configuration.providers';
import { OperationConfigurationResolverService } from '@shared/services/operation-configuration-resolver.service';
import { MexicoGeoStateService } from '@shared/services/mexico-geo-state.service';

/** Más corto que gastos: cada tecla no debe esperar medio segundo. */
export const TRIPS_SEARCH_DEBOUNCE_MS = 280;

export type TripsStatusFilter = TripStatus | 'all';

export type TripsViewMode = 'route' | 'list';

@Component({
  selector: 'app-trips-page',
  standalone: true,
  providers: [
    TripsFeatureService,
    TripsMapService,
    TripsMapStateFleetService,
    TripsFormCatalogService,
    TripLoadPlacesFeatureService,
    OperationalCentersFeatureService,
    ...OPERATION_CONFIGURATION_PROVIDERS,
    ...TRIP_EVALUATION_PROVIDERS,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'maniobra-page-host',
  },
  imports: [
    ToPageHeaderComponent,
    ToTableComponent,
    ToModuleSkeletonComponent,
    ToButtonComponent,
    ToIconComponent,
    ToInputComponent,
    ToFilterTabsComponent,
    ToSegmentControlComponent,
    TripsNewDrawerComponent,
    TripsDetailDrawerComponent,
    ManiobraRouteMapComponent,
  ],
  templateUrl: './trips-page.component.html',
  styleUrl: './trips-page.component.scss',
})
export class TripsPageComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly tripsApi = inject(TripsApiService);
  protected readonly tripsFeature = inject(TripsFeatureService);
  protected readonly tripsMap = inject(TripsMapService);
  private readonly stateFleet = inject(TripsMapStateFleetService);
  private readonly formCatalog = inject(TripsFormCatalogService);
  private readonly loadPlacesCatalog = inject(TripLoadPlacesFeatureService);
  private readonly operationalCenters = inject(OperationalCentersFeatureService);
  private readonly operationConfigs = inject(OperationConfigurationsFeatureService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly planEntitlements = inject(PlanEntitlementService);
  private readonly opResolver = inject(OperationConfigurationResolverService);
  private readonly mexicoGeo = inject(MexicoGeoStateService);
  private readonly searchField = viewChild<ToInputComponent>('searchField');
  private readonly searchKeepFocus = signal(false);
  protected readonly isMobileViewport = injectIsMobileViewport();

  private mapRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private mapOverlayWasOpen = false;
  private listWasLoading = false;
  /** Evita un segundo GET de lista en el primer tick de `listEpoch`. */
  private listEpochSeen = false;
  /**
   * Hasta resolver tab inicial: 1 GET liviano (limit=1) o caché operativa en memoria.
   * Evita cargar la lista completa si abriremos Ruta.
   */
  protected readonly resolvingDefaultView = signal(true);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.stopMapRefresh();
      this.tripsFeature.dispose();
      this.tripsMap.dispose();
      this.stateFleet.dispose();
      this.formCatalog.dispose();
      this.loadPlacesCatalog.dispose();
      this.operationalCenters.dispose();
      this.operationConfigs.dispose();
    });

    debouncedTrimmedSearchQuery(
      toObservable(this.searchInput),
      TRIPS_SEARCH_DEBOUNCE_MS,
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.searchQuery.set(q));

    effect(() => {
      const mode = this.viewMode();
      const overlayOpen =
        this.newTripOpen() || this.tripsFeature.selectedTripId() != null;

      if (mode !== 'route') {
        this.stopMapRefresh();
        this.stateFleet.clear();
        return;
      }

      if (overlayOpen) {
        this.mapOverlayWasOpen = true;
        this.stopMapRefresh();
        return;
      }

      untracked(() => {
        this.tripsMap.load();
        if (this.mapOverlayWasOpen) {
          this.mapOverlayWasOpen = false;
          this.tripsMap.refreshAfterOverlay();
        }
        this.startMapRefresh();
      });
    });

    effect(() => {
      this.statusFilter();
      this.searchQuery();
      this.pageSize();
      untracked(() => this.pageIndex.set(0));
    });

    effect(() => {
      if (this.resolvingDefaultView()) {
        return;
      }
      if (this.viewMode() !== 'list') {
        return;
      }
      const params = this.listParams();
      untracked(() => this.listRequest.set(params));
    });

    effect(() => {
      this.tripsFeature.listEpoch();
      untracked(() => {
        if (!this.listEpochSeen) {
          this.listEpochSeen = true;
          return;
        }
        if (this.viewMode() === 'list') {
          void this.listResource.reload();
        }
      });
    });

    effect(() => {
      const loading = this.listResource.isLoading();
      this.listResource.value();
      const wasLoading = this.listWasLoading;
      this.listWasLoading = loading;
      if (loading || !this.searchKeepFocus() || !wasLoading) {
        return;
      }
      untracked(() => {
        requestAnimationFrame(() => {
          this.searchField()?.focus();
        });
      });
    });
  }

  readonly newTripOpen = signal(false);
  readonly canWriteTrips = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.TRIPS),
  );

  readonly viewMode = signal<TripsViewMode>('list');
  readonly viewSegmentTabs: readonly ToSegmentTab<TripsViewMode>[] = [
    { id: 'route', label: 'Ruta', icon: 'mapSearch', htmlId: 'maniobra-tab-route' },
    { id: 'list', label: 'Lista', icon: 'list', htmlId: 'maniobra-tab-list' },
  ];

  /** Ruta: skeleton hasta el primer GET /trips/map. */
  readonly routeViewLoading = computed(
    () => !this.tripsMap.loaded() || (this.tripsMap.loading() && !this.tripsMap.hasData()),
  );

  /** Ruta: sin programadas/en curso. */
  readonly routeViewEmpty = computed(
    () =>
      this.tripsMap.loaded() &&
      !this.tripsMap.loading() &&
      !this.tripsMap.hasData() &&
      !this.tripsMap.error(),
  );

  readonly routeViewShowMap = computed(
    () => this.tripsMap.hasData() || this.tripsMap.error(),
  );

  readonly statusFilter = signal<TripsStatusFilter>('all');

  readonly searchInput = model('');
  readonly searchQuery = signal('');
  readonly pageIndex = signal(0);
  readonly pageSize = signal(15);
  readonly pageSizeOptions = [10, 15, 25, 50, 100] as const;

  readonly searchPending = computed(
    () => this.searchInput().trim() !== this.searchQuery(),
  );

  readonly listReloading = computed(
    () => this.listResource.isLoading() && this.listResource.hasValue(),
  );

  readonly listBusy = computed(
    () => this.searchPending() || this.listReloading(),
  );

  readonly listParams = computed((): TripsListParams => {
    const status = this.statusFilter();
    return {
      page: this.pageIndex() + 1,
      limit: this.pageSize(),
      ...(this.searchQuery() ? { q: this.searchQuery() } : {}),
      ...(status !== 'all' ? { status } : {}),
    };
  });

  /**
   * Conserva la última consulta de Lista al alternar con Ruta.
   * Solo se reemplaza al volver a Lista con filtros/página distintos.
   */
  private readonly listRequest = signal<TripsListParams | undefined>(undefined);

  private readonly listResource = resource<TripsListResponse, TripsListParams | undefined>({
    request: () => this.listRequest(),
    loader: async ({ request, abortSignal }): Promise<TripsListResponse> => {
      if (!request) {
        return {
          items: [],
          total: 0,
          page: 1,
          limit: this.pageSize(),
        };
      }
      const params = request;
      const empty: TripsListResponse = {
        items: [],
        total: 0,
        page: params.page ?? 1,
        limit: params.limit ?? 15,
      };
      try {
        return await firstValueFrom(
          this.tripsApi.getTripsPage(params).pipe(
            takeUntil(
              abortSignal.aborted ? of(undefined) : fromEvent(abortSignal, 'abort'),
            ),
          ),
        );
      } catch (err) {
        if (abortSignal.aborted) {
          throw err;
        }
        return empty;
      }
    },
  });

  readonly initialListLoading = computed(
    () => !this.listResource.hasValue() && this.listResource.isLoading(),
  );

  readonly listTotal = computed(() => this.listResource.value()?.total ?? 0);
  readonly listTrips = computed(() => this.listResource.value()?.items ?? []);

  readonly tableRows = computed(() =>
    this.listTrips().map((t) => maniobraListRowFromTrip(t)),
  );

  readonly hasListRows = computed(() => this.tableRows().length > 0);

  readonly showEmptyHint = computed(
    () =>
      !this.initialListLoading() &&
      this.listResource.hasValue() &&
      !this.hasListRows(),
  );

  /** Lista sin filtros: no hay ninguna maniobra en la empresa. */
  readonly showListEmptyNoTrips = computed(
    () =>
      this.showEmptyHint() &&
      !this.searchQuery().trim() &&
      this.statusFilter() === 'all',
  );

  readonly filterTabs: ReadonlyArray<ToFilterTab<TripsStatusFilter>> = [
    { id: 'all', label: 'Todos', icon: 'grid' },
    { id: 'in_transit', label: tripStatusUiLabel('in_transit'), icon: 'truck' },
    { id: 'scheduled', label: tripStatusUiLabel('scheduled'), icon: 'calendar' },
    { id: 'completed', label: tripStatusUiLabel('completed'), icon: 'checkCircle' },
    { id: 'cancelled', label: tripStatusUiLabel('cancelled'), icon: 'cancelCircle' },
  ];

  readonly columns: ToTableColumn[] = [
    { key: 'code', label: 'Código', cell: 'nowrap' },
    { key: 'route', label: 'Ruta' },
    { key: 'clientName', label: 'Cliente' },
    { key: 'operatorName', label: 'Operador' },
    { key: 'unitId', label: 'Unidad', cell: 'muted-badge' },
    { key: 'status', label: 'Estado', cell: 'maniobra-status' },
    { key: 'departureAt', label: 'Salida', cell: 'datetime-stacked' },
    { key: 'completionAt', label: 'Llegada origen', cell: 'datetime-stacked' },
    { key: 'operationType', label: 'Configuración', cell: 'operation-type' },
    { key: 'hasIncident', label: 'Incidente', cell: 'incident-dot' },
  ];

  ngOnInit(): void {
    this.mexicoGeo.preloadMapAssets();
    const tripId = this.route.snapshot.queryParamMap.get('tripId');
    if (tripId?.trim()) {
      this.resolvingDefaultView.set(false);
      this.openTripFromQuery(tripId);
    } else {
      this.bootstrapDefaultView();
    }
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('tripId');
        if (id?.trim()) {
          this.resolvingDefaultView.set(false);
          this.openTripFromQuery(id);
        }
      });
  }

  /**
   * Tab inicial: Lista salvo maniobras programadas/en curso → Ruta.
   * GET /trips/operational-summary (solo COUNT en API).
   */
  private bootstrapDefaultView(): void {
    this.prefetchTripsMapData();
    if (
      this.tripsFeature.trips().some((t) => isOperationalTripStatus(t.status))
    ) {
      this.viewMode.set('route');
      this.resolvingDefaultView.set(false);
      return;
    }
    const companyId = this.session.companyId() ?? '';
    const cached = readTripsOperationalSummaryCache(companyId);
    if (cached != null) {
      this.applyDefaultViewFromOperationalTotal(cached);
      this.resolvingDefaultView.set(false);
      return;
    }
    this.tripsApi
      .getTripsOperationalSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          writeTripsOperationalSummaryCache(companyId, res.total);
          this.applyDefaultViewFromOperationalTotal(res.total);
          this.resolvingDefaultView.set(false);
        },
        error: () => this.resolvingDefaultView.set(false),
      });
  }

  private applyDefaultViewFromOperationalTotal(total: number): void {
    if (total > 0) {
      this.viewMode.set('route');
    }
  }

  /** GET /trips/map en paralelo con el tab inicial (no espera al segmento Ruta). */
  private prefetchTripsMapData(): void {
    this.tripsMap.load();
  }

  onSearchFocusIn(): void {
    this.searchKeepFocus.set(true);
  }

  onSearchFocusOut(ev: FocusEvent): void {
    if (this.listReloading() || this.searchPending()) {
      return;
    }
    const related = ev.relatedTarget;
    const host = ev.currentTarget;
    if (related instanceof Node && host instanceof Node && host.contains(related)) {
      return;
    }
    this.searchKeepFocus.set(false);
  }

  private openTripFromQuery(tripId: string | null): void {
    const id = tripId?.trim();
    if (!id) {
      return;
    }
    this.viewMode.set('list');
    this.tripsFeature.selectTrip(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tripId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  onStatusFilterSelect(value: TripsStatusFilter): void {
    if (value === this.statusFilter()) {
      return;
    }
    this.pageIndex.set(0);
    this.statusFilter.set(value);
  }

  exportFiltered(): void {
    const tableRows = this.tableRows();
    if (tableRows.length === 0) {
      this.toast.show(
        'No hay maniobras para exportar con los filtros actuales.',
        'warning',
      );
      return;
    }
    const operationLabel = (op: unknown, row?: Record<string, unknown>) =>
      this.opResolver.resolveCellDisplay(op, row).label;
    const rows = tableRows.map((tableRow) =>
      maniobraListExportRowFromTableRow(tableRow, operationLabel),
    );
    const status = this.statusFilter();
    const suffix = status === 'all' ? 'todos' : status;
    const csv = buildManiobrasCsv(rows);
    downloadManiobrasCsv(csv, `maniobras_${suffix}.csv`);
    this.toast.show(`Exportadas ${rows.length} maniobras.`, 'success');
  }

  onTripRowClick(row: Record<string, unknown>): void {
    const id = String(row['id'] ?? '');
    if (!id) {
      return;
    }
    this.tripsFeature.selectTrip(id);
  }

  onMapTripSelect(tripId: string): void {
    this.tripsFeature.selectTrip(tripId);
  }

  private startMapRefresh(): void {
    if (this.mapRefreshTimer != null) {
      return;
    }
    this.mapRefreshTimer = setInterval(() => {
      const overlayOpen =
        this.newTripOpen() || this.tripsFeature.selectedTripId() != null;
      if (this.viewMode() === 'route' && !overlayOpen) {
        this.tripsMap.refresh({ silent: true });
      }
    }, 180_000);
  }

  private stopMapRefresh(): void {
    if (this.mapRefreshTimer == null) {
      return;
    }
    clearInterval(this.mapRefreshTimer);
    this.mapRefreshTimer = null;
  }

  onDetailDismiss(): void {
    this.tripsFeature.clearSelection();
  }

  openNewTrip(): void {
    const thisMonth = this.planEntitlements.countTripsInCurrentMonth(
      this.tripsAlreadyLoadedForPlanLimit(),
    );
    if (!this.planEntitlements.canAddTripThisMonth(thisMonth)) {
      this.toast.show(this.planEntitlements.tripLimitMessage(), 'warning');
      return;
    }
    this.operationConfigs.loadOperationConfigurations();
    this.newTripOpen.set(true);
  }

  /** Sin HTTP: lista visible + caché operativa si ya estaba hidratada. */
  private tripsAlreadyLoadedForPlanLimit(): Trip[] {
    const byId = new Map<string, Trip>();
    for (const trip of this.listTrips()) {
      byId.set(trip.id, trip);
    }
    for (const trip of this.tripsFeature.trips()) {
      byId.set(trip.id, trip);
    }
    return [...byId.values()];
  }

  onTripCreated(_trip: Trip): void {
    this.toast.show('Maniobra programada.', 'success');
    this.newTripOpen.set(false);
    invalidateTripsOperationalSummaryCache(this.session.companyId() ?? '');
    void this.listResource.reload();
    if (this.tripsMap.loaded()) {
      this.tripsMap.refresh({ silent: true });
    }
  }
}
