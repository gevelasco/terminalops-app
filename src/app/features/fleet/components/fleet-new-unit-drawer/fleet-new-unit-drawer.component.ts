import {
  afterNextRender,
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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, forkJoin, of, switchMap, throwError } from 'rxjs';
import { ToastService } from '@core/notifications/toast.service';
import { ExpensesService } from '@core/services/api/expenses';
import { UnitsService as UnitsApiService } from '@core/services/api/units';
import { PlanEntitlementService } from '@shared/billing/plan-entitlement.service';
import { FleetFeatureService } from '@features/fleet/services/fleet.service';
import { UnitsFeatureService } from '@features/fleet/services/units.service';
import type { FleetDocumentKind } from '@shared/models/logistics.models';
import { trackFileEntry } from '@features/fleet/utils/list-trackers';
import {
  fleetModelYearErrorMessage,
  parseFleetModelYear,
} from '@features/fleet/utils/fleet-drawer-form.utils';
import {
  fleetModelTwoYearExemptionEndYmd,
  isWithinFleetModelTwoYearExemption,
} from '@features/fleet/utils/fleet-verification-exemption.util';
import { formatFleetYmdMx } from '@features/fleet/utils/fleet-unit-table-row';
import {
  fleetMaintenanceKmRemainingFromCounterInput,
  formatMaintenanceKmRemainingLabel,
  parseMaintenanceKmCounterInput,
} from '@features/fleet/utils/fleet-maintenance-km.util';
import { companyMaintenancePolicyFromSession } from '@shared/models/company-operational-settings.models';
import { SessionService } from '@core/services/state/session';
import {
  MaintenanceEntry,
  TrailerTenureMode,
  UnitFleetMeta,
} from '@shared/models/logistics.models';
import { ToButtonComponent } from '@shared/ui/to-button/to-button.component';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToSideDrawerComponent } from '@shared/ui/to-side-drawer/to-side-drawer.component';
import { ToSelectComponent } from '@shared/ui/to-select/to-select.component';
import { ToFleetBrandComboboxComponent } from '@shared/ui/to-fleet-brand-combobox/to-fleet-brand-combobox.component';
import { ToFleetVersionComboboxComponent } from '@shared/ui/to-fleet-version-combobox/to-fleet-version-combobox.component';
import { beginInFlight } from '@shared/utils/in-flight-guard';
import { deriveFleetBrandAbbr } from '@shared/utils/fleet/derive-fleet-brand-abbr';
import { registerFleetVersionResetOnBrandChange } from '@shared/utils/fleet/fleet-brand-version-link';
import { ToTextareaComponent } from '@shared/ui/to-textarea/to-textarea.component';
import {
  FLEET_MAINTENANCE_TYPE_OPTIONS,
  FLEET_PAYMENT_CADENCE_OPTIONS,
  FLEET_SERVICE_MODALITY_OPTIONS,
  FLEET_TIRE_CONDITION_OPTIONS,
  FLEET_TIRE_CONDITION_UI_VISIBLE,
  FLEET_TRANSPORT_TYPE_OPTIONS,
  FLEET_TRANSMISSION_SPEED_OPTIONS,
  FLEET_TRANSMISSION_TYPE_OPTIONS,
} from '@shared/catalogs/fleet-form-options';
import { EXPENSE_PAYMENT_METHOD_OPTIONS } from '@shared/catalogs/expense-form-options';
import { gpsFleetFormHasContent } from '@features/fleet/utils/fleet-gps-payment.util';
import { cyclicRenewalHint } from '@features/fleet/utils/fleet-cyclic-renewal-hint';
import {
  buildFleetMaintenanceExpensePayload,
  FLEET_MAINTENANCE_LEDGER_ERROR,
  type FleetMaintenanceExpenseInput,
} from '@features/fleet/utils/fleet-maintenance-expense.util';

type RenewUi = 'due' | 'soon' | 'ok' | null;

function parseYmd(s: string): Date | null {
  const t = s.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return null;
  }
  const d = new Date(t + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? null : d;
}

function addMonths(base: Date, months: number): Date {
  const d = new Date(base.getTime());
  d.setMonth(d.getMonth() + months);
  return d;
}

function daysFromToday(target: Date): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const t = new Date(target.getTime());
  t.setHours(0, 0, 0, 0);
  return Math.ceil((t.getTime() - today.getTime()) / 86400000);
}

