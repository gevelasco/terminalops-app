import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastService } from '@core/notifications/toast.service';
import {
  CompaniesService,
  type PatchCompanyOperationalSettings,
} from '@core/services/api/companies';
import { SessionService } from '@core/services/state/session';
import { formatOperationalSettingChangedAt } from '@core/services/state/user-preferences';
import { syncCompanySettingsFromProfile } from '@core/components/profile-drawer/profile-drawer-company-settings.util';
import { PlanEntitlementService } from '@shared/billing/plan-entitlement.service';
import {
  companyMaintenancePolicyModeFromSession,
  MAINTENANCE_DATE_PERIOD_OPTIONS,
  PAYMENT_REMINDER_DAYS_DEFAULT,
  PAYMENT_REMINDER_DAYS_MAX,
  PAYMENT_REMINDER_DAYS_MIN,
  normalizePaymentReminderDays,
  type CompanyMaintenancePolicyMode,
  type MaintenanceDatePeriod,
} from '@shared/models/company-operational-settings.models';
import {
  destinationRateScopeHelp,
  destinationRateScopeLabel,
  isDestinationRateScopeCoarsening,
  normalizeDestinationRateScope,
  type DestinationRateScope,
} from '@shared/models/destination-rate-scope';
import { TRIP_AUTO_EXPENSE_PAYMENT_METHOD_OPTIONS } from '@shared/catalogs/expense-form-options';
import {
  DEFAULT_OPERATIONAL_CONTROL_EXPENSE_LABEL,
  OPERATIONAL_CONTROL_EXPENSE_LABEL_MAX,
  normalizeOperationalControlExpenseLabelForSave,
  resolveOperationalControlExpenseLabel,
} from '@shared/utils/operational-control-expense-label.util';
import { ToButtonComponent } from '@shared/ui/to-button/to-button.component';
import { ToIconComponent } from '@shared/ui/to-icon/to-icon.component';
import { ToInputComponent } from '@shared/ui/to-input/to-input.component';
import { ToSelectComponent } from '@shared/ui/to-select/to-select.component';
import {
  ToSegmentControlComponent,
  type ToSegmentTab,
} from '@shared/ui/to-segment-control/to-segment-control.component';
import { ProfileDrawerOperationTabComponent } from './profile-drawer-operation-tab.component';

export type OpConfigNavSection = 'sec-operacion' | 'sec-politicas' | 'sec-centro';

type DisableConfirmKind =
  | 'maintenance'
  | 'diesel'
  | 'rate-policy-coarsen'
  | 'rate-policy-refine';

@Component({
  selector: 'app-profile-drawer-config-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ToButtonComponent,
    ToIconComponent,
    ToInputComponent,
    ToSelectComponent,
    ToSegmentControlComponent,
    ProfileDrawerOperationTabComponent,
  ],
  templateUrl: './profile-drawer-config-tab.component.html',
  host: {
    class: 'profile-drawer-config-tab-host',
  },
  styleUrls: [
    '../../../features/fleet/components/fleet-drawer.shared.scss',
    '../../../features/fleet/components/styles/fleet-drawer-unit-sec.shared.scss',
    './profile-drawer-config-tab.component.scss',
  ],
})
export class ProfileDrawerConfigTabComponent {
  private readonly operationTabRef = viewChild(ProfileDrawerOperationTabComponent);

  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly companies = inject(CompaniesService);
  private readonly planEntitlements = inject(PlanEntitlementService);

