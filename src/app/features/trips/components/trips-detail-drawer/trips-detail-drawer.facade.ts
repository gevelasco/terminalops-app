import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, from, map, of, switchMap, take } from 'rxjs';
import { SessionService } from '@core/services/state/session';
import { APP_MODULE_CODES } from '@shared/models/app-modules.models';
import { ToastService } from '@core/notifications/toast.service';
import { ExpensesService } from '@services/api/expenses';
import { UnitsService } from '@services/api/units';
import {
  tripBitacoraEntriesSorted,
  tripIncidentPostedBy,
} from '@features/trips/utils/trip-incidents';
import {
  seedActualScheduleDrafts,
  validateActualScheduleBeforeSave,
  isActualScheduleFieldEditable,
  isRealScheduleMilestoneElapsed,
  arrivalIsoForCompletionValidation,
  type ActualScheduleDrafts,
  type ActualScheduleFieldKey,
} from '@features/trips/utils/actual-schedule-edit';
import {
  dateTimeLocalValueToIso,
  isoToDateTimeLocalValue,
  sameScheduleInstant,
} from '@features/trips/utils/datetime-local';
import {
  dateTimeLocalDay,
  loadDateDepartureIssue,
} from '@features/trips/utils/planned-schedule-validation';
import {
  rememberEmptyDeliveryOriginalAt,
  resolveEmptyDeliveryOriginalAt,
} from '@features/trips/utils/empty-delivery-original.util';
import { canRegisterTripEmptyDelivery } from '@features/trips/utils/empty-delivery-eligibility';
import {
  actualScheduleUpdateVisible,
  tripActualArrivalIso,
  tripActualCompletionIso,
  tripActualDepartureIso,
  tripArrivalIso,
  tripCompletionIso,
  tripDepartureIso,
} from '@features/trips/utils/trip-schedule-accessors';
import {
  buildTripTimelineProgress,
  tripTimelineStepsFromSchedule,
  type TripTimelineStepId,
} from '@features/trips/utils/trip-timeline-progress';
import { TripLoadPlacesFeatureService } from '@features/trips/services/trip-load-places.service';
import { tripCargoDescriptionDisplay } from '@features/trips/utils/trip-cargo-description';
import {
  buildManiobraSettlementSummary,
  formatSettlementMxn,
} from '@features/trips/utils/maniobra-settlement';
import {
  buildManiobraSettlementDocument,
  printManiobraSettlementDocument,
  type SettlementDocumentField,
} from '@features/trips/utils/maniobra-settlement-document';
import { tripStatusUiLabel } from '@shared/utils/trip-status-ui';
import { OperationConfigurationResolverService } from '@shared/services/operation-configuration-resolver.service';
import {
  snapshotTextOrDash,
  storedOperationalDistanceKmLabel,
  storedRouteDistanceKmLabel,
} from '@features/trips/utils/maniobra-route-display';
import { operatorLicenseExpiresLabelFromIso } from '@features/trips/utils/operator-license-display';
import {
  formatTripEndpointFromParts,
  tripOperatorDisplayName,
  tripEquipmentDisplayAt,
  tripEquipmentPlateAt,
  tripUnitDisplayCode,
} from '@features/trips/utils/trip-display-labels';
import {
  derivedDieselPricePerLiter,
  tripOperationalKm,
} from '@features/trips/utils/trip-operational-km';
import { tripManeuverPaymentMethodLabel } from '@shared/catalogs/trip-client-payment-options';
import { tripCargoCategoryLabelMx } from '@shared/catalogs/trip-cargo-category-options';
import { tripContainerTypeLabelMx } from '@shared/catalogs/trip-container-type-options';
import {
  buildTripBitacoraServicioPdfInput,
  downloadTripBitacoraServicioPdf,
  type TripBitacoraServicioPdfInput,
} from '@features/trips/utils/trip-bitacora-servicio-pdf';
import {
  Expense,
  Trip,
  TripContainerType,
  TripDocumentKind,
  TripIncident,
  TripLoadType,
  TripStoredDocument,
} from '@shared/models/logistics.models';
import { DateShortPipe } from '@shared/pipes/date-short.pipe';
import { type ToSegmentTab } from '@shared/ui/to-segment-control/to-segment-control.component';
import { TripsService as TripsApiService } from '@core/services/api/trips';
import { TripsFeatureService } from '@features/trips/services/trips.service';
import { parseHttpApiErrorMessage } from '@shared/utils/http-api-error';
import { isAdminRole } from '@shared/utils/access-control';
import { isTripFollowUpLocked } from '@features/trips/utils/trip-post-completion-lock';

export type TripsDetailTab = 'maneuver' | 'tracking' | 'settlement';

/** Pestaña inicial al abrir el detalle. */
function defaultDetailTabForTrip(trip: Trip): TripsDetailTab {
  if (trip.status === 'in_transit') {
    return 'tracking';
  }
  if (trip.status === 'completed') {
    return 'settlement';
  }
  return 'maneuver';
}

@Injectable()
export class TripsDetailDrawerFacade {
  private readonly dateShort = inject(DateShortPipe);
  private readonly tripsFeature = inject(TripsFeatureService);
  private readonly tripsApi = inject(TripsApiService);
  private readonly opResolver = inject(OperationConfigurationResolverService);
  private readonly session = inject(SessionService);
  private readonly toast = inject(ToastService);
  private readonly expensesApi = inject(ExpensesService);
  private readonly unitsApi = inject(UnitsService);
  readonly loadPlacesCatalog = inject(TripLoadPlacesFeatureService);
  private readonly destroyRef = inject(DestroyRef);

  private dismissCallback: (() => void) | null = null;
  private closeCancelDialogCallback: (() => void) | null = null;

  readonly trip = computed(() => this.tripsFeature.selectedTrip()!);
  readonly operatorName = computed(() => tripOperatorDisplayName(this.trip()));
  readonly operatorLicenseNumberDisplay = computed(() =>
    snapshotTextOrDash(this.trip().operatorLicenseNumber),
  );
  readonly operatorLicenseExpiresDisplay = computed(() => {
    const iso = this.trip().operatorLicenseExpiresOn?.trim() ?? '';
    return snapshotTextOrDash(iso ? operatorLicenseExpiresLabelFromIso(iso) : '');
  });
  readonly originEndpointDisplay = computed(() =>
    formatTripEndpointFromParts(this.trip(), 'origin'),
  );
  readonly destinationEndpointDisplay = computed(() =>
    formatTripEndpointFromParts(this.trip(), 'destination'),
  );
  readonly canWriteTrips = computed(() =>
    this.session.canWriteModule(APP_MODULE_CODES.TRIPS),
  );
  /** Completada hace más de 7 días: bitácora y entrega de vacío cerradas. */
  readonly isTripFollowUpLocked = computed(() =>
    isTripFollowUpLocked(this.tripsFeature.selectedTrip()),
  );
  readonly canPostTripBitacora = computed(
    () => this.session.canPostTripBitacora() && !this.isTripFollowUpLocked(),
  );
  /** Misma ventana que publicar en bitácora (programada, en curso o recién completada). */
  readonly canDownloadTripBitacora = computed(() => {
    if (!this.canPostTripBitacora()) {
      return false;
    }
    return this.trip().status !== 'cancelled';
  });
  readonly canMarkTripIncident = computed(
    () => this.session.canMarkTripIncident() && !this.isTripFollowUpLocked(),
  );

