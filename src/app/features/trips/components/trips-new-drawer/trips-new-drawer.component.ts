import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  model,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  formatManeuverEquipmentLabel,
  unitHitchedEquipment,
  unitMatchesManeuverAssignment,
} from '@features/trips/utils/assignable-fleet-for-maneuver';
import { unitCanHitchEquipment } from '@shared/utils/fleet/equipment-hitch-assignment';
import {
  fleetComplianceIconsForEquipment,
  fleetComplianceIconsForUnit,
} from '@features/fleet/utils/fleet-compliance-icons.util';
import { ToastService } from '@core/notifications/toast.service';
import { SessionService } from '@core/services/state/session';
import { PlanEntitlementService } from '@shared/billing/plan-entitlement.service';
import type { CreateTripPayload } from '@shared/models/api/api-trips.model';
import { trackFileEntry } from '@features/fleet/utils/list-trackers';
import { dateTimeLocalValueToIso } from '@features/trips/utils/datetime-local';
import {
  maneuverScheduleAssignmentConflictMessage,
  maneuverScheduleAssignmentConflicts,
  tripScheduleWindowFromPlannedIso,
} from '@features/trips/utils/trip-schedule-overlap.util';
import {
  isHistoricalManeuverAssignment,
  isPlannedScheduleValid,
  loadDateDepartureIssue,
  plannedScheduleArrivalOrderIssue,
  plannedScheduleCompletionDepartureOrderIssue,
  plannedScheduleCompletionOrderIssue,
  plannedScheduleOrderToastMessage,
} from '@features/trips/utils/planned-schedule-validation';
import {
  cityMunicipalityLineFromSettlement,
  formatLocationLabelFromSettlement,
  formatSettlementOptionLabel,
  geocodeQueryFromSettlement,
  localityKey,
  normalizeMxPostalCodeDigits,
} from '@features/trips/utils/mx-postal-settlement';
import {
  formatRouteKmEsMx,
  formatRouteKmInputValue,
  parseRouteKmOneWayInput,
} from '@features/trips/utils/maniobra-route-display';
import { tripOperationalKm } from '@features/trips/utils/trip-operational-km';
import { operatorLicenseExpiresLabelFromIso } from '@features/trips/utils/operator-license-display';
import { TripsFormCatalogService } from '@features/trips/services/trips-form-catalog.service';
import { TripLoadPlacesFeatureService } from '@features/trips/services/trip-load-places.service';
import {
  parseNonNegativeNumber,
  stripGroupedNumberInput,
} from '@features/trips/utils/parse-non-negative';
import {
  buildRouteEndpointPrefillResult,
  destinationPrefillFromClient,
  destinationPrefillFromDelivery,
  originPrefillFromOperationalCenter,
  routeEndpointFingerprint,
  type TripRouteEndpointPrefill,
} from '@features/trips/utils/trips-new-drawer-route-prefill';
import { suggestedDriveTimeHoursLabelFromRouteKm } from '@features/clients/utils/destination-rate-drive-time.util';
import {
  buildTripsNewDrawerSubmitResult,
  parseTripsNewDrawerCreditDays,
  isPlannedCompletionInPast,
} from '@features/trips/utils/trips-new-drawer-submit.util';
import { estimatedDriveTimeStringsFromPlannedSchedule } from '@features/trips/utils/planned-schedule-from-destination-rate';
import { maneuverConvoyAxleCount } from '@features/trips/utils/maneuver-convoy-axle-count.util';
import {
  computeDestinationRateSuggestionFields,
  destinationRateMatchKey,
  destinationRatePlannedScheduleContextFingerprint,
  destinationRateSuggestionInputFingerprint,
  detectDestinationRateManualEdits,
} from '@features/trips/utils/trips-new-drawer-destination-rate-suggestion.util';
import {
  appendClientDeliveryIfAbsent,
  deliveryMunicipalityLabel,
  deliveryStateLabel,
  findClientDeliveryForRoute,
  findClientDeliveryForScopedDestination,
  uniqueClientDeliveryPostalCodes,
  validClientDeliveriesForScope,
} from '@features/clients/utils/client-deliveries';
import {
  buildClientDeliveryPayload,
  validateClientDeliveryLocation,
} from '@features/clients/utils/client-payload';
import { DestinationRatePlaceComboboxComponent } from '@features/clients/components/destination-rate-location-fields/destination-rate-place-combobox.component';
import type { Client } from '@shared/models/client.models';
import {
  clientDestinationPickOptions,
  findClientDeliveryForDestinationPick,
  isTripsClientDestinationPickNew,
  TRIPS_CLIENT_DESTINATION_PICK_NEW,
} from '@features/trips/utils/trips-client-destination-pick.util';
import {
  buildDestinationRatePayloadFromManeuverForm,
  buildDestinationRatePriceDraftFromManeuver,
  buildClientPayloadFromManeuverForm,
  clientNameDuplicateConflict as maneuverClientNameDuplicateConflict,
  willCreateNewClientFromManeuverInput,
} from '@features/trips/utils/trips-new-drawer-provision.util';
import { validateDestinationRateForm } from '@features/clients/utils/destination-rate-payload';
import { MexicoGeoStateService } from '@shared/services/mexico-geo-state.service';
import { MexicoMunicipalitiesService } from '@shared/services/mexico-municipalities.service';
import {
  canonicalMexicanStateLabel,
  mexicanStateSelectOptionsFromGeoFeatureNames,
} from '@shared/utils/mexico-state-display.util';
import type { DestinationRate } from '@shared/models/destination-rate.models';
import {
  normalizeDestinationRateScope,
} from '@shared/models/destination-rate-scope';
import {
  Equipment,
  Operator,
  Trip,
  TripCargoCategory,
  TripContainerType,
  TripLoadType,
  Unit,
} from '@shared/models/logistics.models';
import { isFleetResourceActive } from '@shared/utils/fleet-resource-active';
import { resourceIdsEqual } from '@shared/utils/resource-id';
import {
  TRIPS_OPERATIONAL_STATUS_FILTER,
  TripsService as TripsApiService,
} from '@core/services/api/trips';
import { ClientsService } from '@services/api/clients';
import { UnitsService } from '@core/services/api/units';
import { DestinationRatesService as DestinationRatesApiService } from '@core/services/api/destination-rates';
import { TripsFeatureService } from '@features/trips/services/trips.service';
import { OperationalCentersFeatureService } from '@features/clients/services/operational-centers.service';
import { OperationConfigurationsFeatureService } from '@features/clients/services/operation-configurations.service';
import { isOperationalCenterNewRoute } from '@features/clients/constants/operational-center-new-route';
import { OperationalCenterSelectComponent } from '@features/clients/components/operational-center-select/operational-center-select.component';
import { TripEvaluationService } from '@shared/services/trip-evaluation.service';
import {
  destinationRateHasClientChargeForOperation,
  destinationRateHasEstimatedTime,
  destinationRateHasRouteCache,
} from '@features/clients/utils/find-destination-rate-by-postal-code';
import { computePlannedScheduleSuggestionFromRate } from '@features/trips/utils/planned-schedule-from-destination-rate';
import type { FuelEstimateResponse } from '@shared/models/api/api-trips-fuel.model';
import {
  buildFuelEstimateRequest,
  FUEL_ESTIMATE_DEBOUNCE_MS,
  formatFuelEstimateLiters,
  formatFuelEstimateMoney,
  fuelEstimateBlockReason,
  fuelEstimateInputsFingerprint,
  parseUnitPerformanceKmL,
} from '@features/trips/utils/trips-fuel-estimate';
import { isValidLatLon, latLonFromPrefill } from '@shared/services/lat-lon';
import {
  LatLon,
  OsrmDrivingRouteService,
} from '@shared/services/osrm-driving-route.service';
import {
  MexicoPostalCodeService,
  type MxPostalSettlement,
} from '@shared/services/mexico-postal-code.service';
import { PhotonPlaceSearchService } from '@shared/services/photon-place-search.service';
import { ToButtonComponent } from '@shared/ui/to-button/to-button.component';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToConfirmDialogComponent } from '@shared/ui/to-confirm-dialog/to-confirm-dialog.component';
import { ToDisplayFieldComponent } from '@shared/ui/to-display-field/to-display-field.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToSideDrawerComponent } from '@shared/ui/to-side-drawer/to-side-drawer.component';
import {
  ToSelectComponent,
  ToSelectOption,
} from '@shared/ui/to-select/to-select.component';
import {
  isTripClientPaymentMethod,
  TRIP_CLIENT_PAYMENT_METHOD_OPTIONS,
  tripManeuverPaymentMethodLabel,
} from '@shared/catalogs/trip-client-payment-options';
import {
  normalizeTripContainerType,
  TRIP_CONTAINER_ISO_TYPE_OPTIONS,
} from '@shared/catalogs/trip-container-type-options';
import {
  normalizeTripCargoCategory,
  TRIP_CARGO_CATEGORY_OPTIONS,
} from '@shared/catalogs/trip-cargo-category-options';
import {
  isDoubleArticulatedOperationCode,
  normalizeManeuverOperationCode,
  TRIP_DOUBLE_ARTICULATED_CONFIG_CODE,
  TRIP_MANEUVER_CONFIGURATION_CODES,
} from '@shared/catalogs/trip-maneuver-configuration';
import { normalizeTripContainerNumberInput } from '@shared/utils/trip-container-number.util';
import {
  ToSegmentControlComponent,
  type ToSegmentTab,
} from '@shared/ui/to-segment-control/to-segment-control.component';
import { ToClientInputComponent } from '@shared/ui/to-client-input/to-client-input.component';
import { ToOperatorInputComponent } from '@shared/ui/to-operator-input/to-operator-input.component';
import {
  ToUnitInputComponent,
  type UnitPickedEvent,
} from '@shared/ui/to-unit-input/to-unit-input.component';
import { ToFleetComplianceIconsComponent } from '@shared/ui/to-fleet-compliance-icons/to-fleet-compliance-icons.component';
import { ToFleetBrandComboboxComponent } from '@shared/ui/to-fleet-brand-combobox/to-fleet-brand-combobox.component';
import { CargoDescriptionComboboxComponent } from '@features/trips/components/cargo-description-combobox/cargo-description-combobox.component';
import { DestinationCpComboboxComponent } from '@features/trips/components/destination-cp-combobox/destination-cp-combobox.component';
import type { ClientCargoHistoryItem } from '@shared/models/api/api-trips-cargo-history.model';
import { HttpErrorResponse } from '@angular/common/http';
import {
  combineLatest,
  EMPTY,
  forkJoin,
  of,
  take,
  throwError,
  type Observable,
} from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  finalize,
  map,
  switchMap,
  tap,
} from 'rxjs/operators';
import { parseHttpApiErrorMessage } from '@shared/utils/http-api-error';
import type { TripDocumentKind } from '@shared/models/logistics.models';