  readonly maintDatePeriodOptions = [...MAINTENANCE_DATE_PERIOD_OPTIONS];
  readonly autoExpensePaymentMethodOptions = TRIP_AUTO_EXPENSE_PAYMENT_METHOD_OPTIONS;
  readonly maintenancePolicyTabs: readonly ToSegmentTab<CompanyMaintenancePolicyMode>[] =
    [
      { id: 'none', label: 'Manual' },
      { id: 'km', label: 'Por km' },
      { id: 'date', label: 'Por fechas' },
    ];
  readonly ratePolicyTabs: readonly ToSegmentTab<DestinationRateScope>[] = [
    { id: 'postal_code', label: 'Por Código Postal' },
    { id: 'municipality', label: 'Por Municipios' },
    { id: 'state', label: 'Por Estados' },
  ];
  readonly saving = signal(false);
  readonly activeNavSection = signal<OpConfigNavSection>('sec-operacion');

  readonly configNavSections: readonly {
    id: OpConfigNavSection;
    label: string;
  }[] = [
    { id: 'sec-operacion', label: 'Operación y gastos' },
    { id: 'sec-politicas', label: 'Políticas' },
    { id: 'sec-centro', label: 'Centro operativo' },
  ];

  readonly canUseDieselAutomatic = this.planEntitlements.canUseDieselAutomatic;
  readonly canUseMaintenancePolicy = this.planEntitlements.canUseMaintenancePolicy;
  readonly planName = this.planEntitlements.planName;

  readonly dieselPlanHint = computed(() =>
    this.canUseDieselAutomatic() ? null : this.planEntitlements.dieselUpgradeMessage(),
  );
  readonly maintenancePlanHint = computed(() =>
    this.canUseMaintenancePolicy()
      ? null
      : this.planEntitlements.maintenanceUpgradeMessage(),
  );

  readonly draftMaintenanceMode = model<CompanyMaintenancePolicyMode>('none');
  readonly draftKmInterval = model('');
  readonly draftDatePeriod = model<MaintenanceDatePeriod>('semiannual');
  readonly draftMaintenanceProvisionPercent = model('5');
  readonly draftFuelPaymentMethod = model('cash');
  readonly draftTollsPaymentMethod = model('cash');
  readonly draftPerDiemPaymentMethod = model('cash');
  readonly draftControlPaymentMethod = model('cash');
  readonly draftOperationalControlLabel = model('');
  readonly draftDieselControlEnabled = model(true);
  readonly draftPaymentReminderDays = model(String(PAYMENT_REMINDER_DAYS_DEFAULT));
  readonly draftDestinationRateScope = model<DestinationRateScope>('postal_code');

  readonly defaultOperationalControlLabel = DEFAULT_OPERATIONAL_CONTROL_EXPENSE_LABEL;
  readonly operationalControlLabelMax = OPERATIONAL_CONTROL_EXPENSE_LABEL_MAX;
  readonly operationalControlExpensePreviewLabel = computed(() =>
    resolveOperationalControlExpenseLabel(this.draftOperationalControlLabel()),
  );

  /** Re-evalúa cuando cambian borradores (incl. centro operativo en hijo). */
  readonly showPendingChanges = computed(() => {
    this.draftMaintenanceMode();
    this.draftKmInterval();
    this.draftDatePeriod();
    this.draftMaintenanceProvisionPercent();
    this.draftFuelPaymentMethod();
    this.draftTollsPaymentMethod();
    this.draftPerDiemPaymentMethod();
    this.draftControlPaymentMethod();
    this.draftOperationalControlLabel();
    this.draftDieselControlEnabled();
    this.draftPaymentReminderDays();
    this.draftDestinationRateScope();
    const op = this.operationTabRef();
    if (op) {
      op.centerCp();
      op.centerName();
      op.centerLocalityKey();
      op.centerSettlements();
    }
    return this.hasPendingChanges();
  });

  readonly pendingDisableKind = signal<DisableConfirmKind | null>(null);
  private pendingMaintenanceMode = signal<CompanyMaintenancePolicyMode | null>(null);
  private pendingRateScope = signal<DestinationRateScope | null>(null);
  readonly pendingRateScopeLabel = computed(() => {
    const scope = this.pendingRateScope();
    return scope ? destinationRateScopeLabel(scope) : '';
  });
  private readonly disableConfirmDialog = viewChild<ElementRef<HTMLDialogElement>>(
    'disableConfirmDialog',
  );

