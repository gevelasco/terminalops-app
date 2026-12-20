import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, map, of, switchMap, type Observable, type Subscription } from 'rxjs';
import { ToastService } from '@core/notifications/toast.service';
import { EquipmentService as EquipmentApiService } from '@core/services/api/equipment';
import { ExpensesService, type ExpenseWritePayload } from '@core/services/api/expenses';
import {
  confirmFleetCoverageSchedulePayment,
  resolveFleetCoverageConfirmDueDate,
  subscribeFleetCoverageExpensesPage,
} from '@features/fleet/utils/fleet-coverage-payment.util';
import {
  fleetCoveragePaymentConfirmDateHint,
  fleetCoveragePaymentConfirmModalTitle,
  fleetCoveragePaymentConfirmSubmitDisabled,
  type FleetCoveragePaymentConfirmKind,
  type FleetCoveragePaymentConfirmRequest,
} from '@features/fleet/utils/fleet-coverage-payment-confirm.util';
import {
  isoFromLocalDateInput,
  localDateInputValue,
} from '@features/trips/utils/datetime-local';
import { SessionService } from '@core/services/state/session';
import { PlanEntitlementService } from '@shared/billing/plan-entitlement.service';
import { APP_MODULE_CODES } from '@shared/models/app-modules.models';
import { EquipmentFeatureService } from '@features/fleet/services/equipment.service';
import { FleetFeatureService } from '@features/fleet/services/fleet.service';
import {
  fleetRefreshAfterDelete,
  fleetRefreshAfterHitchMutation,
  fleetRefreshAfterListUpsert,
} from '@features/fleet/utils/fleet-module-refresh.util';
import { UnitsFeatureService } from '@features/fleet/services/units.service';
import {
  companyMaintenancePolicyFromSession,
} from '@shared/models/company-operational-settings.models';
import type { EquipmentPersistDraft } from '@shared/utils/fleet/equipment-api-payload';
import { resolveEquipmentPersistDraft } from '@shared/utils/fleet/fleet-persist-draft';
import {
  trackFileEntry,
  trackMaintenanceEntry,
  trackStringEntry,
} from '@features/fleet/utils/list-trackers';
import { fleetUnitDetailSegmentTabs } from '@app/features/fleet/utils/fleet-unit-detail-segment-tabs';
import {
  canConfirmInsurancePayment,
  insurancePaymentConfirmHint,
  nextInsurancePaymentDate,
} from '@features/fleet/utils/fleet-insurance-payment.util';
import {
  buildInsurancePaymentSchedule,
  insurancePolicyYearBounds,
  isAnnualInsuranceCadence,
  showInsurancePaymentSchedule,
} from '@features/fleet/utils/fleet-insurance-schedule.util';
import { coverageNextPaymentLabel } from '@features/fleet/utils/fleet-ledger-coverage-schedule.util';
import {
  buildTenurePaymentSchedule,
  showTenurePaymentSchedule,
  tenurePaymentBounds,
} from '@features/fleet/utils/fleet-tenure-schedule.util';
import { formatFleetStoredKmLabel } from '@features/fleet/utils/fleet-stored-km.util';
import {
  isSubstantiveMaintenanceEntry,
} from '@features/fleet/utils/fleet-maintenance-entry.util';
import { findFleetStoredDocumentByFileName } from '@features/fleet/utils/fleet-stored-document-resolve.util';
import {
  buildFleetMaintenanceExpensePayload,
  FLEET_MAINTENANCE_LEDGER_ERROR,
} from '@features/fleet/utils/fleet-maintenance-expense.util';
import {
  fleetMaintenanceResetsKmCounter,
  formatMaintenanceKmCounterLabel,
} from '@features/fleet/utils/fleet-maintenance-km.util';
import { applySyncedFleetDocuments } from '@features/fleet/utils/fleet-synced-documents.util';
import { FLEET_UNIT_DETAIL_TAB_SYMBOLS } from '@app/features/fleet/utils/fleet-unit-detail-tab-symbols';
import {
  EQUIPMENT_OPERATION_TYPE_OPTIONS,
  FLEET_PAYMENT_CADENCE_OPTIONS,
  FLEET_RESOURCE_VISIBILITY_OPTIONS,
  FLEET_MAINTENANCE_TYPE_OPTIONS,
  FLEET_TIRE_CONDITION_OPTIONS,
  FLEET_TIRE_CONDITION_UI_VISIBLE,
} from '@shared/catalogs/fleet-form-options';
import { EXPENSE_PAYMENT_METHOD_OPTIONS } from '@shared/catalogs/expense-form-options';
import { expensePaymentMethodLabel } from '@features/expenses/utils/expense-row-labels';
import { isAdminRole } from '@shared/utils/access-control';
import { parseHttpApiErrorMessage } from '@shared/utils/http-api-error';
import { FLEET_DELETE_ON_ROUTE_TOOLTIP } from '@features/fleet/utils/fleet-resource-delete';
import {
  fleetMaintenanceAction,
  fleetMaintenanceActionLabel,
} from '@features/fleet/utils/fleet-maintenance-toggle';
import {
  fleetTireConditionDisplayLabel,
  fleetTireConditionLabelForValue,
  fleetTireConditionValueFromStored,
} from '@features/fleet/utils/fleet-tire-condition.util';
import { fleetResourceActiveLabel } from '@shared/utils/fleet-resource-active';
import { deriveFleetBrandAbbr } from '@shared/utils/fleet/derive-fleet-brand-abbr';
import { fleetBrandDisplayName } from '@shared/utils/fleet/fleet-brand-display';
import { registerFleetVersionResetOnBrandChange } from '@shared/utils/fleet/fleet-brand-version-link';
import {
  coerceContainerSlotForOperationType,
  containerSlotFieldApplies,
  containerSlotFieldLabel,
  containerSlotLabelForKey,
  containerSlotSelectOptionsForOperationType,
  resolveContainerSlotConfigKey,
  resolveEquipmentOperationTypeCode,
} from '@shared/utils/fleet/equipment-container-slot-options.util';
import {
  FleetRenewalBucket,
  complianceRenewalBucket,
  equipmentPhysMechTwoYearExemptionEnd,
  equipmentPhysMechVerificationBucket,
  equipmentPhysMechVerificationTooltip,
  fleetInsuranceRenewal,
  fleetMaintenanceKmRemaining,
  fleetOperationalKeyLabel,
  formatFleetYmdMx,
  nextCycleFormatted,
  nextEquipmentPhysMechTableDate,
  nextInsuranceTableDate,
  nextMaintenanceTableDate,
  operationalKeyEquipment,
} from '@app/features/fleet/utils/fleet-unit-table-row';
import {
  fleetDrawerTodayIso,
  fleetModelYearErrorMessage,
  fleetValueFromLabel,
  parseFleetModelYear,
  parseFleetOptionalAmount,
  parseFleetOptionalPositiveInt,
  registerFleetHitchSlotSync,
} from '@app/features/fleet/utils/fleet-drawer-form.utils';
import {
  formatGroupedNumber,
  formatMoneyInputValue,
} from '@shared/utils/format-grouped-number';
import {
  trailerTenureModeLabel,
  trailerTenureModeOrDefault,
} from '@shared/utils/fleet/trailer-tenure-mode';
import {
  fleetUnitIdIsOnRoute,
  fleetUnitIsOnRoute,
} from '@features/fleet/utils/fleet-operational-status';
import {
  unitHitchSlotForNewEquipment,
  unitsEligibleForEquipmentHitch,
  hitchPositionForNewEquipmentOnUnit,
  validateEquipmentHitchAssignment,
} from '@shared/utils/fleet/equipment-hitch-assignment';
import { buildEquipmentHitchPersistPlan } from '@shared/utils/fleet/equipment-hitch-persist.util';
import {
  equipmentAssignedToUnit,
  equipmentPromoteToLeadPersistDraft,
  equipmentUnhitchPersistDraft,
  isSecondTrailerHitch,
  rearEquipmentToPromoteOnLeadUnhitch,
  unhitchingLeadRequiresRearPromotion,
} from '@shared/utils/fleet/equipment-hitch-position';
import { formatUnitTrailerLabel, formatUnitTrailerOperationalId } from '@shared/utils/fleet/unit-label';
import { resourceIdKey, resourceIdsEqual } from '@shared/utils/resource-id';
import {
  equipmentHitchPositionDisplayLabel,
  mergeEquipmentForUnitHitchContext,
} from '@app/features/fleet/utils/unit-hitched-equipment';
import { formatEquipmentOperationalId } from '@shared/utils/fleet/fleet-id-builders';
import {
  Equipment,
  EquipmentFleetMeta,
  Expense,
  ExpenseVerificationScope,
  FleetDocumentKind,
  FleetStoredDocument,
  MaintenanceEntry,
  TrailerTenureMode,
  Unit,
} from '@shared/models/logistics.models';
import { FleetEquipmentDetailDomain } from '@features/fleet/services/domain/fleet-equipment-detail.domain';
import type {
  EquipmentDetailDrawerTab,
  EquipmentEditingSection,
  FleetEquipmentDetailDrawerHostCallbacks,
  FleetEquipmentDetailDrawerHostLayout,
} from '@features/fleet/components/fleet-equipment-detail-drawer/fleet-equipment-detail-drawer.types';
import type { FleetPersistOptions } from '@features/fleet/components/fleet-detail-drawer.types';

export type {
  EquipmentDetailDrawerTab,
  FleetEquipmentDetailDrawerHostCallbacks,
  FleetEquipmentDetailDrawerHostLayout,
} from '@features/fleet/components/fleet-equipment-detail-drawer/fleet-equipment-detail-drawer.types';

const VERIF_MO = 6;

const COB_SECTION_PERSIST_OPTIONS: FleetPersistOptions = {
  skipListRefresh: true,
  skipFleetRefresh: true,
};

const TENURE_SECTION_PERSIST_OPTIONS: FleetPersistOptions = {
  ...COB_SECTION_PERSIST_OPTIONS,
};

@Injectable()
export class FleetEquipmentDetailDrawerFacade {
  readonly toast = inject(ToastService);
  readonly session = inject(SessionService);
  private readonly planEntitlements = inject(PlanEntitlementService);
  readonly destroyRef = inject(DestroyRef);
  private readonly equipmentFeature = inject(EquipmentFeatureService);
  private readonly equipmentApi = inject(EquipmentApiService);
  private readonly fleetFeature = inject(FleetFeatureService);
  private readonly expensesApi = inject(ExpensesService);
  private readonly unitsFeature = inject(UnitsFeatureService);
  private readonly domain = inject(FleetEquipmentDetailDomain);