/** Monto opcional: acepta miles con coma (es-MX) o punto decimal. */
function parseOptionalAmount(raw: string): number | undefined | 'invalid' {
  const t = raw.trim().replace(/\s/g, '').replace(/,/g, '');
  if (t === '') {
    return undefined;
  }
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) {
    return 'invalid';
  }
  return n;
}

function parseOptionalPositiveInt(raw: string): number | undefined | 'invalid' {
  const t = raw.trim().replace(/\s/g, '').replace(/,/g, '');
  if (t === '') {
    return undefined;
  }
  const n = Number(t);
  if (!Number.isFinite(n) || n < 1 || Math.floor(n) !== n) {
    return 'invalid';
  }
  return n;
}

function renewalFromLastDate(iso: string, cycleMonths: number): RenewUi {
  const start = parseYmd(iso);
  if (!start) {
    return null;
  }
  const next = addMonths(start, cycleMonths);
  const d = daysFromToday(next);
  if (d < 0) {
    return 'due';
  }
  if (d <= 45) {
    return 'soon';
  }
  return 'ok';
}

/** Fecha + costo válidos (costo numérico ≥ 0, no vacío). */
function hasValidDateAndCost(dateRaw: string, costRaw: string): boolean {
  if (!parseYmd(dateRaw)) {
    return false;
  }
  const cost = parseOptionalAmount(costRaw);
  return cost !== 'invalid' && cost !== undefined;
}

