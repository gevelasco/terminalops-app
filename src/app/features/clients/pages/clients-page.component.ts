import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  model,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, firstValueFrom, map } from 'rxjs';
import { ToastService } from '@core/notifications/toast.service';
import { ClientsBalanceOverviewComponent } from '@features/clients/components/clients-balance-overview/clients-balance-overview.component';
import { ClientsDetailDrawerComponent } from '@features/clients/components/clients-detail-drawer/clients-detail-drawer.component';
import { ClientsNewDrawerComponent } from '@features/clients/components/clients-new-drawer/clients-new-drawer.component';
import { DestinationRatesDetailDrawerComponent } from '@features/clients/components/destination-rates-detail-drawer/destination-rates-detail-drawer.component';
import { DestinationRatesMapComponent } from '@features/clients/components/destination-rates-map/destination-rates-map.component';
import { DestinationRatesNewDrawerComponent } from '@features/clients/components/destination-rates-new-drawer/destination-rates-new-drawer.component';
import { ClientsFeatureService } from '@features/clients/services/clients.service';
import { ClientsBalanceContextService } from '@features/clients/services/clients-balance-context.service';
import { DestinationRatesFeatureService } from '@features/clients/services/destination-rates.service';
import { OperationalCentersFeatureService } from '@features/clients/services/operational-centers.service';
import { OPERATION_CONFIGURATION_PROVIDERS } from '@shared/services/operation-configuration.providers';
import { OperationConfigurationsFeatureService } from '@features/clients/services/operation-configurations.service';
import {
  buildClientBalanceOverviewCards,
  clientBalanceOverviewMatchesQuery,
  compareClientBalanceOverviewCards,
} from '@features/clients/utils/client-balance-overview-card.util';
import { downloadDestinationRatesCatalogPdf } from '@features/clients/utils/destination-rates-catalog-pdf';
import { quotationBrandingFromSession } from '@features/clients/utils/destination-rate-quotation-pdf';
import {
  buildDestinationRateStateById,
  filterDestinationRatesByQuery,
} from '@features/clients/utils/destination-rates-map-search';
import type { MexicoStatesGeoJson } from '@features/trips/utils/trips-map-state-activity';
import { SessionService } from '@core/services/state/session';
import { APP_MODULE_CODES } from '@shared/models/app-modules.models';
import { COMMERCIAL_HANDSHAKE_ICON_SRC } from '@shared/constants/commercial-handshake-icon';
import type { Client } from '@shared/models/client.models';
import type { DestinationRate } from '@shared/models/destination-rate.models';
import { normalizeDestinationRateScope } from '@shared/models/destination-rate-scope';
import { ToButtonComponent } from '@shared/ui/to-button/to-button.component';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToPageHeaderComponent } from '@shared/ui/to-page-header/to-page-header.component';
import {
  ToSegmentControlComponent,
  type ToSegmentTab,
} from '@shared/ui/to-segment-control/to-segment-control.component';
import { ToModuleSkeletonComponent } from '@shared/ui/to-module-skeleton/to-module-skeleton.component';

export type ClientsPageTab = 'clients' | 'destination-rates';

const COMERCIAL_TABS = new Set<ClientsPageTab>(['clients', 'destination-rates']);

function resolveComercialTab(raw: string | null | undefined): ClientsPageTab {
  const tab = raw?.trim() as ClientsPageTab | undefined;
  return tab && COMERCIAL_TABS.has(tab) ? tab : 'clients';
}

/** Espera tras dejar de escribir antes de filtrar el listado. */
const CLIENTS_SEARCH_DEBOUNCE_MS = 1000;