  readonly drawerLoading = signal(false);
  readonly expensesForSettlement = signal<readonly Expense[]>([]);

  readonly bitacoraDraft = signal('');
  readonly markAsIncidentDraft = signal(false);
  readonly bitacoraDraftImages = signal<File[]>([]);
  readonly bitacoraDraftPreviewUrls = signal<string[]>([]);
  /** Presigned URLs for chat images: `${incidentId}:${imageId}` → url. */
  readonly bitacoraImageUrls = signal<ReadonlyMap<string, string>>(new Map());
  private readonly bitacoraImageLoading = new Set<string>();
  readonly bitacoraSaving = signal(false);
  readonly bitacoraPdfGenerating = signal(false);
  readonly collectSaving = signal(false);
  readonly settlementPdfGenerating = signal(false);
  readonly cancelSubmitting = signal(false);
  readonly deleteConfirmOpen = signal(false);
  readonly deleteInTransitAck = signal(false);
  readonly deleteSubmitting = signal(false);
  readonly realDatesEditEnabled = signal(false);
  readonly realDepartureDraft = signal('');
  readonly realArrivalDraft = signal('');
  readonly realCompletionDraft = signal('');
  readonly justificationDraft = signal('');
  readonly realDatesSaving = signal(false);
  readonly emptyDeliveryFormOpen = signal(false);
  readonly emptyDeliveryAtDraft = signal('');
  readonly emptyDeliveryPlaceDraft = signal('');
  readonly emptyDeliveryJustificationDraft = signal('');
  readonly emptyDeliveryNewFiles = signal<File[]>([]);
  readonly emptyDeliverySaving = signal(false);
  /** Primera fecha de vacío vista en esta visita; sirve para mostrar la actualización. */
  private readonly emptyDeliveryOriginalAt = signal<string | null>(null);
  readonly loadDateDraft = signal('');
  readonly loadPlaceDraft = signal('');
  readonly loadDateMax = computed(() => {
    const dep = this.realDepartureDraft().trim();
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dep) ? dep : undefined;
  });
  readonly detailTab = signal<TripsDetailTab>('maneuver');
  // Lectura nullable: estos computed corren desde effects que pueden evaluarse
  // justo después de limpiar la selección (p. ej. al eliminar la maniobra).
  readonly showsSettlementTab = computed(
    () => this.tripsFeature.selectedTrip()?.status === 'completed',
  );
  readonly canDeleteManiobra = computed(() => isAdminRole(this.session.role()));
  readonly deleteRequiresInTransitAck = computed(
    () => this.tripsFeature.selectedTrip()?.status === 'in_transit',
  );
  readonly canConfirmDeleteManiobra = computed(
    () =>
      !this.deleteRequiresInTransitAck() || this.deleteInTransitAck(),
  );
  readonly detailSegmentTabs = computed((): readonly ToSegmentTab<TripsDetailTab>[] => {
    const tabs: ToSegmentTab<TripsDetailTab>[] = [
      {
        id: 'maneuver',
        label: 'Maniobra',
        icon: 'route',
        htmlId: 'maniobra-detail-tab-maneuver',
      },
      {
        id: 'tracking',
        label: 'Seguimiento',
        icon: 'tracking',
        htmlId: 'maniobra-detail-tab-tracking',
      },
    ];
    if (this.showsSettlementTab()) {
      tabs.push({
        id: 'settlement',
        label: 'Liquidación',
        icon: 'settlement',
        htmlId: 'maniobra-detail-tab-settlement',
      });
    }
    return tabs;
  });
  readonly settlementSummary = computed(() =>
    buildManiobraSettlementSummary(this.trip(), this.expensesForSettlement()),
  );
  /** Programada: fechas planeadas/carga. En curso: únicamente fechas reales. */
  readonly canEditRealDates = computed(() => {
    const status = this.tripsFeature.selectedTrip()?.status;
    return (
      this.canWriteTrips() &&
      (status === 'scheduled' || status === 'in_transit')
    );
  });
  /**
   * Entrega de vacío: opcional. Se puede agregar o editar en curso o completada
   * (aunque no se haya capturado al programar).
   */
  readonly canRegisterEmptyDelivery = computed(() =>
    canRegisterTripEmptyDelivery(
      this.tripsFeature.selectedTrip(),
      this.canWriteTrips(),
    ),
  );
  readonly realScheduleDrafts = computed(
    (): ActualScheduleDrafts => ({
      departureAt: this.realDepartureDraft(),
      arrivedAt: this.realArrivalDraft(),
      returnAt: this.realCompletionDraft(),
    }),
  );
  readonly cancelKind = signal<'operative' | 'false'>('operative');
  readonly cancelNoteDraft = signal('');

  private detailTabTripId: string | undefined;

  constructor() {
    effect(() => {
      const id = this.tripsFeature.selectedTripId();
      const trip = this.tripsFeature.selectedTrip();
      this.drawerLoading.set(Boolean(id && !trip));
    });

    effect(() => {
      const t = this.tripsFeature.selectedTrip();
      if (!t) {
        return;
      }
      if (t.id !== this.detailTabTripId) {
        this.detailTabTripId = t.id;
        this.detailTab.set(defaultDetailTabForTrip(t));
        this.closeEmptyDeliveryForm();
        this.emptyDeliveryOriginalAt.set(
          resolveEmptyDeliveryOriginalAt(t.id, t.emptyDeliveryAt),
        );
        this.bitacoraDraft.set('');
        this.markAsIncidentDraft.set(false);
        this.clearBitacoraDraftImages();
      } else if (!this.emptyDeliveryOriginalAt()) {
        this.emptyDeliveryOriginalAt.set(
          resolveEmptyDeliveryOriginalAt(t.id, t.emptyDeliveryAt),
        );
      }
      const originalAt = this.emptyDeliveryOriginalAt();
      if (originalAt) {
        rememberEmptyDeliveryOriginalAt(t.id, originalAt);
      }
    });

    effect((onCleanup) => {
      const tab = this.detailTab();
      const t = this.tripsFeature.selectedTrip();
      if (tab !== 'settlement' || !this.showsSettlementTab() || !t) {
        this.expensesForSettlement.set([]);
        return;
      }
      const sub = this.expensesApi
        .getAllExpenses({ tripId: t.id })
        .pipe(catchError(() => of([] as Expense[])))
        .subscribe((rows) => this.expensesForSettlement.set(rows));
      onCleanup(() => sub.unsubscribe());
    });

    effect(() => {
      if (!this.showsSettlementTab() && this.detailTab() === 'settlement') {
        this.detailTab.set('maneuver');
      }
    });

    effect(() => {
      const t = this.tripsFeature.selectedTrip();
      if (!t) {
        return;
      }
      if (
        t.status !== 'scheduled' &&
        t.status !== 'in_transit' &&
        this.realDatesEditEnabled()
      ) {
        this.resetRealScheduleEdit();
      }
    });

    effect(() => {
      const t = this.tripsFeature.selectedTrip();
      if (!t) {
        this.bitacoraImageUrls.set(new Map());
        this.bitacoraImageLoading.clear();
        return;
      }
      for (const entry of t.incidents ?? []) {
        for (const img of entry.images ?? []) {
          this.ensureBitacoraImageUrl(t.id, entry.id, img.id);
        }
      }
    });
  }

  bindDismiss(callback: () => void): void {
    this.dismissCallback = callback;
  }

  bindCloseCancelDialog(callback: () => void): void {
    this.closeCancelDialogCallback = callback;
  }

  markReady(): void {
    if (this.tripsFeature.selectedTrip()) {
      this.drawerLoading.set(false);
    }
  }

  requestDismiss(): void {
    this.dismissCallback?.();
  }

  selectDetailTab(tab: TripsDetailTab): void {
    this.detailTab.set(tab);
  }

  canCancelManiobra(): boolean {
    if (!this.canWriteTrips()) {
      return false;
    }
    const s = this.trip().status;
    return s === 'scheduled' || s === 'in_transit';
  }

  openDeleteConfirm(): void {
    this.deleteInTransitAck.set(false);
    this.deleteConfirmOpen.set(true);
  }

  closeDeleteConfirm(): void {
    if (this.deleteSubmitting()) {
      return;
    }
    this.deleteConfirmOpen.set(false);
    this.deleteInTransitAck.set(false);
  }

  onDeleteInTransitAckChange(ev: Event): void {
    this.deleteInTransitAck.set((ev.target as HTMLInputElement).checked);
  }

  confirmDeleteManiobra(): void {
    if (!this.canConfirmDeleteManiobra()) {
      return;
    }
    this.deleteSubmitting.set(true);
    const code = this.trip().maneuverCode;
    this.tripsFeature
      .deleteTrip(this.trip().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.deleteSubmitting.set(false);
          this.deleteConfirmOpen.set(false);
          this.deleteInTransitAck.set(false);
          this.toast.show(`Maniobra ${code} eliminada del sistema.`, 'success');
          this.requestDismiss();
        },
        error: (err: unknown) => {
          this.deleteSubmitting.set(false);
          const detail = parseHttpApiErrorMessage(err)?.trim() ?? '';
          this.toast.show(
            detail || 'No se pudo eliminar la maniobra. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  prepareCancelDialog(): void {
    this.cancelKind.set('operative');
    this.cancelNoteDraft.set('');
  }

  resetCancelModalForm(): void {
    this.cancelSubmitting.set(false);
    this.cancelKind.set('operative');
    this.cancelNoteDraft.set('');
  }

  onCancelNoteInput(ev: Event): void {
    this.cancelNoteDraft.set((ev.target as HTMLTextAreaElement).value);
  }

  confirmCancelManiobra(): void {
    const falseM = this.cancelKind() === 'false';
    const note = this.cancelNoteDraft().trim();
    if (falseM && note === '') {
      this.toast.show(
        'Describe brevemente el motivo para registrar una maniobra en falso.',
        'warning',
      );
      return;
    }
    this.cancelSubmitting.set(true);
    this.tripsFeature
      .cancelTrip(this.trip().id, {
        falseManeuver: falseM,
        note: falseM ? note : undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.cancelSubmitting.set(false);
          this.closeCancelDialogCallback?.();
          const enFalso = updated.falseManeuver === true;
          this.toast.show(
            enFalso
              ? `Maniobra ${updated.maneuverCode} registrada en falso (se mantiene el cobro).`
              : `Maniobra ${updated.maneuverCode} cancelada correctamente.`,
            'success',
          );
          this.requestDismiss();
        },
        error: (err: unknown) => {
          this.cancelSubmitting.set(false);
          const detail = parseHttpApiErrorMessage(err)?.trim() ?? '';
          this.toast.show(
            detail || 'No se pudo cancelar la maniobra. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  cancellationNoteDisplay(): string {
    const n = this.trip().cancellationNote?.trim();
    return n ?? '';
  }

  fmt(iso: string | null | undefined): string {
    return this.dateShort.transform(iso ?? undefined);
  }

  private timelineProgress(): {
    reached: ReadonlySet<TripTimelineStepId>;
    current: TripTimelineStepId | null;
  } {
    const trip = this.trip();
    return buildTripTimelineProgress(
      tripTimelineStepsFromSchedule({
        createdAt: trip.createdAt,
        loadDate: trip.loadDate,
        hasLoadStep: Boolean(trip.loadDate || trip.loadPlace),
        departureIso: tripDepartureIso(trip),
        arrivalIso: tripArrivalIso(trip),
        completionIso: tripCompletionIso(trip),
        showEmptyDelivery: this.showEmptyDeliveryTimelineStep(),
        emptyDeliveryIso: this.emptyDeliveryUpdateAt() ?? this.emptyDeliveryPrimaryAt(),
      }),
      Date.now(),
    );
  }

  timelineStepReached(step: TripTimelineStepId): boolean {
    return this.timelineProgress().reached.has(step);
  }

  timelineStepCurrent(step: TripTimelineStepId): boolean {
    return this.timelineProgress().current === step;
  }

  showRealScheduleField(field: ActualScheduleFieldKey): boolean {
    const t = this.trip();
    if (!actualScheduleUpdateVisible(t, field)) {
      return false;
    }
    if (!this.realDatesEditEnabled()) {
      return true;
    }
    return !isActualScheduleFieldEditable(t.status, field);
  }

  /** Etiqueta del input al editar fechas reales (no confundir con entrega de vacío). */
  realScheduleEditLabel(field: ActualScheduleFieldKey): string {
    const hasUpdate = actualScheduleUpdateVisible(this.trip(), field);
    switch (field) {
      case 'departureAt':
        return hasUpdate ? 'Actualización en salida' : 'Salida (ejecución real)';
      case 'arrivedAt':
        return hasUpdate ? 'Actualización en cita' : 'Cita cliente (ejecución real)';
      case 'returnAt':
        return hasUpdate ? 'Actualización en origen' : 'Llegada origen (ejecución real)';
    }
  }

  actualScheduleIso(field: ActualScheduleFieldKey): string | null {
    const t = this.trip();
    switch (field) {
      case 'departureAt':
        return tripActualDepartureIso(t);
      case 'arrivedAt':
        return tripActualArrivalIso(t);
      case 'returnAt':
        return tripActualCompletionIso(t);
    }
  }

  canEditRealScheduleField(field: ActualScheduleFieldKey): boolean {
    const trip = this.trip();
    return (
      this.realDatesEditEnabled() &&
      // Programada: aún no hay fechas reales; se editan las planeadas.
      !this.editingPlannedDates() &&
      isActualScheduleFieldEditable(trip.status, field) &&
      !isRealScheduleMilestoneElapsed(trip, field)
    );
  }

  realCompletionMinLocal(): string | undefined {
    const trip = this.trip();
    const arrIso = arrivalIsoForCompletionValidation(trip, this.realScheduleDrafts());
    const local = isoToDateTimeLocalValue(arrIso);
    return local || undefined;
  }

  editingPlannedDates(): boolean {
    return this.trip().status === 'scheduled';
  }

  datesEditLabel(): string {
    return this.editingPlannedDates() ? 'Editar fechas' : 'Editar fechas reales';
  }

  resetRealScheduleEdit(): void {
    this.realDatesEditEnabled.set(false);
    this.realDepartureDraft.set('');
    this.realArrivalDraft.set('');
    this.realCompletionDraft.set('');
    this.loadDateDraft.set('');
    this.loadPlaceDraft.set('');
    this.justificationDraft.set('');
  }

  toggleRealDatesEdit(): void {
    if (!this.canEditRealDates() || this.realDatesSaving()) {
      return;
    }
    const next = !this.realDatesEditEnabled();
    this.realDatesEditEnabled.set(next);
    if (next) {
      this.closeEmptyDeliveryForm();
      const trip = this.trip();
      if (trip.status === 'scheduled') {
        this.realDepartureDraft.set(
          isoToDateTimeLocalValue(trip.plannedDepartureAt),
        );
        this.realArrivalDraft.set(
          isoToDateTimeLocalValue(trip.plannedArrivalAt),
        );
        this.realCompletionDraft.set(
          isoToDateTimeLocalValue(trip.plannedCompletionAt),
        );
        this.loadDateDraft.set(isoToDateTimeLocalValue(trip.loadDate));
        this.loadPlaceDraft.set(trip.loadPlace?.trim() ?? '');
        this.loadPlacesCatalog.ensureLoaded();
      } else {
        const seeded = seedActualScheduleDrafts(trip);
        this.realDepartureDraft.set(seeded.departureAt);
        this.realArrivalDraft.set(seeded.arrivedAt);
        this.realCompletionDraft.set(seeded.returnAt);
      }
      this.justificationDraft.set('');
      return;
    }
    this.resetRealScheduleEdit();
  }

  onJustificationDraftInput(ev: Event): void {
    this.justificationDraft.set((ev.target as HTMLTextAreaElement).value);
  }

  saveRealSchedule(): void {
    if (!this.canEditRealDates() || this.realDatesSaving() || !this.realDatesEditEnabled()) {
      return;
    }

    if (this.editingPlannedDates()) {
      this.savePlannedDates();
      return;
    }

    const result = validateActualScheduleBeforeSave(
      this.trip(),
      this.realScheduleDrafts(),
      this.justificationDraft(),
    );

    if ('error' in result) {
      if (result.error === 'no_changes') {
        this.toast.show('No hay cambios en fechas reales para guardar.', 'info');
        return;
      }
      this.toast.show(result.error, 'warning');
      return;
    }

    this.realDatesSaving.set(true);
    this.tripsFeature
      .updateActualSchedule(this.trip().id, result.payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.realDatesSaving.set(false);
          this.resetRealScheduleEdit();
          this.toast.show('Cronograma real actualizado.', 'success');
        },
        error: (err: unknown) => {
          this.realDatesSaving.set(false);
          const detail =
            err instanceof Error
              ? err.message.trim()
              : typeof err === 'string'
                ? err.trim()
                : '';
          this.toast.show(
            detail || 'No se pudo actualizar el cronograma real. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  private savePlannedDates(): void {
    const departureIso = dateTimeLocalValueToIso(this.realDepartureDraft());
    const arrivalIso = dateTimeLocalValueToIso(this.realArrivalDraft());
    const completionIso = dateTimeLocalValueToIso(this.realCompletionDraft());
    if (!departureIso || !arrivalIso || !completionIso) {
      this.toast.show('Captura todas las fechas planeadas.', 'warning');
      return;
    }
    if (
      new Date(arrivalIso).getTime() < new Date(departureIso).getTime() ||
      new Date(completionIso).getTime() < new Date(arrivalIso).getTime()
    ) {
      this.toast.show(
        'Las fechas deben respetar el orden: salida, cita cliente y llegada origen.',
        'warning',
      );
      return;
    }

    const loadDateIssue = loadDateDepartureIssue(
      this.loadDateDraft(),
      this.realDepartureDraft(),
    );
    if (loadDateIssue) {
      this.toast.show(loadDateIssue, 'warning');
      return;
    }

    const loadDateIso = dateTimeLocalValueToIso(this.loadDateDraft());
    const place = this.loadPlaceDraft().trim();
    const justification = this.justificationDraft().trim();
    if (!justification) {
      this.toast.show(
        'La justificación es obligatoria al actualizar las fechas.',
        'warning',
      );
      return;
    }
    this.realDatesSaving.set(true);
    this.tripsFeature
      .updateLoadInfo(this.trip().id, {
        plannedDepartureAt: departureIso,
        plannedArrivalAt: arrivalIso,
        plannedCompletionAt: completionIso,
        ...(loadDateIso ? { loadDate: loadDateIso } : {}),
        ...(place ? { loadPlace: place } : {}),
        plannedDatesJustification: justification,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.realDatesSaving.set(false);
          if (place) {
            this.loadPlacesCatalog.registerLocalPlace(place);
          }
          this.resetRealScheduleEdit();
          this.toast.show('Fechas de la maniobra actualizadas.', 'success');
        },
        error: (err: unknown) => {
          this.realDatesSaving.set(false);
          this.toast.show(
            parseHttpApiErrorMessage(err) ||
              'No se pudieron actualizar las fechas. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  hasEmptyDelivery(): boolean {
    return Boolean(this.trip().emptyDeliveryAt?.trim());
  }

  private emptyDeliveryCurrentAt(): string | null {
    return this.trip().emptyDeliveryAt?.trim() || null;
  }

  /** Fecha original de vacío (primera captura persistida). */
  emptyDeliveryPrimaryAt(): string | null {
    return this.emptyDeliveryOriginalAt() || this.emptyDeliveryCurrentAt();
  }

  /**
   * Fecha persistida si ya se guardó un cambio respecto a la original.
   * No usa el borrador: solo aparece tras «Actualizar entrega».
   */
  emptyDeliveryUpdateAt(): string | null {
    const current = this.emptyDeliveryCurrentAt();
    const original = this.emptyDeliveryOriginalAt();
    if (!current || !original || sameScheduleInstant(current, original)) {
      return null;
    }
    return current;
  }

  emptyDeliveryTimelinePlace(): string {
    return this.trip().emptyDeliveryPlace?.trim() ?? '';
  }

  showEmptyDeliveryTimelineStep(): boolean {
    return Boolean(
      this.emptyDeliveryPrimaryAt()?.trim() && this.emptyDeliveryTimelinePlace(),
    );
  }

  /** Piso del datepicker: la mayor entre llegada origen planeada y real. */
  emptyDeliveryMinLocal(): string | undefined {
    const iso = this.emptyDeliveryMinIso();
    const local = isoToDateTimeLocalValue(iso);
    return local || undefined;
  }

  openEmptyDeliveryForm(): void {
    if (!this.canRegisterEmptyDelivery() || this.emptyDeliverySaving()) {
      return;
    }
    const t = this.trip();
    this.emptyDeliveryAtDraft.set(isoToDateTimeLocalValue(t.emptyDeliveryAt));
    this.emptyDeliveryPlaceDraft.set(t.emptyDeliveryPlace?.trim() ?? '');
    this.emptyDeliveryJustificationDraft.set('');
    this.emptyDeliveryNewFiles.set([]);
    this.loadPlacesCatalog.ensureLoaded();
    this.emptyDeliveryFormOpen.set(true);
  }

  toggleEmptyDeliveryForm(): void {
    if (this.emptyDeliveryFormOpen()) {
      this.closeEmptyDeliveryForm();
      return;
    }
    this.openEmptyDeliveryForm();
  }

  emptyDeliveryToggleLabel(): string {
    return this.hasEmptyDelivery()
      ? 'Editar entrega de vacío'
      : 'Agregar entrega de vacío';
  }

  onEmptyDeliveryJustificationInput(ev: Event): void {
    this.emptyDeliveryJustificationDraft.set(
      (ev.target as HTMLTextAreaElement).value,
    );
  }

  closeEmptyDeliveryForm(): void {
    this.emptyDeliveryFormOpen.set(false);
    this.emptyDeliveryAtDraft.set('');
    this.emptyDeliveryPlaceDraft.set('');
    this.emptyDeliveryJustificationDraft.set('');
    this.emptyDeliveryNewFiles.set([]);
  }

  onEmptyDeliveryFilesSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (files.length === 0) {
      return;
    }
    this.emptyDeliveryNewFiles.update((prev) => [...prev, ...files]);
  }

  removeEmptyDeliveryNewFile(index: number): void {
    this.emptyDeliveryNewFiles.update((prev) =>
      prev.filter((_, i) => i !== index),
    );
  }

  trackEmptyDeliveryFile(index: number, file: File): string {
    return `${file.name}-${file.size}-${file.lastModified}-${index}`;
  }

  saveEmptyDelivery(): void {
    if (
      !this.canRegisterEmptyDelivery() ||
      this.emptyDeliverySaving() ||
      !this.emptyDeliveryFormOpen()
    ) {
      return;
    }
    const iso = dateTimeLocalValueToIso(this.emptyDeliveryAtDraft());
    if (!iso) {
      this.toast.show('Captura la fecha de entrega de vacío.', 'warning');
      return;
    }
    const place = this.emptyDeliveryPlaceDraft().trim();
    if (!place) {
      this.toast.show('Captura el lugar de entrega de vacío.', 'warning');
      return;
    }
    const justification = this.emptyDeliveryJustificationDraft().trim();
    if (this.hasEmptyDelivery() && !justification) {
      this.toast.show(
        'La justificación es obligatoria al actualizar una entrega de vacío.',
        'warning',
      );
      return;
    }
    const minIso = this.emptyDeliveryMinIso();
    if (minIso && new Date(iso).getTime() < new Date(minIso).getTime()) {
      this.toast.show(
        'La entrega de vacío no puede ser anterior a la llegada origen planeada ni a la real.',
        'warning',
      );
      return;
    }

    const tripId = this.trip().id;
    const previousAt = this.emptyDeliveryCurrentAt();
    const pendingFiles = this.emptyDeliveryNewFiles();
    this.emptyDeliverySaving.set(true);
    this.tripsFeature
      .updateEmptyDelivery(tripId, {
        emptyDeliveryAt: iso,
        emptyDeliveryPlace: place,
        ...(justification
          ? { emptyDeliveryJustification: justification }
          : {}),
      })
      .pipe(
        switchMap(() => {
          if (pendingFiles.length === 0) {
            return of(null);
          }
          return forkJoin(
            pendingFiles.map((file) =>
              this.tripsApi.uploadTripDocument(tripId, 'empty_delivery', file),
            ),
          ).pipe(
            map(() => {
              this.tripsFeature.selectTrip(tripId);
              return null;
            }),
            catchError(() => {
              this.toast.show(
                'Entrega guardada, pero algunos documentos no se pudieron subir.',
                'warning',
              );
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          rememberEmptyDeliveryOriginalAt(
            tripId,
            this.emptyDeliveryOriginalAt() || previousAt || iso,
          );
          if (!this.emptyDeliveryOriginalAt()) {
            this.emptyDeliveryOriginalAt.set(
              resolveEmptyDeliveryOriginalAt(tripId, previousAt || iso),
            );
          }
          this.emptyDeliverySaving.set(false);
          this.loadPlacesCatalog.registerLocalPlace(place);
          this.closeEmptyDeliveryForm();
          this.toast.show('Entrega de vacío registrada.', 'success');
        },
        error: (err: unknown) => {
          this.emptyDeliverySaving.set(false);
          this.toast.show(
            parseHttpApiErrorMessage(err) ||
              'No se pudo registrar la entrega de vacío. Inténtalo de nuevo.',
            'error',
          );
        },
      });
  }

  private emptyDeliveryMinIso(): string | null {
    const t = this.trip();
    const candidates = [t.plannedCompletionAt, t.returnAt]
      .map((iso) => iso?.trim())
      .filter((iso): iso is string => Boolean(iso))
      .map((iso) => new Date(iso).getTime())
      .filter((ms) => Number.isFinite(ms));
    if (candidates.length === 0) {
      return null;
    }
    return new Date(Math.max(...candidates)).toISOString();
  }

  unitDisplay(): string {
    return tripUnitDisplayCode(this.trip());
  }

  private unitPlateDisplay(): string {
    return this.trip().unitPlate?.trim() || '—';
  }

  private programmedByDisplay(): string {
    const t = this.trip();
    return t.createdByName?.trim() || t.createdByUsername?.trim() || '—';
  }

  private equipmentPlateAt(index: number): string {
    return tripEquipmentPlateAt(this.trip(), index);
  }

  destinationRateDisplay(): string {
    const trip = this.trip();
    const fromApi = trip.destinationRateSummary?.trim();
    if (fromApi) {
      return fromApi;
    }
    const raw = trip.destinationRateId;
    if (raw == null || raw === '') {
      return '';
    }
    const origin =
      trip.originLocality?.trim() || trip.originCityMunicipality?.trim();
    const dest =
      trip.destinationLocality?.trim() || trip.destinationCityMunicipality?.trim();
    const cp = trip.destinationPostalCode?.trim();
    if (origin || dest) {
      const summary = `${origin || 'Origen'} → ${dest || 'Destino'}`;
      return cp ? `${summary} · CP ${cp}` : summary;
    }
    return `Tarifa ${String(raw).trim()}`;
  }

  originOperationalCenterDisplay(): string {
    return this.trip().originOperationalCenterLabel?.trim() || '';
  }

  plannedScheduleDisplay(iso: string | null | undefined): string {
    const t = iso?.trim();
    return t ? this.fmt(t) : '—';
  }

  isFullTrip(): boolean {
    const trip = this.trip();
    if ((trip.operationConfigurationMaxEquipmentCount ?? 0) >= 2) {
      return true;
    }
    if ((trip.equipmentIds?.length ?? 0) >= 2 || (trip.equipment?.length ?? 0) >= 2) {
      return true;
    }
    return this.opResolver.usesMultipleEquipment(
      this.opResolver.contextFromTrip(trip),
    );
  }

  showsClientBillingBlock(): boolean {
    return this.trip().hasClientBilling !== false;
  }

  canMarkClientCollected(): boolean {
    const s = this.trip().status;
    return (
      this.canWriteTrips() &&
      this.showsClientBillingBlock() &&
      (s === 'completed' || s === 'cancelled')
    );
  }

  showsClientCollectionStatus(): boolean {
    const s = this.trip().status;
    return (
      this.showsClientBillingBlock() && (s === 'completed' || s === 'cancelled')
    );
  }

  clientCollected(): boolean {
    const at = this.trip().clientCollectedAt;
    return typeof at === 'string' && at.trim().length > 0;
  }

  clientCollectedAtLabel(): string {
    const at = this.trip().clientCollectedAt;
    return at ? this.fmt(at) : '';
  }

  toggleClientCollected(): void {
    if (!this.canMarkClientCollected() || this.collectSaving()) {
      return;
    }
    const next = !this.clientCollected();
    this.collectSaving.set(true);
    this.tripsFeature
      .setClientCollected(this.trip().id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.collectSaving.set(false);
          this.toast.show(
            next
              ? `Cobro de ${updated.maneuverCode} confirmado; cuenta como ingreso en reportes.`
              : `Cobro de ${updated.maneuverCode} marcado como pendiente (crédito).`,
            'success',
          );
        },
        error: (err: unknown) => {
          this.collectSaving.set(false);
          const detail =
            err instanceof Error
              ? err.message.trim()
              : typeof err === 'string'
                ? err.trim()
                : '';
          this.toast.show(
            detail || 'No se pudo actualizar el estado de cobro.',
            'error',
          );
        },
      });
  }

  detailStatusPillClasses(): string {
    const t = this.trip();
    const base = 'to-table-pill maniobra-detail__status-pill';
    if (t.status === 'cancelled' && t.falseManeuver === true) {
      return `${base} to-table-pill--false-maneuver`;
    }
    switch (t.status) {
      case 'in_transit':
        return `${base} to-table-pill--course`;
      case 'completed':
        return `${base} to-table-pill--done`;
      case 'scheduled':
        return `${base} to-table-pill--delayed`;
      case 'cancelled':
        return `${base} to-table-pill--cancelled`;
      default:
        return `${base} to-table-pill--unknown`;
    }
  }

  detailStatusLabel(): string {
    const t = this.trip();
    return tripStatusUiLabel(t.status, {
      falseManeuver: t.falseManeuver === true,
    });
  }

  operationLabel(): string {
    return this.opResolver.resolveTripDisplay(this.trip()).label;
  }

  loadLabel(load: TripLoadType): string {
    return load === 'vacio' ? 'Vacío' : 'Lleno';
  }

  cargoCategoryLabel(category: string | undefined): string {
    return tripCargoCategoryLabelMx(category);
  }

  containerLabel(c: TripContainerType | string): string {
    return tripContainerTypeLabelMx(c);
  }

  containerNumberDisplay(): string {
    const n = this.trip().containerNumber?.trim() ?? '';
    return n.length > 0 ? n : '—';
  }

  tripContainersDisplay(): Array<{
    slot: number;
    typeLabel: string;
    typeValue: string;
    numberLabel: string;
    numberValue: string;
  }> {
    const trip = this.trip();
    const rows = trip.containers?.length
      ? trip.containers
      : trip.containerType && trip.containerType !== 'na'
        ? [
            {
              slot: 1,
              containerType: trip.containerType,
              containerNumber: trip.containerNumber,
            },
          ]
        : trip.containerNumber
          ? [
              {
                slot: 1,
                containerType: trip.containerType,
                containerNumber: trip.containerNumber,
              },
            ]
          : [];

    if (rows.length === 0) {
      return [
        {
          slot: 1,
          typeLabel: 'Tipo de contenedor',
          typeValue: this.containerLabel(trip.containerType),
          numberLabel: 'Número de contenedor',
          numberValue: this.containerNumberDisplay(),
        },
      ];
    }

    const multi = rows.length > 1;
    return rows.map((row) => {
      const prefix = multi ? `Contenedor ${row.slot}` : 'Contenedor';
      const num = String(row.containerNumber ?? '').trim();
      return {
        slot: row.slot,
        typeLabel: multi ? `${prefix} — tipo` : 'Tipo de contenedor',
        typeValue: this.containerLabel(row.containerType),
        numberLabel: multi ? `${prefix} — número` : 'Número de contenedor',
        numberValue: num.length > 0 ? num : '—',
      };
    });
  }

  routeDistanceDisplay(): string {
    return storedRouteDistanceKmLabel(this.trip().routeDistanceKm);
  }

  operationalDistanceDisplay(): string {
    return storedOperationalDistanceKmLabel(tripOperationalKm(this.trip()));
  }

  /** @deprecated Usar `routeDistanceDisplay` (solo ida). */
  distanceDisplay(): string {
    return this.routeDistanceDisplay();
  }

  routeSnapshotOrDash(value: string | undefined): string {
    return snapshotTextOrDash(value);
  }

  maneuverKindDisplay(): string {
    const k = this.trip().maneuverKind?.trim();
    return k ? k : '—';
  }

  weightDisplay(): string {
    const t = this.trip().approximateWeightTons?.trim() ?? '';
    return t.length > 0 ? `${t} Ton` : '—';
  }

  /** Precio diesel derivado de monto / litros. */
  dieselPriceAtCreationDisplay(): string {
    const n = derivedDieselPricePerLiter(this.trip());
    if (n == null || !Number.isFinite(n) || n <= 0) {
      return '';
    }
    return `${new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(n)} / L`;
  }

  cargoDescriptionDisplay(): string {
    return tripCargoDescriptionDisplay(this.trip().cargoDescription);
  }

  loadPlaceDisplay(): string {
    return tripCargoDescriptionDisplay(this.trip().loadPlace);
  }

  docs(kind: TripDocumentKind): TripStoredDocument[] {
    return (this.trip().tripDocuments ?? []).filter(
      (doc) => doc.documentKind === kind,
    );
  }

  downloadTripDocument = (doc: TripStoredDocument): void => {
    if (!doc?.id || doc.id <= 0) {
      this.toast.show(
        'Este documento aún no está en el almacenamiento.',
        'info',
      );
      return;
    }
    this.tripsApi
      .downloadTripDocument(this.trip().id, doc.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ url }) => {
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.download = doc.fileName || 'documento';
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
        error: () => {
          this.toast.show('No se pudo descargar el documento.', 'error');
        },
      });
  };

  paymentLabel(method?: Trip['paymentMethod']): string {
    return tripManeuverPaymentMethodLabel(method);
  }

  displayGroupedNumber(raw: string | undefined): string {
    if (raw === undefined) {
      return '—';
    }
    const t = raw.replace(/\s/g, '').replace(/,/g, '').trim();
    if (t === '') {
      return '—';
    }
    const n = Number(t);
    if (!Number.isFinite(n)) {
      return raw.trim() || '—';
    }
    return new Intl.NumberFormat('es-MX', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    }).format(n);
  }

  displayMoney(raw: string | undefined): string {
    const s = this.displayGroupedNumber(raw);
    return s === '—' ? '—' : `$${s}`;
  }

  settlementMoney(amount: number): string {
    return formatSettlementMxn(amount);
  }

  settlementMarginPctLabel(): string {
    const pct = this.settlementSummary().marginPct;
    return pct == null ? '—' : `${pct}%`;
  }

  settlementLineDate(iso: string | null): string {
    return iso ? this.fmt(iso) : '—';
  }

  settlementPaymentBadgeClass(): string {
    const summary = this.settlementSummary();
    const base = 'maniobra-settlement__badge';
    switch (summary.paymentStatus) {
      case 'paid':
        return `${base} maniobra-settlement__badge--paid`;
      case 'partial':
        return `${base} maniobra-settlement__badge--credit`;
      case 'credit_pending':
        switch (summary.creditDueUrgency) {
          case 'on_track':
            return `${base} maniobra-settlement__badge--credit-on-track`;
          case 'due_today':
            return `${base} maniobra-settlement__badge--credit-due-today`;
          case 'overdue':
            return `${base} maniobra-settlement__badge--credit-overdue`;
          default:
            return `${base} maniobra-settlement__badge--credit-due-today`;
        }
      case 'cash_pending':
        return `${base} maniobra-settlement__badge--pending`;
      default:
        return `${base} maniobra-settlement__badge--neutral`;
    }
  }

  generateSettlementDocument(): void {
    if (!this.showsSettlementTab() || this.settlementPdfGenerating()) {
      return;
    }
    this.settlementPdfGenerating.set(true);
    const settlementDoc = this.buildSettlementDocument();
    void printManiobraSettlementDocument(settlementDoc.html, settlementDoc.fileTitle)
      .catch(() => {
        this.toast.show(
          'No se pudo generar el PDF de liquidación. Inténtalo de nuevo.',
          'error',
        );
      })
      .finally(() => this.settlementPdfGenerating.set(false));
  }

  private dashField(value: string | null | undefined): string {
    const t = value?.trim();
    return t ? t : '—';
  }

  private buildSettlementDocument() {
    const trip = this.trip();
    const summary = this.settlementSummary();
    const push = (
      fields: SettlementDocumentField[],
      label: string,
      value: string | null | undefined,
      opts?: { skipEmpty?: boolean },
    ): void => {
      const resolved = this.dashField(value);
      if (opts?.skipEmpty && resolved === '—') {
        return;
      }
      fields.push({ label, value: resolved });
    };

    const identification: SettlementDocumentField[] = [];
    push(identification, 'Código de maniobra', trip.maneuverCode);
    push(identification, 'Estado', this.detailStatusLabel());
    if (this.showsClientBillingBlock()) {
      push(identification, 'Cliente', trip.clientName);
    }
    push(identification, 'Programada', this.fmt(trip.createdAt));
    push(identification, 'Programó', this.programmedByDisplay());

    const route: SettlementDocumentField[] = [];
    push(route, 'Centro operativo', this.originOperationalCenterDisplay(), {
      skipEmpty: true,
    });
    push(route, 'Origen', this.originEndpointDisplay());
    push(route, 'Destino', this.destinationEndpointDisplay());
    push(route, 'Distancia de ruta (ida)', this.routeDistanceDisplay());
    push(route, 'Distancia operativa', this.operationalDistanceDisplay());
    push(route, 'Tipo de maniobra', this.maneuverKindDisplay());
    push(route, 'Salida', this.plannedScheduleDisplay(tripDepartureIso(trip)));
    push(route, 'Cita cliente', this.plannedScheduleDisplay(tripArrivalIso(trip)));
    push(route, 'Llegada origen', this.plannedScheduleDisplay(tripCompletionIso(trip)));
    push(route, 'Tarifa de destino', this.destinationRateDisplay(), {
      skipEmpty: true,
    });

    const cargo: SettlementDocumentField[] = [];
    push(cargo, 'Carga', this.plannedScheduleDisplay(trip.loadDate));
    push(cargo, 'Lugar de carga', this.loadPlaceDisplay());
    push(cargo, 'Configuración', this.operationLabel());
    push(cargo, 'Tipo de carga', this.cargoCategoryLabel(trip.cargoCategory));
    push(cargo, 'Condición', this.loadLabel(trip.loadType));
    push(cargo, 'Descripción', this.cargoDescriptionDisplay());
    push(cargo, 'Tipo de contenedor', this.containerLabel(trip.containerType));
    push(cargo, 'Número de contenedor', this.containerNumberDisplay(), {
      skipEmpty: true,
    });
    push(cargo, 'Peso aproximado', this.weightDisplay());
    if (this.showEmptyDeliveryTimelineStep()) {
      push(
        cargo,
        'Entrega de vacío',
        this.plannedScheduleDisplay(this.emptyDeliveryPrimaryAt()),
      );
      push(cargo, 'Lugar de entrega de vacío', this.emptyDeliveryTimelinePlace(), {
        skipEmpty: true,
      });
      const updateAt = this.emptyDeliveryUpdateAt();
      if (updateAt) {
        push(cargo, 'Actualización en entrega', this.plannedScheduleDisplay(updateAt));
      }
    }

    const assignmentOperator: SettlementDocumentField[] = [];
    push(assignmentOperator, 'Operador', this.operatorName());
    push(assignmentOperator, 'No. de licencia', this.operatorLicenseNumberDisplay());
    push(
      assignmentOperator,
      'Vencimiento de licencia',
      this.operatorLicenseExpiresDisplay(),
    );
    const assignment: SettlementDocumentField[] = [];
    push(assignment, 'Unidad', this.unitDisplay());
    push(assignment, 'Placa de la unidad', this.unitPlateDisplay());
    if (this.isFullTrip()) {
      push(assignment, 'Equipo 1', this.equipmentAt(0));
      push(assignment, 'Placa equipo 1', this.equipmentPlateAt(0), { skipEmpty: true });
      push(assignment, 'Equipo 2', this.equipmentAt(1));
      push(assignment, 'Placa equipo 2', this.equipmentPlateAt(1), { skipEmpty: true });
    } else {
      const equipmentLabel = this.equipmentAt(0);
      if (equipmentLabel !== '—') {
        push(assignment, 'Equipo', equipmentLabel);
        push(assignment, 'Placa del equipo', this.equipmentPlateAt(0), {
          skipEmpty: true,
        });
      }
    }

    const billing: SettlementDocumentField[] = [];
    if (!this.showsClientBillingBlock()) {
      push(
        billing,
        'Cobro',
        'Maniobra interna: sin cliente externo ni cobro registrado.',
      );
    } else {
      push(billing, 'Cliente', trip.clientName);
      push(billing, 'Importe pactado', this.displayMoney(trip.clientCharge));
      push(billing, 'Método de pago', this.paymentLabel(trip.paymentMethod));
      push(billing, 'Días de crédito', this.creditDaysLabel());
      push(billing, 'Requiere factura', this.invoiceLabel());
      push(billing, 'Estatus de cobro', summary.paymentStatusLabel);
      if (summary.paymentDetail) {
        push(billing, 'Detalle', summary.paymentDetail);
      }
      if (summary.collectedAtLabel) {
        push(billing, 'Fecha de cobro', summary.collectedAtLabel);
      }
      if (summary.dueDateLabel) {
        push(billing, 'Vencimiento de crédito', summary.dueDateLabel);
      }
    }

    return buildManiobraSettlementDocument({
      companyName: this.session.companyName()?.trim() || 'TerminalOps',
      companyTagline:
        this.session.companyTagline()?.trim() || 'Operaciones logísticas',
      companyLogoDataUrl: this.session.companyLogoDataUrl(),
      generatedAt: new Date(),
      generatedBy:
        this.session.name()?.trim() || this.session.username()?.trim() || 'Sistema',
      maneuverCode: trip.maneuverCode?.trim() || trip.id,
      statusLabel: this.detailStatusLabel(),
      completedAtLabel: this.plannedScheduleDisplay(
        tripCompletionIso(trip) ?? trip.completedAt,
      ),
      identification,
      route,
      cargo,
      assignmentOperator,
      assignment,
      billing,
      charged: summary.charged,
      spent: summary.spent,
      margin: summary.margin,
      marginPct: summary.marginPct,
      paymentStatusLabel: summary.paymentStatusLabel,
      expenses: summary.lines.map((line) => ({
        label: line.label,
        detail: line.detail,
        incurredAtLabel: this.settlementLineDate(line.incurredAt),
        amount: line.amount,
      })),
    });
  }

  litersDisplay(raw: string | undefined): string {
    const s = this.displayGroupedNumber(raw);
    return s === '—' ? '—' : `${s} L`;
  }

  invoiceLabel(): string {
    return this.trip().requiresInvoice === true ? 'Sí' : 'No';
  }

  creditDaysLabel(): string {
    const days = Math.max(0, this.trip().creditDays ?? 0);
    return `${days} días`;
  }

  equipmentAt(index: number): string {
    return tripEquipmentDisplayAt(this.trip(), index);
  }

  bitacoraAuthorLabel(inc: TripIncident): string {
    return tripIncidentPostedBy(inc, []);
  }

  bitacoraSorted(): TripIncident[] {
    return tripBitacoraEntriesSorted(this.trip());
  }

  bitacoraImageUrl(incidentId: string, imageId: number): string | null {
    return (
      this.bitacoraImageUrls().get(this.bitacoraImageKey(incidentId, imageId)) ??
      null
    );
  }

  onBitacoraDraftInput(ev: Event): void {
    this.bitacoraDraft.set((ev.target as HTMLTextAreaElement).value);
  }

  onMarkAsIncidentDraftChange(ev: Event): void {
    this.markAsIncidentDraft.set((ev.target as HTMLInputElement).checked);
  }

  onBitacoraImagesSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (files.length === 0) {
      return;
    }
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) {
      this.toast.show('Selecciona archivos de imagen (JPG, PNG, etc.).', 'warning');
      return;
    }
    const previews = images.map((f) => URL.createObjectURL(f));
    this.bitacoraDraftImages.update((prev) => [...prev, ...images]);
    this.bitacoraDraftPreviewUrls.update((prev) => [...prev, ...previews]);
  }

  removeBitacoraDraftImage(index: number): void {
    const urls = this.bitacoraDraftPreviewUrls();
    const url = urls[index];
    if (url) {
      URL.revokeObjectURL(url);
    }
    this.bitacoraDraftImages.update((prev) => prev.filter((_, i) => i !== index));
    this.bitacoraDraftPreviewUrls.update((prev) =>
      prev.filter((_, i) => i !== index),
    );
  }

  clearBitacoraDraftImages(): void {
    for (const url of this.bitacoraDraftPreviewUrls()) {
      URL.revokeObjectURL(url);
    }
    this.bitacoraDraftImages.set([]);
    this.bitacoraDraftPreviewUrls.set([]);
  }

  openBitacoraImage(url: string): void {
    if (!url) {
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  downloadBitacoraServicioPdf(): void {
    if (!this.canDownloadTripBitacora() || this.bitacoraPdfGenerating()) {
      return;
    }
    this.bitacoraPdfGenerating.set(true);
    const trip = this.trip();
    const unitId = trip.unitId?.trim();
    const unit$ = unitId
      ? this.unitsApi.getUnitById(unitId).pipe(catchError(() => of(null)))
      : of(null);
    unit$
      .pipe(
        take(1),
        switchMap((unit) => {
          const input: TripBitacoraServicioPdfInput = {
            ...buildTripBitacoraServicioPdfInput(trip, unit),
            companyLogoDataUrl: this.session.companyLogoDataUrl(),
          };
          return from(downloadTripBitacoraServicioPdf(input));
        }),
      )
      .subscribe({
        error: () => {
          this.toast.show('No se pudo generar la bitácora en PDF. Inténtalo de nuevo.', 'error');
        },
        complete: () => this.bitacoraPdfGenerating.set(false),
      });
  }

  registerBitacoraEntry(): void {
    if (!this.canPostTripBitacora() || this.bitacoraSaving()) {
      if (this.isTripFollowUpLocked()) {
        this.toast.show(
          'La maniobra está cerrada: ya no se puede agregar a la bitácora.',
          'warning',
        );
      }
      return;
    }
    const text = this.bitacoraDraft().trim();
    const pendingImages = this.bitacoraDraftImages();
    if (!text && pendingImages.length === 0) {
      this.toast.show(
        'Escribe una nota o adjunta una imagen antes de agregar a la bitácora.',
        'warning',
      );
      return;
    }
    const postedBy = this.session.username()?.trim();
    if (!postedBy) {
      this.toast.show('Inicia sesión para registrar entradas en la bitácora.', 'warning');
      return;
    }
    const isIncident =
      this.canMarkTripIncident() && this.markAsIncidentDraft();
    const tripId = this.trip().id;
    this.bitacoraSaving.set(true);
    this.tripsFeature
      .postTripIncident(tripId, text, postedBy, isIncident)
      .pipe(
        switchMap(({ trip, lastBitacoraEntryId }) => {
          const incidentId =
            lastBitacoraEntryId ||
            [...(trip.incidents ?? [])]
              .sort(
                (a, b) =>
                  new Date(b.createdAt).getTime() -
                  new Date(a.createdAt).getTime(),
              )[0]?.id ||
            '';
          if (!incidentId || pendingImages.length === 0) {
            return of({ uploaded: true as const });
          }
          return forkJoin(
            pendingImages.map((file) =>
              this.tripsApi.uploadTripIncidentImage(tripId, incidentId, file),
            ),
          ).pipe(
            map(() => {
              this.tripsFeature.selectTrip(tripId);
              return { uploaded: true as const };
            }),
            catchError(() => {
              this.toast.show(
                'Entrada guardada, pero algunas imágenes no se pudieron subir.',
                'warning',
              );
              this.tripsFeature.selectTrip(tripId);
              return of({ uploaded: false as const });
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          this.bitacoraDraft.set('');
          this.markAsIncidentDraft.set(false);
          this.clearBitacoraDraftImages();
          this.bitacoraSaving.set(false);
          if (!result.uploaded) {
            return;
          }
          this.toast.show(
            isIncident
              ? 'Incidente registrado en la bitácora.'
              : 'Entrada agregada a la bitácora.',
            'success',
          );
        },
        error: () => {
          this.bitacoraSaving.set(false);
          this.toast.show('No se pudo guardar la entrada. Inténtalo de nuevo.', 'error');
        },
      });
  }

  private bitacoraImageKey(incidentId: string, imageId: number): string {
    return `${incidentId}:${imageId}`;
  }

  private ensureBitacoraImageUrl(
    tripId: string,
    incidentId: string,
    imageId: number,
  ): void {
    const key = this.bitacoraImageKey(incidentId, imageId);
    if (this.bitacoraImageUrls().has(key) || this.bitacoraImageLoading.has(key)) {
      return;
    }
    this.bitacoraImageLoading.add(key);
    this.tripsApi
      .downloadTripIncidentImage(tripId, incidentId, imageId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError(() => of(null)),
      )
      .subscribe((res) => {
        this.bitacoraImageLoading.delete(key);
        if (!res?.url) {
          return;
        }
        this.bitacoraImageUrls.update((prev) => {
          const next = new Map(prev);
          next.set(key, res.url);
          return next;
        });
      });
  }
}
