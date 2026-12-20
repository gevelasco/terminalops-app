import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastService } from '@core/notifications/toast.service';
import { SessionService } from '@core/services/state/session';
import { APP_MODULE_CODES } from '@shared/models/app-modules.models';
import { OperationalFleetSyncService } from '@core/services/state/operational-fleet-sync.service';
import { OperatorsService as OperatorsApiService } from '@services/api/operators';
import {
  mapApiOperatorOperationSummary,
  EMPTY_OPERATOR_OPERATION_SUMMARY,
  type OperatorOperationSummary,
  type OperatorPaymentRow,
} from '@features/operators/utils/operator-operation-summary';
import {
  isoFromLocalDateInput,
  localDateInputValue,
} from '@features/trips/utils/datetime-local';
import {
  mergeOperatorNested,
  normalizeOperatorImssSalaryType,
  parseOperatorDailyInsuredAmount,
} from '@features/operators/utils/operator-payload-defaults';
import { formatGroupedNumber, formatMoneyInputValue } from '@shared/utils/format-grouped-number';
import { operatorImssSalaryTypeLabel } from '@shared/catalogs/operator-form-options';
import { companyTenureLabelEs } from '@features/operators/utils/operator-company-tenure';
import { trackFileEntry } from '@features/fleet/utils/list-trackers';
import {
  operatorHasPhoto,
  operatorPhotoInitials,
} from '@features/operators/utils/operator-photo';
import {
  OPERATOR_EMPLOYMENT_CONTRACT_OPTIONS,
  OPERATOR_INSURANCE_KIND_OPTIONS,
  OPERATOR_LICENSE_TYPE_OPTIONS,
  OPERATOR_MANUAL_STATUS_OPTIONS,
  OPERATOR_PAYMENT_SCHEDULE_OPTIONS,
  OPERATOR_WEEKLY_PAY_DAY_OPTIONS,
  OPERATOR_PREMIUM_PERIOD_OPTIONS,
  OPERATOR_RELATIONSHIP_OPTIONS,
  operatorEmploymentContractLabel,
  operatorInsuranceKindLabel,
  operatorLicenseTypeLabel,
  operatorOperationalStatusLabel,
  operatorPaymentScheduleLabel,
  operatorWeeklyPayDayLabel,
  operatorRelationshipLabel,
} from '@shared/catalogs/operator-form-options';
import { FLEET_RESOURCE_VISIBILITY_OPTIONS } from '@shared/catalogs/fleet-form-options';
import { EXPENSE_PAYMENT_METHOD_OPTIONS } from '@shared/catalogs/expense-form-options';
import { expensePaymentMethodLabel } from '@features/expenses/utils/expense-row-labels';
import { fleetResourceActiveLabel } from '@shared/utils/fleet-resource-active';
import { operatorOperationalStatusMod } from '@shared/utils/operator-operational-pill';
import type { ClientPaymentDueBadgeVariant } from '@features/clients/utils/client-balance-summary';
import type {
  Operator,
  OperatorAttachedDocument,
  OperatorDocumentSlot,
  OperatorInsuranceKind,
  OperatorLicenseType,
  OperatorOperationalStatus,
  OperatorPaymentSchedule,
  OperatorWeeklyPayDay,
} from '@shared/models/logistics.models';
import { type ToBadgeVariant } from '@shared/ui/to-badge/to-badge.component';
import { type ToSegmentTab } from '@shared/ui/to-segment-control/to-segment-control.component';
import type { ToSelectOption } from '@shared/ui/to-select/to-select.component';
import { OperatorsFeatureService } from '@features/operators/services/operators.service';
import { FLEET_DELETE_ON_ROUTE_TOOLTIP } from '@features/fleet/utils/fleet-resource-delete';
import { parseHttpApiErrorMessage } from '@shared/utils/http-api-error';
import { isAdminRole } from '@shared/utils/access-control';
import {
  catchError,
  concat,
  finalize,
  forkJoin,
  of,
  switchMap,
  type Observable,
} from 'rxjs';

export type OperatorEditSection = 'ident' | 'operation' | 'contact' | 'coverage';
export type OperatorDrawerTab = 'details' | 'operation';

@Injectable()
export class OperatorsDetailDrawerFacade {
  private readonly destroyRef = inject(DestroyRef);
  private readonly operatorsFeature = inject(OperatorsFeatureService);
  private readonly operatorsApi = inject(OperatorsApiService);
  private readonly toast = inject(ToastService);
  private readonly operationalSync = inject(OperationalFleetSyncService);
  private readonly session = inject(SessionService);

  private dismissCallback: (() => void) | null = null;
  private readonly operationSummarySignal = signal<OperatorOperationSummary | null>(
    null,
  );
  private operationSummaryCacheKey: string | null = null;

  readonly operator = computed(() => this.operatorsFeature.selectedOperator()!);