@Component({
  selector: 'app-clients-page',
  standalone: true,
  host: {
    class: 'clients-page-host',
  },
  providers: [
    ClientsFeatureService,
    ClientsBalanceContextService,
    DestinationRatesFeatureService,
    OperationalCentersFeatureService,
    ...OPERATION_CONFIGURATION_PROVIDERS,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ToPageHeaderComponent,
    ToInputComponent,
    ToModuleSkeletonComponent,
    ToButtonComponent,
    ToIconComponent,
    ToSegmentControlComponent,
    ClientsNewDrawerComponent,
    ClientsDetailDrawerComponent,
    ClientsBalanceOverviewComponent,
    DestinationRatesNewDrawerComponent,
    DestinationRatesDetailDrawerComponent,
    DestinationRatesMapComponent,
  ],
  templateUrl: './clients-page.component.html',
  styleUrl: './clients-page.component.scss',
})
export class ClientsPageComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  protected readonly clientsFeature = inject(ClientsFeatureService);
  protected readonly ratesFeature = inject(DestinationRatesFeatureService);
  private readonly operationConfigsFeature = inject(
    OperationConfigurationsFeatureService,
  );
  private readonly balanceContext = inject(ClientsBalanceContextService);
  private readonly operationalCenters = inject(OperationalCentersFeatureService);
  private readonly session = inject(SessionService);

  private mexicoGeoJson: MexicoStatesGeoJson | null = null;
  private mexicoGeoLoad: Promise<MexicoStatesGeoJson | null> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clientsFeature.dispose();
      this.ratesFeature.dispose();
      this.operationConfigsFeature.dispose();
      this.operationalCenters.dispose();
      this.balanceContext.dispose();
    });

    toObservable(this.searchInput)
      .pipe(
        debounceTime(CLIENTS_SEARCH_DEBOUNCE_MS),
        map((q) => q.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.searchQuery.set(q));

    effect(() => {
      const items = this.balanceContext.overviewItems();
      untracked(() =>
        this.clientsFeature.applyOverviewRows(
          items.map((item) => ({ id: item.clientId, name: item.name })),
        ),
      );
    });

    effect(() => {
      const id = this.pendingClientId();
      if (!id || this.balanceContext.overviewLoading()) {
        return;
      }
      this.clientsFeature.clients();
      untracked(() => {
        if (this.clientsFeature.selectedClientId() === id) {
          this.pendingClientId.set(null);
          return;
        }
        this.clientsFeature.selectClient(id);
        if (this.clientsFeature.selectedClient()) {
          this.pendingClientId.set(null);
        }
      });
    });

    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.applyComercialTabFromRoute(params.get('comercialTab'));
      });
  }

  private readonly pendingClientId = signal<string | null>(null);

  readonly pageTab = signal<ClientsPageTab>('clients');
  readonly commercialHandshakeIconSrc = COMMERCIAL_HANDSHAKE_ICON_SRC;

  readonly canReadClients = computed(() =>
    this.session.canReadModule(APP_MODULE_CODES.CLIENTS),
  );
  readonly canWriteClients = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.CLIENTS),
  );
  readonly canReadDestinationRates = computed(() =>
    this.session.canReadModule(APP_MODULE_CODES.DESTINATION_RATES),
  );
  readonly canWriteDestinationRates = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.DESTINATION_RATES),
  );

  readonly viewSegmentTabs = computed((): readonly ToSegmentTab<ClientsPageTab>[] => {
    const tabs: ToSegmentTab<ClientsPageTab>[] = [];
    if (this.canReadClients()) {
      tabs.push({
        id: 'clients',
        label: 'Clientes',
        iconImageSrc: COMMERCIAL_HANDSHAKE_ICON_SRC,
        htmlId: 'clients-tab-clients',
      });
    }
    if (this.canReadDestinationRates()) {
      tabs.push({
        id: 'destination-rates',
        label: 'Tarifas',
        icon: 'sell',
        htmlId: 'clients-tab-destination-rates',
      });
    }
    return tabs;
  });

  readonly loading = computed(() => this.balanceContext.overviewLoading());

  readonly searchInput = model('');
  protected readonly searchQuery = signal('');
  readonly ratesExporting = signal(false);

  readonly searchPending = computed(
    () => this.searchInput().trim() !== this.searchQuery(),
  );

  readonly newClientOpen = signal(false);
  readonly newRateOpen = signal(false);

  readonly balanceOverviewCards = computed(() =>
    buildClientBalanceOverviewCards(this.balanceContext.overviewItems()).sort(
      compareClientBalanceOverviewCards,
    ),
  );

  readonly displayedBalanceCards = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const all = this.balanceOverviewCards();
    if (!q) {
      return all;
    }
    return all.filter((card) => clientBalanceOverviewMatchesQuery(card, q));
  });

  readonly hasBalanceCards = computed(
    () => this.displayedBalanceCards().length > 0,
  );

  readonly showClientsEmptyHint = computed(
    () => !this.loading() && !this.hasBalanceCards(),
  );

  ngOnInit(): void {
    // Tab lo aplica el subscribe de paramMap (emite al suscribirse);
    // no repetir con snapshot para no disparar loads doble.
    this.openClientFromQuery(
      this.route.snapshot.queryParamMap.get('clientId'),
      this.route.snapshot.queryParamMap.get('clientTab'),
    );
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.openClientFromQuery(params.get('clientId'), params.get('clientTab'));
      });
  }

  private applyComercialTabFromRoute(rawTab: string | null): void {
    const tab = this.resolveAllowedComercialTab(rawTab);
    if (rawTab != null && rawTab.trim() !== tab) {
      void this.router.navigate(['/comercial', tab], {
        replaceUrl: true,
        queryParamsHandling: 'preserve',
      });
      return;
    }
    if (this.pageTab() === tab) {
      if (tab === 'clients') {
        this.ensureClientsTabLoaded();
      } else {
        this.ensureDestinationRatesTabLoaded();
      }
      return;
    }
    this.pageTab.set(tab);
    this.searchInput.set('');
    this.searchQuery.set('');
    this.clientsFeature.clearSelection();
    this.ratesFeature.clearSelection();
    if (tab === 'clients') {
      this.ensureClientsTabLoaded();
    } else {
      this.ensureDestinationRatesTabLoaded();
    }
  }

  private openClientFromQuery(clientId: string | null, clientTab: string | null): void {
    const id = clientId?.trim();
    if (!id) {
      return;
    }
    const tab = clientTab?.trim();
    if (this.pageTab() !== 'clients') {
      void this.router.navigate(['/comercial/clients'], {
        queryParams: {
          clientId: id,
          ...(tab === 'details' || tab === 'balance' ? { clientTab: tab } : {}),
        },
        replaceUrl: true,
      });
      return;
    }
    this.ensureClientsTabLoaded();
    if (tab === 'details' || tab === 'balance') {
      this.clientsFeature.requestDrawerTab(tab);
    }
    this.pendingClientId.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { clientId: null, clientTab: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private resolveAllowedComercialTab(raw: string | null | undefined): ClientsPageTab {
    const requested = resolveComercialTab(raw);
    if (requested === 'clients' && this.canReadClients()) {
      return 'clients';
    }
    if (requested === 'destination-rates' && this.canReadDestinationRates()) {
      return 'destination-rates';
    }
    if (this.canReadClients()) {
      return 'clients';
    }
    if (this.canReadDestinationRates()) {
      return 'destination-rates';
    }
    return 'clients';
  }

  /** Clientes: un GET de overview para las cards. */
  private ensureClientsTabLoaded(): void {
    if (!this.canReadClients()) {
      return;
    }
    this.balanceContext.ensureOverviewLoaded();
  }

  /** Lazy: listado slim al entrar por primera vez a Tarifas. */
  private ensureDestinationRatesTabLoaded(): void {
    if (!this.canReadDestinationRates()) {
      return;
    }
    this.ratesFeature.loadDestinationRates();
  }

  onPageTabSelect(tab: ClientsPageTab): void {
    if (this.pageTab() === tab) {
      return;
    }
    void this.router.navigate(['/comercial', tab], {
      queryParamsHandling: 'preserve',
    });
  }

  onBalanceCardSelect(clientId: string): void {
    this.openClientDrawer(clientId);
  }

  private openClientDrawer(clientId: string): void {
    this.clientsFeature.selectClient(clientId);
  }

  onClientDetailDismiss(): void {
    this.clientsFeature.clearPendingDrawerTab();
    this.clientsFeature.clearSelection();
  }

  onRateDetailDismiss(): void {
    this.ratesFeature.clearSelection();
  }

  onMapRateSelect(rateId: string): void {
    this.ratesFeature.selectRate(rateId);
  }

  onClientCreated(_c: Client): void {
    this.newClientOpen.set(false);
    this.balanceContext.invalidateBalances();
    this.balanceContext.ensureOverviewLoaded();
  }

  onRateCreated(_r: DestinationRate): void {
    this.newRateOpen.set(false);
  }

  onOpenExistingRate(rate: DestinationRate): void {
    this.newRateOpen.set(false);
    this.ratesFeature.selectRate(rate.id, rate);
  }

  exportRatesCatalog(): void {
    void this.runRatesCatalogExport();
  }

  private async runRatesCatalogExport(): Promise<void> {
    if (this.ratesExporting()) {
      return;
    }
    const allRates = this.ratesFeature.rates();
    if (allRates.length === 0) {
      this.toast.show('No hay tarifas para exportar.', 'warning');
      return;
    }

    this.ratesExporting.set(true);
    try {
      const geo = await this.ensureMexicoGeoJson();
      const stateByAll = buildDestinationRateStateById(allRates, geo);
      const filtered = filterDestinationRatesByQuery(
        allRates,
        this.searchInput(),
        geo,
        stateByAll,
      );
      if (filtered.length === 0) {
        this.toast.show(
          'No hay tarifas para exportar con los filtros actuales.',
          'warning',
        );
        return;
      }

      const stateById = buildDestinationRateStateById(filtered, geo);
      const rateScope = normalizeDestinationRateScope(
        this.session.destinationRateScope(),
      );
      const exported = await downloadDestinationRatesCatalogPdf({
        rates: filtered,
        stateByRateId: stateById,
        scope: rateScope,
        company: quotationBrandingFromSession(this.session),
      });
      if (exported <= 0) {
        this.toast.show(
          'No hay tarifas para exportar con los filtros actuales.',
          'warning',
        );
        return;
      }
      this.toast.show(`Exportadas ${exported} filas de tarifas a PDF.`, 'success');
    } catch {
      this.toast.show('No se pudo exportar el catálogo de tarifas.', 'error');
    } finally {
      this.ratesExporting.set(false);
    }
  }

  private async ensureMexicoGeoJson(): Promise<MexicoStatesGeoJson | null> {
    if (this.mexicoGeoJson) {
      return this.mexicoGeoJson;
    }
    if (!this.mexicoGeoLoad) {
      this.mexicoGeoLoad = firstValueFrom(
        this.http.get<MexicoStatesGeoJson>('/geo/mexico-states.json'),
      )
        .then((geo) => {
          this.mexicoGeoJson = geo;
          return geo;
        })
        .catch(() => null);
    }
    return this.mexicoGeoLoad;
  }
}