  constructor() {
    this.loadDraftFromSession();
  }

  selectConfigSection(section: OpConfigNavSection): void {
    if (this.activeNavSection() === section) {
      return;
    }
    this.activeNavSection.set(section);
  }

  configNavStatus(section: OpConfigNavSection): string {
    switch (section) {
      case 'sec-operacion':
        return `Diésel ${this.dieselSummaryLabel().toLowerCase()}`;
      case 'sec-politicas':
        return `${this.serviceSummaryText()} · ${this.tariffSummaryText()}`;
      case 'sec-centro': {
        const draftName = this.operationTabRef()?.centerName()?.trim();
        if (draftName) {
          return draftName;
        }
        const savedName = this.session.operationalCenterName()?.trim();
        return savedName && savedName.length > 0 ? savedName : 'Ubicación base';
      }
    }
  }

  intelligentStatusLabel(): string {
    return this.controlStatusLabel(
      this.session.operationalAnalysisEnabled(),
      this.session.operationalAnalysisChangedAt(),
    );
  }

  dieselSummaryLabel(): string {
    return this.draftDieselControlEnabled() ? 'Activado' : 'Desactivado';
  }

  serviceSummaryText(): string {
    const mode = this.draftMaintenanceMode();
    const tab = this.maintenancePolicyTabs.find((t) => t.id === mode);
    const label = tab?.label ?? 'Manual';
    if (mode === 'km') {
      const km = this.draftKmInterval().trim();
      return km ? `${label} · ${km}` : label;
    }
    if (mode === 'date') {
      const opt = this.maintDatePeriodOptions.find((o) => o.value === this.draftDatePeriod());
      return opt ? `${label} · ${opt.label}` : label;
    }
    return label;
  }

  tariffSummaryText(): string {
    return destinationRateScopeLabel(this.draftDestinationRateScope());
  }

  operationalCenterStatusLabel(): string {
    return this.controlStatusLabel(true, this.session.operationalCenterChangedAt());
  }

  maintenanceStatusLabel(): string {
    const mode = companyMaintenancePolicyModeFromSession({
      maintenanceKmControlEnabled: this.session.maintenanceKmControlEnabled(),
      maintenanceKmIntervalDefault: this.session.maintenanceKmIntervalDefault(),
      maintenanceDateControlEnabled: this.session.maintenanceDateControlEnabled(),
      maintenanceDatePeriodDefault: this.session.maintenanceDatePeriodDefault(),
    });
    if (mode === 'km') {
      return this.controlStatusLabel(
        true,
        this.session.maintenanceKmControlChangedAt(),
      );
    }
    if (mode === 'date') {
      return this.controlStatusLabel(
        true,
        this.session.maintenanceDateControlChangedAt(),
      );
    }
    return 'Control manual por unidad';
  }

  dieselControlStatusLabel(): string {
    return this.controlStatusLabel(
      this.session.dieselControlEnabled(),
      this.session.dieselControlChangedAt(),
    );
  }

  paymentReminderStatusLabel(): string {
    const at = formatOperationalSettingChangedAt(
      this.session.paymentReminderDaysChangedAt() ?? '',
    );
    return at === '—' ? '—' : `Actualizado el ${at}`;
  }

  autoPaymentsStatusLabel(): string {
    if (!this.session.operationalAnalysisEnabled()) {
      return 'Sin aplicar (provisión del motor en 0%)';
    }
    return this.controlStatusLabel(true, this.session.tripAutoPaymentsChangedAt());
  }

  ratePolicyStatusLabel(): string {
    return destinationRateScopeLabel(this.draftDestinationRateScope());
  }

  ratePolicyHelpText(): string {
    return destinationRateScopeHelp(this.draftDestinationRateScope());
  }

