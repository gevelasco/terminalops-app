import type { CreateTripPayload } from '@shared/models/api/api-trips.model';
import type {
  TripCargoCategory,
  TripClientPaymentMethod,
  TripContainerType,
  TripLoadType,
} from '@shared/models/logistics.models';
import { normalizeTripCargoCategory } from '@shared/catalogs/trip-cargo-category-options';
import {
  buildTripContainersPayload,
  validateTripContainerNumbers,
} from '@shared/utils/trip-containers-payload.util';
import { normalizeTripContainerNumberInput } from '@shared/utils/trip-container-number.util';
import { isTripClientPaymentMethod } from '@shared/catalogs/trip-client-payment-options';
import { isOperationalCenterNewRoute } from '@features/clients/constants/operational-center-new-route';
import { dateTimeLocalValueToIso } from '@features/trips/utils/datetime-local';
import {
  cityMunicipalityLineFromSettlement,
  formatSettlementOptionLabel,
  localityKey,
  normalizeMxPostalCodeDigits,
} from '@features/trips/utils/mx-postal-settlement';
import { maneuverKindFromRouteKm } from '@features/trips/utils/maniobra-route-display';
import {
  loadDateDepartureIssue,
  plannedScheduleIsoTriplet,
} from '@features/trips/utils/planned-schedule-validation';
import {
  parseNonNegativeNumber,
  stripGroupedNumberInput,
} from '@features/trips/utils/parse-non-negative';
import type { MxPostalSettlement } from '@shared/services/mexico-postal-code.service';
import {
  normalizeDestinationRateScope,
  type DestinationRateScope,
} from '@shared/models/destination-rate-scope';

export function parseTripsNewDrawerCreditDays(raw: string): number {
  const t = raw.trim();
  if (t === '') {
    return 0;
  }
  const n = Number.parseInt(t, 10);
  if (!Number.isFinite(n) || n < 0) {
    return 0;
  }
  return n;
}

export function normalizeTripsNewDrawerPaymentMethod(
  v: string,
): TripClientPaymentMethod {
  if (isTripClientPaymentMethod(v)) {
    return v;
  }
  return 'cash';
}

export function isPlannedCompletionInPast(
  plannedCompletionAt: string,
  nowMs = Date.now(),
): boolean {
  const t = Date.parse(plannedCompletionAt);
  return Number.isFinite(t) && t < nowMs;
}

function parseRequiredNonNegative(
  raw: string,
  fieldLabel: string,
): { ok: true; value: number } | { ok: false; message: string } {
  const s = stripGroupedNumberInput(raw);
  if (s === '') {
    return { ok: false, message: `El campo «${fieldLabel}» es obligatorio.` };
  }
  const n = parseNonNegativeNumber(raw);
  if (n === null) {
    return {
      ok: false,
      message: `«${fieldLabel}» no tiene un valor numérico válido.`,
    };
  }
  return { ok: true, value: n };
}

function parseOptionalNonNegative(
  raw: string,
  fieldLabel: string,
): { ok: true; value: number } | { ok: false; message: string } {
  const s = stripGroupedNumberInput(raw);
  if (s === '') {
    return { ok: true, value: 0 };
  }
  const n = parseNonNegativeNumber(raw);
  if (n === null) {
    return {
      ok: false,
      message: `«${fieldLabel}» no tiene un valor numérico válido.`,
    };
  }
  return { ok: true, value: n };
}

