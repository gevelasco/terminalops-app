import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  finalize,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  tap,
  type Observable,
} from 'rxjs';
import { GeoApiService } from '@core/services/api/geo';
import { ToastService } from '@core/notifications/toast.service';
import { type PatchCompanyOperationalSettings } from '@core/services/api/companies';
import { SessionService } from '@core/services/state/session';
import { formatOperationalSettingChangedAt } from '@core/services/state/user-preferences';
import { parseMexicanCityMunicipalityLine } from '@features/clients/utils/destination-rate-state-resolve.util';
import {
  cityMunicipalityLineFromSettlement,
  findMxPostalSettlementByHints,
  formatSettlementOptionLabel,
  mxAdminTerritoryMatches,
  type MxAdminTerritoryHint,
  geocodeQueryFromSettlement,
  localityKey,
  municipalityFromSepomexSettlements,
  normalizeMxPostalCodeDigits,
} from '@features/trips/utils/mx-postal-settlement';
import {
  MexicoPostalCodeService,
  type MxPostalSettlement,
} from '@shared/services/mexico-postal-code.service';
import {
  PhotonPlaceSearchService,
  extractMxPostalCodeFromAddressText,
  parseLatLonSearchQuery,
  settlementHintFromPlaceLabel,
  settlementMatchHintsFromPlace,
  type PhotonMexicanAdminLabels,
  type PlaceSuggestion,
} from '@shared/services/photon-place-search.service';
import { haversineKm } from '@shared/services/lat-lon';
import { installAutocompleteOutsideDismiss } from '@shared/ui/autocomplete-outside-dismiss';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToSelectComponent } from '@shared/ui/to-select/to-select.component';

const OPERATIONAL_CENTER_TOOLTIP =
  'Ubicación base de la empresa para referencia operativa y cálculos de distancia.';

let operationalCenterAddressSearchSeq = 0;

/** Máx. distancia CP/colonia ↔ coordenadas buscadas para auto-elegir SEPOMex. */
const MAX_SEPOMEX_COORD_DISTANCE_KM = 15;

function filterSepomexBundlesByAdmin(
  bundles: { cp: string; rows: MxPostalSettlement[] }[],
  admin: MxAdminTerritoryHint | null | undefined,
): { cp: string; rows: MxPostalSettlement[] }[] {
  if (!admin?.municipality?.trim() && !admin?.state?.trim()) {
    return bundles;
  }
  return bundles
    .map((bundle) => ({
      cp: bundle.cp,
      rows: bundle.rows.filter((r) => mxAdminTerritoryMatches(r, admin)),
    }))
    .filter((bundle) => bundle.rows.length > 0);
}

function uniqueCpCandidatesFromPlace(place: PlaceSuggestion): string[] {
  const list = [
    ...(place.postcodeCandidates ?? []),
    normalizeMxPostalCodeDigits(place.postcode ?? ''),
    extractMxPostalCodeFromAddressText(place.label),
  ].filter((cp) => cp.length === 5);
  return [...new Set(list)];
}

function latLonToTileFloat(lat: number, lon: number, zoom: number): {
  x: number;
  y: number;
  fx: number;
  fy: number;
} {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    x: Math.floor(x),
    y: Math.floor(y),
    fx: x - Math.floor(x),
    fy: y - Math.floor(y),
  };
}