  onDestinationRateScopeSelect(scope: DestinationRateScope): void {
    const current = this.draftDestinationRateScope();
    if (scope === current) {
      return;
    }
    this.pendingRateScope.set(scope);
    this.pendingDisableKind.set(
      isDestinationRateScopeCoarsening(current, scope)
        ? 'rate-policy-coarsen'
        : 'rate-policy-refine',
    );
    queueMicrotask(() => this.disableConfirmDialog()?.nativeElement.showModal());
  }

  onMaintenancePolicySelect(mode: CompanyMaintenancePolicyMode): void {
    if (mode === this.draftMaintenanceMode()) {
      return;
    }
    if (mode !== 'none' && !this.canUseMaintenancePolicy()) {
      this.toast.show(this.planEntitlements.maintenanceUpgradeMessage(), 'warning');
      return;
    }
    if (
      mode === 'none' &&
      (this.draftMaintenanceMode() === 'km' || this.draftMaintenanceMode() === 'date')
    ) {
      this.pendingMaintenanceMode.set('none');
      this.pendingDisableKind.set('maintenance');
      queueMicrotask(() => this.disableConfirmDialog()?.nativeElement.showModal());
      return;
    }
    this.draftMaintenanceMode.set(mode);
  }

  toggleDraftDieselControl(): void {
    if (!this.canUseDieselAutomatic()) {
      this.toast.show(this.planEntitlements.dieselUpgradeMessage(), 'warning');
      return;
    }
    const next = !this.draftDieselControlEnabled();
    if (!next && this.draftDieselControlEnabled()) {
      this.pendingDisableKind.set('diesel');
      queueMicrotask(() => this.disableConfirmDialog()?.nativeElement.showModal());
      return;
    }
    this.draftDieselControlEnabled.set(next);
  }

  closeDisableConfirm(): void {
    this.pendingDisableKind.set(null);
    this.pendingMaintenanceMode.set(null);
    this.pendingRateScope.set(null);
    this.disableConfirmDialog()?.nativeElement.close();
  }

  confirmDisableControl(): void {
    const kind = this.pendingDisableKind();
    if (kind === 'maintenance') {
      const mode = this.pendingMaintenanceMode();
      if (mode) {
        this.draftMaintenanceMode.set(mode);
      }
    } else if (kind === 'diesel') {
      this.draftDieselControlEnabled.set(false);
    } else if (kind === 'rate-policy-coarsen' || kind === 'rate-policy-refine') {
      const scope = this.pendingRateScope();
      if (scope) {
        this.draftDestinationRateScope.set(scope);
      }
    }
    this.closeDisableConfirm();
  }

  onDraftDatePeriodChange(value: string): void {
    const period = value as MaintenanceDatePeriod;
    if (MAINTENANCE_DATE_PERIOD_OPTIONS.some((o) => o.value === period)) {
      this.draftDatePeriod.set(period);
    }
  }