@Component({
  selector: 'app-trips-new-drawer',
  standalone: true,
  imports: [
    ToSideDrawerComponent,
    FormsModule,
    ToButtonComponent,
    ToIconComponent,
    ToConfirmDialogComponent,
    OperationalCenterSelectComponent,
    ToDisplayFieldComponent,
    ToInputComponent,
    ToSelectComponent,
    ToClientInputComponent,
    ToOperatorInputComponent,
    ToUnitInputComponent,
    ToFleetComplianceIconsComponent,
    ToFleetBrandComboboxComponent,
    CargoDescriptionComboboxComponent,
    DestinationCpComboboxComponent,
    DestinationRatePlaceComboboxComponent,
    ToSegmentControlComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trips-new-drawer.component.html',
  styleUrls: [
    '../../../fleet/components/fleet-drawer.shared.scss',
    './trips-new-drawer.component.scss',
  ],
})
export class TripsNewDrawerComponent {
  readonly trackFileEntry = trackFileEntry;

  private readonly osrm = inject(OsrmDrivingRouteService);
  private readonly photon = inject(PhotonPlaceSearchService);
  private readonly sepomex = inject(MexicoPostalCodeService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly planEntitlements = inject(PlanEntitlementService);
  private readonly tripsFeature = inject(TripsFeatureService);
  private readonly destinationRatesApi = inject(DestinationRatesApiService);
  private readonly operationalCentersFeature = inject(OperationalCentersFeatureService);
  private readonly operationConfigsFeature = inject(OperationConfigurationsFeatureService);
  private readonly tripEvaluation = inject(TripEvaluationService);
  private readonly tripsApi = inject(TripsApiService);
  private readonly unitsApi = inject(UnitsService);
  private readonly clientsApi = inject(ClientsService);
  private readonly mexicoGeo = inject(MexicoGeoStateService);
  private readonly mexicoMunicipalities = inject(MexicoMunicipalitiesService);
  private readonly destroyRef = inject(DestroyRef);
  readonly catalog = inject(TripsFormCatalogService);
  readonly loadPlacesCatalog = inject(TripLoadPlacesFeatureService);

  readonly dieselEstimateLoading = signal(false);
  /** Control automático de diesel (config empresa en sesión). */
  readonly dieselControlEnabled = computed(() =>
    this.planEntitlements.effectiveDieselControlEnabled(),
  );
  /** Preferencia empresa: autollenado en Nueva Maniobra. */
  readonly dieselLitersPlaceholder = computed(() =>
    this.dieselControlEnabled()
      ? 'Se estima al tener la distancia'
      : 'Captura manualmente',
  );
  readonly dieselAmountPlaceholder = computed(() =>
    this.dieselControlEnabled()
      ? 'Se calcula con la tarifa base de diesel'
      : 'Captura manualmente',
  );
  /** Si el usuario editó diesel tras la última estimación automática. */
  private readonly dieselEstimateOverride = signal(false);
  private lastFuelEstimateInputFp = '';
  private lastFuelEstimateBlockToastFp = '';
  private lastAutoDieselLiters = '';
  private lastAutoDieselAmount = '';
  private lastAutoDieselPricePerLiter: number | null = null;
  private applyingDieselEstimate = false;
  private applyingDieselAmountFromLiters = false;
  private applyingDieselLitersFromAmount = false;
  /** Precio MXN/L de la empresa (BD) para mostrar y recalcular monto desde litros. */
  private readonly dieselPricePerLiter = signal<number | null>(null);

  /** Tarifa por destino: bloqueo tras edición manual (cobro, operador o casetas). */
  private readonly destinationRateSuggestionLocked = signal(false);
  private lastDestinationRateInputFp = '';
  private lastAutoOperatorQuota = '';
  private lastAutoClientCharge = '';
  private lastAutoCasetasAmount = '';
  private lastAutoPerDiemAmount = '';
  private applyingDestinationRateSuggestion = false;
  readonly operatorQuotaSuggestionUi = signal<'none' | 'auto' | 'manual'>('none');
  readonly clientChargeSuggestionUi = signal<'none' | 'auto' | 'manual'>('none');
  readonly casetasSuggestionUi = signal<'none' | 'auto' | 'manual'>('none');
  readonly perDiemSuggestionUi = signal<'none' | 'auto' | 'manual'>('none');
  readonly destinationRateMatched = signal(false);
  readonly destinationRateChargeRecognized = signal(false);
  readonly originOperationalCenterId = model('');
  private readonly matchedDestinationRateId = signal<string | null>(null);
  private readonly routeCacheActive = signal(false);

  /**
   * Resultado del match fino de tarifa (GET destination-rates/match).
   * `key` identifica la ruta consultada; si no coincide con el contexto actual, se ignora.
   */
  private readonly rateMatchResult = signal<{
    key: string;
    rate: DestinationRate | null;
  } | null>(null);

  readonly destinationRateScope = computed(() =>
    normalizeDestinationRateScope(this.session.destinationRateScope()),
  );

  /** Ruta candidata a tarifa; null mientras falte origen o destino según política. */
  private readonly rateMatchContext = computed(() => {
    const originId = this.originOperationalCenterId().trim();
    const rateOriginId = isOperationalCenterNewRoute(originId) ? '' : originId;
    if (!rateOriginId) {
      return null;
    }
    const scope = this.destinationRateScope();
    const cp = normalizeMxPostalCodeDigits(this.destinationCp());
    const destLocality = this.destinationLocalityName();
    const municipalityName = this.destinationMunicipalityName().trim();
    const stateName = this.destinationStateName().trim();
    const cityMunicipality =
      this.destinationCityMunicipality().trim() || this.destinationCityLine().trim();
    if (scope === 'postal_code') {
      if (cp.length !== 5 || !destLocality) {
        return null;
      }
    } else if (scope === 'municipality') {
      if (!municipalityName || !stateName) {
        return null;
      }
    } else if (!stateName) {
      return null;
    }
    const client = this.selectedFormClient();
    const linkedDelivery =
      scope === 'postal_code'
        ? findClientDeliveryForRoute(client, cp, destLocality)
        : findClientDeliveryForScopedDestination(client, scope, {
            municipalityName,
            stateName,
            cityMunicipality,
          });
    const clientRateId =
      this.deliveryLinkedDestinationRateId().trim() ||
      linkedDelivery?.destinationRateId?.trim() ||
      '';
    return {
      rateOriginId,
      cp,
      destLocality,
      municipalityName,
      stateName,
      cityMunicipality,
      clientRateId,
      key: destinationRateMatchKey(
        rateOriginId,
        cp,
        destLocality,
        clientRateId,
        municipalityName,
        stateName,
        scope,
      ),
    };
  });

  /** Nombre de la localidad de destino seleccionada (para match de tarifa). */
  readonly destinationLocalityName = computed(() => {
    const scoped = this.destinationLocalityText().trim();
    if (this.destinationRateScope() !== 'postal_code') {
      return scoped || this.destinationMunicipalityName().trim();
    }
    const key = this.destinationLocalityKey().trim();
    const rows = this.destinationSettlements();
    if (!key || rows.length === 0) {
      return '';
    }
    const settlement = rows.find((r) => localityKey(r) === key);
    return settlement?.settlement.trim() ?? '';
  });

  private readonly destinationSelectedSettlement = computed(() => {
    const key = this.destinationLocalityKey().trim();
    const rows = this.destinationSettlements();
    if (!key || rows.length === 0) {
      return null;
    }
    return rows.find((r) => localityKey(r) === key) ?? null;
  });

  /** Sugerencia UX de fechas planificadas desde tiempos referenciales de tarifa. */
  readonly plannedScheduleSuggestionUi = signal<'none' | 'auto' | 'manual'>('none');
  private lastPlannedScheduleContextFp = '';
  private lastAutoPlannedArrival = '';
  private lastAutoPlannedCompletion = '';
  private applyingPlannedScheduleSuggestion = false;

  /** Creado en constructor (contexto de inyección requerido por `toObservable`). */
  private readonly fuelEstimatePipeline$: Observable<FuelEstimateResponse | undefined>;

  private readonly originPrefillApplied = signal(false);
  private lastHandledOriginCenterId = '';
  private readonly destinationPrefillForClientId = signal('');
  private readonly originLocalityPending = signal<string | null>(null);
  private readonly destinationLocalityPending = signal<string | null>(null);
  /** Huella del prefill completo; si el formulario coincide, se omiten SEPOMEX/Photon. */
  private readonly originCompletePrefillFingerprint = signal<string | null>(null);
  private readonly destinationCompletePrefillFingerprint = signal<string | null>(null);

  readonly dismiss = output<void>();
  readonly saved = output<Trip>();

  /** Programadas + en curso desde API (disponibilidad y solape al programar). */
  private readonly operationalTripsForSchedule = signal<readonly Trip[]>([]);

  /** Cerrada en días anteriores: no filtrar por quién está en viaje ahora. */
  readonly historicalAssignment = computed(() =>
    isHistoricalManeuverAssignment(this.plannedDepartureDateTime(), {
      arrivalLocal: this.plannedArrivalDateTime(),
      completionLocal: this.plannedCompletionDateTime(),
    }),
  );
  readonly candidateAssignmentSchedule = computed(() => {
    if (this.historicalAssignment()) {
      return null;
    }
    const dep = dateTimeLocalValueToIso(this.plannedDepartureDateTime().trim());
    const end = dateTimeLocalValueToIso(this.plannedCompletionDateTime().trim());
    if (!dep || !end) {
      return null;
    }
    return tripScheduleWindowFromPlannedIso(dep, end);
  });
  private assignmentWasHistorical = false;

  /** Copia mutable para pickers (`to-operator-input` / `to-unit-input`). */
  readonly pickerActiveTrips = computed(() =>
    this.historicalAssignment() ? [] : [...this.operationalTripsForSchedule()],
  );

  /** Copias mutables para inputs con `prefetchMode` (evita NG4 readonly→mutable). */
  readonly pickerClients = computed((): Client[] => [...this.catalog.clients()]);

  readonly willCreateNewClient = computed(() =>
    willCreateNewClientFromManeuverInput({
      includeClientBilling: this.includeClientBilling(),
      clientName: this.clientName(),
      clientId: this.clientId(),
      catalog: this.pickerClients(),
    }),
  );

  readonly clientNameDuplicateConflict = computed(() =>
    maneuverClientNameDuplicateConflict({
      clientName: this.clientName(),
      clientId: this.clientId(),
      catalog: this.pickerClients(),
    }),
  );

  readonly shouldOfferNewDestinationRate = computed(() => {
    if (!this.includeClientBilling()) {
      return false;
    }
    if (this.destinationRateMatched()) {
      return false;
    }
    const ctx = this.rateMatchContext();
    const res = this.rateMatchResult();
    if (!ctx || !res || res.key !== ctx.key) {
      return false;
    }
    return res.rate == null;
  });

  /** Expediente del cliente elegido (entregas, condiciones de pago); no el catálogo picker. */
  private readonly formClientDetail = signal<Client | null>(null);

  readonly selectedFormClient = computed(() => {
    if (!this.includeClientBilling()) {
      return undefined;
    }
    const id = this.clientId().trim();
    if (!id) {
      return undefined;
    }
    const detail = this.formClientDetail();
    if (detail && detail.id === id) {
      return detail;
    }
    return undefined;
  });

  readonly destinationCpSuggestions = computed(() =>
    uniqueClientDeliveryPostalCodes(this.selectedFormClient()),
  );

  readonly destinationCpUsesSuggestions = computed(
    () => this.destinationCpSuggestions().length >= 2,
  );

  readonly destinationCpPlaceholder = computed(() => {
    const n = this.destinationCpSuggestions().length;
    if (n >= 2) {
      return `${n} tarifas disponibles`;
    }
    return 'Ej. 77560';
  });

  readonly clientDestinationSelectOptions = computed(() => {
    if (!this.includeClientBilling()) {
      return [];
    }
    if (this.willCreateNewClient()) {
      return [
        {
          value: TRIPS_CLIENT_DESTINATION_PICK_NEW,
          label: 'Nuevo destino',
        },
      ];
    }
    if (!this.clientId().trim()) {
      return [];
    }
    return clientDestinationPickOptions(
      this.selectedFormClient(),
      this.destinationRateScope(),
    );
  });

  readonly destinationPickKey = signal('');

  readonly destinationIsNewPick = computed(() =>
    isTripsClientDestinationPickNew(this.destinationPickKey()),
  );

  readonly destinationUsesClientPick = computed(
    () =>
      this.includeClientBilling() &&
      !!this.clientId().trim() &&
      !!this.destinationPickKey().trim() &&
      !this.destinationIsNewPick(),
  );

  readonly destinationPickSummary = computed(() => {
    const opt = this.clientDestinationSelectOptions().find(
      (o) => o.value === this.destinationPickKey(),
    );
    return opt?.label?.trim() ?? '';
  });

  readonly showNewDestinationScopeFields = computed(
    () =>
      this.includeClientBilling() &&
      this.destinationIsNewPick() &&
      this.destinationRateScope() !== 'postal_code',
  );

  readonly showNewDestinationStateOnly = computed(
    () =>
      this.showNewDestinationScopeFields() &&
      this.destinationRateScope() === 'state',
  );

  readonly showNewDestinationStateAndMunicipality = computed(
    () =>
      this.showNewDestinationScopeFields() &&
      this.destinationRateScope() === 'municipality',
  );

  readonly newDestinationStateOptions = signal<ToSelectOption[]>([]);
  readonly newDestinationMunicipalityOptions = signal<ToSelectOption[]>([]);
  /** Tarifa ligada a la entrega elegida (scope municipio/estado o CP). */
  private readonly deliveryLinkedDestinationRateId = signal('');

  /**
   * Si el usuario aún no eligió configuración/contenedor, se listan todas las
   * unidades disponibles. Después se filtra por convoy y contenedor.
   */
  readonly applyUnitAssignmentFilter = signal(false);
  /** Unidad elegida (se conserva al recargar el catálogo filtrado). */
  readonly pickedUnit = signal<Unit | null>(null);
  /** Rendimiento capturado al elegir unidad (no se pierde al refrescar listado GET /units). */
  private readonly assignmentUnitPerformanceKmL = signal<number | null>(null);
  readonly pickerUnits = computed((): Unit[] => {
    const units = this.catalog
      .units()
      .filter((u) => isFleetResourceActive(u));
    if (!this.applyUnitAssignmentFilter()) {
      return units;
    }
    return units.filter((u) =>
      unitMatchesManeuverAssignment(u, {
        operationCode: this.operationType(),
        containerType: this.assignmentContainerType(),
      }),
    );
  });
  readonly unitPickerEmptyMessage = computed(() => {
    if (this.applyUnitAssignmentFilter()) {
      return 'No hay unidades compatibles con esta configuración y contenedor.';
    }
    return this.historicalAssignment()
      ? 'No hay unidades activas.'
      : 'No hay unidades disponibles (en maniobra o no activas).';
  });
  readonly operatorPickerEmptyMessage = computed(() =>
    this.historicalAssignment()
      ? 'No hay operadores activos.'
      : 'No hay operadores disponibles (en maniobra o no activos).',
  );

  readonly selectedUnit = computed(() => {
    const id = this.unitId().trim();
    if (!id) {
      return undefined;
    }
    const fromCatalog = this.catalog.units().find((u) => resourceIdsEqual(u.id, id));
    const picked = this.pickedUnit();
    const pickedMatch =
      picked && resourceIdsEqual(picked.id, id) ? picked : undefined;
    const base = fromCatalog ?? pickedMatch;
    if (!base) {
      return undefined;
    }
    if (!fromCatalog || !pickedMatch) {
      return base;
    }
    const catalogPerf = parseUnitPerformanceKmL(
      fromCatalog.fleetMeta?.approximatePerformanceKmL,
    );
    const pickedPerf = parseUnitPerformanceKmL(
      pickedMatch.fleetMeta?.approximatePerformanceKmL,
    );
    if (catalogPerf != null || pickedPerf == null) {
      return fromCatalog;
    }
    return {
      ...fromCatalog,
      fleetMeta: {
        ...(fromCatalog.fleetMeta ?? {}),
        approximatePerformanceKmL: pickedPerf,
      },
    };
  });

  /** Rendimiento aprox. (km/L) de la unidad asignada, si está capturado en flota. */
  readonly selectedUnitPerformanceKmL = computed((): number | null => {
    const fromAssignment = this.assignmentUnitPerformanceKmL();
    if (fromAssignment != null) {
      return fromAssignment;
    }
    return parseUnitPerformanceKmL(
      this.selectedUnit()?.fleetMeta?.approximatePerformanceKmL,
    );
  });

  readonly selectedUnitMatchesManeuverConfiguration = computed(() => {
    const uid = this.unitId().trim();
    if (!uid) {
      return true;
    }
    if (!this.applyUnitAssignmentFilter()) {
      return true;
    }
    if (this.catalog.fleetLoading()) {
      return true;
    }
    const unit = this.selectedUnit();
    if (!unit) {
      return false;
    }
    return unitMatchesManeuverAssignment(unit, {
      operationCode: this.operationType(),
      containerType: this.assignmentContainerType(),
    });
  });
  readonly pickerOperators = computed((): Operator[] =>
    this.catalog.operators().filter((o) => isFleetResourceActive(o)),
  );

  readonly selectedUnitHitchedEquipment = computed(() => {
    const unit = this.selectedUnit();
    return unit ? unitHitchedEquipment(unit) : [];
  });

  readonly equipmentPrimaryReadonly = computed(() => {
    const hitched = this.selectedUnitHitchedEquipment();
    return hitched[0] ? formatManeuverEquipmentLabel(hitched[0]) : '';
  });

  readonly equipmentSecondaryReadonly = computed(() => {
    const hitched = this.selectedUnitHitchedEquipment();
    return hitched[1] ? formatManeuverEquipmentLabel(hitched[1]) : '';
  });

  readonly selectedUnitRequiresHitchedEquipment = computed(() => {
    const unit = this.selectedUnit();
    return unit ? unitCanHitchEquipment(unit) : true;
  });

  readonly selectedUnitComplianceIcons = computed(() =>
    fleetComplianceIconsForUnit(this.selectedUnit()),
  );

  readonly equipmentPrimaryComplianceIcons = computed(() => {
    const hitched = this.selectedUnitHitchedEquipment();
    return fleetComplianceIconsForEquipment(hitched[0]);
  });

  readonly equipmentSecondaryComplianceIcons = computed(() => {
    const hitched = this.selectedUnitHitchedEquipment();
    return fleetComplianceIconsForEquipment(hitched[1]);
  });

  /** Texto de ruta (origen/destino) derivado de CP + localidad + geocodificación. */
  readonly origin = model('');
  readonly destination = model('');

  readonly originCp = model('');
  readonly destinationCp = model('');
  /** Scope municipio/estado: campos editables de destino. */
  readonly destinationCityMunicipality = model('');
  readonly destinationLocalityText = model('');
  readonly destinationSettlementConsId = model('');
  readonly destinationMunicipalityName = model('');
  readonly destinationStateName = model('');

  readonly originSettlements = signal<MxPostalSettlement[]>([]);
  readonly destinationSettlements = signal<MxPostalSettlement[]>([]);

  readonly originLocalityKey = model('');
  readonly destinationLocalityKey = model('');

  readonly originCpLoading = signal(false);
  readonly destinationCpLoading = signal(false);

  readonly originCoords = signal<LatLon | null>(null);
  readonly destinationCoords = signal<LatLon | null>(null);

  /** Distancia por carretera (OSRM o ajuste manual), solo ida. */
  readonly routeKm = signal<number | null>(null);
  /** Texto del input de km de ida (sugerencia OSRM o captura del usuario). */
  readonly routeKmInput = signal('');
  readonly routeLoading = signal(false);
  /** Solo fallo de OSRM (ruta), no de Photon. */
  readonly routeFailed = signal(false);
  /** Photon sin hit cuando el par origen/destino ya estaba completo en formulario. */
  readonly originGeocodeFailed = signal(false);
  readonly destinationGeocodeFailed = signal(false);
  readonly operationType = model('sencillo');
  readonly cargoCategory = model<TripCargoCategory>('material');
  readonly loadType = model<TripLoadType>('vacio');
  readonly containerType = model<TripContainerType>('na');
  readonly containerNumber = model('');
  readonly containerTypeSecondary = model<TripContainerType>('na');
  readonly containerNumberSecondary = model('');
  /** Activa fecha/lugar de carga y campos de contenedor cuando aplica. */
  readonly includeLoadDetails = model(false);
  /** `yyyy-mm-ddTHH:mm` — fecha y hora de carga (opcional). */
  readonly loadDate = model('');
  readonly loadPlace = model('');
  readonly cargoDescription = model('');
  readonly cargoHistoryItems = signal<readonly ClientCargoHistoryItem[]>([]);
  readonly approximateWeightTons = model('');
  readonly dieselLiters = model('');
  readonly dieselAmount = model('');
  readonly casetasAmount = model('');
  readonly operatorQuota = model('');
  readonly perDiemAmount = model('');
  readonly clientCharge = model('');
  readonly creditDays = model('');
  readonly requiresInvoice = model(false);
  readonly paymentMethod = model<string>('cash');
  readonly assignedOperatorId = model('');
  readonly unitId = model('');
  /** Valores internos de `ASSIGNABLE_EQUIPMENT_OPTIONS`; en Full se usan dos filas. */
  readonly equipmentPrimary = model('');
  readonly equipmentSecondary = model('');
  /** `yyyy-mm-ddTHH:mm` — mapeo 1:1 a planned_departure_at / planned_arrival_at / planned_completion_at */
  readonly plannedDepartureDateTime = model('');
  readonly plannedArrivalDateTime = model('');
  readonly plannedCompletionDateTime = model('');

  /** Cita de carga: tope = salida planificada (datetime-local). */
  readonly loadDateMax = computed(() => {
    const dep = this.plannedDepartureDateTime().trim();
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dep) ? dep : undefined;
  });

  readonly plannedScheduleValid = computed(() =>
    isPlannedScheduleValid(
      this.plannedDepartureDateTime(),
      this.plannedArrivalDateTime(),
      this.plannedCompletionDateTime(),
    ),
  );
  readonly clientName = model('');
  readonly clientId = model('');

  /**
   * Si es falso, la maniobra no registra cliente/cobro (p. ej. unidades propias).
   * Al activarse, se muestran y validan los campos de la sección.
   */
  /** Por defecto activo: la mayoría de maniobras llevan cliente y cobro. */
  readonly includeClientBilling = model(true);

  /** Documentos segmentados por sección (suben tras crear la maniobra). */
  readonly filesLoad = signal<File[]>([]);
  readonly filesOperationalCosts = signal<File[]>([]);
  readonly filesBilling = signal<File[]>([]);

  readonly isContainerCargo = computed(
    () => normalizeTripCargoCategory(this.cargoCategory()) === 'contenedor',
  );

  readonly usesDoubleContainerSlots = computed(() =>
    isDoubleArticulatedOperationCode(this.operationType()),
  );

  /** Contenedor ISO para filtrar unidades; `na` si la mercancía no es contenedor. */
  readonly assignmentContainerType = computed((): TripContainerType => {
    if (!this.isContainerCargo()) {
      return 'na';
    }
    const candidates = this.usesDoubleContainerSlots()
      ? [this.containerType(), this.containerTypeSecondary()]
      : [this.containerType()];
    const picked =
      candidates
        .map((t) => normalizeTripContainerType(t))
        .find((t) => t !== 'na') ?? 'na';
    return picked === 'na' ? '40dc' : picked;
  });

  readonly loadConditionTabs: readonly ToSegmentTab<TripLoadType>[] = [
    { id: 'vacio', label: 'Vacío' },
    { id: 'lleno', label: 'Lleno' },
  ];

  private readonly clearHiddenLoadDocs = (() => {
    effect(() => {
      if (!this.includeLoadDetails()) {
        this.filesLoad.set([]);
      }
    });
    return true;
  })();

  private readonly syncCargoCategorySideEffects = (() => {
    effect(() => {
      const category = normalizeTripCargoCategory(this.cargoCategory());
      if (category === 'contenedor') {
        return;
      }
      this.containerType.set('na');
      this.containerNumber.set('');
      this.containerTypeSecondary.set('na');
      this.containerNumberSecondary.set('');
    });
    return true;
  })();

  private readonly syncDoubleContainerSlots = (() => {
    effect(() => {
      if (!this.usesDoubleContainerSlots()) {
        this.containerTypeSecondary.set('na');
        this.containerNumberSecondary.set('');
      }
    });
    return true;
  })();

  private readonly syncLoadDetailsVisibility = (() => {
    effect(() => {
      if (!this.includeLoadDetails()) {
        this.loadDate.set('');
        this.loadPlace.set('');
        this.cargoDescription.set('');
        this.containerNumber.set('');
        this.containerNumberSecondary.set('');
      }
    });
    return true;
  })();

  private readonly clearHiddenBillingDocs = (() => {
    effect(() => {
      if (!this.includeClientBilling()) {
        this.filesBilling.set([]);
      }
    });
    return true;
  })();

  /** Full → dos equipos obligatorios; otras configuraciones → uno (según catálogo). */
  readonly selectedOperationConfig = computed(() =>
    this.operationConfigsFeature.configurationByCode(this.operationType()),
  );
  readonly usesMultipleEquipmentOperation = computed(() => {
    const selected = this.selectedOperationConfig();
    return (
      this.tripEvaluation.evaluateDraft({
        operationConfigurationId: selected?.id,
        operationCode: this.operationType(),
        maxEquipmentCount: selected?.maxEquipmentCount,
      }).maxEquipmentMode === 'multi'
    );
  });

  readonly operationOptions = computed((): ToSelectOption[] => {
    const allowed = new Set(
      TRIP_MANEUVER_CONFIGURATION_CODES.map((c) => c.toLowerCase()),
    );
    allowed.add('full');
    const configs = this.operationConfigsFeature
      .activeConfigurations()
      .filter((c) => {
        const code = c.code.trim().toLowerCase();
        return allowed.has(code) || isDoubleArticulatedOperationCode(code);
      });
    const source = configs.length > 0 ? configs : this.operationConfigsFeature.activeConfigurations();
    return source.map((c) => {
      const canonical = normalizeManeuverOperationCode(c.code);
      const label = isDoubleArticulatedOperationCode(c.code)
        ? 'Doble articulado'
        : c.name;
      return {
        value: canonical,
        label,
      };
    });
  });

  readonly cargoCategoryOptions: ToSelectOption[] = TRIP_CARGO_CATEGORY_OPTIONS;

  readonly containerTypeSelectOptions: ToSelectOption[] =
    TRIP_CONTAINER_ISO_TYPE_OPTIONS;

  containerTypeSelectValue(type: TripContainerType): string {
    return type === 'na' ? '' : type;
  }

  readonly paymentMethodOptions: ToSelectOption[] = TRIP_CLIENT_PAYMENT_METHOD_OPTIONS;

  readonly unitPlaceholder = computed(() =>
    this.historicalAssignment()
      ? 'Buscar unidad…'
      : 'Buscar unidad disponible…',
  );
  readonly operatorPlaceholder = computed(() =>
    this.historicalAssignment()
      ? 'Buscar operador…'
      : 'Buscar operador disponible…',
  );

  readonly creating = signal(false);
  /** Solo lo esencial bloquea el drawer: centros operativos (prefill de origen). */
  readonly drawerLoading = computed(() => this.operationalCentersFeature.loading());
  readonly drawerBusy = computed(() => this.drawerLoading() || this.creating());

  /** Confirmación cuando las fechas planeadas ya pasaron (maniobra completada). */
  readonly pastCompletionConfirmOpen = signal(false);
  private pendingCreatePayload: CreateTripPayload | null = null;

  /** Alta de cliente y/o tarifa al confirmar programación (un solo paso). */
  readonly provisionConfirmOpen = signal(false);
  readonly provisionAddRateChecked = signal(false);
  readonly provisionModalNewClient = signal(false);
  readonly provisionModalOfferRate = signal(false);
  private pendingProvisionPayload: CreateTripPayload | null = null;
  private pendingProvisionOptions: {
    provisionNewClient: boolean;
    addDestinationRate: boolean;
    skipNewClientDeliveryPatch: boolean;
  } | null = null;
  readonly plannedCompletionDisplayLabel = computed(() => {
    const iso = dateTimeLocalValueToIso(this.plannedCompletionDateTime().trim());
    if (!iso) {
      return '';
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return '';
    }
    return new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(d);
  });

  readonly dieselPriceLabel = computed(() => {
    const price = this.dieselPricePerLiter();
    if (price == null || !Number.isFinite(price) || price <= 0) {
      return null;
    }
    return `${formatFuelEstimateMoney(price)}/L`;
  });

  /** CP + localidad válidos en origen y destino (listo para OSRM / mensajes de error de par). */
  readonly routePairReady = computed(() => {
    const oKey = this.originLocalityKey().trim();
    const dKey = this.destinationLocalityKey().trim();
    const oCp = normalizeMxPostalCodeDigits(this.originCp());
    const dCp = normalizeMxPostalCodeDigits(this.destinationCp());
    if (oCp.length !== 5 || dCp.length !== 5 || !oKey || !dKey) {
      return false;
    }
    const oRows = this.originSettlements();
    const dRows = this.destinationSettlements();
    const oS = oRows.find((r) => localityKey(r) === oKey) ?? null;
    const dS = dRows.find((r) => localityKey(r) === dKey) ?? null;
    return !!(oS && dS);
  });

  /** CP: par SEPOMEX; municipio/estado: coordenadas válidas en origen y destino. */
  readonly routeReadyForOsrm = computed(() => {
    if (this.destinationRateScope() === 'postal_code') {
      return this.routePairReady();
    }
    return (
      isValidLatLon(this.originCoords()) && isValidLatLon(this.destinationCoords())
    );
  });

  readonly routeKmInputSuffix = computed(() => (this.routeLoading() ? '' : 'km'));

  readonly routeKmInputDisplayValue = computed(() =>
    this.routeLoading() ? 'Calculando…' : undefined,
  );

  /** Distancia total (ida + regreso = ruta × 2). */
  readonly operationalDistanceDisplayValue = computed(() => {
    if (this.routeLoading()) {
      return 'Calculando…';
    }
    const km = this.routeKm();
    if (km !== null && Number.isFinite(km) && km > 0) {
      return formatRouteKmEsMx(tripOperationalKm({ routeDistanceKm: km }));
    }
    if (this.routeFailed() && this.originCoords() && this.destinationCoords()) {
      return 'No disponible (ruta)';
    }
    if (
      this.routePairReady() &&
      (this.originGeocodeFailed() || this.destinationGeocodeFailed())
    ) {
      return 'No disponible (ubicación)';
    }
    return '';
  });

  readonly operationalDistanceInputSuffix = computed(() => {
    if (this.routeLoading()) {
      return '';
    }
    const km = this.routeKm();
    return km != null && Number.isFinite(km) && km > 0 ? 'km' : '';
  });

  /** Local si distancia ≤ 25 km; Foránea si mayor a 25 km (ruta OSRM). */
  readonly maneuverKindInputValue = computed(() => {
    if (this.routeLoading()) {
      return 'Calculando…';
    }
    const km = this.routeKm();
    if (km === null) {
      return '';
    }
    return km <= 25 ? 'Local' : 'Foránea';
  });

  readonly originLocalitySelectOptions = computed<ToSelectOption[]>(() =>
    this.originSettlements().map((row) => ({
      value: localityKey(row),
      label: formatSettlementOptionLabel(row),
    })),
  );

  readonly destinationLocalitySelectOptions = computed<ToSelectOption[]>(() =>
    this.destinationSettlements().map((row) => ({
      value: localityKey(row),
      label: formatSettlementOptionLabel(row),
    })),
  );

  readonly originCityLine = computed(() => {
    const rows = this.originSettlements();
    if (rows.length === 0) {
      return '';
    }
    const key = this.originLocalityKey();
    const s = rows.find((r) => localityKey(r) === key) ?? rows[0];
    return cityMunicipalityLineFromSettlement(s);
  });

  readonly destinationCityLine = computed(() => {
    const rows = this.destinationSettlements();
    if (rows.length === 0) {
      return '';
    }
    const key = this.destinationLocalityKey();
    const s = rows.find((r) => localityKey(r) === key) ?? rows[0];
    return cityMunicipalityLineFromSettlement(s);
  });

  readonly assignedOperator = computed(() => {
    const id = this.assignedOperatorId().trim();
    if (!id) {
      return null;
    }
    return this.catalog.operators().find((o) => o.id === id) ?? null;
  });

  readonly operatorLicenseReadonly = computed(
    () => this.assignedOperator()?.licenseNumber?.trim() ?? '',
  );

  readonly operatorLicenseExpiresReadonly = computed(() => {
    const iso = this.assignedOperator()?.licenseExpiresOn?.trim();
    if (!iso) {
      return '';
    }
    return operatorLicenseExpiresLabelFromIso(iso);
  });

  constructor() {
    // Al abrir solo lo esencial: centros operativos (prefill de origen).
    // El resto de catálogos se carga según interacción del usuario.
    this.operationalCentersFeature.loadOperationalCenters();
    // Lugares de carga: sugerencias del combobox de la sección de carga.
    this.loadPlacesCatalog.ensureLoaded();

    this.loadOperationalTripsForSchedule();

    effect(() => {
      if (this.includeClientBilling()) {
        this.catalog.ensureClientsLoaded();
      }
    });

    effect((onCleanup) => {
      if (!this.includeClientBilling()) {
        this.formClientDetail.set(null);
        return;
      }
      const id = this.clientId().trim();
      if (!id) {
        this.formClientDetail.set(null);
        return;
      }
      const sub = this.clientsApi
        .getClientById(id)
        .pipe(take(1))
        .subscribe((client) => {
          if (client && resourceIdsEqual(client.id, this.clientId())) {
            this.formClientDetail.set(client);
          }
        });
      onCleanup(() => sub.unsubscribe());
    });

    effect(() => {
      const historical = this.historicalAssignment();
      // Catálogo completo; disponibilidad por solape de fechas en los pickers.
      const available = false;
      if (this.assignmentWasHistorical && !historical) {
        this.clearAssignmentForLiveSchedule();
      }
      this.assignmentWasHistorical = historical;
      this.catalog.syncLoadedUnitsFilter({
        ...(this.currentUnitAssignmentQuery() ?? {}),
        available,
      });
      this.catalog.syncLoadedOperators({ available });
    });

    // Configuraciones de operación al elegir cliente (sugerencias por tipo de maniobra).
    effect(() => {
      if (this.clientId().trim()) {
        this.operationConfigsFeature.loadOperationConfigurations();
      }
    });

    effect(() => {
      if (!this.willCreateNewClient()) {
        return;
      }
      if (!this.destinationPickKey().trim()) {
        this.destinationPickKey.set(TRIPS_CLIENT_DESTINATION_PICK_NEW);
      }
    });

    // Match fino de tarifa: una consulta puntual por ruta en lugar del catálogo completo.
    toObservable(this.rateMatchContext)
      .pipe(
        debounceTime(250),
        distinctUntilChanged((a, b) => (a?.key ?? '') === (b?.key ?? '')),
        switchMap((ctx) => {
          if (!ctx) {
            this.rateMatchResult.set(null);
            return EMPTY;
          }
          return this.requestDestinationRateForManeuver(ctx).pipe(
            tap((res) => {
              this.rateMatchResult.set(res);
              this.tryApplyMatchedDestinationRate(res);
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    effect((onCleanup) => {
      const id = this.unitId().trim();
      if (!id || this.selectedUnitPerformanceKmL() != null) {
        return;
      }
      const sub = this.unitsApi
        .getUnitById(id)
        .pipe(take(1))
        .subscribe({
          next: (unit) => {
            if (!resourceIdsEqual(unit.id, this.unitId())) {
              return;
            }
            const perf = parseUnitPerformanceKmL(
              unit.fleetMeta?.approximatePerformanceKmL,
            );
            if (perf != null) {
              this.assignmentUnitPerformanceKmL.set(perf);
            }
            this.pickedUnit.set(unit);
          },
        });
      onCleanup(() => sub.unsubscribe());
    });

    this.fuelEstimatePipeline$ = combineLatest([
      toObservable(this.routeKm),
      toObservable(this.operationType),
      toObservable(this.selectedOperationConfig),
      toObservable(this.loadType),
      toObservable(this.assignmentContainerType),
      toObservable(this.approximateWeightTons),
      toObservable(this.originCoords),
      toObservable(this.destinationCoords),
      toObservable(this.unitId),
      toObservable(this.selectedUnitPerformanceKmL),
    ]).pipe(
      debounceTime(FUEL_ESTIMATE_DEBOUNCE_MS),
      map(
        ([
          distanceKm,
          operationType,
          selectedConfig,
          loadType,
          containerType,
          approximateWeightTons,
          originCoords,
          destinationCoords,
          unitId,
          unitPerformanceKmL,
        ]) =>
          buildFuelEstimateRequest({
            distanceKm,
            operationType,
            maxEquipmentCount: this.tripEvaluation.evaluateDraft({
              operationConfigurationId: selectedConfig?.id,
              operationCode: operationType,
              maxEquipmentCount: selectedConfig?.maxEquipmentCount,
            }).maxEquipmentCount,
            loadType,
            containerType,
            approximateWeightTons,
            originCoords,
            destinationCoords,
            unitId,
            unitPerformanceKmL,
          }),
      ),
      distinctUntilChanged((a, b) => {
        if (a === b) {
          return true;
        }
        if (!a || !b) {
          return false;
        }
        return fuelEstimateInputsFingerprint(a) === fuelEstimateInputsFingerprint(b);
      }),
      tap((req) => {
        if (req) {
          const fp = fuelEstimateInputsFingerprint(req);
          if (fp !== this.lastFuelEstimateInputFp) {
            this.lastFuelEstimateInputFp = fp;
            this.lastFuelEstimateBlockToastFp = '';
            this.dieselEstimateOverride.set(false);
          }
          return;
        }
        if (this.dieselEstimateOverride()) {
          return;
        }
        const unitId = this.unitId().trim();
        const blockReason = fuelEstimateBlockReason({
          distanceKm: this.routeKm(),
          approximateWeightTons: this.approximateWeightTons(),
          unitId,
          unitPerformanceKmL: this.selectedUnitPerformanceKmL(),
        });
        if (!blockReason || !unitId) {
          return;
        }
        const hasRoute = (this.routeKm() ?? 0) > 0;
        const hasWeight = parseNonNegativeNumber(this.approximateWeightTons()) != null;
        if (!hasRoute || !hasWeight) {
          return;
        }
        const toastFp = `${unitId}|${this.routeKm()}|${this.approximateWeightTons()}|${blockReason}`;
        if (toastFp === this.lastFuelEstimateBlockToastFp) {
          return;
        }
        this.lastFuelEstimateBlockToastFp = toastFp;
        this.toast.show(blockReason, 'warning');
      }),
      switchMap((req) => {
        if (!req || this.dieselEstimateOverride()) {
          return EMPTY;
        }
        this.dieselEstimateLoading.set(true);
        return this.tripsApi.estimateFuelConsumption(req).pipe(
          catchError((err) => {
            console.error('[Trips][FuelEstimate][Error]', err);
            const detail = parseHttpApiErrorMessage(err)?.trim();
            if (detail) {
              this.toast.show(detail, 'warning');
            } else {
              this.toast.show(
                'No se pudo estimar el diesel. Revisa distancia, peso y unidad.',
                'warning',
              );
            }
            return EMPTY;
          }),
          finalize(() => this.dieselEstimateLoading.set(false)),
        );
      }),
        tap((res) => {
        if (!res) {
          return;
        }
        if (!this.dieselEstimateOverride()) {
          this.applyDieselEstimate(res);
        }
      }),
    );

    effect(() => {
      if (!this.usesMultipleEquipmentOperation()) {
        this.equipmentSecondary.set('');
      }
    });

    effect(() => {
      if (!this.unitId().trim()) {
        this.equipmentPrimary.set('');
        this.equipmentSecondary.set('');
        this.pickedUnit.set(null);
        this.assignmentUnitPerformanceKmL.set(null);
      }
    });

    effect(() => {
      this.operationType();
      this.assignmentContainerType();
      const unitId = this.unitId().trim();
      if (!unitId || this.selectedUnitMatchesManeuverConfiguration()) {
        return;
      }
      this.toast.show(this.unitConfigurationMismatchMessage(), 'warning');
    });

    effect(() => {
      const configs = this.operationConfigsFeature.activeConfigurations();
      if (configs.length === 0) {
        return;
      }
      const current = normalizeManeuverOperationCode(this.operationType());
      if (current !== this.operationType().trim()) {
        this.operationType.set(current || TRIP_DOUBLE_ARTICULATED_CONFIG_CODE);
      }
      const matches = configs.some(
        (c) => normalizeManeuverOperationCode(c.code) === current,
      );
      if (!matches && configs[0]) {
        this.operationType.set(normalizeManeuverOperationCode(configs[0].code));
      }
    });

    effect(() => {
      const centerId = this.originOperationalCenterId().trim();

      if (isOperationalCenterNewRoute(centerId)) {
        if (this.lastHandledOriginCenterId !== centerId) {
          const wasOperationalCenter =
            this.lastHandledOriginCenterId !== '' &&
            !isOperationalCenterNewRoute(this.lastHandledOriginCenterId);
          this.lastHandledOriginCenterId = centerId;
          if (wasOperationalCenter) {
            this.clearOriginRouteEndpoint();
          }
        }
        return;
      }

      if (!centerId) {
        return;
      }

      const center = this.operationalCentersFeature.centerById(centerId);
      if (!center) {
        return;
      }

      if (this.lastHandledOriginCenterId === centerId) {
        return;
      }

      this.lastHandledOriginCenterId = centerId;
      this.routeCacheActive.set(false);
      this.matchedDestinationRateId.set(null);
      const prefill = originPrefillFromOperationalCenter(center);
      if (prefill) {
        this.applyRouteEndpointPrefill('origin', prefill);
      }
    });

    effect(() => {
      if (this.originPrefillApplied()) {
        return;
      }
      const centers = this.operationalCentersFeature.centers();
      if (centers.length === 0) {
        return;
      }
      this.originPrefillApplied.set(true);
      const defaultCenter = this.operationalCentersFeature.defaultCenter();
      if (defaultCenter && !this.originOperationalCenterId().trim()) {
        this.originOperationalCenterId.set(defaultCenter.id);
      }
    });

    effect(() => {
      if (!this.includeClientBilling()) {
        this.destinationPrefillForClientId.set('');
        return;
      }
      const id = this.clientId().trim();
      if (!id || id === this.destinationPrefillForClientId()) {
        return;
      }
      const client = this.selectedFormClient();
      if (!client || client.id !== id) {
        return;
      }
      this.destinationPrefillForClientId.set(id);
      if (client.payment?.hasCredit && client.payment.creditDays != null) {
        this.creditDays.set(String(client.payment.creditDays));
      } else {
        this.creditDays.set('');
      }
      const preferred = client.payment?.defaultPaymentMethod?.trim();
      if (preferred && isTripClientPaymentMethod(preferred)) {
        this.paymentMethod.set(preferred);
      }
      const scope = this.destinationRateScope();
      this.destinationPickKey.set('');
      this.deliveryLinkedDestinationRateId.set('');
      const pickOptions = clientDestinationPickOptions(client, scope);
      if (pickOptions.length === 2) {
        const only = pickOptions[1];
        if (only?.delivery) {
          this.destinationPickKey.set(only.value);
          this.applyClientDeliveryPick(only.value);
        }
      } else if (scope === 'postal_code') {
        const prefill = destinationPrefillFromClient(client, scope);
        if (prefill) {
          this.applyRouteEndpointPrefill('destination', prefill);
        }
      }
    });

    this.mexicoGeo.preload();
    this.mexicoMunicipalities.preload();
    this.mexicoGeo
      .whenReady()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((geo) => {
        const names =
          geo?.features
            ?.map((f) => f.properties?.name?.trim() ?? '')
            .filter(Boolean) ?? [];
        this.newDestinationStateOptions.set(
          mexicanStateSelectOptionsFromGeoFeatureNames(names),
        );
      });

    effect((onCleanup) => {
      if (
        !this.showNewDestinationStateAndMunicipality() &&
        !this.showNewDestinationStateOnly()
      ) {
        this.newDestinationMunicipalityOptions.set([]);
        return;
      }
      const state = this.destinationStateName().trim();
      if (!state || this.destinationRateScope() !== 'municipality') {
        this.newDestinationMunicipalityOptions.set([]);
        return;
      }
      const sub = this.mexicoMunicipalities
        .municipalityOptionsForState(state)
        .subscribe((opts) => this.newDestinationMunicipalityOptions.set(opts));
      onCleanup(() => sub.unsubscribe());
    });

    effect(() => {
      if (!this.destinationIsNewPick()) {
        return;
      }
      const scope = this.destinationRateScope();
      const state = this.destinationStateName().trim();
      const muni = this.destinationMunicipalityName().trim();
      if (scope === 'municipality') {
        this.destinationCityMunicipality.set(
          muni && state ? `${muni}, ${state}` : state,
        );
        this.destinationLocalityText.set(muni);
        this.destination.set(
          muni && state ? `${muni}, ${state}` : state || muni,
        );
      } else if (scope === 'state' && state) {
        this.destinationCityMunicipality.set(state);
        this.destinationLocalityText.set('');
        this.destination.set(state);
      }
    });

    /** Scope CP: sincroniza municipio/estado desde el asentamiento SEPOMex. */
    effect(() => {
      if (this.destinationRateScope() !== 'postal_code') {
        return;
      }
      const settlement = this.destinationSelectedSettlement();
      this.destinationMunicipalityName.set(settlement?.municipality?.trim() ?? '');
      const stateRaw = settlement?.state?.trim() ?? '';
      this.destinationStateName.set(
        stateRaw ? canonicalMexicanStateLabel(stateRaw) : '',
      );
      this.destinationCityMunicipality.set(
        settlement ? cityMunicipalityLineFromSettlement(settlement) : '',
      );
      this.destinationLocalityText.set(settlement?.settlement?.trim() ?? '');
      this.destinationSettlementConsId.set(
        settlement?.settlementConsId?.trim() ?? '',
      );
    });

    combineLatest([
      toObservable(this.originLocalityKey),
      toObservable(this.originSettlements),
      toObservable(this.originCp),
      toObservable(this.destinationLocalityKey),
    ])
      .pipe(
        debounceTime(200),
        map(([oKey, oRows, rawOcp, dKeyPeer]) => {
          const oCp = normalizeMxPostalCodeDigits(rawOcp);
          const oS =
            oKey && oRows.length > 0
              ? (oRows.find((r) => localityKey(r) === oKey) ?? null)
              : null;
          return { oKey, oRows, oCp, oS, dKeyPeer };
        }),
        distinctUntilChanged(
          (a, b) =>
            a.oKey === b.oKey &&
            a.oCp === b.oCp &&
            a.dKeyPeer === b.dKeyPeer &&
            a.oRows.length === b.oRows.length &&
            a.oRows.map((r) => localityKey(r)).join('|') ===
              b.oRows.map((r) => localityKey(r)).join('|'),
        ),
        tap(({ oS, oKey, oRows, oCp }) => {
          const originGeoReady = !!(oKey && oS && oCp.length === 5);
          if (!originGeoReady) {
            if (!isValidLatLon(this.originCoords())) {
              this.originCoords.set(null);
            }
            this.applyRouteKm(null);
            this.routeLoading.set(false);
            this.routeFailed.set(false);
            this.originGeocodeFailed.set(false);
          }
          if (oS && oCp.length === 5) {
            this.origin.set(formatLocationLabelFromSettlement(oS, oCp));
          } else if (!oKey || oRows.length === 0) {
            this.origin.set('');
          }
        }),
        switchMap(({ oS, oKey, oCp }) => {
          if (!oKey || !oS || oCp.length !== 5) {
            return EMPTY;
          }
          if (this.shouldSkipExternalNormalization('origin', oCp)) {
            return EMPTY;
          }
          return this.photon
            .firstCoordinatesForMexicanSepomex(geocodeQueryFromSettlement(oS, oCp), {
              state: oS.state,
              municipality: oS.municipality,
              settlement: oS.settlement,
            })
            .pipe(
              tap((ll) => this.applyPhotonCoords('origin', ll)),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    combineLatest([
      toObservable(this.destinationRateScope),
      toObservable(this.destinationLocalityKey),
      toObservable(this.destinationSettlements),
      toObservable(this.destinationCp),
      toObservable(this.originLocalityKey),
    ])
      .pipe(
        debounceTime(200),
        map(([scope, dKey, dRows, rawDcp, oKeyPeer]) => {
          const dCp = normalizeMxPostalCodeDigits(rawDcp);
          const dS =
            dKey && dRows.length > 0
              ? (dRows.find((r) => localityKey(r) === dKey) ?? null)
              : null;
          return { scope, dKey, dRows, dCp, dS, oKeyPeer };
        }),
        distinctUntilChanged(
          (a, b) =>
            a.scope === b.scope &&
            a.dKey === b.dKey &&
            a.dCp === b.dCp &&
            a.oKeyPeer === b.oKeyPeer &&
            a.dRows.length === b.dRows.length &&
            a.dRows.map((r) => localityKey(r)).join('|') ===
              b.dRows.map((r) => localityKey(r)).join('|'),
        ),
        tap(({ scope, dS, dKey, dRows, dCp }) => {
          if (scope !== 'postal_code') {
            return;
          }
          const destGeoReady = !!(dKey && dS && dCp.length === 5);
          if (!destGeoReady) {
            if (!isValidLatLon(this.destinationCoords())) {
              this.destinationCoords.set(null);
            }
            this.applyRouteKm(null);
            this.routeLoading.set(false);
            this.routeFailed.set(false);
            this.destinationGeocodeFailed.set(false);
          }
          if (dS && dCp.length === 5) {
            this.destination.set(formatLocationLabelFromSettlement(dS, dCp));
          } else if (!dKey || dRows.length === 0) {
            this.destination.set('');
          }
        }),
        switchMap(({ scope, dS, dKey, dCp }) => {
          if (scope !== 'postal_code' || !dKey || !dS || dCp.length !== 5) {
            return EMPTY;
          }
          if (this.shouldSkipExternalNormalization('destination', dCp)) {
            return EMPTY;
          }
          return this.photon
            .firstCoordinatesForMexicanSepomex(geocodeQueryFromSettlement(dS, dCp), {
              state: dS.state,
              municipality: dS.municipality,
              settlement: dS.settlement,
            })
            .pipe(
              tap((ll) => this.applyPhotonCoords('destination', ll)),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    /** Geocode destino cuando la política es municipio/estado. */
    combineLatest([
      toObservable(this.destinationRateScope),
      toObservable(this.destinationMunicipalityName),
      toObservable(this.destinationStateName),
      toObservable(this.destinationLocalityText),
      toObservable(this.destinationCityMunicipality),
    ])
      .pipe(
        debounceTime(350),
        switchMap(
          ([scope, municipalityName, stateName, locality, cityMunicipality]) => {
            if (scope === 'postal_code') {
              return EMPTY;
            }
            const state = String(stateName).trim();
            const municipality =
              scope === 'municipality' ? String(municipalityName).trim() : '';
            if (!state || (scope === 'municipality' && !municipality)) {
              this.destinationCoords.set(null);
              this.destination.set('');
              this.applyRouteKm(null);
              return EMPTY;
            }
            const label =
              scope === 'state'
                ? state
                : [municipality, state].filter(Boolean).join(', ');
            this.destination.set(label);
            if (this.destinationCompletePrefillFingerprint()) {
              const coords = this.destinationCoords();
              if (isValidLatLon(coords)) {
                return EMPTY;
              }
            }
            const hints = {
              state,
              municipality,
              settlement: String(locality).trim(),
            };
            const query = [municipality, state, 'México']
              .filter(Boolean)
              .join(', ');
            return this.photon
              .firstCoordinatesForMexicanSepomex(query, hints)
              .pipe(
                tap((ll) => {
                  if (ll) {
                    this.applyPhotonCoords('destination', ll);
                  } else {
                    this.destinationCoords.set(null);
                    this.destinationGeocodeFailed.set(true);
                  }
                }),
              );
          },
        ),
        takeUntilDestroyed(),
      )
      .subscribe();

    const sameLatLon = (a: LatLon | null, b: LatLon | null): boolean => {
      if (a === b) {
        return true;
      }
      if (!a || !b) {
        return false;
      }
      return a.lat === b.lat && a.lon === b.lon;
    };

    combineLatest([toObservable(this.originCoords), toObservable(this.destinationCoords)])
      .pipe(
        debounceTime(300),
        distinctUntilChanged(([oa, da], [ob, db]) => sameLatLon(oa, ob) && sameLatLon(da, db)),
        tap(([o, d]) => {
          if (!isValidLatLon(o) || !isValidLatLon(d)) {
            this.applyRouteKm(null);
            this.routeLoading.set(false);
          }
        }),
        filter((pair): pair is [LatLon, LatLon] => {
          const [o, d] = pair;
          if (!isValidLatLon(o) || !isValidLatLon(d)) {
            return false;
          }
          if (this.routeCacheActive()) {
            return false;
          }
          if (!this.routeReadyForOsrm()) {
            return false;
          }
          return true;
        }),
        switchMap(([o, d]) => {
          this.routeLoading.set(true);
          this.routeFailed.set(false);
          return this.osrm.drivingKm(o, d).pipe(
            map((km) => ({ km, failed: km === null })),
            catchError(() => of({ km: null, failed: true })),
            finalize(() => this.routeLoading.set(false)),
          );
        }),
        tap((r) => {
          if (r !== null && typeof r === 'object' && 'km' in r) {
            const box = r as { km: number | null; failed: boolean };
            this.applyRouteKm(box.km);
            this.routeFailed.set(box.failed);
          }
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    effect((onCleanup) => {
      if (!this.dieselControlEnabled()) {
        this.resetFuelEstimateAutoState();
        return;
      }
      const sub = this.fuelEstimatePipeline$.subscribe();
      onCleanup(() => {
        sub.unsubscribe();
        this.resetFuelEstimateAutoState();
      });
    });

    effect(() => {
      const snapshot = this.operationalCentersFeature.dieselReferencePrice();
      if (!snapshot?.enabled || snapshot.pricePerLiter == null) {
        return;
      }
      this.dieselPricePerLiter.set(snapshot.pricePerLiter);
      if (this.lastAutoDieselPricePerLiter == null) {
        this.lastAutoDieselPricePerLiter = snapshot.pricePerLiter;
      }
    });

    effect(() => {
      if (
        this.applyingDieselEstimate ||
        this.applyingDieselAmountFromLiters ||
        this.applyingDieselLitersFromAmount
      ) {
        return;
      }
      const price = this.dieselPricePerLiter();
      if (price == null || !Number.isFinite(price) || price <= 0) {
        return;
      }
      const liters = parseNonNegativeNumber(this.dieselLiters());
      if (liters == null) {
        return;
      }
      const nextAmount = formatFuelEstimateMoney(liters * price);
      if (stripGroupedNumberInput(this.dieselAmount()) === stripGroupedNumberInput(nextAmount)) {
        return;
      }
      this.applyingDieselAmountFromLiters = true;
      this.dieselAmount.set(nextAmount);
      this.applyingDieselAmountFromLiters = false;
    });

    effect(() => {
      if (
        this.applyingDieselEstimate ||
        this.applyingDieselLitersFromAmount ||
        this.applyingDieselAmountFromLiters
      ) {
        return;
      }
      const price = this.dieselPricePerLiter();
      if (price == null || !Number.isFinite(price) || price <= 0) {
        return;
      }
      const amount = parseNonNegativeNumber(this.dieselAmount());
      if (amount == null) {
        return;
      }
      const nextLiters = formatFuelEstimateLiters(amount / price);
      if (stripGroupedNumberInput(this.dieselLiters()) === stripGroupedNumberInput(nextLiters)) {
        return;
      }
      this.applyingDieselLitersFromAmount = true;
      this.dieselLiters.set(nextLiters);
      this.applyingDieselLitersFromAmount = false;
    });

    effect(() => {
      const originId = this.originOperationalCenterId().trim();
      const clientId = this.clientId().trim();
      const cp = normalizeMxPostalCodeDigits(this.destinationCp());
      const destLocality = this.destinationLocalityName();
      const municipalityName = this.destinationMunicipalityName();
      const stateName = this.destinationStateName();
      const scope = normalizeDestinationRateScope(this.session.destinationRateScope());
      const op = normalizeManeuverOperationCode(this.operationType());
      const billing = this.includeClientBilling();
      const fp = destinationRateSuggestionInputFingerprint(
        originId,
        cp,
        destLocality,
        op,
        billing,
        municipalityName,
        stateName,
        scope,
      );

      if (fp !== this.lastDestinationRateInputFp) {
        this.lastDestinationRateInputFp = fp;
        this.destinationRateSuggestionLocked.set(false);
        this.routeCacheActive.set(false);
        this.matchedDestinationRateId.set(null);
      }

      const matchCtx = this.rateMatchContext();
      const matchRes = this.rateMatchResult();
      const matchPending =
        !!matchCtx && (!matchRes || matchRes.key !== matchCtx.key);
      const rate =
        matchCtx && matchRes && matchRes.key === matchCtx.key
          ? (matchRes.rate ?? undefined)
          : undefined;

      const departure = this.plannedDepartureDateTime().trim();
      const scheduleContextFp = destinationRatePlannedScheduleContextFingerprint(
        originId,
        clientId,
        cp,
        destLocality,
        rate?.id ?? '',
        municipalityName,
        stateName,
        scope,
      );
      if (scheduleContextFp !== this.lastPlannedScheduleContextFp) {
        this.lastPlannedScheduleContextFp = scheduleContextFp;
        this.resetPlannedScheduleSuggestionForContextChange();
      }

      if (!matchCtx) {
        this.destinationRateMatched.set(false);
        this.destinationRateChargeRecognized.set(false);
        this.matchedDestinationRateId.set(null);
        this.clearDestinationRateSuggestionUi();
        return;
      }

      if (matchPending) {
        return;
      }

      this.destinationRateMatched.set(rate != null);
      this.destinationRateChargeRecognized.set(
        rate != null && destinationRateHasClientChargeForOperation(rate, op),
      );

      if (!rate) {
        this.matchedDestinationRateId.set(null);
        this.clearDestinationRateSuggestionUi();
        return;
      }

      this.matchedDestinationRateId.set(rate.id);

      if (!this.destinationRateSuggestionLocked()) {
        this.applyDestinationRateSuggestion(rate, op, billing);
      }

      if (departure && dateTimeLocalValueToIso(departure)) {
        this.tryApplyPlannedScheduleFromMatchedRate(rate);
      }
    });

    toObservable(this.originCp)
      .pipe(
        map(() => normalizeMxPostalCodeDigits(this.originCp())),
        debounceTime(400),
        distinctUntilChanged(),
        switchMap((cpDigits) => {
          if (cpDigits.length !== 5) {
            this.originCpLoading.set(false);
            this.originSettlements.set([]);
            this.originLocalityKey.set('');
            this.origin.set('');
            this.originCoords.set(null);
            this.originCompletePrefillFingerprint.set(null);
            return EMPTY;
          }
          if (this.shouldSkipExternalNormalization('origin', cpDigits)) {
            this.originCpLoading.set(true);
            return this.sepomex.lookupByPostalCode(cpDigits).pipe(
              tap((rows) => {
                if (rows.length === 0) {
                  return;
                }
                const previousKey = this.originLocalityKey();
                const previousName = this.originSettlements().find(
                  (r) => localityKey(r) === previousKey,
                )?.settlement;
                this.originSettlements.set(rows);
                this.applyPendingLocalityAfterSepomex('origin', rows, previousName);
                const nextKey = this.originLocalityKey();
                if (nextKey && nextKey !== previousKey) {
                  this.originCompletePrefillFingerprint.set(
                    routeEndpointFingerprint(
                      cpDigits,
                      nextKey,
                      this.originCoords(),
                    ),
                  );
                }
              }),
              finalize(() => this.originCpLoading.set(false)),
            );
          }
          this.originCompletePrefillFingerprint.set(null);
          this.originCpLoading.set(true);
          return this.sepomex.lookupByPostalCode(cpDigits).pipe(
            tap((rows) => {
              this.originSettlements.set(rows);
              if (rows.length === 0) {
                this.originLocalityKey.set('');
                this.origin.set('');
                this.originCoords.set(null);
                this.toast.show('Código postal de origen no encontrado.', 'warning');
              } else {
                this.applyPendingLocalityAfterSepomex('origin', rows);
              }
            }),
            finalize(() => this.originCpLoading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    toObservable(this.destinationCp)
      .pipe(
        map(() => normalizeMxPostalCodeDigits(this.destinationCp())),
        debounceTime(400),
        distinctUntilChanged(),
        switchMap((cpDigits) => {
          if (cpDigits.length !== 5) {
            this.destinationCpLoading.set(false);
            this.destinationSettlements.set([]);
            this.destinationLocalityKey.set('');
            this.destination.set('');
            this.destinationCoords.set(null);
            this.destinationCompletePrefillFingerprint.set(null);
            return EMPTY;
          }
          if (this.shouldSkipExternalNormalization('destination', cpDigits)) {
            return EMPTY;
          }
          this.destinationCompletePrefillFingerprint.set(null);
          this.destinationCpLoading.set(true);
          return this.sepomex.lookupByPostalCode(cpDigits).pipe(
            tap((rows) => {
              this.destinationSettlements.set(rows);
              if (rows.length === 0) {
                this.destinationLocalityKey.set('');
                this.destination.set('');
                this.destinationCoords.set(null);
                this.toast.show('Código postal de destino no encontrado.', 'warning');
              } else {
                this.applyPendingLocalityAfterSepomex('destination', rows);
              }
            }),
            finalize(() => this.destinationCpLoading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    combineLatest([
      toObservable(this.includeClientBilling),
      toObservable(this.clientId),
    ])
      .pipe(
        map(([billing, id]) => ({
          billing,
          id: id.trim(),
        })),
        distinctUntilChanged(
          (a, b) => a.billing === b.billing && a.id === b.id,
        ),
        switchMap(({ billing, id }) => {
          if (!billing || !id) {
            this.cargoHistoryItems.set([]);
            return EMPTY;
          }
          return this.tripsApi.getClientCargoHistory(id).pipe(
            tap((res) => this.cargoHistoryItems.set(res.items ?? [])),
            catchError(() => {
              this.cargoHistoryItems.set([]);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  onCargoHistoryPicked(item: ClientCargoHistoryItem): void {
    this.cargoDescription.set(item.description);
    const op = item.operationType.trim();
    const normalizedOp = normalizeManeuverOperationCode(op);
    const validOp = this.operationOptions().some(
      (o) => normalizeManeuverOperationCode(String(o.value)) === normalizedOp,
    );
    if (validOp) {
      this.operationType.set(normalizedOp);
    }
    this.cargoCategory.set(normalizeTripCargoCategory(item.cargoCategory));
    this.containerType.set(normalizeTripContainerType(item.containerType));
    this.loadType.set(item.loadType as TripLoadType);
    this.approximateWeightTons.set(item.approximateWeightTons);
    this.onManeuverSpecChanged();
  }

  onLoadConditionSelect(value: TripLoadType): void {
    this.loadType.set(value);
  }

  onCargoCategoryChange(value: string): void {
    this.cargoCategory.set(normalizeTripCargoCategory(value));
    this.onManeuverSpecChanged();
  }

  onContainerNumberBlur(): void {
    this.containerNumber.set(normalizeTripContainerNumberInput(this.containerNumber()));
  }

  onContainerNumberSecondaryBlur(): void {
    this.containerNumberSecondary.set(
      normalizeTripContainerNumberInput(this.containerNumberSecondary()),
    );
  }

  onContainerTypeSecondaryChange(value: string): void {
    const trimmed = value.trim();
    this.containerTypeSecondary.set(
      trimmed ? normalizeTripContainerType(trimmed) : 'na',
    );
    this.onManeuverSpecChanged();
  }

  private applyPhotonCoords(side: 'origin' | 'destination', ll: LatLon | null): void {
    const current =
      side === 'origin' ? this.originCoords() : this.destinationCoords();
    if (ll) {
      if (side === 'origin') {
        this.originCoords.set(ll);
        this.originGeocodeFailed.set(false);
      } else {
        this.destinationCoords.set(ll);
        this.destinationGeocodeFailed.set(false);
      }
      return;
    }
    if (isValidLatLon(current)) {
      if (side === 'origin') {
        this.originGeocodeFailed.set(false);
      } else {
        this.destinationGeocodeFailed.set(false);
      }
      return;
    }
    if (side === 'origin') {
      this.originCoords.set(null);
      this.originGeocodeFailed.set(this.routePairReady());
    } else {
      this.destinationCoords.set(null);
      this.destinationGeocodeFailed.set(this.routePairReady());
    }
    this.applyRouteKm(null);
  }

  /** Aplica km de ida (OSRM, tarifa o reset) y sincroniza el input. */
  private applyRouteKm(km: number | null): void {
    this.routeKm.set(km);
    this.routeKmInput.set(formatRouteKmInputValue(km));
  }

  private applyPendingLocalityAfterSepomex(
    side: 'origin' | 'destination',
    rows: MxPostalSettlement[],
    currentSettlementName?: string,
  ): void {
    const pending =
      side === 'origin'
        ? this.originLocalityPending()
        : this.destinationLocalityPending();
    const currentKey =
      side === 'origin'
        ? this.originLocalityKey().trim()
        : this.destinationLocalityKey().trim();
    const resolved = this.resolveLocalityKeyAfterSepomex(
      rows,
      pending,
      currentKey,
      currentSettlementName,
    );

    if (side === 'origin') {
      this.originLocalityKey.set(resolved);
      this.originLocalityPending.set(null);
    } else {
      this.destinationLocalityKey.set(resolved);
      this.destinationLocalityPending.set(null);
    }
  }

  private resolveLocalityKeyAfterSepomex(
    rows: MxPostalSettlement[],
    pending: string | null,
    currentKey: string,
    currentSettlementName?: string,
  ): string {
    if (pending && rows.some((r) => localityKey(r) === pending)) {
      return pending;
    }
    if (pending) {
      const consMatch = rows.find((r) => r.settlementConsId === pending);
      if (consMatch) {
        return localityKey(consMatch);
      }
    }
    if (currentKey && rows.some((r) => localityKey(r) === currentKey)) {
      return currentKey;
    }
    const name = currentSettlementName?.trim().toLowerCase();
    if (name) {
      const byName = rows.find((r) => r.settlement.trim().toLowerCase() === name);
      if (byName) {
        return localityKey(byName);
      }
    }
    return rows.length === 1 ? localityKey(rows[0]!) : '';
  }

  /**
   * Omite SEPOMEX/Photon cuando el extremo coincide con un prefill completo (CP + localidad + coords).
   * Si el usuario edita CP/localidad, la huella deja de coincidir y se reactiva la normalización.
   */
  private shouldSkipExternalNormalization(
    side: 'origin' | 'destination',
    cpDigits: string,
  ): boolean {
    const stored =
      side === 'origin'
        ? this.originCompletePrefillFingerprint()
        : this.destinationCompletePrefillFingerprint();
    if (!stored) {
      return false;
    }
    const current =
      side === 'origin'
        ? this.currentEndpointFingerprint('origin')
        : this.currentEndpointFingerprint('destination');
    if (stored !== current) {
      return false;
    }
    const cp =
      side === 'origin'
        ? normalizeMxPostalCodeDigits(this.originCp())
        : normalizeMxPostalCodeDigits(this.destinationCp());
    if (cp !== cpDigits) {
      return false;
    }
    const coords = side === 'origin' ? this.originCoords() : this.destinationCoords();
    return isValidLatLon(coords);
  }

  private currentEndpointFingerprint(side: 'origin' | 'destination'): string {
    const cp = normalizeMxPostalCodeDigits(
      side === 'origin' ? this.originCp() : this.destinationCp(),
    );
    const key =
      side === 'origin' ? this.originLocalityKey() : this.destinationLocalityKey();
    const coords = side === 'origin' ? this.originCoords() : this.destinationCoords();
    return routeEndpointFingerprint(cp, key, coords);
  }

  /** Litros del estimado; monto = litros × tarifa base de diesel de la empresa. */
  private applyDieselEstimate(res: FuelEstimateResponse): void {
    const liters = formatFuelEstimateLiters(res.estimatedLiters);
    const currentTariff = this.dieselPricePerLiter();
    if (
      (currentTariff == null || currentTariff <= 0) &&
      Number.isFinite(res.dieselPricePerLiter) &&
      res.dieselPricePerLiter > 0
    ) {
      this.dieselPricePerLiter.set(res.dieselPricePerLiter);
      this.lastAutoDieselPricePerLiter = res.dieselPricePerLiter;
    }
    const tariff = this.dieselPricePerLiter();
    const amount =
      tariff != null && Number.isFinite(tariff) && tariff > 0
        ? formatFuelEstimateMoney(res.estimatedLiters * tariff)
        : formatFuelEstimateMoney(res.estimatedDieselCost);
    this.applyingDieselEstimate = true;
    this.dieselLiters.set(liters);
    this.dieselAmount.set(amount);
    this.lastAutoDieselLiters = liters;
    this.lastAutoDieselAmount = amount;
    this.applyingDieselEstimate = false;
  }

  private markDieselManualOverrideIfEdited(): void {
    if (this.applyingDieselEstimate) {
      return;
    }
    const liters = stripGroupedNumberInput(this.dieselLiters());
    const amount = stripGroupedNumberInput(this.dieselAmount());
    const autoLiters = stripGroupedNumberInput(this.lastAutoDieselLiters);
    const autoAmount = stripGroupedNumberInput(this.lastAutoDieselAmount);
    const litersEdited = liters !== '' && autoLiters !== '' && liters !== autoLiters;
    const amountEdited = amount !== '' && autoAmount !== '' && amount !== autoAmount;
    if (litersEdited || amountEdited) {
      this.dieselEstimateOverride.set(true);
    }
  }

  private clearOriginRouteEndpoint(): void {
    this.originLocalityPending.set(null);
    this.originCompletePrefillFingerprint.set(null);
    this.originSettlements.set([]);
    this.originLocalityKey.set('');
    this.originCoords.set(null);
    this.originGeocodeFailed.set(false);
    this.origin.set('');
    this.originCp.set('');
    this.originCpLoading.set(false);
    this.routeCacheActive.set(false);
    this.applyRouteKm(null);
    this.routeLoading.set(false);
    this.routeFailed.set(false);
  }

  private applyRouteEndpointPrefill(
    side: 'origin' | 'destination',
    prefill: TripRouteEndpointPrefill,
  ): void {
    if (
      side === 'destination' &&
      this.destinationRateScope() !== 'postal_code'
    ) {
      this.applyScopedDestinationPrefill(prefill);
      return;
    }

    const built = buildRouteEndpointPrefillResult(prefill);
    if (!built) {
      return;
    }

    const settlement =
      built.settlements.find((r) => localityKey(r) === built.localityKey) ??
      built.settlements[0] ??
      null;
    const routeLabel =
      settlement != null
        ? formatLocationLabelFromSettlement(settlement, built.postalCode)
        : '';

    const fingerprint = routeEndpointFingerprint(
      built.postalCode,
      built.localityKey,
      built.coords,
    );

    if (side === 'origin') {
      if (built.complete) {
        this.originLocalityPending.set(null);
        this.originCompletePrefillFingerprint.set(fingerprint);
      } else {
        this.originLocalityPending.set(built.localityKey);
        this.originCompletePrefillFingerprint.set(null);
      }
      this.originSettlements.set(built.settlements);
      this.originLocalityKey.set(built.localityKey);
      if (built.coords) {
        this.originCoords.set(built.coords);
        this.originGeocodeFailed.set(false);
      }
      if (routeLabel) {
        this.origin.set(routeLabel);
      }
      this.originCp.set(built.postalCode);
    } else {
      if (built.complete) {
        this.destinationLocalityPending.set(null);
        this.destinationCompletePrefillFingerprint.set(fingerprint);
      } else {
        this.destinationLocalityPending.set(built.localityKey);
        this.destinationCompletePrefillFingerprint.set(null);
      }
      this.destinationSettlements.set(built.settlements);
      this.destinationLocalityKey.set(built.localityKey);
      if (built.coords) {
        this.destinationCoords.set(built.coords);
        this.destinationGeocodeFailed.set(false);
      }
      if (routeLabel) {
        this.destination.set(routeLabel);
      }
      this.destinationCp.set(built.postalCode);
      if (prefill.municipalityName != null) {
        this.destinationMunicipalityName.set(prefill.municipalityName);
      }
      if (prefill.stateName != null) {
        this.destinationStateName.set(prefill.stateName);
      }
      if (prefill.cityMunicipality != null) {
        this.destinationCityMunicipality.set(prefill.cityMunicipality);
      }
      if (prefill.locality != null) {
        this.destinationLocalityText.set(prefill.locality);
      }
      if (prefill.settlementConsId != null) {
        this.destinationSettlementConsId.set(prefill.settlementConsId);
      }
    }
  }

  private applyScopedDestinationPrefill(
    prefill: TripRouteEndpointPrefill,
  ): void {
    const stateName = prefill.stateName?.trim()
      ? canonicalMexicanStateLabel(prefill.stateName)
      : '';
    const municipalityName = prefill.municipalityName?.trim() || '';
    const cityMunicipality =
      prefill.cityMunicipality?.trim() ||
      (this.destinationRateScope() === 'state'
        ? stateName
        : [municipalityName, stateName].filter(Boolean).join(', '));
    this.destinationCp.set(
      normalizeMxPostalCodeDigits(prefill.postalCode).length === 5
        ? normalizeMxPostalCodeDigits(prefill.postalCode)
        : '',
    );
    this.destinationMunicipalityName.set(municipalityName);
    this.destinationStateName.set(stateName);
    this.destinationCityMunicipality.set(cityMunicipality);
    this.destinationLocalityText.set(prefill.locality?.trim() || municipalityName);
    this.destinationSettlementConsId.set(prefill.settlementConsId?.trim() || '');
    this.destination.set(cityMunicipality || stateName);
    const coords = latLonFromPrefill(prefill.latitude, prefill.longitude);
    if (coords) {
      this.destinationCoords.set(coords);
      this.destinationGeocodeFailed.set(false);
      this.destinationCompletePrefillFingerprint.set(
        `${cityMunicipality}|${coords.lat}|${coords.lon}`,
      );
    } else {
      this.destinationCompletePrefillFingerprint.set(null);
    }
  }

  onScopedDestinationRouteReset(): void {
    this.destinationCoords.set(null);
    this.destinationCompletePrefillFingerprint.set(null);
    this.destinationGeocodeFailed.set(false);
    this.deliveryLinkedDestinationRateId.set('');
    this.applyRouteKm(null);
    this.routeLoading.set(false);
    this.routeFailed.set(false);
    this.matchedDestinationRateId.set(null);
    this.destinationRateMatched.set(false);
  }

  @HostListener('document:keydown', ['$event'])
  onDocKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      this.dismiss.emit();
    }
  }

  onDocumentsSelected(ev: Event, kind: TripDocumentKind): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    const target =
      kind === 'load'
        ? this.filesLoad
        : kind === 'operational_costs'
          ? this.filesOperationalCosts
          : this.filesBilling;
    target.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeAttachedFile(kind: TripDocumentKind, index: number): void {
    const target =
      kind === 'load'
        ? this.filesLoad
        : kind === 'operational_costs'
          ? this.filesOperationalCosts
          : this.filesBilling;
    target.update((prev) => prev.filter((_, i) => i !== index));
  }

  onUnitPicked(ev: UnitPickedEvent): void {
    this.pickedUnit.set(ev.unit);
    this.assignmentUnitPerformanceKmL.set(
      parseUnitPerformanceKmL(ev.unit.fleetMeta?.approximatePerformanceKmL),
    );
    this.equipmentPrimary.set(ev.equipmentIds[0] ?? '');
    this.equipmentSecondary.set(ev.equipmentIds[1] ?? '');
  }

  /** Carga perezosa: unidades (y configs, la compatibilidad depende de ellas). */
  onUnitInputFocus(): void {
    this.catalog.ensureUnitsLoaded(this.currentUnitCatalogQuery());
    this.operationConfigsFeature.loadOperationConfigurations();
  }

  onOperationTypeChange(value: string): void {
    this.operationType.set(normalizeManeuverOperationCode(value));
    this.onManeuverSpecChanged();
  }

  onContainerTypeChange(value: string): void {
    const trimmed = value.trim();
    this.containerType.set(
      trimmed ? normalizeTripContainerType(trimmed) : 'na',
    );
    this.onManeuverSpecChanged();
  }

  private onManeuverSpecChanged(): void {
    this.applyUnitAssignmentFilter.set(true);
    this.catalog.syncLoadedUnitsFilter(this.currentUnitCatalogQuery());
  }

  private currentUnitAssignmentQuery():
    | { operationType: string; containerType: string }
    | undefined {
    if (!this.applyUnitAssignmentFilter()) {
      return undefined;
    }
    return {
      operationType: this.operationType(),
      containerType: this.assignmentContainerType(),
    };
  }

  private currentUnitCatalogQuery(): {
    operationType?: string;
    containerType?: string;
    available: boolean;
  } {
    return {
      ...(this.currentUnitAssignmentQuery() ?? {}),
      available: false,
    };
  }

  onOperatorInputFocus(): void {
    this.catalog.ensureOperatorsLoaded({ available: false });
  }

  private clearAssignmentForLiveSchedule(): void {
    const hadUnit = Boolean(this.unitId().trim());
    const hadOperator = Boolean(this.assignedOperatorId().trim());
    if (!hadUnit && !hadOperator) {
      return;
    }
    this.assignedOperatorId.set('');
    this.unitId.set('');
    this.pickedUnit.set(null);
    this.assignmentUnitPerformanceKmL.set(null);
    this.equipmentPrimary.set('');
    this.equipmentSecondary.set('');
    this.toast.show(
      'Las fechas ya pueden llegar hoy: vuelve a elegir unidad y operador disponibles.',
      'warning',
    );
  }

  onOperationConfigFocus(): void {
    this.operationConfigsFeature.loadOperationConfigurations();
  }

  private unitConfigurationMismatchMessage(): string {
    return (
      'La unidad seleccionada no es compatible con contenedor en esta configuración. ' +
      'Ajusta el tipo de mercancía, la configuración o la unidad.'
    );
  }

  private loadOperationalTripsForSchedule(): void {
    this.tripsApi
      .getAllTrips({ status: TRIPS_OPERATIONAL_STATUS_FILTER })
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe((items) => this.operationalTripsForSchedule.set(items));
  }

  private validateAssignmentScheduleConflictMessage(): string | null {
    if (this.historicalAssignment()) {
      return null;
    }
    const window = this.candidateAssignmentSchedule();
    if (!window) {
      return null;
    }
    const unitId = this.unitId().trim();
    const operatorId = this.assignedOperatorId().trim();
    if (!unitId && !operatorId) {
      return null;
    }
    const conflicts = maneuverScheduleAssignmentConflicts(
      this.operationalTripsForSchedule(),
      window,
      { unitId, operatorId },
    );
    return maneuverScheduleAssignmentConflictMessage(conflicts);
  }

  private formatProvisionMoney(raw: string): string {
    const n = parseNonNegativeNumber(raw);
    if (n == null) {
      return '—';
    }
    return formatFuelEstimateMoney(n);
  }

  private labelForEquipmentId(id: string): string {
    const v = id.trim();
    if (!v) {
      return '';
    }
    const row = this.selectedUnitHitchedEquipment().find((e) => e.id === v);
    return row ? formatManeuverEquipmentLabel(row) : v;
  }

  private toastIfRequiredEmpty(value: string, fieldLabel: string): boolean {
    if (value.trim() === '') {
      this.toast.show(`El campo «${fieldLabel}» es obligatorio.`, 'warning');
      return true;
    }
    return false;
  }

  private toastIfInvalidNonNegativeNumber(raw: string, fieldLabel: string): boolean {
    const s = stripGroupedNumberInput(raw);
    if (s === '') {
      this.toast.show(`El campo «${fieldLabel}» es obligatorio.`, 'warning');
      return true;
    }
    const n = parseNonNegativeNumber(raw);
    if (n === null) {
      this.toast.show(`«${fieldLabel}» no tiene un valor numérico válido.`, 'warning');
      return true;
    }
    return false;
  }

  private toastIfInvalidOptionalNonNegativeNumber(raw: string, fieldLabel: string): boolean {
    const s = stripGroupedNumberInput(raw);
    if (s === '') {
      return false;
    }
    const n = parseNonNegativeNumber(raw);
    if (n === null) {
      this.toast.show(`«${fieldLabel}» no tiene un valor numérico válido.`, 'warning');
      return true;
    }
    return false;
  }

  private sanitizePlannedScheduleAfterDepartureChange(): void {
    const dep = this.plannedDepartureDateTime().trim();
    const arr = this.plannedArrivalDateTime().trim();
    const fin = this.plannedCompletionDateTime().trim();
    let cleared = false;

    if (arr && plannedScheduleArrivalOrderIssue(dep, arr)) {
      this.plannedArrivalDateTime.set('');
      cleared = true;
    }
    if (
      fin &&
      (plannedScheduleCompletionDepartureOrderIssue(dep, fin) ||
        plannedScheduleCompletionOrderIssue(arr, fin))
    ) {
      this.plannedCompletionDateTime.set('');
      cleared = true;
    }

    if (cleared) {
      this.plannedScheduleSuggestionUi.set('manual');
      this.lastAutoPlannedArrival = '';
      this.lastAutoPlannedCompletion = '';
    }
  }

  private sanitizeLoadDateAfterDepartureChange(): void {
    const load = this.loadDate().trim();
    const dep = this.plannedDepartureDateTime().trim();
    const issue = loadDateDepartureIssue(load, dep);
    if (!issue) {
      return;
    }
    this.loadDate.set('');
    this.toast.show(issue, 'warning');
  }

  onLoadDateBlur(): void {
    const load = this.loadDate().trim();
    if (!load) {
      return;
    }
    const dep = this.plannedDepartureDateTime().trim();
    if (!dep) {
      this.toast.show('Indica primero la fecha y hora de salida.', 'warning');
      this.loadDate.set('');
      return;
    }
    const issue = loadDateDepartureIssue(load, dep);
    if (issue) {
      this.toast.show(issue, 'warning');
      this.loadDate.set('');
    }
  }

  private maybeToastPlannedScheduleOrder(): void {
    if (this.plannedScheduleValid()) {
      return;
    }
    const dep = this.plannedDepartureDateTime().trim();
    const arr = this.plannedArrivalDateTime().trim();
    const fin = this.plannedCompletionDateTime().trim();
    const message = plannedScheduleOrderToastMessage(dep, arr, fin);
    if (message) {
      this.toast.show(message, 'warning');
      return;
    }
    if (!dep || !arr || !fin) {
      return;
    }
    this.toast.show(
      'El plan debe cumplir: salida ≤ cita cliente ≤ llegada origen.',
      'warning',
    );
  }

  onOriginCpBlur(): void {
    const digits = normalizeMxPostalCodeDigits(this.originCp());
    if (digits !== this.originCp()) {
      this.originCp.set(digits);
    }
    if (digits.length === 0) {
      this.toast.show('Indica el código postal de origen (5 dígitos).', 'warning');
      return;
    }
    if (digits.length !== 5) {
      this.toast.show('El código postal de origen debe tener 5 dígitos.', 'warning');
    }
  }

  onDestinationCpBlur(): void {
    const digits = normalizeMxPostalCodeDigits(this.destinationCp());
    if (digits !== this.destinationCp()) {
      this.destinationCp.set(digits);
    }
    if (digits.length === 0) {
      this.toast.show('Indica el código postal de destino (5 dígitos).', 'warning');
      return;
    }
    if (digits.length !== 5) {
      this.toast.show('El código postal de destino debe tener 5 dígitos.', 'warning');
      return;
    }
    this.applyClientDeliveryPrefillForCp(digits);
  }

  onDestinationCpSuggestionPicked(cp: string): void {
    const digits = normalizeMxPostalCodeDigits(cp);
    if (digits.length !== 5) {
      return;
    }
    this.applyClientDeliveryPrefillForCp(digits, true);
  }

  onClientDestinationPicked(key: string): void {
    const value = key.trim();
    this.destinationPickKey.set(value);
    if (!value) {
      return;
    }
    if (isTripsClientDestinationPickNew(value)) {
      this.resetDestinationEndpointForNewPick();
      this.applyUnknownDestinationCostDefaults();
      return;
    }
    this.applyClientDeliveryPick(value);
  }

  onNewDestinationStatePicked(value: string): void {
    const next = canonicalMexicanStateLabel(value);
    const prev = this.destinationStateName().trim();
    this.destinationStateName.set(next);
    if (next !== prev) {
      this.destinationMunicipalityName.set('');
    }
    this.applyUnknownDestinationCostDefaults();
  }

  onNewDestinationMunicipalityPicked(value: string): void {
    this.destinationMunicipalityName.set(value.trim());
    this.applyUnknownDestinationCostDefaults();
  }

  private applyClientDeliveryPick(pickKey: string): void {
    const delivery = findClientDeliveryForDestinationPick(
      this.selectedFormClient(),
      this.destinationRateScope(),
      pickKey,
    );
    if (!delivery) {
      return;
    }
    this.deliveryLinkedDestinationRateId.set(
      delivery.destinationRateId?.trim() ?? '',
    );
    const prefill = destinationPrefillFromDelivery(
      delivery,
      this.destinationRateScope(),
    );
    if (prefill) {
      this.applyRouteEndpointPrefill('destination', prefill);
    }
  }

  private resetDestinationEndpointForNewPick(): void {
    this.deliveryLinkedDestinationRateId.set('');
    this.destinationCp.set('');
    this.destinationSettlements.set([]);
    this.destinationLocalityKey.set('');
    this.destinationCityMunicipality.set('');
    this.destinationLocalityText.set('');
    this.destinationSettlementConsId.set('');
    this.destinationMunicipalityName.set('');
    this.destinationStateName.set('');
    this.destination.set('');
    this.destinationCoords.set(null);
    this.destinationGeocodeFailed.set(false);
    this.destinationCompletePrefillFingerprint.set(null);
    this.matchedDestinationRateId.set(null);
    this.destinationRateMatched.set(false);
    this.destinationRateChargeRecognized.set(false);
  }

  private applyUnknownDestinationCostDefaults(): void {
    this.destinationRateSuggestionLocked.set(true);
    this.matchedDestinationRateId.set(null);
    this.deliveryLinkedDestinationRateId.set('');
    this.destinationRateMatched.set(false);
    this.destinationRateChargeRecognized.set(false);
    this.clientCharge.set('0');
    this.casetasAmount.set('0');
    this.operatorQuota.set('0');
    this.perDiemAmount.set('0');
    this.clientChargeSuggestionUi.set('manual');
    this.casetasSuggestionUi.set('manual');
    this.operatorQuotaSuggestionUi.set('manual');
    this.perDiemSuggestionUi.set('manual');
  }

  private validateNewClientDestinationBeforeSubmit(): string | null {
    if (!this.includeClientBilling() || !this.destinationIsNewPick()) {
      return null;
    }
    const scope = this.destinationRateScope();
    return validateClientDeliveryLocation({
      scope,
      postalCode: this.destinationCp(),
      cityMunicipality: this.destinationCityMunicipality(),
      locality: this.destinationLocalityName(),
      settlementConsId: this.destinationSettlementConsId(),
      municipalityName: this.destinationMunicipalityName(),
      stateName: this.destinationStateName(),
    });
  }

  private registerNewClientDeliveryAfterTrip(): Observable<void> {
    if (!this.includeClientBilling() || !this.destinationIsNewPick()) {
      return of(undefined);
    }
    const clientId = this.clientId().trim();
    if (!clientId) {
      return of(undefined);
    }
    const coords = this.destinationCoords();
    const scope = this.destinationRateScope();
    const delivery = buildClientDeliveryPayload({
      scope,
      postalCode: this.destinationCp(),
      cityMunicipality: this.destinationCityMunicipality(),
      locality: this.destinationLocalityName(),
      settlementConsId: this.destinationSettlementConsId(),
      municipalityName: this.destinationMunicipalityName(),
      stateName: this.destinationStateName(),
      latitude: coords?.lat ?? null,
      longitude: coords?.lon ?? null,
      isUnpricedRoute: true,
    });
    if (!delivery) {
      return of(undefined);
    }
    return this.clientsApi.getClientById(clientId).pipe(
      switchMap((client) => {
        if (!client) {
          return of(undefined);
        }
        const { client: updated, added } = appendClientDeliveryIfAbsent(
          client,
          delivery,
        );
        if (!added) {
          return of(undefined);
        }
        return this.clientsApi
          .patchClientById(updated)
          .pipe(map(() => undefined));
      }),
      catchError(() => of(undefined)),
    );
  }

  private applyClientDeliveryPrefillForCp(cpDigits: string, force = false): void {
    const currentLocality = this.destinationLocalityName();
    const delivery = findClientDeliveryForRoute(
      this.selectedFormClient(),
      cpDigits,
      force ? undefined : currentLocality || undefined,
    );
    if (!delivery) {
      return;
    }
    this.deliveryLinkedDestinationRateId.set(
      delivery.destinationRateId?.trim() ?? '',
    );
    const deliveryLocality = (delivery.locality ?? '').trim().toLowerCase();
    if (
      !force &&
      currentLocality &&
      deliveryLocality &&
      currentLocality.toLowerCase() !== deliveryLocality
    ) {
      return;
    }
    const prefill = destinationPrefillFromDelivery(
      delivery,
      this.destinationRateScope(),
    );
    if (prefill) {
      this.applyRouteEndpointPrefill('destination', prefill);
    }
  }

  onClientBlur(): void {
    if (!this.includeClientBilling()) {
      return;
    }
    const name = this.clientName().trim();
    if (!name) {
      this.toastIfRequiredEmpty(name, 'Cliente');
      return;
    }
    if (this.clientNameDuplicateConflict()) {
      this.toast.show(
        'Ya existe un cliente con ese nombre. Elígelo de la lista.',
        'warning',
      );
    }
  }

  onUnitBlur(): void {
    if (this.unitId().trim() === '') {
      this.toast.show('Selecciona una unidad.', 'warning');
      return;
    }
    if (!this.selectedUnitMatchesManeuverConfiguration()) {
      this.toast.show(this.unitConfigurationMismatchMessage(), 'warning');
    }
  }

  onPlannedDepartureBlur(): void {
    const t = this.plannedDepartureDateTime().trim();
    if (!t) {
      if (this.plannedScheduleSuggestionUi() === 'auto') {
        this.clearPlannedScheduleAutoFields();
      }
      this.toast.show('Indica fecha y hora de salida.', 'warning');
      this.maybeToastPlannedScheduleOrder();
      return;
    }
    if (!dateTimeLocalValueToIso(t)) {
      this.toast.show('La fecha y hora de salida no son válidas.', 'warning');
      return;
    }
    if (this.plannedScheduleSuggestionUi() !== 'manual') {
      this.tryApplyPlannedScheduleFromMatchedRate();
    }
    this.sanitizePlannedScheduleAfterDepartureChange();
    this.sanitizeLoadDateAfterDepartureChange();
    this.maybeToastPlannedScheduleOrder();
  }

  onPlannedArrivalBlur(): void {
    this.markPlannedScheduleManualOverrideIfEdited();
    const dep = this.plannedDepartureDateTime().trim();
    const t = this.plannedArrivalDateTime().trim();
    const orderIssue = plannedScheduleArrivalOrderIssue(dep, t);
    if (orderIssue) {
      this.toast.show(orderIssue, 'warning');
      return;
    }
    if (!t) {
      this.toast.show('Indica fecha y hora de cita cliente.', 'warning');
      this.maybeToastPlannedScheduleOrder();
      return;
    }
    if (!dateTimeLocalValueToIso(t)) {
      this.toast.show('La fecha y hora de cita cliente no son válidas.', 'warning');
      return;
    }
    this.maybeToastPlannedScheduleOrder();
  }

  onPlannedCompletionBlur(): void {
    this.markPlannedScheduleManualOverrideIfEdited();
    const dep = this.plannedDepartureDateTime().trim();
    const arr = this.plannedArrivalDateTime().trim();
    const t = this.plannedCompletionDateTime().trim();
    const departureOrderIssue = plannedScheduleCompletionDepartureOrderIssue(dep, t);
    if (departureOrderIssue) {
      this.toast.show(departureOrderIssue, 'warning');
      return;
    }
    const orderIssue = plannedScheduleCompletionOrderIssue(arr, t);
    if (orderIssue) {
      this.toast.show(orderIssue, 'warning');
      return;
    }
    if (!t) {
      this.toast.show('Indica fecha y hora de llegada origen.', 'warning');
      this.maybeToastPlannedScheduleOrder();
      return;
    }
    if (!dateTimeLocalValueToIso(t)) {
      this.toast.show('La fecha y hora de llegada origen no son válidas.', 'warning');
      return;
    }
    this.maybeToastPlannedScheduleOrder();
  }

  onRouteKmTyped(raw: string): void {
    this.routeKmInput.set(raw);
    const parsed = parseRouteKmOneWayInput(raw);
    if (parsed == null) {
      return;
    }
    this.routeKm.set(parsed);
    this.routeFailed.set(false);
  }

  onRouteKmBlur(): void {
    const parsed = parseRouteKmOneWayInput(this.routeKmInput());
    if (parsed != null) {
      this.routeKm.set(parsed);
      this.routeKmInput.set(formatRouteKmInputValue(parsed));
      this.routeFailed.set(false);
      return;
    }
    this.routeKmInput.set(formatRouteKmInputValue(this.routeKm()));
  }

  onDieselLitersBlur(): void {
    this.markDieselManualOverrideIfEdited();
    this.toastIfInvalidNonNegativeNumber(this.dieselLiters(), 'Diesel (litros)');
  }

  onDieselAmountBlur(): void {
    this.markDieselManualOverrideIfEdited();
    this.toastIfInvalidNonNegativeNumber(this.dieselAmount(), 'Diesel (monto)');
  }

  onCasetasBlur(): void {
    this.markDestinationRateManualOverrideIfEdited();
    this.toastIfInvalidNonNegativeNumber(this.casetasAmount(), 'Casetas');
  }

  onOperatorQuotaBlur(): void {
    this.markDestinationRateManualOverrideIfEdited();
    this.toastIfInvalidNonNegativeNumber(this.operatorQuota(), 'Operador');
  }

  onPerDiemAmountBlur(): void {
    this.markDestinationRateManualOverrideIfEdited();
    this.toastIfInvalidOptionalNonNegativeNumber(this.perDiemAmount(), 'Viáticos');
  }

  onAssignedOperatorBlur(): void {
    if (this.assignedOperatorId().trim() === '') {
      this.toast.show('Selecciona un operador disponible.', 'warning');
    }
  }

  onClientChargeBlur(): void {
    if (!this.includeClientBilling()) {
      return;
    }
    this.markDestinationRateManualOverrideIfEdited();
    this.toastIfInvalidNonNegativeNumber(this.clientCharge(), 'Cobro');
  }

  submit(): void {
    if (this.creating()) {
      return;
    }
    const scheduleConflictMsg = this.validateAssignmentScheduleConflictMessage();
    if (scheduleConflictMsg) {
      this.toast.show(scheduleConflictMsg, 'warning');
      return;
    }
    if (this.includeClientBilling()) {
      if (this.clientNameDuplicateConflict()) {
        this.toast.show(
          'Ya existe un cliente con ese nombre. Elígelo de la lista.',
          'warning',
        );
        return;
      }
      if (!this.clientId().trim() && !this.willCreateNewClient()) {
        this.toast.show('Selecciona un cliente de la lista.', 'warning');
        return;
      }
      if (this.willCreateNewClient()) {
        if (!this.destinationIsNewPick()) {
          this.toast.show(
            'Para un cliente nuevo elige «Nuevo destino» y completa la ruta.',
            'warning',
          );
          return;
        }
      } else if (!this.destinationPickKey().trim()) {
        this.toast.show('Selecciona el lugar de destino del cliente.', 'warning');
        return;
      }
    }
    const newDestErr = this.validateNewClientDestinationBeforeSubmit();
    if (newDestErr) {
      this.toast.show(newDestErr, 'warning');
      return;
    }
    const selectedConfig = this.selectedOperationConfig();
    const eq1 = this.equipmentPrimary().trim();
    const eq2 = this.equipmentSecondary().trim();
    const result = buildTripsNewDrawerSubmitResult({
      originCp: this.originCp(),
      destinationCp: this.destinationCp(),
      originSettlements: this.originSettlements(),
      destinationSettlements: this.destinationSettlements(),
      originLocalityKey: this.originLocalityKey(),
      destinationLocalityKey: this.destinationLocalityKey(),
      destinationRateScope: this.destinationRateScope(),
      destinationMunicipalityName: this.destinationMunicipalityName(),
      destinationStateName: this.destinationStateName(),
      destinationCityMunicipality: this.destinationCityMunicipality(),
      destinationLocalityName: this.destinationLocalityName(),
      origin: this.origin(),
      destination: this.destination(),
      includeClientBilling: this.includeClientBilling(),
      clientName: this.clientName(),
      clientId: this.clientId(),
      pendingNewClientRegistration:
        this.includeClientBilling() && this.willCreateNewClient(),
      unitId: this.unitId(),
      unitMatchesConfig: this.selectedUnitMatchesManeuverConfiguration(),
      unitConfigMismatchMessage: this.unitConfigurationMismatchMessage(),
      assignedOperatorId: this.assignedOperatorId(),
      operationType: this.operationType(),
      selectedOperationConfigId: selectedConfig?.id,
      selectedOperationConfigName: selectedConfig?.name,
      usesMultipleEquipment: this.usesMultipleEquipmentOperation(),
      unitRequiresHitchedEquipment: this.selectedUnitRequiresHitchedEquipment(),
      equipmentPrimaryId: eq1,
      equipmentSecondaryId: eq2,
      equipmentPrimaryLabel: this.labelForEquipmentId(eq1),
      equipmentSecondaryLabel: this.labelForEquipmentId(eq2),
      plannedDepartureDateTime: this.plannedDepartureDateTime(),
      plannedArrivalDateTime: this.plannedArrivalDateTime(),
      plannedCompletionDateTime: this.plannedCompletionDateTime(),
      dieselLiters: this.dieselLiters(),
      dieselAmount: this.dieselAmount(),
      casetasAmount: this.casetasAmount(),
      operatorQuota: this.operatorQuota(),
      perDiemAmount: this.perDiemAmount(),
      clientCharge: this.clientCharge(),
      creditDays: this.creditDays(),
      requiresInvoice: this.requiresInvoice(),
      paymentMethod: this.paymentMethod(),
      loadType: this.loadType(),
      cargoCategory: this.cargoCategory(),
      containerType: this.containerType(),
      containerNumber: this.containerNumber(),
      containerTypeSecondary: this.containerTypeSecondary(),
      containerNumberSecondary: this.containerNumberSecondary(),
      usesDoubleContainerSlots: this.usesDoubleContainerSlots(),
      includeLoadDetails: this.includeLoadDetails(),
      cargoDescription: this.cargoDescription(),
      approximateWeightTons: this.approximateWeightTons(),
      loadDate: this.loadDate(),
      loadPlace: this.loadPlace(),
      routeKm: this.routeKm(),
      matchedDestinationRateId: this.matchedDestinationRateId(),
      originOperationalCenterId: this.originOperationalCenterId(),
    });
    if (!result.ok) {
      this.toast.show(result.message, 'warning');
      return;
    }
    const newClient = this.willCreateNewClient();
    const offerRate = this.shouldOfferNewDestinationRate();
    if (newClient || offerRate) {
      this.pendingProvisionPayload = result.payload;
      this.provisionModalNewClient.set(newClient);
      this.provisionModalOfferRate.set(offerRate);
      this.provisionAddRateChecked.set(false);
      this.provisionConfirmOpen.set(true);
      return;
    }
    if (result.completionInPast) {
      this.pendingCreatePayload = result.payload;
      this.pastCompletionConfirmOpen.set(true);
      return;
    }
    this.runCreateTrip(result.payload, {
      provisionNewClient: false,
      addDestinationRate: false,
      skipNewClientDeliveryPatch: false,
    });
  }

  confirmProvisionCreate(): void {
    const payload = this.pendingProvisionPayload;
    if (!payload) {
      this.provisionConfirmOpen.set(false);
      return;
    }
    const options = {
      provisionNewClient: this.provisionModalNewClient(),
      addDestinationRate:
        this.provisionModalOfferRate() && this.provisionAddRateChecked(),
      skipNewClientDeliveryPatch:
        this.provisionModalNewClient() && this.destinationIsNewPick(),
    };
    this.provisionConfirmOpen.set(false);
    this.pendingProvisionPayload = null;
    this.provisionAddRateChecked.set(false);
    if (
      payload.plannedCompletionAt &&
      isPlannedCompletionInPast(payload.plannedCompletionAt)
    ) {
      this.pendingCreatePayload = payload;
      this.pendingProvisionOptions = options;
      this.pastCompletionConfirmOpen.set(true);
      return;
    }
    this.runCreateTrip(payload, options);
  }

  cancelProvisionCreate(): void {
    this.provisionConfirmOpen.set(false);
    this.pendingProvisionPayload = null;
    this.provisionAddRateChecked.set(false);
  }

  confirmPastCompletionCreate(): void {
    const payload = this.pendingCreatePayload;
    if (!payload) {
      this.pastCompletionConfirmOpen.set(false);
      return;
    }
    const options = this.pendingProvisionOptions ?? {
      provisionNewClient: false,
      addDestinationRate: false,
      skipNewClientDeliveryPatch: false,
    };
    this.pastCompletionConfirmOpen.set(false);
    this.pendingCreatePayload = null;
    this.pendingProvisionOptions = null;
    this.runCreateTrip(payload, options);
  }

  cancelPastCompletionCreate(): void {
    this.pastCompletionConfirmOpen.set(false);
    this.pendingCreatePayload = null;
    this.pendingProvisionOptions = null;
  }

  readonly provisionOperationLabel = computed(
    () => this.selectedOperationConfig()?.name?.trim() || this.operationType(),
  );

  readonly provisionPaymentMethodLabel = computed(() =>
    tripManeuverPaymentMethodLabel(this.paymentMethod()),
  );

  readonly provisionCreditSummary = computed(() => {
    const days = parseTripsNewDrawerCreditDays(this.creditDays());
    if (days > 0) {
      return `${days} día${days === 1 ? '' : 's'} de crédito`;
    }
    return 'Sin crédito (contado)';
  });

  readonly maneuverEquipmentsForAxleCount = computed(() => {
    const hitched = this.selectedUnitHitchedEquipment();
    const resolve = (id: string) =>
      hitched.find((e) => resourceIdsEqual(e.id, id.trim()));
    const out: Equipment[] = [];
    const primaryId = this.equipmentPrimary().trim();
    if (primaryId) {
      const row = resolve(primaryId);
      if (row) {
        out.push(row);
      }
    } else if (hitched[0]) {
      out.push(hitched[0]);
    }
    if (this.usesMultipleEquipmentOperation()) {
      const secondaryId = this.equipmentSecondary().trim();
      if (secondaryId) {
        const row = resolve(secondaryId);
        if (row) {
          out.push(row);
        }
      } else if (hitched[1]) {
        out.push(hitched[1]);
      }
    }
    return out;
  });

  readonly maneuverConvoyAxleCount = computed(() =>
    maneuverConvoyAxleCount({
      unit: this.selectedUnit(),
      equipments: this.maneuverEquipmentsForAxleCount(),
    }),
  );

  readonly provisionOriginCenterLabel = computed(() => {
    const id = this.originOperationalCenterId().trim();
    return this.operationalCentersFeature.centerById(id)?.name?.trim() || '—';
  });

  readonly provisionDestinationSummaryLabel = computed(() => {
    const scope = this.destinationRateScope();
    if (scope === 'state') {
      return this.destinationStateName().trim() || '—';
    }
    if (scope === 'municipality') {
      return (
        [this.destinationMunicipalityName().trim(), this.destinationStateName().trim()]
          .filter(Boolean)
          .join(', ') || '—'
      );
    }
    const line = [
      this.destinationLocalityName().trim() || this.destination().trim(),
      this.destinationCityMunicipality().trim() || this.destinationCityLine().trim(),
      this.destinationCp().trim().length === 5
        ? `CP ${this.destinationCp().trim()}`
        : '',
    ].filter(Boolean);
    return line.join(' · ') || '—';
  });

  readonly provisionRouteKmLabel = computed(() => {
    const km = this.routeKm();
    return km != null && km > 0 ? `${km.toFixed(1)} km (ida)` : '—';
  });

  readonly provisionRateDriveTimesLabel = computed(() => {
    const t = this.destinationRateEstimatedDriveTimeStringsForProvision();
    if (t.arrival && t.returnValue) {
      return `Ida ${t.arrival} h · Retorno ${t.returnValue} h`;
    }
    return '—';
  });

  readonly provisionRateAxleLabel = computed(() => {
    const n = this.maneuverConvoyAxleCount();
    if (n == null) {
      return '—';
    }
    return `${n} ejes`;
  });

  readonly provisionRateChargeLabel = computed(() =>
    this.formatProvisionMoney(this.clientCharge()),
  );
  readonly provisionRateOperatorLabel = computed(() =>
    this.formatProvisionMoney(this.operatorQuota()),
  );
  readonly provisionRateCasetasLabel = computed(() =>
    this.formatProvisionMoney(this.casetasAmount()),
  );
  readonly provisionRatePerDiemLabel = computed(() =>
    this.formatProvisionMoney(this.perDiemAmount()),
  );

  private runProvisioningSteps$(
    payload: CreateTripPayload,
    options: {
      provisionNewClient: boolean;
      addDestinationRate: boolean;
      skipNewClientDeliveryPatch: boolean;
    },
  ): Observable<CreateTripPayload> {
    const client$ = options.provisionNewClient
      ? this.createNewClientForManeuver$(options.skipNewClientDeliveryPatch)
      : of(null as Client | null);
    return client$.pipe(
      switchMap((client) => {
        let next = payload;
        if (client) {
          next = {
            ...next,
            clientId: client.id,
            clientName: client.name,
          };
          this.clientId.set(client.id);
          this.catalog.reloadClientsPicker();
        }
        if (!options.addDestinationRate) {
          return of(next);
        }
        return this.createDestinationRateForManeuver$().pipe(
          map((rate) => ({ ...next, destinationRateId: rate.id })),
          catchError((err: unknown) => {
            if (err instanceof HttpErrorResponse && err.status === 409) {
              this.toast.show('Ya existe una tarifa para esta ruta.', 'warning');
              return of(next);
            }
            return throwError(() => err);
          }),
        );
      }),
    );
  }

  private createNewClientForManeuver$(
    includeDeliveryInCreate: boolean,
  ): Observable<Client> {
    const scope = this.destinationRateScope();
    const coords = this.destinationCoords();
    const delivery =
      includeDeliveryInCreate && this.destinationIsNewPick()
        ? buildClientDeliveryPayload({
            scope,
            postalCode: this.destinationCp(),
            cityMunicipality: this.destinationCityMunicipality(),
            locality: this.destinationLocalityName(),
            settlementConsId: this.destinationSettlementConsId(),
            municipalityName: this.destinationMunicipalityName(),
            stateName: this.destinationStateName(),
            latitude: coords?.lat ?? null,
            longitude: coords?.lon ?? null,
            isUnpricedRoute: true,
          })
        : undefined;
    const clientPayload = buildClientPayloadFromManeuverForm({
      name: this.clientName(),
      creditDaysRaw: this.creditDays(),
      paymentMethod: this.paymentMethod(),
      ...(delivery ? { delivery } : {}),
    });
    return this.clientsApi.postClient(clientPayload).pipe(
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse && err.status === 409) {
          this.toast.show(
            'Ya existe un cliente con ese nombre; elígelo de la lista.',
            'warning',
          );
        } else {
          this.toast.show(
            parseHttpApiErrorMessage(err) ?? 'No se pudo crear el cliente.',
            'error',
          );
        }
        return throwError(() => err);
      }),
    );
  }

  private destinationRateEstimatedDriveTimeStringsForProvision(): {
    arrival: string;
    returnValue: string;
  } {
    const fromSchedule = estimatedDriveTimeStringsFromPlannedSchedule({
      departureLocal: this.plannedDepartureDateTime(),
      arrivalLocal: this.plannedArrivalDateTime(),
      completionLocal: this.plannedCompletionDateTime(),
    });
    if (fromSchedule) {
      return fromSchedule;
    }
    const kmLabel = suggestedDriveTimeHoursLabelFromRouteKm(this.routeKm());
    if (kmLabel) {
      return { arrival: kmLabel, returnValue: kmLabel };
    }
    return { arrival: '', returnValue: '' };
  }

  private createDestinationRateForManeuver$(): Observable<DestinationRate> {
    const selected = this.selectedOperationConfig();
    const driveTimes = this.destinationRateEstimatedDriveTimeStringsForProvision();
    const priceDraft = buildDestinationRatePriceDraftFromManeuver({
      operationConfigurationId: selected?.id ?? '',
      operationConfigurationName: selected?.name ?? this.operationType(),
      clientCharge: this.clientCharge(),
      operatorQuota: this.operatorQuota(),
      casetasAmount: this.casetasAmount(),
      perDiemAmount: this.perDiemAmount(),
      axleCount: this.maneuverConvoyAxleCount() ?? undefined,
    });
    const scope = this.destinationRateScope();
    const originId = this.originOperationalCenterId().trim();
    const coords = this.destinationCoords();
    const err = validateDestinationRateForm({
      scope,
      originOperationalCenterId: originId,
      postalCode: this.destinationCp(),
      cityMunicipality:
        this.destinationCityMunicipality().trim() || this.destinationCityLine(),
      locality: this.destinationLocalityName(),
      municipalityName: this.destinationMunicipalityName(),
      stateName: this.destinationStateName(),
      priceDrafts: [priceDraft],
      estimatedArrivalTimeValue: driveTimes.arrival,
      estimatedReturnTimeValue: driveTimes.returnValue,
    });
    if (err) {
      return throwError(() => new Error(err));
    }
    const ratePayload = buildDestinationRatePayloadFromManeuverForm({
      originOperationalCenterId: originId,
      scope,
      postalCode: this.destinationCp(),
      cityMunicipality:
        this.destinationCityMunicipality().trim() || this.destinationCityLine(),
      locality: this.destinationLocalityName(),
      municipalityName: this.destinationMunicipalityName(),
      stateName: this.destinationStateName(),
      routeDistanceKm: this.routeKm(),
      destinationLatitude: coords?.lat ?? null,
      destinationLongitude: coords?.lon ?? null,
      priceDraft,
      estimatedArrivalTimeValue: driveTimes.arrival,
      estimatedReturnTimeValue: driveTimes.returnValue,
    });
    return this.destinationRatesApi.postDestinationRate(ratePayload).pipe(
      catchError((err: unknown) => {
        if (!(err instanceof HttpErrorResponse && err.status === 409)) {
          this.toast.show(
            parseHttpApiErrorMessage(err) ?? 'No se pudo registrar la tarifa.',
            'error',
          );
        }
        return throwError(() => err);
      }),
    );
  }

  private runCreateTrip(
    payload: CreateTripPayload,
    options: {
      provisionNewClient: boolean;
      addDestinationRate: boolean;
      skipNewClientDeliveryPatch: boolean;
    },
  ): void {
    const pendingUploads: Array<{ kind: TripDocumentKind; file: File }> = [
      ...(this.includeLoadDetails()
        ? this.filesLoad().map((file) => ({ kind: 'load' as const, file }))
        : []),
      ...this.filesOperationalCosts().map((file) => ({
        kind: 'operational_costs' as const,
        file,
      })),
      ...(this.includeClientBilling()
        ? this.filesBilling().map((file) => ({
            kind: 'billing' as const,
            file,
          }))
        : []),
    ];

    this.creating.set(true);
    this.runProvisioningSteps$(payload, options)
      .pipe(
        switchMap((resolvedPayload) =>
          this.tripsFeature.createTrip(resolvedPayload).pipe(
            switchMap((created) => {
              const uploads$ =
                pendingUploads.length === 0
                  ? of(created)
                  : forkJoin(
                      pendingUploads.map(({ kind, file }) =>
                        this.tripsApi.uploadTripDocument(created.id, kind, file),
                      ),
                    ).pipe(
                      switchMap(() => this.tripsApi.getTripById(created.id)),
                      map((refreshed) => refreshed ?? created),
                      catchError(() =>
                        throwError(() => ({
                          phase: 'documents' as const,
                          tripId: created.id,
                        })),
                      ),
                    );
              return uploads$.pipe(
                switchMap((trip) => {
                  if (options.skipNewClientDeliveryPatch) {
                    return of(trip);
                  }
                  return this.registerNewClientDeliveryAfterTrip().pipe(
                    map(() => trip),
                  );
                }),
              );
            }),
          ),
        ),
        finalize(() => this.creating.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (trip) => {
          if (payload.loadPlace) {
            this.loadPlacesCatalog.registerLocalPlace(payload.loadPlace);
          }
          this.saved.emit(trip);
        },
        error: (err: { phase?: string } | unknown) => {
          if (
            err &&
            typeof err === 'object' &&
            'phase' in err &&
            (err as { phase?: string }).phase === 'documents'
          ) {
            this.toast.show(
              'Maniobra creada, pero no se pudieron subir algunos documentos.',
              'warning',
            );
            const tripId = (err as { tripId?: string }).tripId;
            if (tripId) {
              this.tripsApi
                .getTripById(tripId)
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({
                  next: (trip) => {
                    if (trip) {
                      this.saved.emit(trip);
                    }
                  },
                });
            }
            return;
          }
          if (err instanceof Error && err.message.trim()) {
            this.toast.show(err.message, 'warning');
            return;
          }
          this.toast.show('No se pudo guardar la maniobra.', 'error');
        },
      });
  }

  private requestDestinationRateForManeuver(ctx: {
    key: string;
    rateOriginId: string;
    cp: string;
    destLocality: string;
    municipalityName: string;
    stateName: string;
    cityMunicipality: string;
    clientRateId: string;
  }): Observable<{ key: string; rate: DestinationRate | null }> {
    const matchQuery = {
      originOperationalCenterId: ctx.rateOriginId,
      postalCode: ctx.cp,
      locality: ctx.destLocality,
      municipalityName: ctx.municipalityName,
      stateName: ctx.stateName,
      cityMunicipality: ctx.cityMunicipality,
      ...(ctx.clientRateId
        ? { clientDestinationRateId: ctx.clientRateId }
        : {}),
    };
    const routeMatch$ = this.destinationRatesApi.matchManeuverDestinationRate(matchQuery).pipe(
      map((rate) => ({ key: ctx.key, rate })),
      catchError(() => of({ key: ctx.key, rate: null })),
    );
    const linkedId = ctx.clientRateId.trim();
    if (!linkedId) {
      return routeMatch$;
    }
    return this.destinationRatesApi.getDestinationRateById(linkedId).pipe(
      switchMap((rate) => {
        if (rate.active) {
          return of({ key: ctx.key, rate });
        }
        return routeMatch$;
      }),
      catchError(() => routeMatch$),
    );
  }

  private tryApplyMatchedDestinationRate(res: {
    key: string;
    rate: DestinationRate | null;
  }): void {
    const ctx = this.rateMatchContext();
    if (!ctx || ctx.key !== res.key) {
      return;
    }
    this.destinationRateMatched.set(res.rate != null);
    if (!res.rate) {
      this.matchedDestinationRateId.set(null);
      this.clearDestinationRateSuggestionUi();
      return;
    }
    const op = normalizeManeuverOperationCode(this.operationType());
    this.destinationRateChargeRecognized.set(
      destinationRateHasClientChargeForOperation(res.rate, op),
    );
    this.matchedDestinationRateId.set(res.rate.id);
    if (!this.destinationRateSuggestionLocked()) {
      this.applyDestinationRateSuggestion(
        res.rate,
        op,
        this.includeClientBilling(),
      );
    }
  }

  private applyDestinationRateSuggestion(
    rate: DestinationRate,
    operationType: string,
    includeBilling: boolean,
  ): void {
    const fields = computeDestinationRateSuggestionFields(
      rate,
      operationType,
      includeBilling,
    );

    this.applyingDestinationRateSuggestion = true;

    if (fields.operatorQuota != null) {
      this.operatorQuota.set(fields.operatorQuota);
      this.lastAutoOperatorQuota = fields.operatorQuota;
      this.operatorQuotaSuggestionUi.set('auto');
    }

    this.clientChargeSuggestionUi.set(fields.clientChargeUi);
    if (fields.clientCharge != null) {
      this.clientCharge.set(fields.clientCharge);
      this.lastAutoClientCharge = fields.clientCharge;
    }

    if (fields.casetasAmount != null) {
      this.casetasAmount.set(fields.casetasAmount);
      this.lastAutoCasetasAmount = fields.casetasAmount;
      this.casetasSuggestionUi.set('auto');
    }

    if (fields.perDiemAmount != null) {
      this.perDiemAmount.set(fields.perDiemAmount);
      this.lastAutoPerDiemAmount = fields.perDiemAmount;
      this.perDiemSuggestionUi.set('auto');
    }

    if (destinationRateHasRouteCache(rate)) {
      this.applyRouteKm(rate.routeDistanceKm ?? null);
      this.routeFailed.set(false);
      this.routeLoading.set(false);
      this.routeCacheActive.set(true);
    }

    this.applyingDestinationRateSuggestion = false;
  }

  private markDestinationRateManualOverrideIfEdited(): void {
    if (this.applyingDestinationRateSuggestion) {
      return;
    }
    const detection = detectDestinationRateManualEdits({
      operatorQuota: this.operatorQuota(),
      clientCharge: this.clientCharge(),
      casetasAmount: this.casetasAmount(),
      perDiemAmount: this.perDiemAmount(),
      lastAutoOperatorQuota: this.lastAutoOperatorQuota,
      lastAutoClientCharge: this.lastAutoClientCharge,
      lastAutoCasetasAmount: this.lastAutoCasetasAmount,
      lastAutoPerDiemAmount: this.lastAutoPerDiemAmount,
    });
    if (detection.operatorManual) {
      this.operatorQuotaSuggestionUi.set('manual');
    }
    if (detection.chargeManual) {
      this.clientChargeSuggestionUi.set('manual');
    }
    if (detection.casetasManual) {
      this.casetasSuggestionUi.set('manual');
    }
    if (detection.perDiemManual) {
      this.perDiemSuggestionUi.set('manual');
    }
    if (detection.locked) {
      this.destinationRateSuggestionLocked.set(true);
    }
  }

  private clearDestinationRateSuggestionUi(): void {
    this.operatorQuotaSuggestionUi.set('none');
    this.clientChargeSuggestionUi.set('none');
    this.casetasSuggestionUi.set('none');
    this.perDiemSuggestionUi.set('none');
    if (this.lastAutoClientCharge !== '') {
      this.clientCharge.set('');
    }
    this.lastAutoOperatorQuota = '';
    this.lastAutoClientCharge = '';
    this.lastAutoCasetasAmount = '';
    this.lastAutoPerDiemAmount = '';
  }

  private resetPlannedScheduleSuggestionForContextChange(): void {
    this.plannedScheduleSuggestionUi.set('none');
    this.lastAutoPlannedArrival = '';
    this.lastAutoPlannedCompletion = '';
    this.applyingPlannedScheduleSuggestion = true;
    this.plannedArrivalDateTime.set('');
    this.plannedCompletionDateTime.set('');
    this.applyingPlannedScheduleSuggestion = false;
  }

  private clearPlannedScheduleAutoFields(): void {
    this.plannedScheduleSuggestionUi.set('none');
    this.lastAutoPlannedArrival = '';
    this.lastAutoPlannedCompletion = '';
    this.applyingPlannedScheduleSuggestion = true;
    this.plannedArrivalDateTime.set('');
    this.plannedCompletionDateTime.set('');
    this.applyingPlannedScheduleSuggestion = false;
  }

  private tryApplyPlannedScheduleFromMatchedRate(rate?: DestinationRate): void {
    if (this.plannedScheduleSuggestionUi() === 'manual') {
      return;
    }
    const departure = this.plannedDepartureDateTime().trim();
    if (!departure || !dateTimeLocalValueToIso(departure)) {
      return;
    }
    const lastMatch = this.rateMatchResult()?.rate ?? null;
    const matched =
      rate ??
      (lastMatch && lastMatch.id === this.matchedDestinationRateId()
        ? lastMatch
        : undefined);
    if (!matched || !destinationRateHasEstimatedTime(matched)) {
      return;
    }
    const suggested = computePlannedScheduleSuggestionFromRate(departure, matched);
    if (!suggested) {
      return;
    }
    this.applyingPlannedScheduleSuggestion = true;
    this.plannedArrivalDateTime.set(suggested.arrivalLocal);
    this.plannedCompletionDateTime.set(suggested.completionLocal);
    this.lastAutoPlannedArrival = suggested.arrivalLocal;
    this.lastAutoPlannedCompletion = suggested.completionLocal;
    this.plannedScheduleSuggestionUi.set('auto');
    this.applyingPlannedScheduleSuggestion = false;
  }

  private markPlannedScheduleManualOverrideIfEdited(): void {
    if (this.applyingPlannedScheduleSuggestion) {
      return;
    }
    const arrival = this.plannedArrivalDateTime().trim();
    const completion = this.plannedCompletionDateTime().trim();
    if (
      (this.lastAutoPlannedArrival !== '' &&
        arrival !== '' &&
        arrival !== this.lastAutoPlannedArrival) ||
      (this.lastAutoPlannedCompletion !== '' &&
        completion !== '' &&
        completion !== this.lastAutoPlannedCompletion)
    ) {
      this.plannedScheduleSuggestionUi.set('manual');
    }
  }

  casetasAssistAuto(): boolean {
    return this.casetasSuggestionUi() === 'auto';
  }

  operatorAssistAuto(): boolean {
    return this.operatorQuotaSuggestionUi() === 'auto';
  }

  /** Limpia estado automático de diesel; no borra valores que el usuario capturó a mano. */
  private resetFuelEstimateAutoState(): void {
    this.dieselEstimateLoading.set(false);
    this.lastFuelEstimateInputFp = '';
    this.lastFuelEstimateBlockToastFp = '';
    this.lastAutoDieselLiters = '';
    this.lastAutoDieselAmount = '';
    this.lastAutoDieselPricePerLiter = null;
  }
}