  readonly drawerLoading = signal(false);
  readonly drawerTab = signal<OperatorDrawerTab>('operation');
  readonly drawerSegmentTabs: readonly ToSegmentTab<OperatorDrawerTab>[] = [
    {
      id: 'details',
      label: 'Detalles',
      icon: 'document',
      htmlId: 'operators-detail-tab-details',
    },
    {
      id: 'operation',
      label: 'Operación',
      icon: 'updates',
      htmlId: 'operators-detail-tab-operation',
    },
  ];
  readonly editingSection = signal<OperatorEditSection | null>(null);
  readonly saving = signal(false);
  readonly paymentConfirming = signal(false);
  readonly operatorPaymentConfirmRequest = signal<{
    tripId: string;
    maneuverCode: string;
    balance: number;
  } | null>(null);
  readonly operatorPaymentConfirmOpen = computed(
    () => this.operatorPaymentConfirmRequest() !== null,
  );
  readonly operatorPaymentConfirmDate = signal('');
  readonly operatorPaymentConfirmDateMax = computed(() => localDateInputValue());
  readonly operatorPaymentConfirmDateHint = computed(() => {
    const selected = this.operatorPaymentConfirmDate().trim();
    const today = localDateInputValue();
    const formatLabel = (yyyyMmDd: string): string => {
      const iso = isoFromLocalDateInput(yyyyMmDd);
      if (!iso) {
        return yyyyMmDd;
      }
      return new Intl.DateTimeFormat('es-MX', { dateStyle: 'long' }).format(new Date(iso));
    };
    if (!selected || selected === today) {
      return `Fecha de pago: hoy (${formatLabel(today)}). Cambia la fecha si el pago fue otro día.`;
    }
    return `Fecha de pago: ${formatLabel(selected)}.`;
  });
  readonly operatorPaymentConfirmSubmitDisabled = computed(() => {
    if (this.paymentConfirming()) {
      return true;
    }
    if (!this.operatorPaymentConfirmRequest()) {
      return true;
    }
    const iso = isoFromLocalDateInput(this.operatorPaymentConfirmDate());
    if (!iso) {
      return true;
    }
    return (
      this.operatorPaymentConfirmDate().trim() > this.operatorPaymentConfirmDateMax()
    );
  });
  readonly deleteConfirmOpen = signal(false);
  readonly deleteSubmitting = signal(false);
  readonly canWriteOperators = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.OPERATORS),
  );
  readonly canDeleteOperator = computed(() => isAdminRole(this.session.role()));
  readonly deleteBlockedByRoute = computed(
    () => this.derivedOperationalStatus() === 'in_use',
  );
  readonly deleteBlockedTooltip = () => FLEET_DELETE_ON_ROUTE_TOOLTIP;

  readonly editName = signal('');
  readonly editAlias = signal('');
  readonly editBirthDate = signal('');
  readonly editCurp = signal('');
  readonly editRfc = signal('');
  readonly editLicenseNumber = signal('');
  readonly editLicenseExpiresOn = signal('');
  readonly editLicenseType = signal<OperatorLicenseType>('unspecified');
  readonly editLicenseEndorsements = signal('');
  readonly editPhone = signal('');
  readonly editPhoneSecondary = signal('');
  readonly editAddress = signal('');
  readonly editPhotoDataUrl = signal('');
  readonly editCompanyHireDate = signal('');
  readonly editEmploymentContractType = signal('');
  readonly editPaymentSchedule = signal<OperatorPaymentSchedule>('maneuver');
  readonly editWeeklyPayDay = signal<OperatorWeeklyPayDay>('fri');
  readonly editPaymentMethod = signal('');
  readonly editVisibility = signal<'active' | 'inactive'>('active');
  readonly editOperationalStatus = signal('available');

  readonly editEcName = signal('');
  readonly editEcRelationship = signal('');
  readonly editEcPhone = signal('');
  readonly editEcEmail = signal('');
  readonly editEcAuthMedical = signal(false);

  readonly editInsuranceKind = signal<OperatorInsuranceKind>('none');
  readonly editPubNss = signal('');
  readonly editPubImssAlta = signal('');
  readonly editPubDailyAmount = signal('');
  readonly editPubSalaryType = signal('');
  readonly editPubInfonavit = signal(false);
  readonly editPubInfonavitCredit = signal('');
  readonly editPubFonacot = signal(false);
  readonly editPubFonacotCredit = signal('');
  readonly editPubNotes = signal('');

  readonly editPrivCarrier = signal('');
  readonly editPrivPolicy = signal('');
  readonly editPrivValidFrom = signal('');
  readonly editPrivValidTo = signal('');
  readonly editPrivPremium = signal('');
  readonly editPrivPremiumPeriod = signal('');
  readonly editPrivDeductible = signal('');
  readonly editPrivPlan = signal('');

  /** Documentos ya persistidos (editables: quitar = delete en API). */
  readonly editDocuments = signal<OperatorAttachedDocument[]>([]);
  readonly editNewFilesOperation = signal<File[]>([]);
  readonly editNewFilesInsurance = signal<File[]>([]);
  readonly trackFileEntry = trackFileEntry;

  readonly operationDocuments = computed(() =>
    this.operator().documents.filter((d) => d.slot === 'operation'),
  );
  readonly insuranceDocuments = computed(() =>
    this.operator().documents.filter((d) => d.slot === 'insurance'),
  );

  readonly editOperationDocuments = computed(() =>
    this.editDocuments().filter((d) => d.slot === 'operation'),
  );
  readonly editInsuranceDocuments = computed(() =>
    this.editDocuments().filter((d) => d.slot === 'insurance'),
  );

  readonly visibilityOptions = FLEET_RESOURCE_VISIBILITY_OPTIONS;

  resourceVisibilityLabel(): string {
    return fleetResourceActiveLabel(this.operator().isActive);
  }
  readonly licenseTypeOptions = OPERATOR_LICENSE_TYPE_OPTIONS;
  readonly insuranceKindOptions = OPERATOR_INSURANCE_KIND_OPTIONS;
  readonly relationshipOptions = OPERATOR_RELATIONSHIP_OPTIONS;
  readonly premiumPeriodOptions = OPERATOR_PREMIUM_PERIOD_OPTIONS;
  readonly employmentContractOptions = OPERATOR_EMPLOYMENT_CONTRACT_OPTIONS;
  readonly paymentScheduleOptions = OPERATOR_PAYMENT_SCHEDULE_OPTIONS;
  readonly weeklyPayDayOptions = OPERATOR_WEEKLY_PAY_DAY_OPTIONS;
  readonly paymentMethodOptions = EXPENSE_PAYMENT_METHOD_OPTIONS;

  readonly operationSummary = computed(
    () => this.operationSummarySignal() ?? EMPTY_OPERATOR_OPERATION_SUMMARY,
  );

  readonly derivedOperationalStatus = computed(
    (): OperatorOperationalStatus => this.operator().status,
  );

  /** En curso lo pone el sistema; no se edita a mano. */
  readonly operationalStatusEditLocked = computed(
    () => this.derivedOperationalStatus() === 'in_use',
  );

  readonly manualOperationalStatusOptions = computed((): ToSelectOption[] => {
    if (this.operationalStatusEditLocked()) {
      return [
        { value: 'in_use', label: 'En curso' },
        ...OPERATOR_MANUAL_STATUS_OPTIONS,
      ];
    }
    return [...OPERATOR_MANUAL_STATUS_OPTIONS];
  });

  private readonly now = new Date();
  readonly periodFromMonth = signal(this.now.getMonth() + 1);
  readonly periodFromYear = signal(this.now.getFullYear());
  readonly periodToMonth = signal(this.now.getMonth() + 1);
  readonly periodToYear = signal(this.now.getFullYear());

  readonly currentMonthYear = computed(() => ({
    month: new Date().getMonth() + 1,
    year: new Date().getFullYear(),
  }));

  readonly periodFrom = computed(() => {
    const m = String(this.periodFromMonth()).padStart(2, '0');
    return `${this.periodFromYear()}-${m}-01`;
  });
  readonly periodTo = computed(() => {
    const m = this.periodToMonth();
    const y = this.periodToYear();
    const lastDay = new Date(y, m, 0).getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  });

  readonly periodLabel = computed(() => {
    const fm = this.periodFromMonth();
    const fy = this.periodFromYear();
    const tm = this.periodToMonth();
    const ty = this.periodToYear();
    const fmt = new Intl.DateTimeFormat('es-MX', { month: 'long' });
    const fromLabel = fmt.format(new Date(fy, fm - 1, 1, 12));
    if (fm === tm && fy === ty) {
      return `${fromLabel.charAt(0).toUpperCase() + fromLabel.slice(1)} ${fy}`;
    }
    const toLabel = fmt.format(new Date(ty, tm - 1, 1, 12));
    return `${fromLabel.charAt(0).toUpperCase() + fromLabel.slice(1)} ${fy} – ${toLabel.charAt(0).toUpperCase() + toLabel.slice(1)} ${ty}`;
  });

  private readonly mxMoney0 = new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  });

  private priorOperatorId: string | undefined;

  onPeriodFromChange(value: { month: number; year: number }): void {
    this.periodFromMonth.set(value.month);
    this.periodFromYear.set(value.year);
    if (
      value.year > this.periodToYear() ||
      (value.year === this.periodToYear() && value.month > this.periodToMonth())
    ) {
      this.periodToMonth.set(value.month);
      this.periodToYear.set(value.year);
    }
    this.invalidateOperationSummary();
  }

  onPeriodToChange(value: { month: number; year: number }): void {
    this.periodToMonth.set(value.month);
    this.periodToYear.set(value.year);
    if (
      value.year < this.periodFromYear() ||
      (value.year === this.periodFromYear() && value.month < this.periodFromMonth())
    ) {
      this.periodFromMonth.set(value.month);
      this.periodFromYear.set(value.year);
    }
    this.invalidateOperationSummary();
  }

  private invalidateOperationSummary(): void {
    this.operationSummarySignal.set(null);
    this.operationSummaryCacheKey = null;
  }

  constructor() {
    effect(() => {
      const o = this.operatorsFeature.selectedOperator();
      if (!o) {
        return;
      }
      const idChanged = this.priorOperatorId !== o.id;
      this.priorOperatorId = o.id;
      if (idChanged) {
        this.drawerTab.set('operation');
        this.editingSection.set(null);
        this.operationSummarySignal.set(null);
        this.operationSummaryCacheKey = null;
        this.periodFromMonth.set(this.now.getMonth() + 1);
        this.periodFromYear.set(this.now.getFullYear());
        this.periodToMonth.set(this.now.getMonth() + 1);
        this.periodToYear.set(this.now.getFullYear());
      }
      if (idChanged || this.editingSection() === null) {
        this.patchFormFromOperator(o);
      }
    });

    effect((onCleanup) => {
      const operatorId = this.operatorsFeature.selectedOperatorId();
      const tab = this.drawerTab();
      const from = this.periodFrom();
      const to = this.periodTo();
      const epoch = this.operationalSync.operatorsMutationEpoch();
      if (!operatorId) {
        this.operationSummarySignal.set(null);
        this.operationSummaryCacheKey = null;
        this.drawerLoading.set(false);
        return;
      }
      if (tab !== 'operation') {
        this.drawerLoading.set(false);
        return;
      }
      const cacheKey = `${operatorId}:${from}:${to}:${epoch}`;
      if (
        this.operationSummaryCacheKey === cacheKey &&
        this.operationSummarySignal() != null
      ) {
        this.drawerLoading.set(false);
        return;
      }
      this.drawerLoading.set(true);
      const sub = this.operatorsApi
        .getOperatorOperationSummary(operatorId, from, to)
        .pipe(catchError(() => of(EMPTY_OPERATOR_OPERATION_SUMMARY)))
        .subscribe((summary) => {
          this.operationSummaryCacheKey = cacheKey;
          this.operationSummarySignal.set(summary);
          this.syncOperatorListPaymentSummary(operatorId, summary);
          this.drawerLoading.set(false);
        });
      onCleanup(() => sub.unsubscribe());
    });
  }

  bindDismiss(callback: () => void): void {
    this.dismissCallback = callback;
  }

  markReady(): void {
    if (this.operatorsFeature.selectedOperator()) {
      this.drawerLoading.set(false);
    }
  }

  requestDismiss(): void {
    this.dismissCallback?.();
  }

  openDeleteConfirm(): void {
    if (
      !this.canDeleteOperator() ||
      this.deleteBlockedByRoute() ||
      this.deleteSubmitting()
    ) {
      return;
    }
    this.deleteConfirmOpen.set(true);
  }

  closeDeleteConfirm(): void {
    if (this.deleteSubmitting()) {
      return;
    }
    this.deleteConfirmOpen.set(false);
  }

  confirmDeleteOperator(): void {
    if (
      !this.canDeleteOperator() ||
      this.deleteBlockedByRoute() ||
      this.deleteSubmitting()
    ) {
      return;
    }
    const operator = this.operator();
    const label = operator.name?.trim() || 'Operador';
    this.deleteSubmitting.set(true);
    this.operatorsFeature
      .deleteOperator(operator.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.deleteSubmitting.set(false);
          this.deleteConfirmOpen.set(false);
          this.operationalSync.notifyOperatorsModuleMutation();
          this.operationalSync.notifyTripFleetMutation();
          this.toast.show(`${label} dado de baja.`, 'success');
          this.requestDismiss();
        },
        error: (err: unknown) => {
          this.deleteSubmitting.set(false);
          const detail = parseHttpApiErrorMessage(err)?.trim() ?? '';
          this.toast.show(
            detail || 'No se pudo dar de baja al operador. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  onDocKey(ev: KeyboardEvent): void {
    if (ev.key !== 'Escape') {
      return;
    }
    if (this.editingSection() !== null) {
      ev.preventDefault();
      this.cancelSectionEdit();
      return;
    }
    this.requestDismiss();
  }

  operatorStatusMod(): string {
    return operatorOperationalStatusMod(this.derivedOperationalStatus());
  }

  operationalStatusLabel(): string {
    return operatorOperationalStatusLabel(this.derivedOperationalStatus());
  }

  insuranceKindLabel(): string {
    return operatorInsuranceKindLabel(this.operator().insuranceKind);
  }

  licenseTypeLabel(): string {
    return operatorLicenseTypeLabel(this.operator().licenseType);
  }

  relationshipLabel(code: string): string {
    return operatorRelationshipLabel(code);
  }

  employmentContractLabel(code: string): string {
    return operatorEmploymentContractLabel(code);
  }

  paymentScheduleLabel(): string {
    return operatorPaymentScheduleLabel(this.operator().paymentSchedule);
  }

  weeklyPayDayLabel(): string {
    return operatorWeeklyPayDayLabel(this.operator().weeklyPayDay);
  }

  paymentMethodLabel(): string {
    return expensePaymentMethodLabel(this.operator().paymentMethod);
  }

  companyHireDateLabel(): string {
    return this.displayIsoDate(this.operator().companyHireDate);
  }

  companyTenureLabel(): string {
    return companyTenureLabelEs(this.operator().companyHireDate);
  }

  premiumPeriodLabel(): string {
    const code = this.operator().privateInsurance.premiumPeriod;
    if (!code) {
      return '—';
    }
    return (
      this.premiumPeriodOptions.find((o) => o.value === code)?.label ?? '—'
    );
  }

  licenseExpiresLabel(): string {
    return this.displayIsoDate(this.operator().licenseExpiresOn);
  }

  birthDateLabel(): string {
    return this.displayIsoDate(this.operator().birthDate);
  }

  operatorPhotoVisible(): boolean {
    return operatorHasPhoto(this.operator().photoDataUrl);
  }

  operatorPhotoInitialsLabel(): string {
    return operatorPhotoInitials(this.operator().name);
  }

  operatorAliasLabel(): string {
    return this.operator().alias?.trim() ?? '';
  }

  operationPeriodManeuverTotalLabel(): string {
    const n = this.operationSummary().periodManeuverTotal;
    if (n === 0) {
      return '—';
    }
    return `${n} ${n === 1 ? 'maniobra' : 'maniobras'}`;
  }

  operationWorkedHoursLabel(): string {
    const s = this.operationSummary();
    if (s.workedHours <= 0) {
      return '—';
    }
    const hoursLabel =
      Number.isInteger(s.workedHours) || s.workedHours >= 10
        ? String(Math.round(s.workedHours))
        : s.workedHours.toFixed(1);
    const daysLabel =
      Number.isInteger(s.workedDays) || s.workedDays >= 10
        ? String(Math.round(s.workedDays))
        : s.workedDays.toFixed(1);
    return `${hoursLabel} horas · ${daysLabel} días`;
  }

  operationMoney(value: number): string {
    return this.mxMoney0.format(value);
  }

  payDueBadgeVariant(v: ClientPaymentDueBadgeVariant): ToBadgeVariant {
    return v;
  }

  imssSalaryTypeLabel(value: string | null | undefined): string {
    return operatorImssSalaryTypeLabel(value);
  }

  displayDailyInsuredAmount(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return '—';
    }
    return formatGroupedNumber(value);
  }

  displayIsoDate(iso: string): string {
    const t = iso.trim();
    if (!t) {
      return '—';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) {
      return iso;
    }
    const d = new Date(t + 'T12:00:00');
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' }).format(d);
  }

  selectDrawerTab(tab: OperatorDrawerTab): void {
    if (this.drawerTab() === tab) {
      return;
    }
    this.cancelSectionEdit();
    this.drawerTab.set(tab);
    if (tab !== 'operation') {
      this.drawerLoading.set(false);
    }
  }

  startEditSection(section: OperatorEditSection): void {
    if (!this.canWriteOperators()) {
      return;
    }
    this.patchFormFromOperator(this.operator());
    this.drawerTab.set(section === 'operation' ? 'operation' : 'details');
    this.editingSection.set(section);
  }

  cancelSectionEdit(): void {
    this.patchFormFromOperator(this.operator());
    this.editingSection.set(null);
  }

  showOperatorEdit(section: OperatorEditSection): boolean {
    return this.canWriteOperators() && this.editingSection() !== section;
  }

  onEditDocumentsSelected(ev: Event, slot: OperatorDocumentSlot): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (!list.length) {
      return;
    }
    const target =
      slot === 'operation'
        ? this.editNewFilesOperation
        : this.editNewFilesInsurance;
    target.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeEditDocument(id: string): void {
    this.editDocuments.update((prev) => prev.filter((d) => d.id !== id));
  }

  removeEditNewFile(slot: OperatorDocumentSlot, index: number): void {
    const target =
      slot === 'operation'
        ? this.editNewFilesOperation
        : this.editNewFilesInsurance;
    target.update((prev) => prev.filter((_, i) => i !== index));
  }

  downloadOperatorDocument(d: OperatorAttachedDocument): void {
    const documentId = Number(d.id);
    if (!Number.isInteger(documentId) || documentId < 1) {
      this.toast.show(
        'Este documento aún no está en el almacenamiento (vuelve a subirlo).',
        'info',
      );
      return;
    }
    if (d.hasStoredFile === false) {
      this.toast.show(
        'Este documento solo tiene nombre registrado; súbelo de nuevo para poder descargarlo.',
        'info',
      );
      return;
    }
    this.operatorsApi
      .downloadOperatorDocument(this.operator().id, documentId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ url }) => {
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.download = d.fileName || 'documento';
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
        error: () => {
          this.toast.show('No se pudo descargar el documento.', 'error');
        },
      });
  }

  private syncOperatorDocuments(
    slot: OperatorDocumentSlot,
    kept: readonly OperatorAttachedDocument[],
    newFiles: readonly File[],
    original: readonly OperatorAttachedDocument[],
  ): Observable<unknown> {
    const operatorId = this.operator().id;
    const keptIds = new Set(
      kept
        .map((d) => Number(d.id))
        .filter((id) => Number.isInteger(id) && id > 0),
    );
    const deletes = original
      .filter((d) => {
        const id = Number(d.id);
        return Number.isInteger(id) && id > 0 && !keptIds.has(id);
      })
      .map((d) =>
        this.operatorsApi.deleteOperatorDocument(operatorId, Number(d.id)),
      );
    const uploads = newFiles.map((file) =>
      this.operatorsApi.uploadOperatorDocument(operatorId, slot, file),
    );
    const ops = [...deletes, ...uploads];
    return ops.length === 0 ? of(null) : forkJoin(ops);
  }

  saveIdentification(): void {
    if (this.saving()) {
      return;
    }
    const name = this.editName().trim();
    const birthDate = this.editBirthDate().trim();
    const curp = this.editCurp().trim().toUpperCase();
    const rfc = this.editRfc().trim().toUpperCase();
    const licenseNumber = this.editLicenseNumber().trim().toUpperCase();
    const licenseExpiresOn = this.editLicenseExpiresOn().trim();
    const phone = this.editPhone().trim();

    if (!name) {
      this.toast.show('Indica el nombre del operador.', 'warning');
      return;
    }
    if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      this.toast.show('La fecha de nacimiento debe ser AAAA-MM-DD.', 'warning');
      return;
    }
    if (curp && curp.length !== 18) {
      this.toast.show('El CURP debe tener 18 caracteres.', 'warning');
      return;
    }
    if (rfc && rfc.length < 10) {
      this.toast.show('El RFC no parece válido.', 'warning');
      return;
    }
    if (!licenseNumber) {
      this.toast.show('Indica el número de licencia.', 'warning');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(licenseExpiresOn)) {
      this.toast.show('La vigencia de licencia debe ser AAAA-MM-DD.', 'warning');
      return;
    }
    if (!phone) {
      this.toast.show('Indica un teléfono de contacto.', 'warning');
      return;
    }

    const updated = mergeOperatorNested({
      ...this.operator(),
      name,
      alias: this.editAlias().trim(),
      birthDate,
      curp,
      rfc,
      licenseNumber,
      licenseExpiresOn,
      licenseType: this.editLicenseType(),
      licenseEndorsements: this.editLicenseEndorsements().trim(),
      phone,
      phoneSecondary: this.editPhoneSecondary().trim(),
      address: this.editAddress().trim(),
      photoDataUrl: this.editPhotoDataUrl().trim(),
    }) as Operator;
    this.persistOperator(updated);
  }

  saveOperation(): void {
    if (this.saving()) {
      return;
    }
    const companyHireDate = this.editCompanyHireDate().trim();
    if (companyHireDate && !/^\d{4}-\d{2}-\d{2}$/.test(companyHireDate)) {
      this.toast.show(
        'La fecha de ingreso a la empresa debe ser AAAA-MM-DD.',
        'warning',
      );
      return;
    }

    const statusLocked = this.operationalStatusEditLocked();
    const nextStatus = this.editOperationalStatus().trim();
    let isActive = this.editVisibility() === 'active';
    if (!statusLocked && nextStatus === 'inactive') {
      isActive = false;
      this.editVisibility.set('inactive');
    } else if (
      !statusLocked &&
      nextStatus !== '' &&
      nextStatus !== 'inactive' &&
      nextStatus !== 'in_use'
    ) {
      isActive = true;
      this.editVisibility.set('active');
    }

    const previous = this.operator();
    const updated = mergeOperatorNested({
      ...previous,
      isActive,
      companyHireDate,
      employmentContractType: this.editEmploymentContractType().trim(),
      paymentSchedule: this.editPaymentSchedule(),
      weeklyPayDay:
        this.editPaymentSchedule() === 'weekly'
          ? this.editWeeklyPayDay()
          : undefined,
      paymentMethod: this.editPaymentMethod().trim() || undefined,
    }) as Operator;

    const originalOpDocs = previous.documents.filter((d) => d.slot === 'operation');
    const keptOpDocs = this.editOperationDocuments();
    const newOpFiles = this.editNewFilesOperation();

    this.saving.set(true);
    this.syncOperatorDocuments('operation', keptOpDocs, newOpFiles, originalOpDocs)
      .pipe(
        switchMap(() => this.operatorsFeature.updateOperator(updated)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.editNewFilesOperation.set([]);
          if (statusLocked || !nextStatus || nextStatus === 'in_use') {
            this.saving.set(false);
            this.toast.show('Cambios guardados.', 'success');
            this.editingSection.set(null);
            return;
          }
          this.applyManualOperationalStatus(previous, nextStatus);
        },
        error: () => {
          this.toast.show('No se pudo guardar.', 'error');
          this.saving.set(false);
        },
      });
  }

  /**
   * Vacaciones / incapacidad / disponible vía endpoints RRHH
   * (el PATCH del operador no acepta `status`).
   */
  private applyManualOperationalStatus(
    previous: Operator,
    nextStatus: string,
  ): void {
    const operatorId = previous.id;
    const persisted = (previous.status ?? '').trim().toLowerCase();
    const steps: Observable<Operator | null>[] = [];

    const pushEndHold = (errorMessage: string): void => {
      steps.push(
        this.operatorsApi.endOperatorHrHold(operatorId).pipe(
          catchError(() => {
            this.toast.show(errorMessage, 'error');
            return of(null);
          }),
        ),
      );
    };

    const pushStartHold = (hold: 'leave' | 'incapacitated'): void => {
      steps.push(
        (hold === 'leave'
          ? this.operatorsApi.startOperatorLeave(operatorId)
          : this.operatorsApi.startOperatorIncapacitated(operatorId)
        ).pipe(
          catchError(() => {
            this.toast.show(
              hold === 'leave'
                ? 'No se pudo registrar vacaciones.'
                : 'No se pudo registrar incapacidad.',
              'error',
            );
            return of(null);
          }),
        ),
      );
    };

    if (nextStatus === 'available' || nextStatus === 'inactive') {
      if (persisted === 'leave' || persisted === 'incapacitated') {
        pushEndHold(
          nextStatus === 'available'
            ? 'No se pudo reincorporar al operador.'
            : 'No se pudo actualizar el estado.',
        );
      }
    } else if (nextStatus === 'leave' || nextStatus === 'incapacitated') {
      if (persisted === nextStatus) {
        // sin cambio de hold
      } else if (persisted === 'leave' || persisted === 'incapacitated') {
        pushEndHold('No se pudo actualizar el estado.');
        pushStartHold(nextStatus);
      } else {
        pushStartHold(nextStatus);
      }
    }

    if (steps.length === 0) {
      this.saving.set(false);
      this.toast.show('Cambios guardados.', 'success');
      this.editingSection.set(null);
      return;
    }

    concat(...steps)
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated) => {
          if (updated) {
            this.operatorsFeature.replaceOperator(updated);
          }
        },
        complete: () => {
          this.toast.show('Cambios guardados.', 'success');
          this.editingSection.set(null);
        },
      });
  }

  saveContact(): void {
    if (this.saving()) {
      return;
    }
    const updated = mergeOperatorNested({
      ...this.operator(),
      emergencyContact: {
        name: this.editEcName().trim(),
        relationship: this.editEcRelationship().trim(),
        phone: this.editEcPhone().trim(),
        email: this.editEcEmail().trim(),
        authorizedMedicalInfo: this.editEcAuthMedical(),
      },
    }) as Operator;
    this.persistOperator(updated);
  }

  saveCoverage(): void {
    if (this.saving()) {
      return;
    }
    const dailyInsuredAmount = parseOperatorDailyInsuredAmount(this.editPubDailyAmount());
    if (this.editInsuranceKind() === 'public' && dailyInsuredAmount === 'invalid') {
      this.toast.show(
        'La cantidad diaria debe ser un número válido (≥ 0).',
        'warning',
      );
      return;
    }
    const previous = this.operator();
    const updated = mergeOperatorNested({
      ...previous,
      insuranceKind: this.editInsuranceKind(),
      publicInsurance: {
        nss: this.editPubNss().trim(),
        imssAltaDate: this.editPubImssAlta().trim(),
        dailyInsuredAmount:
          dailyInsuredAmount === 'invalid' ? null : dailyInsuredAmount,
        salaryType: normalizeOperatorImssSalaryType(this.editPubSalaryType()),
        infonavit: this.editPubInfonavit(),
        infonavitCreditNumber: this.editPubInfonavitCredit().trim(),
        fonacot: this.editPubFonacot(),
        fonacotCreditNumber: this.editPubFonacotCredit().trim(),
        notes: this.editPubNotes().trim(),
      },
      privateInsurance: {
        carrier: this.editPrivCarrier().trim(),
        policyNumber: this.editPrivPolicy().trim(),
        validFrom: this.editPrivValidFrom().trim(),
        validTo: this.editPrivValidTo().trim(),
        premiumAmount: this.editPrivPremium().trim(),
        premiumPeriod: this.editPrivPremiumPeriod() as Operator['privateInsurance']['premiumPeriod'],
        deductibleNotes: this.editPrivDeductible().trim(),
        planSummary: this.editPrivPlan().trim(),
      },
    }) as Operator;

    const originalInsDocs = previous.documents.filter(
      (d) => d.slot === 'insurance',
    );
    const keptInsDocs = this.editInsuranceDocuments();
    const newInsFiles = this.editNewFilesInsurance();

    this.saving.set(true);
    this.syncOperatorDocuments(
      'insurance',
      keptInsDocs,
      newInsFiles,
      originalInsDocs,
    )
      .pipe(
        switchMap(() => this.operatorsFeature.updateOperator(updated)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.editNewFilesInsurance.set([]);
          this.saving.set(false);
          this.toast.show('Cambios guardados.', 'success');
          this.editingSection.set(null);
        },
        error: () => {
          this.toast.show('No se pudo guardar.', 'error');
          this.saving.set(false);
        },
      });
  }

  private persistOperator(updated: Operator): void {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.operatorsFeature
      .updateOperator(updated)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toast.show('Cambios guardados.', 'success');
          this.editingSection.set(null);
        },
        error: () => {
          this.toast.show('No se pudo guardar.', 'error');
          this.saving.set(false);
        },
      });
  }

  private patchFormFromOperator(o: Operator): void {
    this.editName.set(o.name);
    this.editAlias.set(o.alias?.trim() ?? '');
    this.editBirthDate.set(o.birthDate);
    this.editCurp.set(o.curp);
    this.editRfc.set(o.rfc);
    this.editLicenseNumber.set(o.licenseNumber);
    this.editLicenseExpiresOn.set(o.licenseExpiresOn);
    this.editLicenseType.set(o.licenseType);
    this.editLicenseEndorsements.set(o.licenseEndorsements);
    this.editPhone.set(o.phone);
    this.editPhoneSecondary.set(o.phoneSecondary);
    this.editAddress.set(o.address);
    this.editPhotoDataUrl.set(o.photoDataUrl ?? '');
    this.editCompanyHireDate.set(o.companyHireDate);
    this.editEmploymentContractType.set(o.employmentContractType);
    this.editPaymentSchedule.set(o.paymentSchedule ?? 'maneuver');
    this.editWeeklyPayDay.set(o.weeklyPayDay ?? 'fri');
    this.editPaymentMethod.set(o.paymentMethod ?? '');
    this.editVisibility.set(o.isActive === false ? 'inactive' : 'active');
    this.editOperationalStatus.set(this.editStatusFromOperator(o));
    this.editEcName.set(o.emergencyContact.name);
    this.editEcRelationship.set(o.emergencyContact.relationship);
    this.editEcPhone.set(o.emergencyContact.phone);
    this.editEcEmail.set(o.emergencyContact.email);
    this.editEcAuthMedical.set(o.emergencyContact.authorizedMedicalInfo);
    this.editInsuranceKind.set(o.insuranceKind);
    this.editPubNss.set(o.publicInsurance.nss);
    this.editPubImssAlta.set(o.publicInsurance.imssAltaDate);
    this.editPubDailyAmount.set(
      formatMoneyInputValue(o.publicInsurance.dailyInsuredAmount),
    );
    this.editPubSalaryType.set(o.publicInsurance.salaryType ?? '');
    this.editPubInfonavit.set(o.publicInsurance.infonavit);
    this.editPubInfonavitCredit.set(o.publicInsurance.infonavitCreditNumber);
    this.editPubFonacot.set(o.publicInsurance.fonacot);
    this.editPubFonacotCredit.set(o.publicInsurance.fonacotCreditNumber);
    this.editPubNotes.set(o.publicInsurance.notes);
    this.editPrivCarrier.set(o.privateInsurance.carrier);
    this.editPrivPolicy.set(o.privateInsurance.policyNumber);
    this.editPrivValidFrom.set(o.privateInsurance.validFrom);
    this.editPrivValidTo.set(o.privateInsurance.validTo);
    this.editPrivPremium.set(o.privateInsurance.premiumAmount);
    this.editPrivPremiumPeriod.set(o.privateInsurance.premiumPeriod);
    this.editPrivDeductible.set(o.privateInsurance.deductibleNotes);
    this.editPrivPlan.set(o.privateInsurance.planSummary);
    this.editDocuments.set([...(o.documents ?? [])]);
    this.editNewFilesOperation.set([]);
    this.editNewFilesInsurance.set([]);
  }

  openOperatorPaymentConfirm(row: OperatorPaymentRow): void {
    if (!row.canConfirm || this.paymentConfirming() || this.saving()) {
      return;
    }
    const tripId = row.tripId.trim();
    if (!tripId) {
      return;
    }
    this.operatorPaymentConfirmDate.set(localDateInputValue());
    this.operatorPaymentConfirmRequest.set({
      tripId,
      maneuverCode: row.maneuverCode.trim() || tripId,
      balance: row.balance,
    });
  }

  closeOperatorPaymentConfirm(): void {
    if (this.paymentConfirming()) {
      return;
    }
    this.operatorPaymentConfirmRequest.set(null);
    this.operatorPaymentConfirmDate.set('');
  }

  submitOperatorPaymentConfirm(): void {
    const request = this.operatorPaymentConfirmRequest();
    if (!request || this.operatorPaymentConfirmSubmitDisabled() || this.saving()) {
      return;
    }
    const paidAt = isoFromLocalDateInput(this.operatorPaymentConfirmDate());
    if (!paidAt) {
      this.toast.show('Indica una fecha de pago válida (no futura).', 'error');
      return;
    }
    const normalizedTripId = request.tripId.trim();
    const operatorId = this.operator().id;
    this.paymentConfirming.set(true);
    this.operatorsApi
      .confirmOperatorTripPayment(
        operatorId,
        normalizedTripId,
        this.periodFrom(),
        this.periodTo(),
        paidAt,
      )
      .pipe(
        catchError((err: { error?: { message?: string | string[] } }) => {
          const raw = err?.error?.message;
          const msg = Array.isArray(raw)
            ? raw.join(' ')
            : typeof raw === 'string'
              ? raw
              : '';
          this.toast.show(
            msg.trim() || 'No se pudo confirmar el pago al operador.',
            'error',
          );
          return of(null);
        }),
        finalize(() => this.paymentConfirming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((summary) => {
        if (!summary) {
          return;
        }
        this.operatorPaymentConfirmRequest.set(null);
        this.operatorPaymentConfirmDate.set('');
        this.operationalSync.notifyOperatorPaymentsMutation();
        const epoch = this.operationalSync.operatorsMutationEpoch();
        this.operationSummaryCacheKey = `${operatorId}:${this.periodFrom()}:${this.periodTo()}:${epoch}`;
        this.operationSummarySignal.set(summary);
        this.syncOperatorListPaymentSummary(operatorId, summary);
        const stillPending = summary.pendingPaymentRows.some(
          (row) => row.tripId === normalizedTripId && row.canConfirm,
        );
        if (stillPending) {
          this.invalidateOperationSummary();
          this.toast.show(
            'El servidor registró el pago, pero el resumen no reflejó el cambio. Vuelve a abrir el operador o recarga.',
            'error',
          );
          return;
        }
        this.toast.show('Pago registrado en la tabla de gastos.', 'success');
      });
  }

  revertOperatorPayment(tripId: string): void {
    const normalizedTripId = tripId.trim();
    if (!normalizedTripId || this.paymentConfirming() || this.saving()) {
      return;
    }
    const operatorId = this.operator().id;
    this.paymentConfirming.set(true);
    this.operatorsApi
      .revertOperatorTripPayment(
        operatorId,
        normalizedTripId,
        this.periodFrom(),
        this.periodTo(),
      )
      .pipe(
        catchError((err: { error?: { message?: string | string[] } }) => {
          const raw = err?.error?.message;
          const msg = Array.isArray(raw)
            ? raw.join(' ')
            : typeof raw === 'string'
              ? raw
              : '';
          this.toast.show(
            msg.trim() || 'No se pudo revertir el pago al operador.',
            'error',
          );
          return of(null);
        }),
        finalize(() => this.paymentConfirming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((summary) => {
        if (!summary) {
          return;
        }
        this.operationalSync.notifyOperatorPaymentsMutation();
        const epoch = this.operationalSync.operatorsMutationEpoch();
        this.operationSummaryCacheKey = `${operatorId}:${this.periodFrom()}:${this.periodTo()}:${epoch}`;
        this.operationSummarySignal.set(summary);
        this.syncOperatorListPaymentSummary(operatorId, summary);
        this.toast.show('Pago revertido correctamente.', 'success');
      });
  }

  private syncOperatorListPaymentSummary(
    operatorId: string,
    summary: OperatorOperationSummary,
  ): void {
    this.operatorsFeature.applyOperatorPaymentSummary(operatorId, summary);
  }

  operatorPaymentPaidLabel(paidAtYmd: string | null): string {
    if (!paidAtYmd?.trim()) {
      return '—';
    }
    return this.displayIsoDate(paidAtYmd);
  }

  private editStatusFromOperator(o: Operator): string {
    if (o.status === 'in_use') {
      return 'in_use';
    }
    if (o.status === 'inactive' || o.isActive === false) {
      return 'inactive';
    }
    if (o.status === 'leave' || o.status === 'incapacitated') {
      return o.status;
    }
    return 'available';
  }
}