  saveCompanyConfiguration(): void {
    if (this.saving()) {
      return;
    }
    const companyId = this.session.companyId();
    if (!companyId) {
      return;
    }

    const operationPatch = this.operationTabRef()?.collectOperationPatch() ?? null;
    const configPatch = this.buildConfigPatch();

    if (!operationPatch && !configPatch) {
      this.toast.show('No hay cambios en la configuración.', 'warning');
      return;
    }

    if (operationPatch) {
      const opErr = this.operationTabRef()?.operationPatchError(operationPatch);
      if (opErr) {
        this.toast.show(opErr, 'warning');
        return;
      }
    }

    if (configPatch) {
      if (
        this.draftDieselControlEnabled() &&
        !this.planEntitlements.canUseDieselAutomatic()
      ) {
        this.toast.show(this.planEntitlements.dieselUpgradeMessage(), 'warning');
        this.draftDieselControlEnabled.set(false);
        return;
      }
      if (
        this.draftMaintenanceMode() !== 'none' &&
        !this.planEntitlements.canUseMaintenancePolicy()
      ) {
        this.toast.show(this.planEntitlements.maintenanceUpgradeMessage(), 'warning');
        this.draftMaintenanceMode.set('none');
        return;
      }
    }

    if (configPatch && this.draftMaintenanceMode() === 'km') {
      const kmRaw = this.draftKmInterval().trim().replace(/,/g, '');
      const kmN = kmRaw === '' ? undefined : Number(kmRaw);
      if (kmN === undefined || !Number.isFinite(kmN) || kmN <= 0) {
        this.toast.show(
          'Indica los kilómetros estándar entre servicios para el control por km.',
          'warning',
        );
        return;
      }
    }

    if (configPatch) {
      const provisionPercent = this.parseDraftMaintenanceProvisionPercent();
      if (provisionPercent === null) {
        this.toast.show(
          'Indica un porcentaje de provisión entre 0 y 100, o déjalo vacío para control manual.',
          'warning',
        );
        return;
      }
      if (
        provisionPercent > 0 &&
        !this.isValidAutoExpensePaymentMethod(this.draftControlPaymentMethod())
      ) {
        this.toast.show('Selecciona el método de pago del gasto de provisión.', 'warning');
        return;
      }

      if (!this.isValidAutoExpensePaymentMethod(this.draftFuelPaymentMethod())) {
        this.toast.show('Selecciona el método de pago del diésel.', 'warning');
        return;
      }
      if (!this.isValidAutoExpensePaymentMethod(this.draftTollsPaymentMethod())) {
        this.toast.show('Selecciona el método de pago de casetas.', 'warning');
        return;
      }
      if (!this.isValidAutoExpensePaymentMethod(this.draftPerDiemPaymentMethod())) {
        this.toast.show('Selecciona el método de pago de viáticos.', 'warning');
        return;
      }

      const reminderDays = Number(
        this.draftPaymentReminderDays().trim().replace(/,/g, ''),
      );
      if (
        !Number.isFinite(reminderDays) ||
        reminderDays < PAYMENT_REMINDER_DAYS_MIN ||
        reminderDays > PAYMENT_REMINDER_DAYS_MAX
      ) {
        this.toast.show(
          `Indica los días de anticipación entre ${PAYMENT_REMINDER_DAYS_MIN} y ${PAYMENT_REMINDER_DAYS_MAX}.`,
          'warning',
        );
        return;
      }
    }

    const patch: PatchCompanyOperationalSettings = {
      ...(operationPatch ?? {}),
      ...(configPatch ?? {}),
    };

    this.saving.set(true);
    this.companies
      .updateOperationalSettings(companyId, patch)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (company) => {
          syncCompanySettingsFromProfile(this.session, company);
          this.loadDraftFromSession();
          this.operationTabRef()?.reloadOperationFromSession();
          this.saving.set(false);
          this.toast.show('Configuración guardada.', 'success');
        },
        error: () => {
          this.saving.set(false);
          this.loadDraftFromSession();
          this.operationTabRef()?.reloadOperationFromSession();
          this.toast.show('No se pudo guardar la configuración.', 'error');
        },
      });
  }

  private buildConfigPatch(): PatchCompanyOperationalSettings | null {
    const patch: PatchCompanyOperationalSettings = {};

    const provisionPercent = this.parseDraftMaintenanceProvisionPercent();
    const operationalAnalysisEnabled = provisionPercent != null && provisionPercent > 0;
    if (operationalAnalysisEnabled !== this.session.operationalAnalysisEnabled()) {
      patch.operationalAnalysisEnabled = operationalAnalysisEnabled;
    }
    if (this.draftDieselControlEnabled() !== this.session.dieselControlEnabled()) {
      patch.dieselControlEnabled = this.draftDieselControlEnabled();
    }

    const reminderDays = normalizePaymentReminderDays(
      this.draftPaymentReminderDays().trim().replace(/,/g, ''),
    );
    if (reminderDays !== this.session.paymentReminderDaysBefore()) {
      patch.paymentReminderDaysBefore = reminderDays;
    }

    const savedPercent = this.session.tripAutoMaintenanceProvisionPercent();
    const draftPercentRounded = provisionPercent ?? 0;
    if (draftPercentRounded !== savedPercent) {
      patch.tripAutoMaintenanceProvisionPercent = draftPercentRounded;
    }

    const savedFuelPayment = this.session.tripAutoFuelPaymentMethod();
    if (this.draftFuelPaymentMethod() !== savedFuelPayment) {
      patch.tripAutoFuelPaymentMethod = this.draftFuelPaymentMethod();
    }
    const savedTollsPayment = this.session.tripAutoTollsPaymentMethod();
    if (this.draftTollsPaymentMethod() !== savedTollsPayment) {
      patch.tripAutoTollsPaymentMethod = this.draftTollsPaymentMethod();
    }
    const savedPerDiemPayment = this.session.tripAutoPerDiemPaymentMethod();
    if (this.draftPerDiemPaymentMethod() !== savedPerDiemPayment) {
      patch.tripAutoPerDiemPaymentMethod = this.draftPerDiemPaymentMethod();
    }
    const savedControlPayment = this.session.tripAutoControlPaymentMethod();
    if (this.draftControlPaymentMethod() !== savedControlPayment) {
      patch.tripAutoControlPaymentMethod = this.draftControlPaymentMethod();
    }

    const savedControlLabel = this.session.tripAutoOperationalControlLabel();
    const savedControlLabelNorm =
      savedControlLabel?.trim() ? savedControlLabel.trim() : null;
    const draftControlLabel = normalizeOperationalControlExpenseLabelForSave(
      this.draftOperationalControlLabel(),
    );
    if (draftControlLabel !== savedControlLabelNorm) {
      patch.tripAutoOperationalControlLabel = draftControlLabel;
    }

    const savedRateScope = normalizeDestinationRateScope(
      this.session.destinationRateScope(),
    );
    const draftRateScope = this.draftDestinationRateScope();
    if (draftRateScope !== savedRateScope) {
      patch.destinationRateScope = draftRateScope;
    }

    const mode = this.draftMaintenanceMode();
    const savedMode = companyMaintenancePolicyModeFromSession({
      maintenanceKmControlEnabled: this.session.maintenanceKmControlEnabled(),
      maintenanceKmIntervalDefault: this.session.maintenanceKmIntervalDefault(),
      maintenanceDateControlEnabled: this.session.maintenanceDateControlEnabled(),
      maintenanceDatePeriodDefault: this.session.maintenanceDatePeriodDefault(),
    });

    const kmEnabled = mode === 'km';
    const dateEnabled = mode === 'date';

    if (kmEnabled !== this.session.maintenanceKmControlEnabled()) {
      patch.maintenanceKmControlEnabled = kmEnabled;
    }
    if (dateEnabled !== this.session.maintenanceDateControlEnabled()) {
      patch.maintenanceDateControlEnabled = dateEnabled;
    }

    const kmRaw = this.draftKmInterval().trim().replace(/,/g, '');
    const kmN = kmRaw === '' ? undefined : Number(kmRaw);
    const savedKm = this.session.maintenanceKmIntervalDefault();
    const savedKmRounded =
      savedKm != null && Number.isFinite(savedKm) && savedKm > 0
        ? Math.round(savedKm)
        : undefined;
    const draftKmRounded =
      kmN != null && Number.isFinite(kmN) && kmN > 0 ? Math.round(kmN) : undefined;

    if (kmEnabled) {
      if (draftKmRounded !== savedKmRounded || savedMode !== 'km') {
        patch.maintenanceKmIntervalDefault = draftKmRounded;
      }
    } else if (patch.maintenanceKmControlEnabled === false || savedMode === 'km') {
      patch.maintenanceKmIntervalDefault = undefined;
    }

    const savedPeriod = this.session.maintenanceDatePeriodDefault() ?? 'semiannual';
    if (dateEnabled && this.draftDatePeriod() !== savedPeriod) {
      patch.maintenanceDatePeriodDefault = this.draftDatePeriod();
    }

    if (
      !dateEnabled &&
      (patch.maintenanceDateControlEnabled === false || savedMode === 'date')
    ) {
      patch.maintenanceDatePeriodDefault = undefined;
    }

    return Object.keys(patch).length > 0 ? patch : null;
  }

  private loadDraftFromSession(): void {
    const mode = this.canUseMaintenancePolicy()
      ? companyMaintenancePolicyModeFromSession({
          maintenanceKmControlEnabled: this.session.maintenanceKmControlEnabled(),
          maintenanceKmIntervalDefault: this.session.maintenanceKmIntervalDefault(),
          maintenanceDateControlEnabled: this.session.maintenanceDateControlEnabled(),
          maintenanceDatePeriodDefault: this.session.maintenanceDatePeriodDefault(),
        })
      : 'none';
    this.draftMaintenanceMode.set(mode);
    const km = this.session.maintenanceKmIntervalDefault();
    this.draftKmInterval.set(
      km != null && Number.isFinite(km) && km > 0 ? String(Math.round(km)) : '',
    );
    this.draftDatePeriod.set(
      this.session.maintenanceDatePeriodDefault() ?? 'semiannual',
    );
    this.draftDieselControlEnabled.set(
      this.canUseDieselAutomatic() && this.session.dieselControlEnabled(),
    );
    this.draftPaymentReminderDays.set(
      String(this.session.paymentReminderDaysBefore()),
    );
    if (!this.session.operationalAnalysisEnabled()) {
      this.draftMaintenanceProvisionPercent.set('0');
    } else {
      const percent = this.session.tripAutoMaintenanceProvisionPercent();
      this.draftMaintenanceProvisionPercent.set(
        Number.isFinite(percent) ? String(percent) : '5',
      );
    }
    this.draftFuelPaymentMethod.set(this.session.tripAutoFuelPaymentMethod());
    this.draftTollsPaymentMethod.set(this.session.tripAutoTollsPaymentMethod());
    this.draftPerDiemPaymentMethod.set(this.session.tripAutoPerDiemPaymentMethod());
    this.draftControlPaymentMethod.set(this.session.tripAutoControlPaymentMethod());
    this.draftOperationalControlLabel.set(
      this.session.tripAutoOperationalControlLabel() ?? '',
    );
    this.draftDestinationRateScope.set(
      normalizeDestinationRateScope(this.session.destinationRateScope()),
    );
  }

  /** Vacío = 0 (control manual). */
  private parseDraftMaintenanceProvisionPercent(): number | null {
    const percentRaw = this.draftMaintenanceProvisionPercent().trim().replace(/,/g, '');
    if (percentRaw === '') {
      return 0;
    }
    const percentN = Number(percentRaw);
    if (!Number.isFinite(percentN) || percentN < 0 || percentN > 100) {
      return null;
    }
    return Math.round(percentN * 100) / 100;
  }

  private isValidAutoExpensePaymentMethod(value: string): boolean {
    return TRIP_AUTO_EXPENSE_PAYMENT_METHOD_OPTIONS.some(
      (option) => option.value === value.trim(),
    );
  }

  private hasPendingChanges(): boolean {
    if (this.operationTabRef()?.collectOperationPatch()) {
      return true;
    }
    return this.buildConfigPatch() != null;
  }

  private controlStatusLabel(enabled: boolean, changedAt: string | null | undefined): string {
    const at = formatOperationalSettingChangedAt(changedAt ?? '');
    if (at === '—') {
      return enabled ? 'Activado' : 'Desactivado';
    }
    return enabled ? `Activado el ${at}` : `Desactivado el ${at}`;
  }
}