  private dismissCallback: (() => void) | null = null;
  private viewAssignedUnitCallback: ((unit: Unit) => void) | null = null;
  private readonly equipmentSource = signal<Equipment | null>(null);
  private readonly unitCatalogSource = signal<Unit[]>([]);
  private readonly equipmentCatalogSource = signal<Equipment[]>([]);
  private readonly onRouteSource = signal(false);

  readonly equipment = computed(() => this.equipmentSource()!);
  readonly unitCatalog = computed(() => this.unitCatalogSource());
  readonly equipmentCatalog = computed(() => this.equipmentCatalogSource());
  readonly onRoute = computed(() => this.onRouteSource());

  readonly verifCycleMo = VERIF_MO;
  readonly formatYmd = formatFleetYmdMx;
  readonly trackFileEntry = trackFileEntry;
  readonly trackStringEntry = trackStringEntry;
  readonly trackMaintenanceEntry = trackMaintenanceEntry;
  readonly detailSegmentTabs = fleetUnitDetailSegmentTabs('fleet-eqd');
  readonly detailTabSymbols = FLEET_UNIT_DETAIL_TAB_SYMBOLS;

  readonly drawerLoading = signal(false);
  readonly saving = signal(false);
  readonly coveragePaymentConfirmRequest = signal<FleetCoveragePaymentConfirmRequest | null>(
    null,
  );
  readonly coveragePaymentConfirmOpen = computed(
    () => this.coveragePaymentConfirmRequest() !== null,
  );
  readonly coveragePaymentConfirmDate = signal('');
  readonly coveragePaymentConfirmDateMax = computed(() => localDateInputValue());
  readonly coveragePaymentConfirmDateHint = computed(() =>
    fleetCoveragePaymentConfirmDateHint(this.coveragePaymentConfirmDate()),
  );
  readonly coveragePaymentConfirmSubmitDisabled = computed(() =>
    fleetCoveragePaymentConfirmSubmitDisabled(
      this.saving(),
      this.coveragePaymentConfirmRequest() !== null,
      this.coveragePaymentConfirmDate(),
    ),
  );
  readonly coveragePaymentConfirmModalTitle = computed(() => {
    const req = this.coveragePaymentConfirmRequest();
    if (!req) {
      return 'Confirmar pago';
    }
    if (req.kind === 'tenure') {
      return this.tenureMode() === 'leased'
        ? 'Confirmar pago de renta'
        : 'Confirmar cuota de financiamiento';
    }
    return fleetCoveragePaymentConfirmModalTitle(req.kind);
  });
  private readonly insurancePaymentExpenses = signal<Expense[]>([]);
  private insurancePaymentExpensesLoadId = 0;
  private readonly tenurePaymentExpenses = signal<Expense[]>([]);
  private tenurePaymentExpensesLoadId = 0;
  readonly deleteConfirmOpen = signal(false);
  readonly deleteSubmitting = signal(false);
  readonly maintenanceSubmitting = signal(false);