function osmTileUrlForTile(zoom: number, x: number, y: number): string {
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

@Component({
  selector: 'app-profile-drawer-operation-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ToIconComponent, ToInputComponent, ToSelectComponent],
  templateUrl: './profile-drawer-operation-tab.component.html',
  styleUrls: [
    '../../../features/fleet/components/fleet-drawer.shared.scss',
    '../../../features/fleet/components/styles/fleet-drawer-unit-sec.shared.scss',
    './profile-drawer-operation-tab.component.scss',
    './profile-drawer.component.scss',
  ],
})
export class ProfileDrawerOperationTabComponent {
  /** Oculta título y meta cuando el padre provee el encabezado de la tarjeta. */
  readonly hideEmbedHead = input(false);
  /** Más aire entre campos y mapa (configuración → Controles). */
  readonly spaciousLayout = input(false);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly sepomex = inject(MexicoPostalCodeService);
  private readonly photon = inject(PhotonPlaceSearchService);
  private readonly geoApi = inject(GeoApiService);

  /** Guardado unificado desde configuración → Controles. */
  readonly externalSaving = input(false);

  readonly fieldsDisabled = computed(
    () => this.externalSaving() || this.centerCpLoading(),
  );

  readonly centerCp = model('');
  readonly centerName = model('');
  readonly centerLocalityKey = model('');
  readonly centerSettlements = signal<MxPostalSettlement[]>([]);
  readonly centerCpLoading = signal(false);
  readonly centerLatitude = signal<number | null>(null);
  readonly centerLongitude = signal<number | null>(null);

  /** Centro operativo: el usuario está editando CP (muestra select SEPOMex). */
  readonly centerCpEditing = signal(false);
  /** Evita geocodificar mientras se muestran coords guardadas en sesión. */
  private readonly centerCoordsFromDb = signal(false);
  /** Coordenadas fijadas por búsqueda de dirección / lat-lon (no mover al elegir colonia). */
  private readonly centerCoordsPinnedFromPick = signal(false);
  /** Municipio/estado Photon cuando aún no hay fila SEPOMex seleccionada. */
  private readonly centerPhotonAdmin = signal<PhotonMexicanAdminLabels | null>(null);

  /** CP en curso: `switchMap` cancela consultas SEPOMex anteriores. */
  private readonly cpLookupRequest$ = new Subject<string>();
  /** Localidad elegida: `switchMap` cancela geocodificación Photon anterior. */
  private readonly geocodeRequest$ = new Subject<void>();
  private readonly addressSearchQuery$ = new Subject<string>();
  private readonly pendingSettlementMatchHints = signal<string[]>([]);

  readonly addressSearchText = signal('');
  readonly addressSearchOpen = signal(false);
  readonly addressSearchLoading = signal(false);
  readonly addressSearchResults = signal<PlaceSuggestion[]>([]);
  readonly addressSearchInputId = `op-center-address-${++operationalCenterAddressSearchSeq}`;
  readonly addressSearchListId = `${this.addressSearchInputId}-list`;

  readonly centerLocalityOptions = computed(() =>
    this.centerSettlements().map((s) => ({
      value: localityKey(s),
      label: formatSettlementOptionLabel(s),
    })),
  );

  readonly operationalCenterTooltip = OPERATIONAL_CENTER_TOOLTIP;

  readonly centerMunicipalityDisplay = computed(() =>
    this.resolveCenterMunicipalityDisplay(),
  );

  readonly centerStateDisplay = computed(() => this.resolveCenterStateDisplay());

  operationalCenterStatusLabel(): string {
    const configured = !!this.session.operationalCenterPostalCode()?.trim();
    const at = formatOperationalSettingChangedAt(
      this.session.operationalCenterChangedAt() ?? '',
    );
    if (!configured) {
      return 'Sin ubicación configurada';
    }
    if (at === '—') {
      return 'Ubicación configurada';
    }
    return `Actualizado el ${at}`;
  }

  readonly centerLocalityLabel = computed(() => {
    const key = this.centerLocalityKey().trim();
    const rows = this.centerSettlements();
    if (key && rows.length > 0) {
      const row = rows.find((s) => localityKey(s) === key);
      if (row) {
        return formatSettlementOptionLabel(row);
      }
    }
    return this.session.operationalCenterLocality()?.trim() ?? '';
  });

  readonly centerLatDisplay = computed(() => this.formatCoord(this.centerLatitude()));
  readonly centerLonDisplay = computed(() => this.formatCoord(this.centerLongitude()));

  readonly centerMapCoords = computed((): { lat: number; lon: number } | null => {
    const lat = this.centerLatitude();
    const lon = this.centerLongitude();
    if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null;
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return null;
    }
    return { lat, lon };
  });

  /** Tira horizontal de 3 teselas OSM (ancho completo) + pin alineado a lat/lon. */
  readonly centerMapPreview = computed(() => {
    const coords = this.centerMapCoords();
    if (!coords) {
      return null;
    }
    const zoom = 14;
    const tile = latLonToTileFloat(coords.lat, coords.lon, zoom);
    const tileUrls = [-1, 0, 1].map((dx) =>
      osmTileUrlForTile(zoom, tile.x + dx, tile.y),
    );
    const pinLeftPercent = ((1 + tile.fx) / 3) * 100;
    const pinTopPercent = tile.fy * 100;
    return { tileUrls, pinLeftPercent, pinTopPercent };
  });

  readonly centerMapExternalUrl = computed((): string | null => {
    const coords = this.centerMapCoords();
    if (!coords) {
      return null;
    }
    const lat = coords.lat.toFixed(6);
    const lon = coords.lon.toFixed(6);
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=14/${lat}/${lon}`;
  });

  constructor() {
    this.loadDraftFromSession();
    this.bindCpLookupPipeline();
    this.bindGeocodePipeline();
    this.bindAddressSearchPipeline();
    installAutocompleteOutsideDismiss(
      this.host,
      () => this.addressSearchOpen(),
      () => this.addressSearchOpen.set(false),
      this.destroyRef,
    );
  }

  onAddressSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.addressSearchText.set(value);
    const q = value.trim();
    if (q.length < 3 && !parseLatLonSearchQuery(q)) {
      this.addressSearchResults.set([]);
      this.addressSearchOpen.set(false);
      this.addressSearchLoading.set(false);
      return;
    }
    this.addressSearchQuery$.next(q);
  }

  onAddressSearchFocus(): void {
    if (this.addressSearchResults().length > 0) {
      this.addressSearchOpen.set(true);
    }
  }

  onPickAddress(place: PlaceSuggestion, event: Event): void {
    event.preventDefault();
    if (this.fieldsDisabled()) {
      return;
    }
    this.addressSearchText.set(place.label);
    this.addressSearchResults.set([]);
    this.addressSearchOpen.set(false);
    this.centerCoordsFromDb.set(false);
    this.centerCoordsPinnedFromPick.set(true);
    this.centerLatitude.set(place.lat);
    this.centerLongitude.set(place.lon);
    const hints = settlementMatchHintsFromPlace(place);
    const cpCandidates = uniqueCpCandidatesFromPlace(place);
    this.pendingSettlementMatchHints.set(hints);
    this.centerCpEditing.set(true);
    this.centerLocalityKey.set('');
    this.centerCpLoading.set(true);
    this.resolveSepomexByCpCandidates(place.lat, place.lon, cpCandidates, hints)
      .pipe(
        take(1),
        finalize(() => this.centerCpLoading.set(false)),
      )
      .subscribe((resolved) => {
        if (resolved) {
          this.centerCp.set(resolved.cp);
          this.centerSettlements.set(resolved.rows);
          this.centerLocalityKey.set(localityKey(resolved.matched));
          this.toast.show(
            `CP ${resolved.cp} y colonia «${resolved.matched.settlement}» según las coordenadas.`,
            'success',
          );
          return;
        }
        if (cpCandidates.length > 0) {
          this.centerCp.set(cpCandidates[0]!);
          this.cpLookupRequest$.next(cpCandidates[0]!);
          this.toast.show(
            'Coordenadas aplicadas. Revisa el código postal y elige la colonia correcta en la lista.',
            'warning',
          );
          return;
        }
        this.toast.show(
          'Coordenadas aplicadas. Ingresa el código postal (ej. 28219) y elige la localidad.',
          'warning',
        );
      });
  }

  private bindAddressSearchPipeline(): void {
    this.addressSearchQuery$
      .pipe(
        debounceTime(280),
        distinctUntilChanged(),
        filter((q) => q.trim().length >= 3 || parseLatLonSearchQuery(q.trim()) !== null),
        switchMap((q) => {
          this.addressSearchLoading.set(true);
          return this.photon.searchMexicanAddress(q);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list) => {
          this.addressSearchResults.set(list);
          this.addressSearchLoading.set(false);
          this.addressSearchOpen.set(list.length > 0);
        },
        error: () => {
          this.addressSearchResults.set([]);
          this.addressSearchLoading.set(false);
        },
      });
  }

  onCenterCpSearch(): void {
    if (this.externalSaving() || this.centerCpLoading()) {
      return;
    }
    const digits = normalizeMxPostalCodeDigits(this.centerCp());
    if (digits !== this.centerCp()) {
      this.centerCp.set(digits);
    }
    if (digits.length === 0) {
      this.clearCenterCpFields();
      return;
    }
    if (digits.length !== 5) {
      this.toast.show('El código postal debe tener 5 dígitos.', 'warning');
      return;
    }
    const savedCp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    if (digits === savedCp) {
      return;
    }
    this.centerCpEditing.set(true);
    this.centerCoordsFromDb.set(false);
    this.centerCoordsPinnedFromPick.set(false);
    this.centerPhotonAdmin.set(null);
    this.centerLocalityKey.set('');
    this.centerLatitude.set(null);
    this.centerLongitude.set(null);
    this.cpLookupRequest$.next(digits);
  }

  onCenterLocalityChange(value: string): void {
    this.centerLocalityKey.set(value);
    this.centerCoordsFromDb.set(false);
    if (!this.centerCoordsPinnedFromPick()) {
      this.requestGeocodeForSelectedSettlement();
    }
  }

  collectOperationPatch(): PatchCompanyOperationalSettings | null {
    return this.buildOperationPatch();
  }

  operationPatchError(patch: PatchCompanyOperationalSettings): string | null {
    return this.validateLocationPatch(patch);
  }

  reloadOperationFromSession(): void {
    this.loadDraftFromSession();
  }

  private buildOperationPatch(): PatchCompanyOperationalSettings | null {
    const patch: PatchCompanyOperationalSettings = {};
    const draftName = this.centerName().trim() || 'Centro Principal';
    if (draftName !== this.savedCenterName()) {
      patch.operationalCenterName = draftName;
    }

    const ctx = this.resolveCenterLocationDraft();
    const savedCp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    if (ctx.cpDigits.length === 5 && ctx.cpDigits !== savedCp) {
      patch.operationalCenterPostalCode = ctx.cpDigits;
    }

    const savedLocality = this.session.operationalCenterLocality()?.trim() ?? '';
    const draftLocality =
      ctx.settlement?.settlement ?? (ctx.useSavedCenter ? savedLocality : '');
    if (draftLocality.length > 0 && draftLocality !== savedLocality) {
      patch.operationalCenterLocality = draftLocality;
    }

    const savedCity = this.session.operationalCenterCityMunicipality()?.trim() ?? '';
    const draftCity = ctx.settlement
      ? cityMunicipalityLineFromSettlement(ctx.settlement)
      : ctx.useSavedCenter
        ? savedCity
        : '';
    if (draftCity.length > 0 && draftCity !== savedCity) {
      patch.operationalCenterCityMunicipality = draftCity;
    }

    const savedCons = this.session.operationalCenterSettlementConsId()?.trim() ?? '';
    const draftCons =
      ctx.settlement?.settlementConsId ?? (ctx.useSavedCenter ? savedCons : '');
    if (draftCons.length > 0 && draftCons !== savedCons) {
      patch.operationalCenterSettlementConsId = draftCons;
    }

    const savedLat = this.session.operationalCenterLatitude();
    const savedLon = this.session.operationalCenterLongitude();
    if (ctx.lat != null && ctx.lat !== savedLat) {
      patch.operationalCenterLatitude = ctx.lat;
    }
    if (ctx.lon != null && ctx.lon !== savedLon) {
      patch.operationalCenterLongitude = ctx.lon;
    }

    return Object.keys(patch).length > 0 ? patch : null;
  }

  private validateLocationPatch(patch: PatchCompanyOperationalSettings): string | null {
    const touchesCpOrLocality =
      patch.operationalCenterPostalCode !== undefined ||
      patch.operationalCenterLocality !== undefined ||
      patch.operationalCenterSettlementConsId !== undefined;
    if (!touchesCpOrLocality) {
      return null;
    }

    const ctx = this.resolveCenterLocationDraft();

    if (ctx.cpDigits.length === 5 && !ctx.localityKeyVal && !ctx.useSavedCenter) {
      return 'Elige la localidad del centro operativo.';
    }
    if (
      ctx.cpDigits.length === 5 &&
      ctx.localityKeyVal &&
      ctx.settlement == null &&
      !ctx.useSavedCenter
    ) {
      return 'La localidad del centro operativo no es válida.';
    }

    const hasCoords = ctx.lat != null && ctx.lon != null;
    if (
      ctx.cpDigits.length === 5 &&
      (ctx.localityKeyVal || ctx.useSavedCenter) &&
      !hasCoords
    ) {
      return 'Espera a que se obtengan las coordenadas del centro operativo o revisa el CP.';
    }

    return null;
  }

  private resolveCenterLocationDraft(): {
    cpDigits: string;
    localityKeyVal: string;
    settlement: MxPostalSettlement | undefined;
    useSavedCenter: boolean;
    lat: number | null;
    lon: number | null;
  } {
    const cpDigits = normalizeMxPostalCodeDigits(this.centerCp());
    const localityKeyVal = this.centerLocalityKey().trim();
    const settlement = this.centerSettlements().find(
      (s) => localityKey(s) === localityKeyVal,
    );
    const savedCp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    const useSavedCenter =
      cpDigits.length === 5 &&
      cpDigits === savedCp &&
      !localityKeyVal &&
      !!this.session.operationalCenterLocality()?.trim();
    return {
      cpDigits,
      localityKeyVal,
      settlement,
      useSavedCenter,
      lat: this.centerLatitude(),
      lon: this.centerLongitude(),
    };
  }

  private locationSectionDirty(): boolean {
    const savedCp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    const cpDigits = normalizeMxPostalCodeDigits(this.centerCp());
    if (cpDigits !== savedCp) {
      return true;
    }
    if (this.centerCpEditing()) {
      return true;
    }
    const savedLocKey = this.savedLocalityKey();
    if (this.centerLocalityKey().trim() !== savedLocKey) {
      return true;
    }
    const savedLat = this.session.operationalCenterLatitude();
    const savedLon = this.session.operationalCenterLongitude();
    const lat = this.centerLatitude();
    const lon = this.centerLongitude();
    if (lat !== savedLat || lon !== savedLon) {
      return true;
    }
    return false;
  }

  private savedCenterName(): string {
    return this.session.operationalCenterName()?.trim() || 'Centro Principal';
  }

  private savedLocalityKey(): string {
    return (
      this.session.operationalCenterSettlementConsId()?.trim() ||
      this.buildLocalityKeyFromSession()
    );
  }

  private loadDraftFromSession(): void {
    const cp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    this.centerCp.set(cp);
    this.centerName.set(this.savedCenterName());
    const savedLat = this.session.operationalCenterLatitude();
    const savedLon = this.session.operationalCenterLongitude();
    this.centerLocalityKey.set(this.savedLocalityKey());
    this.centerLatitude.set(savedLat);
    this.centerLongitude.set(savedLon);
    this.centerCoordsFromDb.set(
      cp.length === 5 &&
        savedLat != null &&
        savedLon != null &&
        !!this.session.operationalCenterLocality()?.trim(),
    );
    this.centerCpEditing.set(false);
    this.centerCoordsPinnedFromPick.set(false);
    this.centerPhotonAdmin.set(null);
    this.centerSettlements.set([]);
  }

  private bindCpLookupPipeline(): void {
    this.cpLookupRequest$
      .pipe(
        switchMap((cpDigits) => {
          this.centerCpLoading.set(true);
          return this.sepomex.lookupByPostalCode(cpDigits).pipe(
            catchError(() => of([] as MxPostalSettlement[])),
            finalize(() => this.centerCpLoading.set(false)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => {
        this.centerSettlements.set(rows);
        const matchHints = [...this.pendingSettlementMatchHints()];
        const fromSearchLabel = settlementHintFromPlaceLabel(this.addressSearchText());
        if (fromSearchLabel) {
          matchHints.push(fromSearchLabel);
        }
        this.pendingSettlementMatchHints.set([]);
        const hadCoords =
          this.centerLatitude() != null && this.centerLongitude() != null;
        if (rows.length === 0) {
          this.centerLocalityKey.set('');
          if (!hadCoords) {
            this.centerLatitude.set(null);
            this.centerLongitude.set(null);
          }
          this.centerCoordsFromDb.set(false);
          this.toast.show('Código postal no encontrado.', 'warning');
          return;
        }
        const admin = this.centerPhotonAdmin();
        const territoryRows = admin
          ? rows.filter((r) => mxAdminTerritoryMatches(r, admin))
          : rows;
        const matched =
          findMxPostalSettlementByHints(territoryRows, matchHints, admin) ??
          (territoryRows.length === 1 ? territoryRows[0] : undefined);
        if (matched) {
          this.centerLocalityKey.set(localityKey(matched));
          if (hadCoords) {
            this.centerCoordsPinnedFromPick.set(true);
          }
          return;
        }
        if (hadCoords && matchHints.length > 0) {
          const lat = this.centerLatitude();
          const lon = this.centerLongitude();
          if (lat != null && lon != null) {
            this.reconcileSepomexForPickedCoords(lat, lon, matchHints, admin)
              .pipe(take(1))
              .subscribe((resolved) => {
                if (!resolved) {
                  return;
                }
                this.centerCp.set(resolved.cp);
                this.centerSettlements.set(resolved.rows);
                this.centerLocalityKey.set(localityKey(resolved.matched));
                this.centerCoordsPinnedFromPick.set(true);
                this.toast.show(
                  `Código postal ${resolved.cp} y colonia «${resolved.matched.settlement}» según la ubicación buscada.`,
                  'success',
                );
              });
          }
        }
        this.centerLocalityKey.set('');
        if (!hadCoords) {
          this.centerLatitude.set(null);
          this.centerLongitude.set(null);
        }
        this.centerCoordsFromDb.set(false);
      });
  }

  private resolveSepomexByCpCandidates(
    lat: number,
    lon: number,
    cpCandidates: string[],
    hints: string[],
  ): Observable<{
    cp: string;
    rows: MxPostalSettlement[];
    matched: MxPostalSettlement;
  } | null> {
    const uniqueCps = [...new Set(cpCandidates.filter((cp) => cp.length === 5))];
    const loadBundles = (cps: string[]) =>
      cps.length === 0
        ? of([] as { cp: string; rows: MxPostalSettlement[] }[])
        : forkJoin(
            cps.map((cp) =>
              this.sepomex
                .lookupByPostalCode(cp)
                .pipe(map((rows) => ({ cp, rows }))),
            ),
          );

    return this.photon.reverseMexicanAdminLabels(lat, lon).pipe(
      tap((admin) => this.centerPhotonAdmin.set(admin)),
      switchMap((admin) =>
        loadBundles(uniqueCps).pipe(
          map((bundles) => filterSepomexBundlesByAdmin(bundles, admin)),
          switchMap((bundles) =>
            this.pickSepomexFromBundles(lat, lon, bundles, hints, admin),
          ),
          switchMap((picked) => {
            if (picked) {
              return of(picked);
            }
            return this.reconcileSepomexForPickedCoords(lat, lon, hints, admin);
          }),
        ),
      ),
    );
  }

  private pickSepomexFromBundles(
    lat: number,
    lon: number,
    bundles: { cp: string; rows: MxPostalSettlement[] }[],
    hints: string[],
    admin: MxAdminTerritoryHint | null | undefined,
  ): Observable<{
    cp: string;
    rows: MxPostalSettlement[];
    matched: MxPostalSettlement;
  } | null> {
    for (const { cp, rows } of bundles) {
      const matched = findMxPostalSettlementByHints(rows, hints, admin);
      if (matched) {
        return of({ cp, rows, matched });
      }
    }
    if (bundles.length === 0) {
      return of(null);
    }
    return this.pickClosestSepomexSettlement(lat, lon, bundles, admin);
  }

  private pickClosestSepomexSettlement(
    lat: number,
    lon: number,
    bundles: { cp: string; rows: MxPostalSettlement[] }[],
    admin: MxAdminTerritoryHint | null | undefined,
  ): Observable<{
    cp: string;
    rows: MxPostalSettlement[];
    matched: MxPostalSettlement;
  } | null> {
    const target = { lat, lon };
    const candidates: {
      cp: string;
      rows: MxPostalSettlement[];
      row: MxPostalSettlement;
    }[] = [];
    for (const bundle of bundles) {
      for (const row of bundle.rows) {
        if (!mxAdminTerritoryMatches(row, admin)) {
          continue;
        }
        candidates.push({ cp: bundle.cp, rows: bundle.rows, row });
      }
    }
    if (candidates.length === 0) {
      return of(null);
    }
    const limited = candidates.slice(0, 36);
    return forkJoin(
      limited.map(({ cp, rows, row }) =>
        this.geoApi
          .settlementCoordinates({
            postalCode: row.postalCode,
            settlement: row.settlement,
            municipality: row.municipality,
            state: row.state,
          })
          .pipe(
            map((coords) => ({
              cp,
              rows,
              row,
              distKm: coords ? haversineKm(target, coords) : Number.POSITIVE_INFINITY,
            })),
          ),
      ),
    ).pipe(
      map((results) => {
        const best = results
          .filter((r) => r.distKm <= MAX_SEPOMEX_COORD_DISTANCE_KM)
          .sort((a, b) => a.distKm - b.distKm)[0];
        if (!best) {
          return null;
        }
        return { cp: best.cp, rows: best.rows, matched: best.row };
      }),
    );
  }

  /**
   * Photon a veces devuelve un CP distinto al SEPOMex de la colonia (p. ej. carretera vs El Colomo).
   */
  private reconcileSepomexForPickedCoords(
    lat: number,
    lon: number,
    hints: string[],
    admin: MxAdminTerritoryHint | null | undefined,
  ): Observable<{
    cp: string;
    rows: MxPostalSettlement[];
    matched: MxPostalSettlement;
  } | null> {
    const territoryAdmin = admin ?? this.centerPhotonAdmin();
    return of(territoryAdmin).pipe(
      switchMap((adminLabels) => {
        const hintQueries = hints
          .map((h) => h.trim())
          .filter((h) => h.length > 0)
          .slice(0, 4);
        if (hintQueries.length === 0 && !adminLabels?.municipality) {
          return of(null);
        }
        const queries =
          hintQueries.length > 0
            ? hintQueries.map((hint) =>
                [hint, adminLabels?.municipality, adminLabels?.state, 'México']
                  .filter((part) => !!part && part.trim().length > 0)
                  .join(', '),
              )
            : [
                [adminLabels?.municipality, adminLabels?.state, 'México']
                  .filter(Boolean)
                  .join(', '),
              ];
        return forkJoin(
          queries.map((q) => this.photon.searchMexicanAddress(q)),
        ).pipe(
          switchMap((resultLists) => {
            const cpCandidates = [
              ...new Set(
                resultLists
                  .flat()
                  .flatMap((p) => [
                    ...(p.postcodeCandidates ?? []),
                    normalizeMxPostalCodeDigits(p.postcode ?? ''),
                  ])
                  .filter((cp) => cp.length === 5),
              ),
            ];
            if (cpCandidates.length === 0) {
              return of(null);
            }
            return forkJoin(
              cpCandidates.map((cp) =>
                this.sepomex
                  .lookupByPostalCode(cp)
                  .pipe(map((sepRows) => ({ cp, rows: sepRows }))),
              ),
            ).pipe(
              map((bundles) => filterSepomexBundlesByAdmin(bundles, adminLabels)),
              switchMap((bundles) =>
                this.pickSepomexFromBundles(lat, lon, bundles, hints, adminLabels),
              ),
            );
          }),
        );
      }),
      catchError(() => of(null)),
    );
  }

  private bindGeocodePipeline(): void {
    this.geocodeRequest$
      .pipe(
        switchMap(() => {
          if (this.centerCoordsFromDb() || this.centerCoordsPinnedFromPick()) {
            return EMPTY;
          }
          const cp = normalizeMxPostalCodeDigits(this.centerCp());
          const key = this.centerLocalityKey().trim();
          const settlement =
            key && this.centerSettlements().length > 0
              ? (this.centerSettlements().find((r) => localityKey(r) === key) ?? null)
              : null;
          if (!settlement || cp.length !== 5) {
            return EMPTY;
          }
          return this.photon
            .firstCoordinatesForMexicanSepomex(
              geocodeQueryFromSettlement(settlement, cp),
              {
                state: settlement.state,
                municipality: settlement.municipality,
                settlement: settlement.settlement,
              },
            )
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((coords) => {
        this.centerLatitude.set(coords?.lat ?? null);
        this.centerLongitude.set(coords?.lon ?? null);
      });
  }

  private requestGeocodeForSelectedSettlement(): void {
    if (this.centerCoordsFromDb() || this.centerCoordsPinnedFromPick()) {
      return;
    }
    this.geocodeRequest$.next();
  }

  private clearCenterCpFields(): void {
    this.centerSettlements.set([]);
    this.centerLocalityKey.set('');
    this.centerLatitude.set(null);
    this.centerLongitude.set(null);
    this.centerCoordsFromDb.set(false);
    this.centerCoordsPinnedFromPick.set(false);
    this.centerPhotonAdmin.set(null);
    this.centerCpEditing.set(false);
  }

  private buildLocalityKeyFromSession(): string {
    const cp = this.session.operationalCenterPostalCode()?.trim() ?? '';
    const loc = this.session.operationalCenterLocality()?.trim() ?? '';
    const muni =
      this.session.operationalCenterCityMunicipality()?.split(',')[0]?.trim() ?? '';
    if (!cp || !loc) {
      return '';
    }
    return `${cp}|${loc}|${muni}`;
  }

  private formatCoord(n: number | null): string {
    if (n == null || !Number.isFinite(n)) {
      return '—';
    }
    return new Intl.NumberFormat('es-MX', {
      maximumFractionDigits: 6,
      minimumFractionDigits: 0,
    }).format(n);
  }

  private selectedSettlementRow(): MxPostalSettlement | undefined {
    const rows = this.centerSettlements();
    if (rows.length === 0) {
      return undefined;
    }
    const key = this.centerLocalityKey().trim();
    if (!key) {
      return undefined;
    }
    return rows.find((s) => localityKey(s) === key);
  }

  private resolveCenterMunicipalityDisplay(): string {
    const row = this.selectedSettlementRow();
    if (row) {
      const fromLoc = municipalityFromSepomexSettlements(
        this.centerSettlements(),
        row.settlement,
      );
      if (fromLoc) {
        return fromLoc;
      }
      return (row.municipality.trim() || row.city.trim()) || '—';
    }
    const fromPhoton = this.centerPhotonAdmin()?.municipality?.trim();
    if (fromPhoton) {
      return fromPhoton;
    }
    const saved = this.session.operationalCenterCityMunicipality()?.trim() ?? '';
    if (!saved) {
      return '—';
    }
    const { municipality } = parseMexicanCityMunicipalityLine(saved);
    return municipality || '—';
  }

  private resolveCenterStateDisplay(): string {
    const row = this.selectedSettlementRow();
    if (row?.state.trim()) {
      return row.state.trim();
    }
    const fromPhoton = this.centerPhotonAdmin()?.state?.trim();
    if (fromPhoton) {
      return fromPhoton;
    }
    const saved = this.session.operationalCenterCityMunicipality()?.trim() ?? '';
    if (!saved) {
      return '—';
    }
    const { state } = parseMexicanCityMunicipalityLine(saved);
    return state || '—';
  }
}