/** Snapshot plano del formulario «Nueva maniobra» para validar y armar el payload. */
export type TripsNewDrawerSubmitSnapshot = {
  originCp: string;
  destinationCp: string;
  originSettlements: readonly MxPostalSettlement[];
  destinationSettlements: readonly MxPostalSettlement[];
  originLocalityKey: string;
  destinationLocalityKey: string;
  destinationRateScope?: DestinationRateScope | string | null;
  destinationMunicipalityName?: string;
  destinationStateName?: string;
  destinationCityMunicipality?: string;
  destinationLocalityName?: string;
  origin: string;
  destination: string;
  includeClientBilling: boolean;
  clientName: string;
  clientId: string;
  /** Cliente nuevo por nombre; `clientId` se obtiene al confirmar programación. */
  pendingNewClientRegistration?: boolean;
  unitId: string;
  unitMatchesConfig: boolean;
  unitConfigMismatchMessage: string;
  assignedOperatorId: string;
  operationType: string;
  selectedOperationConfigId: string | undefined;
  selectedOperationConfigName: string | undefined;
  usesMultipleEquipment: boolean;
  unitRequiresHitchedEquipment: boolean;
  equipmentPrimaryId: string;
  equipmentSecondaryId: string;
  equipmentPrimaryLabel: string;
  equipmentSecondaryLabel: string;
  plannedDepartureDateTime: string;
  plannedArrivalDateTime: string;
  plannedCompletionDateTime: string;
  dieselLiters: string;
  dieselAmount: string;
  casetasAmount: string;
  operatorQuota: string;
  perDiemAmount: string;
  clientCharge: string;
  creditDays: string;
  requiresInvoice: boolean;
  paymentMethod: string;
  loadType: TripLoadType;
  cargoCategory: TripCargoCategory;
  containerType: TripContainerType;
  containerNumber: string;
  containerTypeSecondary: TripContainerType;
  containerNumberSecondary: string;
  usesDoubleContainerSlots: boolean;
  includeLoadDetails: boolean;
  cargoDescription: string;
  approximateWeightTons: string;
  loadDate: string;
  loadPlace: string;
  routeKm: number | null;
  matchedDestinationRateId: string | null;
  originOperationalCenterId: string;
};

export type TripsNewDrawerSubmitResult =
  | { ok: true; payload: CreateTripPayload; completionInPast: boolean }
  | { ok: false; message: string };

/**
 * Valida el formulario de alta y construye `CreateTripPayload`.
 * Sin toasts ni I/O: el componente solo muestra `message` o llama a la API.
 */