  readonly canDeleteEquipment = computed(() => isAdminRole(this.session.role()));
  readonly canWriteFleet = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.FLEET),
  );
  readonly deleteBlockedByRoute = computed(() => this.onRoute());
  readonly deleteBlockedTooltip = () => FLEET_DELETE_ON_ROUTE_TOOLTIP;

  readonly maintenanceAction = computed(() =>
    fleetMaintenanceAction({
      status: this.effEquipment().status,
      onRoute: this.onRoute(),
      isActive: this.effEquipment().isActive,
    }),
  );

  readonly showsMaintenanceAction = computed(
    () => this.canWriteFleet() && this.maintenanceAction() != null,
  );

  readonly maintenanceActionLabel = computed(() =>
    fleetMaintenanceActionLabel(this.maintenanceAction()),
  );

  readonly companyMaintPolicy = computed(() =>
    companyMaintenancePolicyFromSession({
      maintenanceKmControlEnabled: this.planEntitlements.effectiveMaintenanceKmEnabled(),
      maintenanceKmIntervalDefault: this.session.maintenanceKmIntervalDefault(),
      maintenanceDateControlEnabled:
        this.planEntitlements.effectiveMaintenanceDateEnabled(),
      maintenanceDatePeriodDefault: this.session.maintenanceDatePeriodDefault(),
    }),
  );

  readonly companyKmMaintControlActive = computed(
    () => this.companyMaintPolicy().kmControlEnabled,
  );

  readonly companyDateMaintControlActive = computed(
    () => this.companyMaintPolicy().dateControlEnabled,
  );

  readonly showInsurancePaymentScheduleTable = computed(() =>
    showInsurancePaymentSchedule(this.meta()?.insurancePaymentCadence),
  );

  readonly isAnnualInsurancePolicy = computed(() =>
    isAnnualInsuranceCadence(this.meta()?.insurancePaymentCadence),
  );

  readonly insurancePaymentSchedule = computed(() =>
    buildInsurancePaymentSchedule({
      meta: this.meta(),
      expenses: this.insurancePaymentExpenses(),
      today: new Date(this.today),
    }),
  );

  readonly showTenurePaymentScheduleTable = computed(() =>
    showTenurePaymentSchedule(this.meta()),
  );

  readonly tenurePaymentSchedule = computed(() =>
    buildTenurePaymentSchedule({
      meta: this.meta(),
      expenses: this.tenurePaymentExpenses(),
      today: new Date(this.today),
    }),
  );

  readonly equipmentOverride = signal<Partial<Equipment>>({});
  readonly metaOverride = signal<Partial<EquipmentFleetMeta>>({});
  readonly localMaintEntries = signal<MaintenanceEntry[]>([]);

  readonly effEquipment = computed<Equipment>(() => {
    const base = this.equipment();
    const u = this.equipmentOverride();
    const m = this.metaOverride();
    return {
      ...base,
      ...u,
      fleetMeta: { ...(base.fleetMeta ?? {}), ...m },
    };
  });

  readonly editingSection = signal<EquipmentEditingSection>(null);
  readonly detailTab = signal<EquipmentDetailDrawerTab>('mant');

  bindHostCallbacks(callbacks: FleetEquipmentDetailDrawerHostCallbacks): void {
    this.dismissCallback = callbacks.dismiss;
    this.viewAssignedUnitCallback = callbacks.viewAssignedUnit;
  }

  bindHostEquipment(equipment: Equipment): void {
    const prevId = this.equipmentSource()?.id ?? '';
    const nextId = equipment.id;
    const equipmentIdChanged = prevId !== nextId;

    if (equipmentIdChanged) {
      const listRow =
        this.equipmentFeature.equipment().find((e) => e.id === nextId) ??
        equipment;
      this.equipmentSource.set(listRow);
      this.equipmentOverride.set({});
      this.metaOverride.set({});
      this.insurancePaymentExpenses.set([]);
      this.tenurePaymentExpenses.set([]);
      this.editingSection.set(null);
      this.drawerLoading.set(true);
      this.equipmentFeature
        .fetchEquipmentDetail(nextId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (detail) => {
            if (this.equipmentSource()?.id !== nextId) {
              return;
            }
            if (detail) {
              this.equipmentSource.set(detail);
              this.syncCatalogFromFeature();
            }
            this.drawerLoading.set(false);
          },
          error: () => {
            if (this.equipmentSource()?.id === nextId) {
              this.drawerLoading.set(false);
            }
          },
        });
      return;
    }

    this.syncHostEquipmentFromFeatureList(nextId);
  }

  private syncHostEquipmentFromFeatureList(equipmentId: string): void {
    if (this.editingSection() !== null) {
      const incoming = this.equipmentFeature.selectedEquipment();
      if (incoming) {
        this.applyHostEquipmentSnapshotWhenRicher(incoming);
      }
      return;
    }
    const current = this.equipmentSource();
    if (current?.id === equipmentId && this.equipmentHasDetailHistory(current)) {
      return;
    }
    const resolved = this.equipmentFeature.equipment().find((e) => e.id === equipmentId);
    if (!resolved || !current) {
      return;
    }
    const resolvedMeta = JSON.stringify(resolved.fleetMeta ?? {});
    const currentMeta = JSON.stringify(current.fleetMeta ?? {});
    if (resolvedMeta !== currentMeta) {
      this.equipmentSource.set(
        this.domain.mergeEquipmentListRowIntoDetail(current, resolved),
      );
      this.metaOverride.set({});
    }
  }

  private equipmentHasDetailHistory(equipment: Equipment): boolean {
    const meta = equipment.fleetMeta;
    return !!(
      meta?.maintenanceEntries?.length ||
      meta?.verificationEntries?.length ||
      meta?.fleetDocuments?.length ||
      meta?.trailerTenureMode !== undefined
    );
  }

  private applyHostEquipmentSnapshotWhenRicher(incoming: Equipment): void {
    const current = this.equipmentSource();
    if (!current) {
      return;
    }
    const next = this.domain.applyHostEquipmentSnapshotWhenRicher(current, incoming);
    if (next) {
      this.equipmentSource.set(next);
    }
  }

  requestFocusDetailTab(tab: EquipmentDetailDrawerTab): void {
    this.focusDetailTab(tab);
  }

  syncHostLayout(layout: FleetEquipmentDetailDrawerHostLayout): void {
    this.onRouteSource.set(layout.onRoute);
    this.syncCatalogFromFeature();
  }

  private syncCatalogFromFeature(): void {
    this.unitCatalogSource.set([...this.unitsFeature.units()]);
    this.equipmentCatalogSource.set([...this.equipmentFeature.equipment()]);
  }

  selectDetailTab(tab: EquipmentDetailDrawerTab): void {
    this.focusDetailTab(tab);
  }

  private focusDetailTab(tab: EquipmentDetailDrawerTab): void {
    if (this.detailTab() === tab) {
      return;
    }
    this.cancelEdit();
    this.addingMaint.set(false);
    this.resetNewMaintForm();
    this.detailTab.set(tab);
  }

  cancelEdit(): void {
    this.clearStagedDocUploads();
    this.verifClearConfirmScope.set(null);
    this.hitchSecondConfirmOpen.set(false);
    this.hitchLeadUnhitchConfirmOpen.set(false);
    this.editingSection.set(null);
  }

  private clearStagedDocUploads(): void {
    this.editOwnershipNewFiles.set([]);
    this.editPolicyNewFiles.set([]);
    this.editVerifNewFiles.set([]);
  }

  resetOnEquipmentIdentityChange(): void {
    this.equipmentOverride.set({});
    this.metaOverride.set({});
    this.editingSection.set(null);
    this.localMaintEntries.set([]);
  }

  requestDismiss(): void {
    this.dismissCallback?.();
  }

  openDeleteConfirm(): void {
    if (
      !this.canDeleteEquipment() ||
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

  confirmDeleteEquipment(): void {
    if (
      !this.canDeleteEquipment() ||
      this.deleteBlockedByRoute() ||
      this.deleteSubmitting()
    ) {
      return;
    }
    const equipment = this.effEquipment();
    const label = this.equipmentOperationalTitle();
    this.deleteSubmitting.set(true);
    this.equipmentFeature
      .deleteEquipment(equipment.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.deleteSubmitting.set(false);
          this.deleteConfirmOpen.set(false);
          this.fleetFeature.refreshFleetModule(fleetRefreshAfterDelete('equipment'));
          this.toast.show(`Equipo ${label} dado de baja.`, 'success');
          this.requestDismiss();
        },
        error: (err: unknown) => {
          this.deleteSubmitting.set(false);
          const detail = parseHttpApiErrorMessage(err)?.trim() ?? '';
          this.toast.show(
            detail || 'No se pudo dar de baja el equipo. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  submitMaintenanceAction(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    const action = this.maintenanceAction();
    if (!action || this.maintenanceSubmitting()) {
      return;
    }
    const equipment = this.effEquipment();
    const label = this.equipmentOperationalTitle();
    this.maintenanceSubmitting.set(true);
    this.equipmentFeature
      .setEquipmentMaintenance(equipment.id, action)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.maintenanceSubmitting.set(false);
          this.equipmentSource.set(saved);
          this.equipmentOverride.set({});
          this.fleetFeature.refreshFleetModule(fleetRefreshAfterListUpsert('equipment'));
          this.toast.show(
            action === 'start'
              ? `Equipo ${label} en mantenimiento; no estará disponible para maniobras.`
              : `Equipo ${label} disponible de nuevo para operación.`,
            'success',
          );
        },
        error: (err: unknown) => {
          this.maintenanceSubmitting.set(false);
          const detail = parseHttpApiErrorMessage(err)?.trim() ?? '';
          this.toast.show(
            detail || 'No se pudo actualizar el estado de mantenimiento.',
            'error',
          );
        },
      });
  }

  markReady(): void {
    this.drawerLoading.set(false);
  }

  onDocKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      this.requestDismiss();
    }
  }

  meta(): EquipmentFleetMeta | undefined {
    return this.effEquipment().fleetMeta;
  }

  isEditing(section: NonNullable<EquipmentEditingSection>): boolean {
    return this.editingSection() === section;
  }

  showSectionEdit(section: NonNullable<EquipmentEditingSection>): boolean {
    return this.canWriteFleet() && !this.isEditing(section);
  }

  /** Odómetro aprox. de la tractora asignada. */
  accumulatedOdometerKmLabel(): string {
    return formatFleetStoredKmLabel(this.assignedTractor()?.fleetMeta?.odometerKm);
  }

  maintenanceKmCounterLabel(): string {
    return formatMaintenanceKmCounterLabel(this.assignedTractor()?.fleetMeta);
  }

  readonly editingMaintenanceKmCounter = signal(false);
  readonly editMaintenanceKmCounter = signal('');

  canEditMaintenanceKmCounter(): boolean {
    return false;
  }

  startEditMaintenanceKmCounter(): void {}

  cancelEditMaintenanceKmCounter(): void {}

  maintenanceKmCounterEditHint(): string | null {
    return null;
  }

  saveEditMaintenanceKmCounter(): void {}

  readonly tireConditionOptions = FLEET_TIRE_CONDITION_OPTIONS;
  readonly editingTireCondition = signal(false);
  readonly editTireCondition = signal('');

  tireConditionDisplayLabel(): string {
    return fleetTireConditionDisplayLabel(
      this.meta()?.tireCondition,
      this.tireConditionOptions,
    );
  }

  canEditTireCondition(): boolean {
    return this.canWriteFleet();
  }

  startEditTireCondition(): void {
    if (!this.canEditTireCondition()) {
      return;
    }
    this.editTireCondition.set(
      fleetTireConditionValueFromStored(
        this.meta()?.tireCondition,
        this.tireConditionOptions,
      ),
    );
    this.editingTireCondition.set(true);
  }

  cancelEditTireCondition(): void {
    this.editingTireCondition.set(false);
    this.editTireCondition.set('');
  }

  saveEditTireCondition(): void {
    if (!this.canEditTireCondition() || this.saving()) {
      return;
    }
    const value = this.editTireCondition().trim();
    if (!value) {
      this.toast.show('Selecciona una condición de llantas.', 'warning');
      return;
    }
    const label = fleetTireConditionLabelForValue(value, this.tireConditionOptions);
    const metaPatch: Partial<EquipmentFleetMeta> = { tireCondition: label };
    this.metaOverride.update((prev) => ({ ...prev, ...metaPatch }));
    this.editingTireCondition.set(false);
    this.editTireCondition.set('');
    this.persistCurrentEquipment('Estado de llantas actualizado.', { fleetMeta: metaPatch });
  }

  /** Remolques: historial y alertas por calendario; km solo en unidades. */
  maintenanceUsesKm(): boolean {
    return false;
  }

  maintenanceUsesDate(): boolean {
    return false;
  }

  showsNextMaintenance(): boolean {
    return false;
  }

  usesGlobalMaintenancePolicy(): boolean {
    return false;
  }

  private maintenanceKmMeta() {
    return this.meta();
  }

  persistCurrentEquipment(
    successMessage: string,
    draft?: EquipmentPersistDraft,
    options?: FleetPersistOptions,
  ): void {
    if (this.saving()) return;
    const localMaint = this.localMaintEntries();
    const equipmentToSend = this.domain.equipmentForPersist(
      this.effEquipment(),
      localMaint,
      draft,
    );
    const effectiveDraft = resolveEquipmentPersistDraft(
      draft,
      equipmentToSend,
      localMaint.length > 0,
    );
    this.saving.set(true);
    this.equipmentFeature
      .updateEquipment(equipmentToSend, effectiveDraft, { skipListRefresh: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          const next = options?.syncedDocuments
            ? applySyncedFleetDocuments(
                saved,
                this.equipmentSource(),
                options.syncedDocuments,
              )
            : saved;
          this.equipmentSource.set(next);
          this.equipmentOverride.set({});
          this.metaOverride.set({});
          this.localMaintEntries.set([]);
          if (!options?.skipFleetRefresh) {
            this.fleetFeature.refreshFleetModule(fleetRefreshAfterListUpsert('equipment'));
          }
          this.toast.show(successMessage, 'success');
          this.editingSection.set(null);
          options?.onSuccess?.();
        },
        error: () => {
          this.saving.set(false);
          this.toast.show('No se pudo guardar en el servidor.', 'error');
        },
      });
  }

  readonly assignedTractor = computed(() => {
    const id = resourceIdKey(this.effEquipment().unitId);
    if (!id) {
      return null;
    }
    return (
      this.unitCatalog().find((u) => u.id === id) ??
      this.effEquipment().assignedUnit ??
      null
    );
  });

  readonly hitchAssignmentAvailable = computed(
    () => !resourceIdKey(this.effEquipment().unitId),
  );

  readonly hitchTractorOperationalId = computed(() => {
    const u = this.assignedTractor();
    return u ? formatUnitTrailerOperationalId(u) : '—';
  });

  readonly hitchTractorPlate = computed(() => {
    const u = this.assignedTractor();
    return u?.plate?.trim() || '—';
  });

  readonly hitchPositionLabel = computed(() => {
    const e = this.effEquipment();
    if (!resourceIdKey(e.unitId)) {
      return '—';
    }
    const onUnit = equipmentAssignedToUnit(this.equipmentCatalog(), e.unitId);
    const index = onUnit.findIndex((item) => resourceIdsEqual(item.id, e.id));
    return equipmentHitchPositionDisplayLabel(
      e,
      index >= 0 ? index : undefined,
      onUnit.length,
    );
  });

  readonly hitchTractorCard = computed(() => {
    const unit = this.assignedTractor();
    const e = this.effEquipment();
    if (!unit || !resourceIdKey(e.unitId)) {
      return null;
    }
    const onUnit = this.equipmentFeature.hydrated()
      ? equipmentAssignedToUnit(this.equipmentCatalog(), unit.id)
      : [];
    const index = onUnit.findIndex((item) => resourceIdsEqual(item.id, e.id));
    const total = onUnit.length > 0 ? onUnit.length : undefined;
    return {
      unit,
      positionLabel: equipmentHitchPositionDisplayLabel(
        e,
        index >= 0 ? index : undefined,
        total,
      ),
      operationalId: formatUnitTrailerOperationalId(unit),
      plate: unit.plate?.trim() || '—',
      description: formatUnitTrailerLabel(unit),
      alias: unit.name?.trim() || null,
    };
  });

  readonly hitchLeadUnhitchRearLabel = computed(() => {
    const rear = rearEquipmentToPromoteOnLeadUnhitch(
      this.equipmentCatalog(),
      this.effEquipment(),
    );
    return rear ? formatEquipmentOperationalId(rear) : '';
  });

  readonly hitchManagementBlocked = computed(() =>
    fleetUnitIsOnRoute(this.assignedTractor()),
  );

  private readonly hitchBlockedMessage =
    'No puede cambiar el enganche mientras la unidad tractora está en curso.';

  private hitchBlockedForAssignedTractor(): boolean {
    if (!this.hitchManagementBlocked()) {
      return false;
    }
    this.toast.show(this.hitchBlockedMessage, 'warning');
    return true;
  }

  private hitchBlockedForTargetUnit(unitId: string): boolean {
    if (!fleetUnitIdIsOnRoute(unitId, this.unitCatalog())) {
      return false;
    }
    this.toast.show(
      'No puede enganchar equipos a una unidad que está en curso.',
      'warning',
    );
    return true;
  }

  // -- Enganche --
  readonly editUnitId = signal('');
  readonly editIsSecondTrailer = signal(false);
  readonly hitchSecondConfirmOpen = signal(false);
  readonly hitchLeadUnhitchConfirmOpen = signal(false);

  readonly hitchSelectableUnits = computed(() =>
    unitsEligibleForEquipmentHitch(
      this.unitCatalog(),
      this.equipmentCatalog(),
      this.effEquipment().id,
    ),
  );

  private hitchCatalogForUnit(unitId: string): readonly Equipment[] {
    const id = unitId.trim();
    if (!id) {
      return [];
    }
    const embedded = this.unitCatalog().find((u) => resourceIdsEqual(u.id, id))
      ?.hitchedEquipment;
    return mergeEquipmentForUnitHitchContext(this.equipmentCatalog(), id, embedded);
  }

  readonly editHitchSlot = computed(() => {
    const unitId = this.editUnitId().trim();
    if (!unitId) {
      return null;
    }
    return unitHitchSlotForNewEquipment(
      this.hitchCatalogForUnit(unitId),
      unitId,
      this.effEquipment().id,
    );
  });

  readonly editHitchValidation = computed(() => {
    if (this.editingSection() !== 'hitch') {
      return validateEquipmentHitchAssignment({
        unitId: '',
        catalog: [],
        isSecondTrailer: false,
      });
    }
    const unitId = this.editUnitId().trim();
    return validateEquipmentHitchAssignment({
      unitId: this.editUnitId(),
      catalog: unitId ? this.hitchCatalogForUnit(unitId) : [],
      excludeEquipmentId: this.effEquipment().id,
      isSecondTrailer: this.editIsSecondTrailer(),
      unitLabel: this.editTractorLabel(),
      equipmentType: this.effEquipment().type,
    });
  });

  editTractorLabel(): string {
    const id = this.editUnitId().trim();
    if (!id) {
      return '';
    }
    const u = this.unitCatalog().find((unit) => unit.id === id);
    return u ? formatUnitTrailerOperationalId(u) : id;
  }

  toggleEditIsSecondTrailer(): void {
    /* Posición fijada por cupo de la tractora; sin toggle manual. */
  }
  startEditHitch(): void {
    if (!this.canWriteFleet() || this.hitchBlockedForAssignedTractor()) {
      return;
    }
    this.unitsFeature.loadUnits();
    this.requestFocusDetailTab('ficha');
    const e = this.effEquipment();
    this.editUnitId.set(resourceIdKey(e.unitId));
    this.editIsSecondTrailer.set(isSecondTrailerHitch(e));
    this.editingSection.set('hitch');
  }

  saveEditHitch(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    const unitId = this.editUnitId().trim();
    if (this.hitchBlockedForAssignedTractor()) {
      return;
    }
    if (unitId && this.hitchBlockedForTargetUnit(unitId)) {
      return;
    }
    const validation = this.editHitchValidation();
    if (!validation.canSave) {
      this.toast.show(
        validation.blockMessage ?? validation.infoMessage ?? 'Revise el enganche.',
        'warning',
      );
      return;
    }
    const slot = this.editHitchSlot();
    if (unitId && (slot === 'second' || slot === 'third')) {
      this.hitchSecondConfirmOpen.set(true);
      return;
    }
    this.commitEditHitch();
  }

  confirmEditHitchAsSecondEquipment(): void {
    this.hitchSecondConfirmOpen.set(false);
    this.commitEditHitch();
  }

  cancelEditHitchSecondConfirm(): void {
    this.hitchSecondConfirmOpen.set(false);
  }

  private commitEditHitch(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    const unitId = this.editUnitId().trim();
    const equipment = this.effEquipment();
    if (!unitId) {
      const equipmentDraft: Partial<Equipment> = { unitId: '', hitchPosition: null };
      this.equipmentOverride.update((prev) => ({ ...prev, ...equipmentDraft }));
      this.persistCurrentEquipment('Enganche actualizado.', { equipment: equipmentDraft });
      return;
    }
    const plan = buildEquipmentHitchPersistPlan({
      equipment,
      unitId,
      catalog: this.hitchCatalogForUnit(unitId),
    });
    if (!plan) {
      this.toast.show(
        'No se pudo determinar la posición de enganche. Revise el convoy (dolly entre chasis).',
        'warning',
      );
      return;
    }
    const equipmentDraft = plan.hitchDraft.equipment ?? {};
    this.equipmentOverride.update((prev) => ({ ...prev, ...equipmentDraft }));
    if (this.saving()) {
      return;
    }
    const hitchDraft = resolveEquipmentPersistDraft(plan.hitchDraft, equipment);
    this.saving.set(true);
    this.equipmentFeature
      .updateEquipment(equipment, hitchDraft, { skipListRefresh: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.equipmentSource.set(saved);
        this.equipmentOverride.set({});
        this.syncCatalogFromFeature();
        this.fleetFeature.refreshFleetModule(fleetRefreshAfterHitchMutation);
        this.toast.show('Enganche actualizado.', 'success');
        this.editingSection.set(null);
      },
      error: (err) => {
        this.saving.set(false);
        const detail = parseHttpApiErrorMessage(err)?.trim();
        this.toast.show(detail ?? 'No se pudo actualizar el enganche.', 'error');
      },
    });
  }

  requestViewAssignedTractor(): void {
    const unit = this.assignedTractor();
    if (unit) {
      this.viewAssignedUnitCallback?.(unit);
      return;
    }
    const id = resourceIdKey(this.effEquipment().unitId);
    if (!id) {
      return;
    }
    this.viewAssignedUnitCallback?.({
      id,
      plate: '',
      capacityKg: 0,
      status: '',
    });
  }

  unhitchFromTractor(): void {
    if (!this.canWriteFleet() || this.hitchBlockedForAssignedTractor()) {
      return;
    }
    const equipment = this.effEquipment();
    if (!resourceIdKey(equipment.unitId)) {
      return;
    }
    if (unhitchingLeadRequiresRearPromotion(this.equipmentCatalog(), equipment)) {
      this.hitchLeadUnhitchConfirmOpen.set(true);
      return;
    }
    this.commitUnhitchFromTractor();
  }

  confirmUnhitchLeadFromTractor(): void {
    this.hitchLeadUnhitchConfirmOpen.set(false);
    this.commitUnhitchFromTractor();
  }

  cancelUnhitchLeadFromTractor(): void {
    this.hitchLeadUnhitchConfirmOpen.set(false);
  }

  private commitUnhitchFromTractor(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    this.persistCatalogEquipmentUnhitch(this.effEquipment(), 'Equipo desenganchado.');
  }

  private persistCatalogEquipmentUnhitch(
    equipment: Equipment,
    successMessage: string,
    onSuccess?: () => void,
  ): void {
    if (this.saving()) {
      return;
    }
    const rearToPromote = rearEquipmentToPromoteOnLeadUnhitch(
      this.equipmentCatalog(),
      equipment,
    );
    const unhitchDraft: EquipmentPersistDraft = {
      equipment: equipmentUnhitchPersistDraft(),
    };
    const finishSuccess = () => {
      this.saving.set(false);
      const viewingId = resourceIdKey(this.effEquipment().id);
      const refreshed = this.equipmentFeature
        .equipment()
        .find((e) => resourceIdsEqual(e.id, viewingId));
      if (refreshed) {
        this.equipmentSource.set(refreshed);
        this.equipmentOverride.set({});
      }
      this.syncCatalogFromFeature();
      const tractorUnitId = resourceIdKey(equipment.unitId);
      if (tractorUnitId) {
        this.unitsFeature.invalidateUnitDetail(tractorUnitId);
      }
      this.fleetFeature.refreshFleetModule(fleetRefreshAfterHitchMutation);
      this.toast.show(successMessage, 'success');
      onSuccess?.();
    };
    const finishError = () => {
      this.saving.set(false);
      this.toast.show('No se pudo actualizar el equipo.', 'error');
    };

    this.saving.set(true);
    if (!rearToPromote) {
      this.equipmentFeature
        .updateEquipment(equipment, unhitchDraft, { skipListRefresh: true })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: finishSuccess, error: finishError });
      return;
    }

    const promoteDraft: EquipmentPersistDraft = {
      equipment: equipmentPromoteToLeadPersistDraft(),
    };
    // Primero desenganchar el 1.er; si se promueve el 2.do antes, el backend rechaza otro lead.
    this.equipmentFeature
      .updateEquipment(equipment, unhitchDraft, { skipListRefresh: true })
      .pipe(
        switchMap(() =>
          this.equipmentFeature.updateEquipment(rearToPromote, promoteDraft, {
            skipListRefresh: true,
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: finishSuccess, error: finishError });
  }


  readonly cadenceOptions = FLEET_PAYMENT_CADENCE_OPTIONS;
  readonly insurancePaymentMethodOptions = EXPENSE_PAYMENT_METHOD_OPTIONS.filter(
    (o) => o.value !== '',
  );

  insurancePaymentMethodLabel(code?: string): string {
    return expensePaymentMethodLabel(code);
  }
  readonly today = fleetDrawerTodayIso();

  readonly editPhysMechDate = signal('');
  readonly editPhysMechCost = signal('');
  readonly editDoubleArticDate = signal('');
  readonly editDoubleArticCost = signal('');
  readonly editVerifDocs = signal<FleetStoredDocument[]>([]);
  readonly editVerifNewFiles = signal<File[]>([]);
  readonly verifClearConfirmScope = signal<ExpenseVerificationScope | null>(null);

  hasVerifDate(iso: string | undefined): boolean {
    return Boolean(iso?.trim());
  }

  physVerifInputsDisabled(): boolean {
    return this.physMechExemptionActive();
  }

  requestClearVerification(scope: ExpenseVerificationScope): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    this.verifClearConfirmScope.set(scope);
  }

  closeClearVerificationConfirm(): void {
    this.verifClearConfirmScope.set(null);
  }

  verifClearConfirmName(): string {
    switch (this.verifClearConfirmScope()) {
      case 'phys_mech':
        return 'físico-mecánica';
      case 'double_articulated':
        return 'doble articulado';
      default:
        return 'esta verificación';
    }
  }

  confirmClearVerification(): void {
    const scope = this.verifClearConfirmScope();
    if (!scope || this.saving()) {
      return;
    }
    this.verifClearConfirmScope.set(null);
    const fleetMeta: Partial<EquipmentFleetMeta> = {
      clearedVerificationScopes: [scope],
    };
    if (scope === 'double_articulated') {
      fleetMeta.verificationDoubleArticulatedApplies = false;
    }
    this.persistCurrentEquipment(
      'Verificación eliminada.',
      { fleetMeta },
      COB_SECTION_PERSIST_OPTIONS,
    );
  }

  // -- Seguro: form signals --
  readonly editInsCarrierName = signal('');
  readonly editInsPolicyNumber = signal('');
  readonly editInsContractDate = signal('');
  readonly editInsCadence = signal('');
  readonly editInsPaymentMethod = signal('');
  readonly editInsCost = signal('');
  /** Póliza y comprobantes (copia editable al abrir seguro). */
  readonly editPolicyDocs = signal<FleetStoredDocument[]>([]);
  readonly editPolicyNewFiles = signal<File[]>([]);

  startEditInsurance(): void {
    this.requestFocusDetailTab('cob');
    this.editPolicyNewFiles.set([]);
    const m = this.meta() ?? {};
    this.editInsCarrierName.set(m.insuranceCarrierName?.trim() || '');
    this.editInsPolicyNumber.set(m.insurancePolicyNumber?.trim() || '');
    this.editInsContractDate.set(m.insuranceContractDate ?? '');
    this.editInsCadence.set(
      fleetValueFromLabel(this.cadenceOptions, m.insurancePaymentCadence) ||
        m.insurancePaymentCadence?.trim() ||
        '',
    );
    this.editInsPaymentMethod.set(m.insurancePaymentMethod?.trim() || '');
    this.editInsCost.set(formatMoneyInputValue(m.insuranceCost));
    this.editPolicyDocs.set([...this.docs('policy')]);
    this.editingSection.set('insurance');
  }

  startEditVerif(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    this.requestFocusDetailTab('cob');
    this.clearStagedDocUploads();
    this.verifClearConfirmScope.set(null);
    this.editPhysMechDate.set('');
    this.editPhysMechCost.set('');
    this.editDoubleArticDate.set('');
    this.editDoubleArticCost.set('');
    this.editVerifDocs.set([...this.docs('verification')]);
    this.editingSection.set('verif');
  }

  removeEditVerifDoc(index: number): void {
    this.editVerifDocs.update((prev) => prev.filter((_, i) => i !== index));
  }

  onEditVerifFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    this.editVerifNewFiles.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeEditVerifNewFile(index: number): void {
    this.editVerifNewFiles.update((prev) => prev.filter((_, i) => i !== index));
  }

  saveEditVerif(): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    const fleetMetaDraft = this.buildEquipmentVerifEditPatch();
    if (fleetMetaDraft === 'invalid') {
      return;
    }
    const original = this.docs('verification');
    const kept = this.editVerifDocs();
    const files = this.editVerifNewFiles();
    const hasMetaPatch = Object.keys(fleetMetaDraft).length > 0;
    this.saving.set(true);
    this.syncEquipmentDocuments('verification', kept, files, original)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (uploaded) => {
          this.editVerifNewFiles.set([]);
          const syncedDocuments = {
            kind: 'verification' as const,
            kept,
            uploaded,
          };
          if (hasMetaPatch) {
            this.saving.set(false);
            this.persistCurrentEquipment(
              'Verificaciones actualizadas.',
              { fleetMeta: fleetMetaDraft },
              {
                ...COB_SECTION_PERSIST_OPTIONS,
                syncedDocuments,
              },
            );
            return;
          }
          this.saving.set(false);
          const next = applySyncedFleetDocuments(
            this.effEquipment(),
            this.equipmentSource(),
            syncedDocuments,
          );
          this.equipmentSource.set(next);
          this.metaOverride.set({});
          this.toast.show('Documentos de verificación actualizados.', 'success');
          this.editingSection.set(null);
        },
        error: () => {
          this.saving.set(false);
          this.toast.show(
            'No se pudieron guardar los documentos de verificación.',
            'error',
          );
        },
      });
  }

  private buildEquipmentVerifEditPatch(): Partial<EquipmentFleetMeta> | 'invalid' {
    const patch: Partial<EquipmentFleetMeta> = {};
    const apply = (
      dateRaw: string,
      costRaw: string,
      disabled: boolean,
      assign: (date: string, cost: number | undefined) => void,
    ): boolean => {
      if (disabled) {
        return true;
      }
      const date = dateRaw.trim();
      if (!date) {
        return true;
      }
      if (date > this.today) {
        this.toast.show('La fecha no puede ser futura.', 'warning');
        return false;
      }
      const cost = parseFleetOptionalAmount(costRaw);
      if (cost === 'invalid') {
        this.toast.show('El costo debe ser un número válido (≥ 0).', 'warning');
        return false;
      }
      assign(date, cost === undefined ? undefined : cost);
      return true;
    };

    if (
      !apply(
        this.editPhysMechDate(),
        this.editPhysMechCost(),
        this.physVerifInputsDisabled(),
        (date, cost) => {
          patch.verificationPhysMechDate = date;
          patch.verificationPhysMechCost = cost;
        },
      ) ||
      !apply(
        this.editDoubleArticDate(),
        this.editDoubleArticCost(),
        false,
        (date, cost) => {
          patch.verificationDoubleArticulatedApplies = true;
          patch.verificationDoubleArticulatedDate = date;
          patch.verificationDoubleArticulatedCost = cost;
        },
      )
    ) {
      return 'invalid';
    }
    return patch;
  }

  removeEditPolicyDoc(index: number): void {
    this.editPolicyDocs.update((prev) => prev.filter((_, i) => i !== index));
  }

  onEditInsurancePolicyFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    this.editPolicyNewFiles.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeEditInsurancePolicyNewFile(index: number): void {
    this.editPolicyNewFiles.update((prev) => prev.filter((_, i) => i !== index));
  }

  saveEditInsurance(): void {
    const cost = parseFleetOptionalAmount(this.editInsCost());
    if (cost === 'invalid') {
      this.toast.show('El costo del seguro debe ser un número válido (≥ 0).', 'warning');
      return;
    }
    if (this.saving()) {
      return;
    }
    const cadenceLabel =
      this.cadenceOptions.find((o) => o.value === this.editInsCadence())?.label ||
      this.editInsCadence().trim() ||
      undefined;
    const fleetMetaDraft: Partial<EquipmentFleetMeta> = {
      insuranceCarrierName: this.editInsCarrierName().trim() || undefined,
      insurancePolicyNumber: this.editInsPolicyNumber().trim() || undefined,
      insuranceContractDate: this.editInsContractDate().trim() || undefined,
      insurancePaymentCadence: cadenceLabel,
      insurancePaymentMethod: this.editInsPaymentMethod().trim() || undefined,
      insuranceCost: cost === undefined ? undefined : cost,
    };
    const original = this.docs('policy');
    const kept = this.editPolicyDocs();
    const files = this.editPolicyNewFiles();
    this.saving.set(true);
    this.syncEquipmentDocuments('policy', kept, files, original)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (uploaded) => {
          this.editPolicyNewFiles.set([]);
          this.saving.set(false);
          this.persistCurrentEquipment(
            'Seguro actualizado.',
            { fleetMeta: fleetMetaDraft },
            {
              ...COB_SECTION_PERSIST_OPTIONS,
              syncedDocuments: { kind: 'policy', kept, uploaded },
            },
          );
        },
        error: () => {
          this.saving.set(false);
          this.toast.show('No se pudieron guardar los documentos del seguro.', 'error');
        },
      });
  }

  readonly addingMaint = signal(false);
  readonly newMaintType = signal('servicio_completo');
  readonly newMaintCost = signal('');
  readonly newMaintPaymentMethod = signal('');
  readonly newMaintDate = signal('');
  readonly newMaintNotes = signal('');
  readonly newMaintFiles = signal<File[]>([]);

  readonly newMaintTypeOptions = FLEET_MAINTENANCE_TYPE_OPTIONS;
  readonly newMaintPaymentMethodOptions = EXPENSE_PAYMENT_METHOD_OPTIONS;

  readonly newMaintMaxDate = computed(() => this.today);

  private maintTypeLabel(value: string): string {
    return (
      this.newMaintTypeOptions.find((o) => o.value === value)?.label ?? value
    );
  }

  openNewMaint(): void {
    if (!this.canWriteFleet()) {
      return;
    }
    this.requestFocusDetailTab('mant');
    this.resetNewMaintForm();
    this.addingMaint.set(true);
  }

  cancelNewMaint(): void {
    this.addingMaint.set(false);
    this.resetNewMaintForm();
  }

  resetNewMaintForm(): void {
    this.newMaintType.set('servicio_completo');
    this.newMaintCost.set('');
    this.newMaintPaymentMethod.set('');
    this.newMaintDate.set('');
    this.newMaintNotes.set('');
    this.newMaintFiles.set([]);
  }

  onNewMaintFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    this.newMaintFiles.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeNewMaintFile(index: number): void {
    this.newMaintFiles.update((prev) => prev.filter((_, i) => i !== index));
  }

  saveNewMaint(): void {
    const date = this.newMaintDate().trim();
    if (!date) {
      this.toast.show('La fecha es obligatoria.', 'warning');
      return;
    }
    if (date > this.today) {
      this.toast.show(
        'La fecha del servicio no puede ser futura.',
        'warning',
      );
      return;
    }
    const cost = parseFleetOptionalAmount(this.newMaintCost());
    if (cost === 'invalid' || cost === undefined) {
      this.toast.show(
        'El costo es obligatorio y debe ser un número válido (≥ 0).',
        'warning',
      );
      return;
    }

    const typeLabel = this.maintTypeLabel(this.newMaintType());
    const typeValue = this.newMaintType();
    const notes = this.newMaintNotes().trim() || undefined;
    const paymentMethod = this.newMaintPaymentMethod().trim() || undefined;

    const files = this.newMaintFiles();
    const entry: MaintenanceEntry = {
      date,
      type: typeLabel,
      cost,
      notes,
      paymentMethod,
      documentNames: files.length > 0 ? files.map((f) => f.name) : undefined,
      status: 'concluido',
    };
    const ledgerPayload = buildFleetMaintenanceExpensePayload({
      date,
      cost,
      typeValue,
      typeLabel,
      notes,
      paymentMethod,
      equipmentId: this.effEquipment().id,
    });
    const metaPatch: Partial<EquipmentFleetMeta> = {
      lastMaintenanceDate: date,
      lastMaintenanceType: typeLabel,
      lastMaintenanceCost: cost,
      lastMaintenanceNotes: notes,
    };
    if (this.saving()) {
      return;
    }
    const existingDocs = this.docs('maint');
    this.saving.set(true);
    this.syncEquipmentDocuments('maintenance', existingDocs, files, existingDocs)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.localMaintEntries.update((prev) => [...prev, entry]);
          this.addingMaint.set(false);
          this.resetNewMaintForm();
          this.saving.set(false);
          this.persistCurrentEquipment('Mantenimiento agregado.', { fleetMeta: metaPatch }, {
            onSuccess: () => this.postMaintenanceLedgerExpense(ledgerPayload),
          });
        },
        error: () => {
          this.saving.set(false);
          this.toast.show('No se pudieron subir los comprobantes de mantenimiento.', 'error');
        },
      });
  }

  newMaintKmCounterResetHint(): string | null {
    if (!this.maintenanceUsesKm()) {
      return null;
    }
    if (!fleetMaintenanceResetsKmCounter(this.newMaintType())) {
      return null;
    }
    return 'El contador de km de la tractora asignada (servicio completo de motor) no se modifica desde el equipo; regístralo en la ficha de la unidad tractora.';
  }

  private postMaintenanceLedgerExpense(payload: ExpenseWritePayload | null): void {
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

  readonly equipmentOperationalTitle = computed(() =>
    formatEquipmentOperationalId(this.effEquipment()),
  );

  private operationTypeLabel(code: string): string {
    return (
      EQUIPMENT_OPERATION_TYPE_OPTIONS.find((o) => o.value === code)?.label ?? code
    );
  }

  // -- Identificación: form signals --
  readonly editSerialNumber = signal('');
  readonly editName = signal('');
  readonly editBrand = signal('');
  readonly editYear = signal('');
  readonly editVersion = signal('');
  readonly editType = signal('');
  readonly editPlate = signal('');
  readonly editColor = signal('');
  readonly editVisibility = signal<'active' | 'inactive'>('active');

  readonly equipmentBrandNames = this.fleetFeature.equipmentBrandNames;
  readonly editEquipmentVersionNames = computed(() =>
    this.fleetFeature.versionNamesFor('EQUIPMENT', this.editBrand()),
  );
  readonly operationTypeOptions = EQUIPMENT_OPERATION_TYPE_OPTIONS;
  readonly equipmentOperationTypeCode = computed(() =>
    resolveEquipmentOperationTypeCode(this.effEquipment().type),
  );
  readonly containerSlotOptionsForEquipment = computed(() =>
    containerSlotSelectOptionsForOperationType(this.equipmentOperationTypeCode()),
  );
  readonly containerSlotFieldAppliesForEquipment = computed(() =>
    containerSlotFieldApplies(this.equipmentOperationTypeCode()),
  );
  readonly containerSlotFieldLabelForEquipment = computed(() =>
    containerSlotFieldLabel(this.equipmentOperationTypeCode()),
  );

  readonly visibilityOptions = FLEET_RESOURCE_VISIBILITY_OPTIONS;

  resourceVisibilityLabel(): string {
    return fleetResourceActiveLabel(this.effEquipment().isActive);
  }

  startEditId(): void {
    this.fleetFeature.ensureFleetCatalogLoaded();
    this.requestFocusDetailTab('ficha');
    this.clearStagedDocUploads();
    const e = this.effEquipment();
    const m = e.fleetMeta ?? {};
    this.editSerialNumber.set(e.serialNumber?.trim() || '');
    this.editName.set(e.name?.trim() || '');
    this.editBrand.set(
      m.trailerBrandName?.trim() || e.trailerBrandAbbr?.trim() || '',
    );
    this.editYear.set(e.trailerYear?.trim() || '');
    this.editVersion.set(m.trailerVersion?.trim() || '');
    const typeRaw = e.type?.trim() || '';
    this.editType.set(
      EQUIPMENT_OPERATION_TYPE_OPTIONS.some((o) => o.value === typeRaw)
        ? typeRaw
        : fleetValueFromLabel(EQUIPMENT_OPERATION_TYPE_OPTIONS, typeRaw) || typeRaw,
    );
    this.editPlate.set(e.plate?.trim() || '');
    this.editColor.set(m.trailerColor?.trim() || '');
    this.editVisibility.set(e.isActive === false ? 'inactive' : 'active');
    this.editingSection.set('id');
  }
  saveEditId(): void {
    const serial = this.editSerialNumber().trim().toUpperCase();
    const typeVal = this.editType().trim();
    if (!serial || !typeVal) {
      this.toast.show('Número de serie y tipo de unidad son obligatorios.', 'warning');
      return;
    }
    const brandName = this.editBrand().trim();
    if (!brandName) {
      this.toast.show('Marca es obligatoria.', 'warning');
      return;
    }
    const yearParsed = parseFleetModelYear(this.editYear());
    if (!yearParsed.ok) {
      this.toast.show(fleetModelYearErrorMessage(yearParsed.reason), 'warning');
      return;
    }
    const brandAbbr = deriveFleetBrandAbbr(brandName);
    const plate = this.editPlate().trim().toUpperCase() || undefined;
    const equipmentDraft: Partial<Equipment> = {
      serialNumber: serial,
      name: this.editName().trim(),
      plate,
      type: this.operationTypeLabel(typeVal),
      isActive: this.editVisibility() === 'active',
      trailerBrandAbbr: brandAbbr || undefined,
      trailerYear: yearParsed.year,
    };
    const fleetMetaDraft: Partial<EquipmentFleetMeta> = {
      trailerBrandName: brandName,
      trailerVersion: this.editVersion().trim() || undefined,
      trailerColor: this.editColor().trim() || undefined,
    };
    this.equipmentOverride.update((prev) => ({ ...prev, ...equipmentDraft }));
    this.metaOverride.update((prev) => ({ ...prev, ...fleetMetaDraft }));
    this.fleetFeature.registerLocalCatalogEntry(
      'EQUIPMENT',
      brandName,
      this.editVersion().trim() || undefined,
    );
    this.persistCurrentEquipment('Identificación actualizada.', {
      equipment: equipmentDraft,
      fleetMeta: fleetMetaDraft,
    });
  }
  // -- Propiedad y tenencia: form signals --
  readonly editTenureMode = signal<TrailerTenureMode>('owned');
  readonly editCommercialValue = signal('');
  readonly editRecurringAmount = signal('');
  readonly editRecurringDate = signal('');
  readonly editRecurringInstallments = signal('');
  readonly editRecurringCadence = signal('');
  readonly editTenureBeneficiary = signal('');
  readonly editOwnerPayout = signal('');
  /** Documentos de propiedad (copia editable al abrir tenencia). */
  readonly editOwnershipDocs = signal<FleetStoredDocument[]>([]);
  readonly editOwnershipNewFiles = signal<File[]>([]);

  readonly tenureOptions = this.planEntitlements.tenureOptions;
  readonly tenureCadenceOptions = FLEET_PAYMENT_CADENCE_OPTIONS;

  tenureCadenceLabel(): string {
    const cadence = this.meta()?.trailerRecurringPaymentCadence?.trim();
    if (!cadence) return '—';
    const opt = FLEET_PAYMENT_CADENCE_OPTIONS.find((o) => o.value === cadence);
    return opt?.label ?? cadence;
  }

  tenureRecurringAmountLabel(): string {
    return this.editTenureMode() === 'leased' ? 'Monto de renta' : 'Monto por cuota';
  }

  tenureInstallmentOrTermLabel(): string {
    return this.editTenureMode() === 'leased'
      ? 'Plazos o meses de contrato'
      : 'Total de cuotas';
  }

  startEditTenure(): void {
    this.requestFocusDetailTab('ficha');
    this.clearStagedDocUploads();
    const m = this.meta() ?? {};
    this.editTenureMode.set(trailerTenureModeOrDefault(m.trailerTenureMode));
    this.editCommercialValue.set(formatMoneyInputValue(m.trailerCommercialValue));
    this.editRecurringAmount.set(formatMoneyInputValue(m.trailerRecurringPaymentAmount));
    this.editRecurringDate.set(m.trailerRecurringPaymentDate ?? '');
    this.editRecurringInstallments.set(
      m.trailerRecurringInstallmentCount != null
        ? String(m.trailerRecurringInstallmentCount)
        : '',
    );
    this.editRecurringCadence.set(m.trailerRecurringPaymentCadence ?? '');
    this.editTenureBeneficiary.set(m.trailerTenureBeneficiary ?? '');
    this.editOwnerPayout.set(formatMoneyInputValue(m.trailerManagementOwnerPayout));
    this.editOwnershipDocs.set([...this.docs('ownership')]);
    this.editingSection.set('tenure');
  }

  removeEditOwnershipDoc(index: number): void {
    this.editOwnershipDocs.update((prev) => prev.filter((_, i) => i !== index));
  }

  onEditTenureOwnershipFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const list = input.files ? Array.from(input.files) : [];
    if (list.length === 0) {
      return;
    }
    this.editOwnershipNewFiles.update((prev) => [...prev, ...list]);
    input.value = '';
  }

  removeEditTenureNewFile(index: number): void {
    this.editOwnershipNewFiles.update((prev) => prev.filter((_, i) => i !== index));
  }

  setEditTenureMode(raw: string): void {
    const mode = trailerTenureModeOrDefault(raw);
    if (!this.planEntitlements.isTenureModeAllowed(mode)) {
      this.toast.show(this.planEntitlements.tenureUpgradeMessage(), 'warning');
      this.editTenureMode.set('owned');
      return;
    }
    this.editTenureMode.set(mode);
  }

  saveEditTenure(): void {
    let mode = trailerTenureModeOrDefault(this.editTenureMode());
    if (!this.planEntitlements.isTenureModeAllowed(mode)) {
      this.toast.show(this.planEntitlements.tenureUpgradeMessage(), 'warning');
      mode = 'owned';
      this.editTenureMode.set('owned');
    }
    const commercial = parseFleetOptionalAmount(this.editCommercialValue());
    const recAmt = parseFleetOptionalAmount(this.editRecurringAmount());
    const recCount = parseFleetOptionalPositiveInt(this.editRecurringInstallments());
    const payout = parseFleetOptionalAmount(this.editOwnerPayout());
    if (
      commercial === 'invalid' ||
      recAmt === 'invalid' ||
      recCount === 'invalid' ||
      payout === 'invalid'
    ) {
      this.toast.show('Revisa los montos o plazos.', 'warning');
      return;
    }
    let trailerCommercialValue: number | undefined;
    let trailerRecurringPaymentAmount: number | undefined;
    let trailerRecurringPaymentDate: string | undefined;
    let trailerRecurringInstallmentCount: number | undefined;
    let trailerRecurringPaymentCadence: string | undefined;
    let trailerTenureBeneficiary: string | undefined;
    let trailerManagementOwnerPayout: number | undefined;
    if (mode === 'owned') {
      trailerCommercialValue = commercial === undefined ? undefined : commercial;
    } else if (mode === 'financed' || mode === 'leased') {
      trailerRecurringPaymentAmount = recAmt === undefined ? undefined : recAmt;
      trailerRecurringPaymentDate = this.editRecurringDate().trim() || undefined;
      trailerRecurringInstallmentCount = recCount === undefined ? undefined : recCount;
      trailerRecurringPaymentCadence = this.editRecurringCadence().trim() || undefined;
      trailerTenureBeneficiary = this.editTenureBeneficiary().trim() || undefined;
    } else if (mode === 'managed') {
      trailerManagementOwnerPayout = payout === undefined ? undefined : payout;
      trailerTenureBeneficiary = this.editTenureBeneficiary().trim() || undefined;
      trailerRecurringPaymentCadence = this.editRecurringCadence().trim() || undefined;
    }
    const fleetMetaDraft: Partial<EquipmentFleetMeta> = {
      trailerTenureMode: mode,
      trailerCommercialValue,
      trailerRecurringPaymentAmount,
      trailerRecurringPaymentDate,
      trailerRecurringInstallmentCount,
      trailerRecurringPaymentCadence,
      trailerTenureBeneficiary,
      trailerManagementOwnerPayout,
    };
    if (this.saving()) {
      return;
    }
    const original = this.docs('ownership');
    const kept = this.editOwnershipDocs();
    const files = this.editOwnershipNewFiles();
    this.saving.set(true);
    this.syncEquipmentDocuments('ownership', kept, files, original)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (uploaded) => {
          this.metaOverride.update((prev) => ({ ...prev, ...fleetMetaDraft }));
          this.editOwnershipNewFiles.set([]);
          this.saving.set(false);
          this.persistCurrentEquipment(
            'Propiedad y tenencia actualizadas.',
            { fleetMeta: fleetMetaDraft },
            {
              ...TENURE_SECTION_PERSIST_OPTIONS,
              syncedDocuments: { kind: 'ownership', kept, uploaded },
            },
          );
        },
        error: () => {
          this.saving.set(false);
          this.toast.show('No se pudieron guardar los documentos de propiedad.', 'error');
        },
      });
  }

  // -- Ficha técnica --
  readonly editTechCapacityTons = signal('');
  readonly editTechAxles = signal('');
  readonly editTechSlot = signal('');

  startEditTech(): void {
    this.requestFocusDetailTab('ficha');
    this.clearStagedDocUploads();
    const m = this.meta() ?? {};
    this.editTechCapacityTons.set(m.equipmentCapacityTons?.trim() ?? '');
    this.editTechAxles.set(
      m.equipmentAxleCount != null ? String(m.equipmentAxleCount) : '',
    );
    const typeCode = resolveEquipmentOperationTypeCode(this.effEquipment().type);
    const raw = m.equipmentContainerSlotConfig?.trim() ?? '';
    this.editTechSlot.set(coerceContainerSlotForOperationType(typeCode, raw));
    this.editingSection.set('tech');
  }

  saveEditTech(): void {
    const tonsRaw = this.editTechCapacityTons().trim().replace(/,/g, '');
    if (tonsRaw) {
      const n = Number(tonsRaw);
      if (!Number.isFinite(n) || n <= 0) {
        this.toast.show('Capacidad en toneladas no es válida.', 'warning');
        return;
      }
    }
    const axlesParsed = parseFleetOptionalPositiveInt(this.editTechAxles());
    if (axlesParsed === 'invalid') {
      this.toast.show('Número de ejes debe ser un entero mayor que cero.', 'warning');
      return;
    }
    const typeCode = resolveEquipmentOperationTypeCode(this.effEquipment().type);
    const slotVal = this.editTechSlot().trim();
    const slotLabel = containerSlotFieldApplies(typeCode)
      ? containerSlotLabelForKey(
          coerceContainerSlotForOperationType(typeCode, slotVal),
        )
      : undefined;
    const fleetMetaDraft: Partial<EquipmentFleetMeta> = {
      equipmentCapacityTons: tonsRaw || undefined,
      equipmentAxleCount: axlesParsed === undefined ? undefined : axlesParsed,
      equipmentContainerSlotConfig: slotLabel,
    };
    this.metaOverride.update((prev) => ({ ...prev, ...fleetMetaDraft }));
    this.persistCurrentEquipment('Ficha técnica actualizada.', { fleetMeta: fleetMetaDraft });
  }

  /** Código de tenencia para la UI (por defecto `owned` / Propio). */
  tenureMode(): TrailerTenureMode {
    return trailerTenureModeOrDefault(this.meta()?.trailerTenureMode);
  }

  tenureModeLabel(mode?: TrailerTenureMode | string | null): string {
    return trailerTenureModeLabel(mode ?? this.meta()?.trailerTenureMode, {
      defaultWhenEmpty: true,
    });
  }

  brandDisplay(): string {
    const e = this.effEquipment();
    return fleetBrandDisplayName({
      trailerBrandName: e.fleetMeta?.trailerBrandName,
      trailerBrandAbbr: e.trailerBrandAbbr,
    });
  }

  operationTypeDisplay(): string {
    const t = this.effEquipment().type?.trim();
    if (!t) {
      return '—';
    }
    const byVal = EQUIPMENT_OPERATION_TYPE_OPTIONS.find((o) => o.value === t);
    if (byVal) {
      return byVal.label;
    }
    const byLab = EQUIPMENT_OPERATION_TYPE_OPTIONS.find((o) => o.label.trim() === t);
    if (byLab) {
      return byLab.label;
    }
    return t;
  }

  slotConfigDisplay(): string {
    const typeCode = resolveEquipmentOperationTypeCode(this.effEquipment().type);
    if (!containerSlotFieldApplies(typeCode)) {
      return '—';
    }
    const raw = this.meta()?.equipmentContainerSlotConfig?.trim();
    if (!raw) {
      return '—';
    }
    const key = resolveContainerSlotConfigKey(raw);
    if (key) {
      return containerSlotLabelForKey(key);
    }
    return raw;
  }

  statusBanner(): { label: string; sub?: string; mod: string } {
    const key = operationalKeyEquipment(this.effEquipment(), this.onRoute());
    const label = fleetOperationalKeyLabel(key);
    let mod = 'fleet-unit-detail__status--unknown';
    switch (key) {
      case 'on_route':
        mod = 'fleet-unit-detail__status--route';
        break;
      case 'available':
        mod = 'fleet-unit-detail__status--available';
        break;
      case 'in_use':
        mod = 'fleet-unit-detail__status--inuse';
        break;
      case 'maintenance':
        mod = 'fleet-unit-detail__status--maintenance';
        break;
      case 'scheduled':
        mod = 'fleet-unit-detail__status--scheduled';
        break;
      default:
        break;
    }
    return { label, mod };
  }

  catalogStatusLabel(): string {
    return fleetOperationalKeyLabel(
      operationalKeyEquipment(this.effEquipment(), this.onRoute()),
    );
  }

  renewalBadgeMod(b: FleetRenewalBucket): string {
    switch (b) {
      case 'due':
        return 'fleet-unit-detail__badge--due';
      case 'soon':
        return 'fleet-unit-detail__badge--soon';
      case 'ok':
        return 'fleet-unit-detail__badge--ok';
      default:
        return 'fleet-unit-detail__badge--na';
    }
  }

  badgeRenewalClass(b: FleetRenewalBucket): string {
    return `fleet-unit-detail__badge ${this.renewalBadgeMod(b)}`;
  }

  formatMaintDateShort(iso: string | undefined): string {
    const raw = iso?.trim();
    if (!raw) {
      return '—';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return '—';
    }
    const [y, mo, d] = raw.split('-');
    return `${d.padStart(2, '0')}/${mo.padStart(2, '0')}/${y}`;
  }

  maintNext(): string {
    return nextMaintenanceTableDate(this.meta(), this.companyMaintPolicy()) ?? '—';
  }

  maintenanceKmRemainingDisplay(): string {
    const raw = fleetMaintenanceKmRemaining(
      this.maintenanceKmMeta(),
      this.companyMaintPolicy(),
    );
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return `${new Intl.NumberFormat('es-MX', {
        maximumFractionDigits: 0,
      }).format(raw)} km`;
    }
    return '—';
  }

  maintKmRenewalBucket(): FleetRenewalBucket {
    const v = fleetMaintenanceKmRemaining(
      this.maintenanceKmMeta(),
      this.companyMaintPolicy(),
    );
    if (v == null) {
      return 'na';
    }
    if (v <= 0) {
      return 'due';
    }
    if (v <= 300) {
      return 'soon';
    }
    return 'ok';
  }

  insNext(): string {
    return coverageNextPaymentLabel(
      this.insurancePaymentSchedule(),
      formatFleetYmdMx,
      nextInsuranceTableDate(this.meta()) ?? '—',
    );
  }

  canConfirmInsurancePayment(): boolean {
    return this.canWriteFleet() && canConfirmInsurancePayment(this.meta());
  }

  insurancePaymentConfirmHint(): string {
    return insurancePaymentConfirmHint(this.meta());
  }

  confirmInsurancePayment(): void {
    if (this.saving() || !this.canConfirmInsurancePayment()) {
      return;
    }
    const dueDate = resolveFleetCoverageConfirmDueDate(
      this.insurancePaymentSchedule(),
      nextInsurancePaymentDate(this.meta()),
    );
    if (!dueDate) {
      return;
    }
    this.openCoveragePaymentConfirm('insurance', dueDate);
  }

  confirmInsurancePaymentCycle(dueDate: string): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    this.openCoveragePaymentConfirm('insurance', dueDate);
  }

  openCoveragePaymentConfirm(
    kind: FleetCoveragePaymentConfirmKind,
    dueDate: string,
  ): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    const normalized = dueDate.trim();
    if (!normalized) {
      return;
    }
    this.coveragePaymentConfirmDate.set(localDateInputValue());
    this.coveragePaymentConfirmRequest.set({ kind, dueDate: normalized });
  }

  closeCoveragePaymentConfirm(): void {
    if (this.saving()) {
      return;
    }
    this.clearCoveragePaymentConfirm();
  }

  submitCoveragePaymentConfirm(): void {
    const request = this.coveragePaymentConfirmRequest();
    if (!request || this.coveragePaymentConfirmSubmitDisabled()) {
      return;
    }
    const paidAtIso = isoFromLocalDateInput(this.coveragePaymentConfirmDate());
    if (!paidAtIso) {
      this.toast.show('Indica una fecha de pago válida (no futura).', 'error');
      return;
    }
    if (request.kind === 'insurance') {
      this.runInsurancePaymentCycle(request.dueDate, paidAtIso);
      return;
    }
    this.runTenurePaymentCycle(request.dueDate, paidAtIso);
  }

  private clearCoveragePaymentConfirm(): void {
    this.coveragePaymentConfirmRequest.set(null);
    this.coveragePaymentConfirmDate.set('');
  }

  private runInsurancePaymentCycle(dueDate: string, paidAtIso: string): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    confirmFleetCoverageSchedulePayment({
      expensesApi: this.expensesApi,
      toast: this.toast,
      destroyRef: this.destroyRef,
      schedule: this.insurancePaymentSchedule(),
      dueDate,
      paidAtIso,
      successMessage: 'Pago de póliza registrado.',
      missingExpenseMessage:
        'No se encontró el gasto asociado. Edita la cobertura para regenerar.',
      setSaving: (saving) => this.saving.set(saving),
      onSuccess: () => {
        this.clearCoveragePaymentConfirm();
        this.reloadInsurancePaymentExpenses();
        this.fleetFeature.refreshInsuranceTableCompliance();
      },
    });
  }

  private reloadInsurancePaymentExpenses(): void {
    this.subscribeInsurancePaymentExpensesLoad();
  }

  private subscribeInsurancePaymentExpensesLoad(): Subscription | null {
    const equipment = this.equipmentSource();
    const equipmentId = equipment?.id;
    const meta = equipment?.fleetMeta;
    if (
      this.detailTab() !== 'cob' ||
      !equipmentId ||
      !showInsurancePaymentSchedule(meta?.insurancePaymentCadence)
    ) {
      this.insurancePaymentExpenses.set([]);
      return null;
    }
    const requestId = ++this.insurancePaymentExpensesLoadId;
    return subscribeFleetCoverageExpensesPage({
      expensesApi: this.expensesApi,
      scope: { resource: 'equipment', equipmentId },
      kind: 'insurance',
      bounds: insurancePolicyYearBounds(meta, new Date(this.today)),
      requestId,
      isCurrentRequest: (id) => id === this.insurancePaymentExpensesLoadId,
      setItems: (items) => this.insurancePaymentExpenses.set(items),
    });
  }

  maintenanceEntries(): MaintenanceEntry[] {
    const m = this.meta();
    const local = this.localMaintEntries();
    const base = (m?.maintenanceEntries ?? []).filter(isSubstantiveMaintenanceEntry);
    return [...base, ...local]
      .filter(isSubstantiveMaintenanceEntry)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  }

  docs(which: 'maint' | 'verif' | 'policy' | 'ownership' | 'verification'): FleetStoredDocument[] {
    const kind: FleetDocumentKind =
      which === 'maint'
        ? 'maintenance'
        : which === 'verif' || which === 'verification'
          ? 'verification'
          : which;
    return (this.meta()?.fleetDocuments ?? []).filter(
      (d) => d.documentKind === kind && Number.isFinite(d.id) && d.id > 0,
    );
  }

  docNames(which: 'maint' | 'policy' | 'ownership' | 'verification'): string[] {
    return this.docs(which)
      .map((d) => d.fileName)
      .filter(Boolean);
  }

  /** Arrow: se pasa a secciones hijas sin perder `this`. */
  downloadStoredDocument = (doc: FleetStoredDocument | string): void => {
    const equipmentId = this.effEquipment().id;
    const resolved =
      typeof doc === 'string'
        ? findFleetStoredDocumentByFileName(doc, [
            this.docs('maint'),
            this.docs('verification'),
            this.docs('ownership'),
            this.docs('policy'),
          ])
        : doc;
    if (!resolved || resolved.id <= 0) {
      this.toast.show(
        'Este documento aún no está en el almacenamiento (vuelve a subirlo).',
        'info',
      );
      return;
    }
    this.equipmentApi
      .downloadEquipmentDocument(equipmentId, resolved.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ url }) => {
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.download = resolved.fileName || 'documento';
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
        error: () => {
          this.toast.show('No se pudo descargar el documento.', 'error');
        },
      });
  };

  private syncEquipmentDocuments(
    kind: FleetDocumentKind,
    kept: readonly FleetStoredDocument[],
    newFiles: readonly File[],
    original: readonly FleetStoredDocument[],
  ): Observable<FleetStoredDocument[]> {
    const equipmentId = this.effEquipment().id;
    const keptIds = new Set(kept.filter((d) => d.id > 0).map((d) => d.id));
    const deletes = original
      .filter((d) => d.id > 0 && !keptIds.has(d.id))
      .map((d) => this.equipmentApi.deleteEquipmentDocument(equipmentId, d.id));
    const uploads = newFiles.map((file) =>
      this.equipmentApi.uploadEquipmentDocument(equipmentId, kind, file),
    );
    if (deletes.length === 0 && uploads.length === 0) {
      return of([]);
    }
    return forkJoin({
      deleted: deletes.length > 0 ? forkJoin(deletes) : of([]),
      uploaded: uploads.length > 0 ? forkJoin(uploads) : of([] as FleetStoredDocument[]),
    }).pipe(map((result) => result.uploaded));
  }

  /** Hay al menos una verificación registrada o documentos de verificación. */
  hasEquipmentVerificationData(): boolean {
    const m = this.meta();
    if (m?.verificationPhysMechDate?.trim()) {
      return true;
    }
    if (m?.verificationDoubleArticulatedApplies === true) {
      return true;
    }
    if (m?.verificationDoubleArticulatedDate?.trim()) {
      return true;
    }
    return this.docs('verification').length > 0;
  }

  physMechExemptionActive(): boolean {
    const e = this.effEquipment();
    const m = this.meta();
    const end = equipmentPhysMechTwoYearExemptionEnd(e, m);
    if (!end) {
      return false;
    }
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    const ed = new Date(end.getTime());
    ed.setHours(0, 0, 0, 0);
    return t.getTime() < ed.getTime();
  }

  physMechRenewalBucketForUi(): FleetRenewalBucket {
    return equipmentPhysMechVerificationBucket(this.effEquipment(), this.meta());
  }

  physMechTooltipText(): string {
    return equipmentPhysMechVerificationTooltip(this.effEquipment(), this.meta());
  }

  doubleArticLabel(m: EquipmentFleetMeta | undefined): string {
    if (!m) {
      return '—';
    }
    if (m.verificationDoubleArticulatedApplies === true) {
      return 'Sí aplica';
    }
    if (m.verificationDoubleArticulatedApplies === false) {
      return 'No aplica';
    }
    return '—';
  }

  renewalBucketFor(iso: string | undefined): FleetRenewalBucket {
    return complianceRenewalBucket(iso, VERIF_MO);
  }

  nextMx(iso: string | undefined, cycleMonths: number): string {
    const t = nextCycleFormatted(iso, cycleMonths);
    return t ? t.replace(/^Próxima:\s*/i, '').trim() : '—';
  }

  physMechNextShortLabel(): string {
    const e = this.effEquipment();
    const m = this.meta();
    if (this.physMechExemptionActive() && !m?.verificationPhysMechDate?.trim()) {
      return nextEquipmentPhysMechTableDate(e, m) ?? '—';
    }
    const t = nextCycleFormatted(m?.verificationPhysMechDate, VERIF_MO);
    return t ? t.replace(/^Próxima:\s*/i, '').trim() : '—';
  }

  formatTrackingAmount(n: number | undefined): string {
    if (n == null || !Number.isFinite(n)) {
      return '—';
    }
    return formatGroupedNumber(n);
  }

  maintRenewalBucket(): FleetRenewalBucket {
    return 'na';
  }

  insRenewalBucket(): FleetRenewalBucket {
    return fleetInsuranceRenewal(this.meta(), this.insurancePaymentExpenses());
  }

  confirmTenurePaymentCycle(dueDate: string): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    this.openCoveragePaymentConfirm('tenure', dueDate);
  }

  private tenurePaymentSuccessMessage(): string {
    return this.tenureMode() === 'leased'
      ? 'Pago de renta registrado.'
      : 'Cuota de financiamiento registrada.';
  }

  private runTenurePaymentCycle(dueDate: string, paidAtIso: string): void {
    if (!this.canWriteFleet() || this.saving()) {
      return;
    }
    confirmFleetCoverageSchedulePayment({
      expensesApi: this.expensesApi,
      toast: this.toast,
      destroyRef: this.destroyRef,
      schedule: this.tenurePaymentSchedule(),
      dueDate,
      paidAtIso,
      successMessage: this.tenurePaymentSuccessMessage(),
      missingExpenseMessage:
        'No se encontró el gasto asociado. Edita la tenencia para regenerar.',
      setSaving: (saving) => this.saving.set(saving),
      onSuccess: () => {
        this.clearCoveragePaymentConfirm();
        this.reloadTenurePaymentExpenses();
      },
    });
  }

  private reloadTenurePaymentExpenses(): void {
    this.subscribeTenurePaymentExpensesLoad();
  }

  private subscribeTenurePaymentExpensesLoad(): Subscription | null {
    const eq = this.equipmentSource();
    const equipmentId = eq?.id;
    const meta = eq?.fleetMeta;
    if (
      this.detailTab() !== 'ficha' ||
      !equipmentId ||
      !showTenurePaymentSchedule(meta)
    ) {
      this.tenurePaymentExpenses.set([]);
      return null;
    }
    const requestId = ++this.tenurePaymentExpensesLoadId;
    return subscribeFleetCoverageExpensesPage({
      expensesApi: this.expensesApi,
      scope: { resource: 'equipment', equipmentId },
      kind: 'tenure_payment',
      bounds: tenurePaymentBounds(meta),
      requestId,
      isCurrentRequest: (id) => id === this.tenurePaymentExpensesLoadId,
      setItems: (items) => this.tenurePaymentExpenses.set(items),
    });
  }

  constructor() {
    registerFleetVersionResetOnBrandChange({
      brandName: () => this.editBrand(),
      versionName: this.editVersion,
    });

    effect(() => {
      const equipment = this.equipmentFeature.selectedEquipment();
      if (!equipment) {
        return;
      }
      this.unitsFeature.units();
      this.equipmentFeature.equipment();
      this.bindHostEquipment(equipment);
      this.syncCatalogFromFeature();
    });

    effect((onCleanup) => {
      this.detailTab();
      this.equipmentSource();
      const sub = this.subscribeInsurancePaymentExpensesLoad();
      if (sub) {
        onCleanup(() => sub.unsubscribe());
      }
    });

    effect((onCleanup) => {
      this.detailTab();
      this.equipmentSource();
      const sub = this.subscribeTenurePaymentExpensesLoad();
      if (sub) {
        onCleanup(() => sub.unsubscribe());
      }
    });

    registerFleetHitchSlotSync({
      isActive: () => this.editingSection() === 'hitch',
      catalog: () => {
        const unitId = this.editUnitId().trim();
        return unitId ? this.hitchCatalogForUnit(unitId) : this.equipmentCatalog();
      },
      unitId: () => this.editUnitId(),
      excludeEquipmentId: () => this.effEquipment().id,
      isSecondTrailer: this.editIsSecondTrailer,
    });

    let priorEquipmentId = '';
    effect(() => {
      const current = this.equipmentSource();
      if (!current) {
        return;
      }
      const id = current.id;
      if (priorEquipmentId !== '' && priorEquipmentId !== id) {
        this.resetOnEquipmentIdentityChange();
        this.verifClearConfirmScope.set(null);
        this.addingMaint.set(false);
        this.resetNewMaintForm();
        this.detailTab.set('mant');
      }
      priorEquipmentId = id;
    });

    effect(() => {
      const equipment = this.equipmentFeature.selectedEquipment();
      const tab = this.fleetFeature.pendingDetailTab();
      if (!equipment || !tab) {
        return;
      }
      this.fleetFeature.clearPendingDetailTab();
      this.requestFocusDetailTab(tab);
    });
  }
}
