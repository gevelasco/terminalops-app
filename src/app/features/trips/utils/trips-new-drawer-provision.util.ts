import {
  buildCreateDestinationRatePayload,
  createEmptyPriceDraft,
} from '@features/clients/utils/destination-rate-payload';
import type { CreateClientPayload } from '@shared/models/client.models';
import type {
  CreateDestinationRatePayload,
  DestinationRatePriceDraft,
} from '@shared/models/destination-rate.models';
import type { DestinationRateScope } from '@shared/models/destination-rate-scope';
import type { ClientDelivery } from '@shared/models/client.models';
import { formatMoneyInputValue } from '@shared/utils/format-grouped-number';
import { stripGroupedNumberInput } from '@features/trips/utils/parse-non-negative';
import {
  normalizeTripsNewDrawerPaymentMethod,
  parseTripsNewDrawerCreditDays,
} from '@features/trips/utils/trips-new-drawer-submit.util';
import { localDateInputValue } from '@features/trips/utils/datetime-local';

export function normalizeClientNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function clientCatalogHasName(
  catalog: readonly { name: string }[],
  name: string,
): boolean {
  const key = normalizeClientNameKey(name);
  if (!key) {
    return false;
  }
  return catalog.some((c) => normalizeClientNameKey(c.name) === key);
}

/** Nombre nuevo (sin id) que no coincide con el catálogo. */
export function willCreateNewClientFromManeuverInput(params: {
  includeClientBilling: boolean;
  clientName: string;
  clientId: string;
  catalog: readonly { name: string }[];
}): boolean {
  if (!params.includeClientBilling) {
    return false;
  }
  const name = params.clientName.trim();
  if (!name || params.clientId.trim()) {
    return false;
  }
  return !clientCatalogHasName(params.catalog, name);
}

export function clientNameDuplicateConflict(params: {
  clientName: string;
  clientId: string;
  catalog: readonly { name: string }[];
}): boolean {
  const name = params.clientName.trim();
  if (!name || params.clientId.trim()) {
    return false;
  }
  return clientCatalogHasName(params.catalog, name);
}

/** Alta de cliente al programar maniobra (condiciones de cobro del drawer). */
export function buildClientPayloadFromManeuverForm(params: {
  name: string;
  creditDaysRaw: string;
  paymentMethod: string;
  delivery?: ClientDelivery;
}): CreateClientPayload {
  const name = params.name.trim();
  const creditDays = parseTripsNewDrawerCreditDays(params.creditDaysRaw);
  const hasCredit = creditDays > 0;
  const defaultPaymentMethod = normalizeTripsNewDrawerPaymentMethod(
    params.paymentMethod,
  );
  return {
    name,
    relationshipStartedOn: localDateInputValue(),
    payment: {
      hasCredit,
      ...(hasCredit ? { creditDays } : {}),
      defaultPaymentMethod,
    },
    ...(params.delivery ? { deliveries: [params.delivery] } : {}),
  };
}

function parseMoneyForRate(raw: string): number {
  const s = stripGroupedNumberInput(raw);
  if (s === '') {
    return 0;
  }
  const n = Number(s.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function buildDestinationRatePriceDraftFromManeuver(params: {
  operationConfigurationId: string;
  operationConfigurationName: string;
  clientCharge: string;
  operatorQuota: string;
  casetasAmount: string;
  perDiemAmount: string;
  axleCount?: number;
}): DestinationRatePriceDraft {
  const axle =
    params.axleCount != null && Number.isFinite(params.axleCount)
      ? String(Math.max(2, Math.min(12, Math.round(params.axleCount))))
      : '5';
  const rowKey = `maniobra-${params.operationConfigurationId || params.operationConfigurationName}`;
  return {
    ...createEmptyPriceDraft(rowKey),
    operationConfigurationId: params.operationConfigurationId.trim(),
    operationConfigurationName: params.operationConfigurationName.trim(),
    clientCharge: formatMoneyInputValue(parseMoneyForRate(params.clientCharge)),
    operatorPaymentEstimate: formatMoneyInputValue(
      parseMoneyForRate(params.operatorQuota),
    ),
    estimatedTollAmount: formatMoneyInputValue(parseMoneyForRate(params.casetasAmount)),
    perDiemAmount: formatMoneyInputValue(parseMoneyForRate(params.perDiemAmount)),
    axleCount: axle,
    notes: '',
  };
}

export function buildDestinationRatePayloadFromManeuverForm(params: {
  originOperationalCenterId: string;
  scope: DestinationRateScope;
  postalCode: string;
  cityMunicipality: string;
  locality: string;
  municipalityName: string;
  stateName: string;
  routeDistanceKm: number | null;
  destinationLatitude: number | null;
  destinationLongitude: number | null;
  priceDraft: DestinationRatePriceDraft;
  estimatedArrivalTimeValue?: string;
  estimatedReturnTimeValue?: string;
}): CreateDestinationRatePayload {
  return buildCreateDestinationRatePayload({
    originOperationalCenterId: params.originOperationalCenterId,
    postalCode: params.postalCode,
    cityMunicipality: params.cityMunicipality,
    locality: params.locality,
    municipalityName: params.municipalityName,
    stateName: params.stateName,
    priceDrafts: [params.priceDraft],
    routeDistanceKm: params.routeDistanceKm,
    destinationLatitude: params.destinationLatitude,
    destinationLongitude: params.destinationLongitude,
    active: true,
    estimatedArrivalTimeValue: params.estimatedArrivalTimeValue ?? '',
    estimatedReturnTimeValue: params.estimatedReturnTimeValue ?? '',
  });
}