export function buildTripsNewDrawerSubmitResult(
  snap: TripsNewDrawerSubmitSnapshot,
  nowMs = Date.now(),
): TripsNewDrawerSubmitResult {
  const scope = normalizeDestinationRateScope(snap.destinationRateScope);
  const oCp = normalizeMxPostalCodeDigits(snap.originCp);
  const dCp = normalizeMxPostalCodeDigits(snap.destinationCp);
  if (oCp.length !== 5) {
    return {
      ok: false,
      message: 'Indica el código postal de origen (5 dígitos, solo México).',
    };
  }
  if (scope === 'postal_code' && dCp.length !== 5) {
    return {
      ok: false,
      message: 'Indica el código postal de destino (5 dígitos, solo México).',
    };
  }
  if (snap.originSettlements.length === 0) {
    return {
      ok: false,
      message:
        'No hay datos SEPOMex para el código postal de origen; revisa e intenta de nuevo.',
    };
  }
  if (scope === 'postal_code' && snap.destinationSettlements.length === 0) {
    return {
      ok: false,
      message:
        'No hay datos SEPOMex para el código postal de destino; revisa e intenta de nuevo.',
    };
  }
  const okO = snap.originSettlements.some(
    (r) => localityKey(r) === snap.originLocalityKey,
  );
  if (!okO) {
    return {
      ok: false,
      message: 'Selecciona la localidad de origen.',
    };
  }
  if (scope === 'postal_code') {
    const okD = snap.destinationSettlements.some(
      (r) => localityKey(r) === snap.destinationLocalityKey,
    );
    if (!okD) {
      return {
        ok: false,
        message: 'Selecciona la localidad de destino.',
      };
    }
  } else if (scope === 'municipality') {
    if (
      !(snap.destinationMunicipalityName ?? '').trim() ||
      !(snap.destinationStateName ?? '').trim()
    ) {
      return {
        ok: false,
        message: 'Indica municipio y estado de destino.',
      };
    }
  } else if (!(snap.destinationStateName ?? '').trim()) {
    return {
      ok: false,
      message: 'Indica el estado de destino.',
    };
  }

  const oKey = snap.originLocalityKey.trim();
  const dKey = snap.destinationLocalityKey.trim();
  const oS = snap.originSettlements.find((r) => localityKey(r) === oKey) ?? null;
  const dS =
    scope === 'postal_code'
      ? (snap.destinationSettlements.find((r) => localityKey(r) === dKey) ?? null)
      : null;
  if (!oS || (scope === 'postal_code' && !dS)) {
    return {
      ok: false,
      message:
        scope === 'postal_code'
          ? 'Selecciona la localidad de origen y la de destino.'
          : 'Selecciona la localidad de origen.',
    };
  }

  const origin = snap.origin.trim();
  const destination = snap.destination.trim();
  if (!origin || !destination) {
    return {
      ok: false,
      message:
        scope === 'postal_code'
          ? 'No se pudo armar la ruta; espera un momento tras elegir CP y localidad.'
          : 'No se pudo armar el destino; completa el lugar según la política de tarifas.',
    };
  }

  const includeBilling = snap.includeClientBilling;
  let client: string | undefined;
  if (includeBilling) {
    const c = snap.clientName.trim();
    if (!c) {
      return { ok: false, message: 'Selecciona o escribe un cliente.' };
    }
    const cid = snap.clientId.trim();
    if (!cid && !snap.pendingNewClientRegistration) {
      return { ok: false, message: 'Selecciona un cliente de la lista.' };
    }
    client = c;
  }

  const uid = snap.unitId.trim();
  if (!uid) {
    return { ok: false, message: 'Selecciona una unidad.' };
  }
  if (!snap.unitMatchesConfig) {
    return { ok: false, message: snap.unitConfigMismatchMessage };
  }

  const oprId = snap.assignedOperatorId.trim();
  if (!oprId) {
    return { ok: false, message: 'Selecciona un operador disponible.' };
  }

  const op = snap.operationType;
  const eq1 = snap.equipmentPrimaryId.trim();
  const eq2 = snap.equipmentSecondaryId.trim();

  if (snap.unitRequiresHitchedEquipment) {
    if (snap.usesMultipleEquipment) {
      if (!eq1 || !eq2) {
        const configName = snap.selectedOperationConfigName ?? 'esta configuración';
        return {
          ok: false,
          message: `La unidad elegida no tiene la configuración de equipos requerida para ${configName}.`,
        };
      }
    } else if (!eq1) {
      return {
        ok: false,
        message: 'La unidad elegida no tiene equipo configurado.',
      };
    }
  }

  const plannedSchedule = plannedScheduleIsoTriplet(
    snap.plannedDepartureDateTime,
    snap.plannedArrivalDateTime,
    snap.plannedCompletionDateTime,
  );
  if (!plannedSchedule) {
    return {
      ok: false,
      message:
        'Completa salida, cita cliente y llegada origen en orden cronológico.',
    };
  }

  const loadDateIssue = loadDateDepartureIssue(
    snap.loadDate,
    snap.plannedDepartureDateTime,
  );
  if (loadDateIssue) {
    return { ok: false, message: loadDateIssue };
  }

  const liters = parseRequiredNonNegative(snap.dieselLiters, 'Diesel (litros)');
  if (!liters.ok) {
    return liters;
  }
  const dieselAmt = parseRequiredNonNegative(snap.dieselAmount, 'Diesel (monto)');
  if (!dieselAmt.ok) {
    return dieselAmt;
  }
  const casetas = parseRequiredNonNegative(snap.casetasAmount, 'Casetas');
  if (!casetas.ok) {
    return casetas;
  }
  const opQuota = parseRequiredNonNegative(snap.operatorQuota, 'Operador');
  if (!opQuota.ok) {
    return opQuota;
  }
  const viaticos = parseOptionalNonNegative(snap.perDiemAmount, 'Viáticos');
  if (!viaticos.ok) {
    return viaticos;
  }

  let cobro = 0;
  if (includeBilling) {
    const parsed = parseRequiredNonNegative(snap.clientCharge, 'Cobro');
    if (!parsed.ok) {
      return parsed;
    }
    cobro = parsed.value;
  }

  const oCpDigits = normalizeMxPostalCodeDigits(snap.originCp);
  const dCpDigits = normalizeMxPostalCodeDigits(snap.destinationCp);
  const kmSnap = snap.routeKm;
  const maneuverKindSnap = maneuverKindFromRouteKm(kmSnap);

  const equipmentIds = snap.usesMultipleEquipment
    ? [eq1, eq2].map((id) => id.trim()).filter(Boolean)
    : [eq1.trim()].filter(Boolean);

  const cargoCategory = normalizeTripCargoCategory(snap.cargoCategory);
  const includeLoadDetails = snap.includeLoadDetails;
  const loadDateIso = includeLoadDetails
    ? dateTimeLocalValueToIso(snap.loadDate)
    : undefined;
  const loadPlace = includeLoadDetails ? snap.loadPlace.trim() : '';
  const captureContainerDetails =
    cargoCategory === 'contenedor' && includeLoadDetails;

  const containerSlots = captureContainerDetails
    ? buildTripContainersPayload(
        snap.usesDoubleContainerSlots
          ? [
              {
                containerType: snap.containerType,
                containerNumber: snap.containerNumber,
              },
              {
                containerType: snap.containerTypeSecondary,
                containerNumber: snap.containerNumberSecondary,
              },
            ]
          : [
              {
                containerType: snap.containerType,
                containerNumber: snap.containerNumber,
              },
            ],
      )
    : [];

  if (captureContainerDetails) {
    const containerValidation = validateTripContainerNumbers(
      snap.usesDoubleContainerSlots
        ? [
            {
              containerType: snap.containerType,
              containerNumber: snap.containerNumber,
            },
            {
              containerType: snap.containerTypeSecondary,
              containerNumber: snap.containerNumberSecondary,
            },
          ]
        : [
            {
              containerType: snap.containerType,
              containerNumber: snap.containerNumber,
            },
          ],
    );
    if (containerValidation) {
      return { ok: false, message: containerValidation };
    }
  }

  const primaryType: TripContainerType = captureContainerDetails
    ? (containerSlots.find((s) => s.slot === 1)?.containerType ??
        snap.containerType)
    : 'na';
  const primaryNumber = captureContainerDetails
    ? (containerSlots.find((s) => s.slot === 1)?.containerNumber ??
        normalizeTripContainerNumberInput(snap.containerNumber))
    : '';

  const centerId = snap.originOperationalCenterId.trim();

  const payload: CreateTripPayload = {
    operationType: op.trim(),
    loadType: snap.loadType,
    cargoCategory,
    containerType: primaryType,
    ...(primaryNumber ? { containerNumber: primaryNumber } : {}),
    ...(containerSlots.length > 0 ? { containers: containerSlots } : {}),
    cargoDescription: snap.cargoDescription.trim(),
    approximateWeightTons: snap.approximateWeightTons.trim(),
    ...(loadDateIso ? { loadDate: loadDateIso } : {}),
    ...(loadPlace ? { loadPlace } : {}),
    dieselLiters: String(liters.value),
    dieselAmount: String(dieselAmt.value),
    casetasAmount: String(casetas.value),
    operatorQuota: String(opQuota.value),
    ...(viaticos.value > 0 ? { perDiemAmount: String(viaticos.value) } : {}),
    clientCharge: String(cobro),
    creditDays: includeBilling
      ? parseTripsNewDrawerCreditDays(snap.creditDays)
      : 0,
    requiresInvoice: includeBilling ? snap.requiresInvoice : false,
    paymentMethod: includeBilling
      ? normalizeTripsNewDrawerPaymentMethod(snap.paymentMethod)
      : 'cash',
    operatorId: oprId,
    unitId: uid,
    clientName: client,
    clientId:
      includeBilling && snap.clientId.trim()
        ? snap.clientId.trim()
        : undefined,
    equipmentIds,
    plannedDepartureAt: plannedSchedule.plannedDepartureAt,
    plannedArrivalAt: plannedSchedule.plannedArrivalAt,
    plannedCompletionAt: plannedSchedule.plannedCompletionAt,
    routeDistanceKm: kmSnap,
    maneuverKind: maneuverKindSnap,
    originPostalCode: oCpDigits.length === 5 ? oCpDigits : undefined,
    originCityMunicipality: cityMunicipalityLineFromSettlement(oS),
    originLocality: formatSettlementOptionLabel(oS),
    destinationPostalCode: dCpDigits.length === 5 ? dCpDigits : undefined,
    destinationCityMunicipality:
      scope === 'postal_code' && dS
        ? cityMunicipalityLineFromSettlement(dS)
        : (snap.destinationCityMunicipality?.trim() ||
          (scope === 'state'
            ? (snap.destinationStateName ?? '').trim()
            : [
                (snap.destinationMunicipalityName ?? '').trim(),
                (snap.destinationStateName ?? '').trim(),
              ]
                .filter(Boolean)
                .join(', ')) ||
          undefined),
    destinationLocality:
      scope === 'postal_code' && dS
        ? formatSettlementOptionLabel(dS)
        : (snap.destinationLocalityName?.trim() ||
          snap.destinationMunicipalityName?.trim() ||
          snap.destinationStateName?.trim() ||
          undefined),
    ...(snap.matchedDestinationRateId
      ? { destinationRateId: snap.matchedDestinationRateId }
      : {}),
    ...(!centerId || isOperationalCenterNewRoute(centerId)
      ? {}
      : { originOperationalCenterId: centerId }),
  };

  return {
    ok: true,
    payload,
    completionInPast: isPlannedCompletionInPast(
      plannedSchedule.plannedCompletionAt,
      nowMs,
    ),
  };
}