@Component({
  selector: 'app-fleet-new-unit-drawer',
  standalone: true,
  imports: [
    ToSideDrawerComponent,
    FormsModule,
    
    ToButtonComponent,
    ToIconComponent,
    ToInputComponent,
    ToSelectComponent,
    ToFleetBrandComboboxComponent,
    ToFleetVersionComboboxComponent,
    ToTextareaComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './fleet-new-unit-drawer.component.html',
  styleUrls: [
    '../fleet-drawer.shared.scss',
    '../styles/fleet-drawer-unit-sec.shared.scss',
    './fleet-new-unit-drawer.component.scss',
  ],
})
export class FleetNewUnitDrawerComponent {
  readonly trackFileEntry = trackFileEntry;

  private readonly destroyRef = inject(DestroyRef);
  private readonly fleetFeature = inject(FleetFeatureService);
  private readonly unitsFeature = inject(UnitsFeatureService);
  private readonly unitsApi = inject(UnitsApiService);
  private readonly expensesApi = inject(ExpensesService);
  private readonly planEntitlements = inject(PlanEntitlementService);
  private readonly session = inject(SessionService);
  private readonly toast = inject(ToastService);

  readonly dismiss = output<void>();
  readonly drawerLoading = signal(true);
  readonly saved = output<void>();

  readonly brandName = model('');
  readonly trailerVersion = model('');
  readonly modelYear = model('');
  readonly plate = model('');
  readonly transportType = model('tractocamion');
  readonly trailerColor = model('');
  readonly serviceModality = model('');
  readonly transmissionType = model('automatic');
  readonly transmissionSpeeds = model('10');
  /** Rendimiento aproximado en km/L (opcional). */
  readonly approximatePerformanceKmL = model('');
  readonly grossVehicleWeightLb = model('');
  readonly odometerKm = model('');
  /** Km desde el último servicio completo (política por km). Vacío = 0. */
  readonly maintenanceKmCounter = model('');
  readonly lastMaintenanceDate = model('');
  readonly lastMaintenanceType = model('servicio_completo');
  readonly lastMaintenanceCost = model('');
  readonly lastMaintenanceNotes = model('');
  readonly tireCondition = model('good');
  readonly physMechApplies = model(false);
  readonly verificationPhysMechDate = model('');
  readonly verificationPhysMechCost = model('');
  readonly emissionsApplies = model(false);
  readonly verificationEmissionsDate = model('');
  readonly verificationEmissionsCost = model('');
  readonly doubleArticApplies = model(false);
  readonly verificationDoubleDate = model('');
  readonly verificationDoubleCost = model('');
  readonly insuranceCarrierName = model('');
  readonly insurancePolicyNumber = model('');
  readonly insurancePaymentCadence = model('annual');
  readonly insurancePaymentMethod = model('transfer');
  readonly insuranceContractDate = model('');
  readonly insuranceCost = model('');
  readonly gpsProviderBrand = model('');
  readonly gpsPaymentCadence = model('annual');
  readonly gpsPaymentMethod = model('transfer');
  readonly gpsContractDate = model('');
  readonly gpsPrice = model('');
  readonly gpsTrackingPortalUrl = model('');
  readonly gpsCoveredByInsuranceEndorsement = model(false);
  readonly trailerTenureMode = model('owned');
  readonly trailerCommercialValue = model('');
  readonly trailerRecurringPaymentAmount = model('');
  readonly trailerRecurringPaymentDate = model('');
  readonly trailerRecurringInstallmentCount = model('');
  readonly trailerManagementOwnerPayout = model('');
  /** Número de serie / VIN (opcional en alta). */
  readonly serialNumber = model('');
  /** Número de motor (opcional en alta). */
  readonly motorNumber = model('');
  /** Capacidad de carga en toneladas (opcional en alta). */
  readonly capacityTons = model('');
  /** Nombre comercial o alias interno (opcional). */
  readonly unitAlias = model('');
  readonly saving = model(false);

  readonly filesMaintenance = signal<File[]>([]);
  readonly filesVerification = signal<File[]>([]);
  readonly filesPolicy = signal<File[]>([]);
  readonly filesOwnership = signal<File[]>([]);

  readonly unitBrandNames = this.fleetFeature.unitBrandNames;
  readonly unitVersionNames = computed(() =>
    this.fleetFeature.versionNamesFor('UNIT', this.brandName()),
  );

  readonly transmissionOptions = FLEET_TRANSMISSION_TYPE_OPTIONS;

  readonly speedOptions = FLEET_TRANSMISSION_SPEED_OPTIONS;

  readonly serviceModalityOptions = FLEET_SERVICE_MODALITY_OPTIONS;

  readonly transportTypeOptions = FLEET_TRANSPORT_TYPE_OPTIONS;

  readonly maintenanceTypeOptions = FLEET_MAINTENANCE_TYPE_OPTIONS;

  readonly tireOptions = FLEET_TIRE_CONDITION_OPTIONS;
  protected readonly tireConditionUiVisible = FLEET_TIRE_CONDITION_UI_VISIBLE;

  readonly cadenceOptions = FLEET_PAYMENT_CADENCE_OPTIONS;
  readonly insurancePaymentMethodOptions = EXPENSE_PAYMENT_METHOD_OPTIONS.filter(
    (o) => o.value !== '',
  );

  readonly tenureOptions = this.planEntitlements.tenureOptions;

  readonly showMaintenanceDocs = computed(() =>
    hasValidDateAndCost(this.lastMaintenanceDate(), this.lastMaintenanceCost()),
  );

  readonly maintenanceKmPolicyActive = computed(() =>
    this.planEntitlements.effectiveMaintenanceKmEnabled(),
  );

  readonly companyMaintPolicy = computed(() =>
    companyMaintenancePolicyFromSession({
      maintenanceKmControlEnabled: this.session.maintenanceKmControlEnabled(),
      maintenanceKmIntervalDefault: this.session.maintenanceKmIntervalDefault(),
      maintenanceDateControlEnabled: this.session.maintenanceDateControlEnabled(),
      maintenanceDatePeriodDefault: this.session.maintenanceDatePeriodDefault(),
    }),
  );

  readonly maintenanceKmCounterHint = computed(() => {
    if (!this.maintenanceKmPolicyActive()) {
      return null;
    }
    const remaining = fleetMaintenanceKmRemainingFromCounterInput(
      this.maintenanceKmCounter(),
      this.companyMaintPolicy(),
    );
    if (remaining == null) {
      return 'Km recorridos desde el último servicio completo en la vida real de la unidad (antes o después de registrarla aquí).';
    }
    return `Km desde el último servicio completo. Faltarían ${formatMaintenanceKmRemainingLabel(remaining)} para el próximo servicio según el intervalo de la empresa.`;
  });

  readonly showVerificationDocs = computed(() => {
    const physOk =
      this.physMechApplies() &&
      hasValidDateAndCost(
        this.verificationPhysMechDate(),
        this.verificationPhysMechCost(),
      );
    const emisOk =
      this.emissionsApplies() &&
      hasValidDateAndCost(
        this.verificationEmissionsDate(),
        this.verificationEmissionsCost(),
      );
    const doubleOk =
      this.doubleArticApplies() &&
      hasValidDateAndCost(this.verificationDoubleDate(), this.verificationDoubleCost());
    return physOk || emisOk || doubleOk;
  });

  readonly physRenewal = computed(() =>
    this.physMechApplies()
      ? renewalFromLastDate(this.verificationPhysMechDate(), 6)
      : null,
  );
  readonly emissionsRenewal = computed(() =>
    this.emissionsApplies()
      ? renewalFromLastDate(this.verificationEmissionsDate(), 6)
      : null,
  );

  readonly physEmisExemptionActive = computed(() => {
    const parsed = parseFleetModelYear(this.modelYear());
    return parsed.ok && isWithinFleetModelTwoYearExemption(parsed.year);
  });

  readonly physEmisExemptionMessage = computed(() => {
    const parsed = parseFleetModelYear(this.modelYear());
    if (!parsed.ok) {
      return '';
    }
    const end = fleetModelTwoYearExemptionEndYmd(parsed.year);
    const endFmt = end ? formatFleetYmdMx(end) : '—';
    return `Modelo ${parsed.year}: exento de físico-mecánica y emisiones hasta el ${endFmt}. Se programará el primer gasto en el ledger para esa fecha.`;
  });

  readonly insuranceRenewHint = computed(() =>
    cyclicRenewalHint(this.insuranceContractDate().trim(), this.insurancePaymentCadence()),
  );

  readonly gpsRenewHint = computed(() =>
    cyclicRenewalHint(this.gpsContractDate().trim(), this.gpsPaymentCadence()),
  );

  constructor() {
    this.fleetFeature.ensureFleetCatalogLoaded();
    registerFleetVersionResetOnBrandChange({
      brandName: () => this.brandName(),
      versionName: this.trailerVersion,
    });
    effect(() => {
      if (!this.showMaintenanceDocs()) {
        this.filesMaintenance.set([]);
      }
    });
    effect(() => {
      if (!this.showVerificationDocs()) {
        this.filesVerification.set([]);
      }
    });
    effect(
      () => {
        if (!this.physEmisExemptionActive()) {
          return;
        }
        this.physMechApplies.set(true);
        this.emissionsApplies.set(true);
        this.verificationPhysMechDate.set('');
        this.verificationPhysMechCost.set('');
        this.verificationEmissionsDate.set('');
        this.verificationEmissionsCost.set('');
      },
      { allowSignalWrites: true },
    );
    afterNextRender(() => this.drawerLoading.set(false));
  }

  @HostListener('document:keydown', ['$event'])
  onDocKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      this.dismiss.emit();
    }
  }

  brandLabel(name: string): string {
    return name.trim();
  }

  /** Una sola entrada al dar de alta; el detalle puede sumar más en el tiempo. */
  private buildMaintenanceEntries(
    typeLabel: string | undefined,
    cost: number | undefined,
  ): MaintenanceEntry[] | undefined {
    const date = this.lastMaintenanceDate().trim();
    const notes = this.lastMaintenanceNotes().trim();
    const docs = this.filesMaintenance().map((f) => f.name);
    const hasData = !!(date || cost !== undefined || notes || docs.length > 0);
    if (!hasData) {
      return undefined;
    }
    return [
      {
        date: date || undefined,
        type: typeLabel?.trim() || undefined,
        cost,
        notes: notes || undefined,
        documentNames: docs.length > 0 ? docs : undefined,
      },
    ];
  }

  tenureRecurringAmountLabel(): string {
    return this.trailerTenureMode() === 'leased' ? 'Monto de renta' : 'Monto por cuota';
  }

  tenureInstallmentOrTermLabel(): string {
    return this.trailerTenureMode() === 'leased'
      ? 'Plazos o meses de contrato'
      : 'Total de cuotas del crédito';
  }

  onFiles(ev: Event, which: 'maint' | 'verif' | 'policy' | 'ownership'): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    const target =
      which === 'maint'
        ? this.filesMaintenance
        : which === 'verif'
          ? this.filesVerification
          : which === 'policy'
            ? this.filesPolicy
            : this.filesOwnership;
    target.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  togglePhysMechSwitch(): void {
    if (this.physEmisExemptionActive()) {
      return;
    }
    const next = !this.physMechApplies();
    this.physMechApplies.set(next);
    if (!next) {
      this.verificationPhysMechDate.set('');
      this.verificationPhysMechCost.set('');
    }
  }

  toggleEmissionsSwitch(): void {
    if (this.physEmisExemptionActive()) {
      return;
    }
    const next = !this.emissionsApplies();
    this.emissionsApplies.set(next);
    if (!next) {
      this.verificationEmissionsDate.set('');
      this.verificationEmissionsCost.set('');
    }
  }

  toggleDoubleArticSwitch(): void {
    const next = !this.doubleArticApplies();
    this.doubleArticApplies.set(next);
    if (!next) {
      this.verificationDoubleDate.set('');
      this.verificationDoubleCost.set('');
    }
  }

  toggleGpsEndorsementSwitch(): void {
    this.gpsCoveredByInsuranceEndorsement.set(!this.gpsCoveredByInsuranceEndorsement());
  }

  removeFile(which: 'maint' | 'verif' | 'policy' | 'ownership', index: number): void {
    const target =
      which === 'maint'
        ? this.filesMaintenance
        : which === 'verif'
          ? this.filesVerification
          : which === 'policy'
            ? this.filesPolicy
            : this.filesOwnership;
    target.update((prev) => prev.filter((_, i) => i !== index));
  }

  submit(): void {
    if (this.saving()) {
      return;
    }
    const brandName = this.brandName().trim();
    const versionName = this.trailerVersion().trim();
    const yearRaw = this.modelYear().trim();
    const plate = this.plate().trim().toUpperCase();
    const motorNumber = this.motorNumber().trim().toUpperCase();
    const lbRaw = this.grossVehicleWeightLb().trim().replace(/,/g, '');
    const tonsRaw = this.capacityTons().trim().replace(/,/g, '');

    if (!brandName || !versionName || !plate) {
      this.toast.show('Marca, versión, modelo y placa son obligatorios.', 'warning');
      return;
    }
    const yearParsed = parseFleetModelYear(yearRaw);
    if (!yearParsed.ok) {
      this.toast.show(fleetModelYearErrorMessage(yearParsed.reason), 'warning');
      return;
    }
    const year = yearParsed.year;

    let capacityTons: number | undefined;
    let capacityKg = 0;
    if (tonsRaw) {
      const tons = Number(tonsRaw);
      if (!Number.isFinite(tons) || tons <= 0) {
        this.toast.show('La capacidad en toneladas no es válida.', 'warning');
        return;
      }
      capacityTons = tons;
      capacityKg = Math.round(tons * 1000);
    }
    if (lbRaw) {
      const lb = Number(lbRaw);
      if (!Number.isFinite(lb) || lb <= 0 || !Number.isInteger(lb)) {
        this.toast.show('Ejes de tracción debe ser un número entero válido.', 'warning');
        return;
      }
    }

    const perfRaw = this.approximatePerformanceKmL().trim().replace(/,/g, '.');
    let approximatePerformanceKmL: number | undefined;
    if (perfRaw) {
      const perf = Number(perfRaw);
      if (!Number.isFinite(perf) || perf <= 0) {
        this.toast.show('El rendimiento aprox. debe ser un número mayor a 0 (km/L).', 'warning');
        return;
      }
      approximatePerformanceKmL = perf;
    }

    if (this.physMechApplies() && !this.physEmisExemptionActive() && !this.verificationPhysMechDate().trim()) {
      this.toast.show(
        'Si aplica verificación físico-mecánica, indica la fecha.',
        'warning',
      );
      return;
    }
    if (this.emissionsApplies() && !this.physEmisExemptionActive() && !this.verificationEmissionsDate().trim()) {
      this.toast.show('Si aplica verificación de emisiones, indica la fecha.', 'warning');
      return;
    }
    if (this.doubleArticApplies() && !this.verificationDoubleDate().trim()) {
      this.toast.show('Si aplica doble articulado, indica la fecha de verificación.', 'warning');
      return;
    }

    const physCost =
      this.physMechApplies() && !this.physEmisExemptionActive()
        ? parseOptionalAmount(this.verificationPhysMechCost())
        : undefined;
    const emisCost =
      this.emissionsApplies() && !this.physEmisExemptionActive()
        ? parseOptionalAmount(this.verificationEmissionsCost())
        : undefined;
    const doubleCost = this.doubleArticApplies()
      ? parseOptionalAmount(this.verificationDoubleCost())
      : undefined;
    if (physCost === 'invalid' || emisCost === 'invalid' || doubleCost === 'invalid') {
      this.toast.show(
        'Los montos de verificación deben ser números válidos (≥ 0) o dejar el campo vacío.',
        'warning',
      );
      return;
    }

    const insCost = parseOptionalAmount(this.insuranceCost());
    if (insCost === 'invalid') {
      this.toast.show(
        'El costo del seguro debe ser un número válido (≥ 0) o dejarse vacío.',
        'warning',
      );
      return;
    }

    const gpsHasContent = gpsFleetFormHasContent({
      brand: this.gpsProviderBrand(),
      contractDate: this.gpsContractDate(),
      price: this.gpsPrice(),
      portal: this.gpsTrackingPortalUrl(),
    });
    const gpsPriceParsed = gpsHasContent ? parseOptionalAmount(this.gpsPrice()) : undefined;
    if (gpsPriceParsed === 'invalid') {
      this.toast.show(
        'El precio del GPS debe ser un número válido (≥ 0) o dejarse vacío.',
        'warning',
      );
      return;
    }

    let maintenanceKmCounterValue = 0;
    if (this.maintenanceKmPolicyActive()) {
      const kmParsed = parseMaintenanceKmCounterInput(this.maintenanceKmCounter());
      if (kmParsed === 'invalid') {
        this.toast.show(
          'Los km acumulados desde el último servicio completo deben ser un número válido (≥ 0).',
          'warning',
        );
        return;
      }
      maintenanceKmCounterValue = kmParsed;
    }

    const maintCost = parseOptionalAmount(this.lastMaintenanceCost());
    if (maintCost === 'invalid') {
      this.toast.show(
        'El costo del mantenimiento debe ser un número válido (≥ 0) o dejarse vacío.',
        'warning',
      );
      return;
    }

    const tenureModeRaw = this.trailerTenureMode().trim() as TrailerTenureMode;
    const TENURE: TrailerTenureMode[] = ['owned', 'financed', 'leased', 'managed'];
    let tenureMode: TrailerTenureMode = TENURE.includes(tenureModeRaw)
      ? tenureModeRaw
      : 'owned';
    if (!this.planEntitlements.isTenureModeAllowed(tenureMode)) {
      this.toast.show(this.planEntitlements.tenureUpgradeMessage(), 'warning');
      tenureMode = 'owned';
      this.trailerTenureMode.set('owned');
    }

    const commercialVal = parseOptionalAmount(this.trailerCommercialValue());
    const recAmt = parseOptionalAmount(this.trailerRecurringPaymentAmount());
    const recCount = parseOptionalPositiveInt(this.trailerRecurringInstallmentCount());
    const ownerPayout = parseOptionalAmount(this.trailerManagementOwnerPayout());
    if (
      commercialVal === 'invalid' ||
      recAmt === 'invalid' ||
      recCount === 'invalid' ||
      ownerPayout === 'invalid'
    ) {
      this.toast.show('Revisa los montos o plazos de propiedad y tenencia.', 'warning');
      return;
    }

    let trailerCommercialValue: number | undefined;
    let trailerRecurringPaymentAmount: number | undefined;
    let trailerRecurringPaymentDate: string | undefined;
    let trailerRecurringInstallmentCount: number | undefined;
    let trailerManagementOwnerPayout: number | undefined;

    if (tenureMode === 'owned') {
      trailerCommercialValue = commercialVal === undefined ? undefined : commercialVal;
    } else if (tenureMode === 'financed' || tenureMode === 'leased') {
      trailerRecurringPaymentAmount = recAmt === undefined ? undefined : recAmt;
      trailerRecurringPaymentDate = this.trailerRecurringPaymentDate().trim() || undefined;
      trailerRecurringInstallmentCount = recCount === undefined ? undefined : recCount;
    } else if (tenureMode === 'managed') {
      trailerManagementOwnerPayout = ownerPayout === undefined ? undefined : ownerPayout;
    }

    const tireLabel =
      this.tireOptions.find((o) => o.value === this.tireCondition())?.label ??
      this.tireCondition();
    const maintTypeLabel =
      this.maintenanceTypeOptions.find((o) => o.value === this.lastMaintenanceType())?.label ??
      this.lastMaintenanceType();
    const transmissionLabel =
      this.transmissionOptions.find((o) => o.value === this.transmissionType())?.label ??
      this.transmissionType();
    const speedsLabel =
      this.speedOptions.find((o) => o.value === this.transmissionSpeeds())?.label ??
      this.transmissionSpeeds();
    const modalityLabel =
      this.serviceModalityOptions.find((o) => o.value === this.serviceModality())?.label ??
      (this.serviceModality().trim() || undefined);
    const cadenceLabel =
      this.cadenceOptions.find((o) => o.value === this.insurancePaymentCadence())?.label ??
      this.insurancePaymentCadence();
    const gpsCadenceLabel =
      this.cadenceOptions.find((o) => o.value === this.gpsPaymentCadence())?.label ??
      this.gpsPaymentCadence();

    const meta: UnitFleetMeta = {
      trailerBrandName: this.brandLabel(brandName),
      trailerVersion: this.trailerVersion().trim() || undefined,
      trailerColor: this.trailerColor().trim() || undefined,
      serviceModality: modalityLabel,
      trailerTenureMode: tenureMode,
      trailerCommercialValue,
      trailerRecurringPaymentAmount,
      trailerRecurringPaymentDate,
      trailerRecurringInstallmentCount,
      trailerManagementOwnerPayout,
      transmissionType: transmissionLabel,
      transmissionSpeeds: speedsLabel,
      approximatePerformanceKmL,
      grossVehicleWeightLb: lbRaw || undefined,
      odometerKm: this.odometerKm().trim() || undefined,
      maintenanceKmCounter: maintenanceKmCounterValue,
      lastMaintenanceDate: this.lastMaintenanceDate().trim() || undefined,
      lastMaintenanceType: maintTypeLabel,
      lastMaintenanceCost: maintCost === undefined ? undefined : maintCost,
      lastMaintenanceNotes: this.lastMaintenanceNotes().trim() || undefined,
      maintenanceEntries: this.buildMaintenanceEntries(
        maintTypeLabel,
        maintCost === undefined ? undefined : maintCost,
      ),
      ...(FLEET_TIRE_CONDITION_UI_VISIBLE ? { tireCondition: tireLabel } : {}),
      verificationPhysMechDate:
        this.physMechApplies() && !this.physEmisExemptionActive()
          ? this.verificationPhysMechDate().trim() || undefined
          : undefined,
      verificationPhysMechCost:
        this.physMechApplies() &&
        !this.physEmisExemptionActive() &&
        physCost !== undefined
          ? physCost
          : undefined,
      verificationEmissionsDate:
        this.emissionsApplies() && !this.physEmisExemptionActive()
          ? this.verificationEmissionsDate().trim() || undefined
          : undefined,
      verificationEmissionsCost:
        this.emissionsApplies() &&
        !this.physEmisExemptionActive() &&
        emisCost !== undefined
          ? emisCost
          : undefined,
      verificationDoubleArticulatedApplies: this.doubleArticApplies(),
      verificationDoubleArticulatedDate: this.doubleArticApplies()
        ? this.verificationDoubleDate().trim() || undefined
        : undefined,
      verificationDoubleArticulatedCost:
        this.doubleArticApplies() && doubleCost !== undefined ? doubleCost : undefined,
      insuranceCarrierName: this.insuranceCarrierName().trim() || undefined,
      insurancePolicyNumber: this.insurancePolicyNumber().trim() || undefined,
      insurancePaymentCadence: cadenceLabel,
      insurancePaymentMethod: this.insurancePaymentMethod().trim() || undefined,
      insuranceContractDate: this.insuranceContractDate().trim() || undefined,
      insuranceCost: insCost === undefined ? undefined : insCost,
      ...(gpsHasContent
        ? {
            hasGps: true,
            gpsProviderBrand: this.gpsProviderBrand().trim() || undefined,
            gpsPaymentCadence: gpsCadenceLabel,
            gpsPaymentMethod: this.gpsPaymentMethod().trim() || undefined,
            gpsContractDate: this.gpsContractDate().trim() || undefined,
            gpsPrice: gpsPriceParsed === undefined ? undefined : gpsPriceParsed,
            gpsTrackingPortalUrl: this.gpsTrackingPortalUrl().trim() || undefined,
            gpsCoveredByInsuranceEndorsement: this.gpsCoveredByInsuranceEndorsement()
              ? true
              : undefined,
          }
        : { hasGps: false }),
    };

    const brandAbbr = deriveFleetBrandAbbr(brandName);
    const pendingUploads: Array<{ kind: FleetDocumentKind; file: File }> = [
      ...this.filesMaintenance().map((file) => ({
        kind: 'maintenance' as const,
        file,
      })),
      ...this.filesVerification().map((file) => ({
        kind: 'verification' as const,
        file,
      })),
      ...this.filesPolicy().map((file) => ({
        kind: 'policy' as const,
        file,
      })),
      ...this.filesOwnership().map((file) => ({
        kind: 'ownership' as const,
        file,
      })),
    ];

    if (!beginInFlight(this.saving)) {
      return;
    }
    const maintLedgerInput: Omit<FleetMaintenanceExpenseInput, 'unitId' | 'equipmentId'> = {
      date: this.lastMaintenanceDate().trim(),
      cost: typeof maintCost === 'number' ? maintCost : 0,
      typeValue: this.lastMaintenanceType(),
      typeLabel: maintTypeLabel,
      notes: this.lastMaintenanceNotes().trim() || undefined,
    };
    this.unitsFeature
      .createUnit({
        plate,
        transportType: this.transportType().trim() || undefined,
        capacityKg,
        ...(capacityTons !== undefined ? { capacityTons } : {}),
        motorNumber: motorNumber || undefined,
        trailerBrandAbbr: brandAbbr || undefined,
        trailerYear: year,
        serialNumber: this.serialNumber().trim().toUpperCase() || undefined,
        name: this.unitAlias().trim() || undefined,
        fleetMeta: meta,
      })
      .pipe(
        switchMap((created) => {
          if (pendingUploads.length === 0) {
            return of(created);
          }
          // Éxito solo si TODOS los documentos suben. Si falla alguno, no toast de éxito.
          return forkJoin(
            pendingUploads.map(({ kind, file }) =>
              this.unitsApi.uploadUnitDocument(created.id, kind, file),
            ),
          ).pipe(
            switchMap(() => of(created)),
            catchError(() =>
              throwError(() => ({
                phase: 'documents' as const,
                unitId: created.id,
              })),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (created) => {
          this.postCreatedMaintenanceExpense(created.id, 'unit', maintLedgerInput);
          this.fleetFeature.registerLocalCatalogEntry(
            'UNIT',
            brandName,
            this.trailerVersion().trim() || undefined,
          );
          this.toast.show(
            pendingUploads.length > 0
              ? 'Unidad y documentos registrados.'
              : 'Unidad registrada.',
            'success',
          );
          this.saved.emit();
          this.dismiss.emit();
        },
        error: (err: unknown) => {
          const docsFailed =
            typeof err === 'object' &&
            err !== null &&
            'phase' in err &&
            (err as { phase?: string }).phase === 'documents';
          if (docsFailed) {
            const unitId =
              typeof err === 'object' &&
              err !== null &&
              'unitId' in err &&
              typeof (err as { unitId?: unknown }).unitId === 'string'
                ? (err as { unitId: string }).unitId
                : '';
            if (unitId) {
              this.postCreatedMaintenanceExpense(unitId, 'unit', maintLedgerInput);
            }
            // La unidad ya existe en API; no mostramos éxito completo.
            this.toast.show(
              'La unidad se creó, pero no se pudieron subir los documentos. Ábrela y súbelos de nuevo.',
              'error',
            );
            this.saved.emit();
            this.dismiss.emit();
            return;
          }
          this.toast.show('No se pudo guardar la unidad.', 'error');
          this.saving.set(false);
        },
      });
  }

  private postCreatedMaintenanceExpense(
    resourceId: string,
    target: 'unit' | 'equipment',
    input: Omit<FleetMaintenanceExpenseInput, 'unitId' | 'equipmentId'>,
  ): void {
    const payload = buildFleetMaintenanceExpensePayload({
      ...input,
      ...(target === 'unit' ? { unitId: resourceId } : { equipmentId: resourceId }),
    });
    if (!payload) {
      return;
    }
    this.expensesApi
      .postExpense(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => this.toast.show(FLEET_MAINTENANCE_LEDGER_ERROR, 'warning'),
      });
  }
}
