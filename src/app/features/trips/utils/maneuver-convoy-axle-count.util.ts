import { isSelfContainedCargoUnit } from '@features/trips/utils/assignable-fleet-for-maneuver';
import type { Equipment, Unit } from '@shared/models/logistics.models';

/** Ejes de la tractora en configuración articulada (autopistas MX). */
export const MANEUVER_TRACTOR_AXLE_COUNT = 3;

/** Remolque sin dato en flota (sencillo típico). */
export const MANEUVER_DEFAULT_TRAILER_AXLE_COUNT = 2;

function equipmentAxleCount(eq: Equipment | undefined): number {
  if (!eq) {
    return 0;
  }
  const n = eq.fleetMeta?.equipmentAxleCount;
  if (n != null && Number.isFinite(n)) {
    const rounded = Math.round(n);
    if (rounded > 0) {
      return rounded;
    }
  }
  return MANEUVER_DEFAULT_TRAILER_AXLE_COUNT;
}

function clampDestinationRateAxles(total: number): number {
  const rounded = Math.round(total);
  if (rounded < 2) {
    return 2;
  }
  if (rounded > 12) {
    return 12;
  }
  return rounded;
}

/**
 * Ejes para tarifa / casetas: tractora (si articula) + ejes de cada remolque en la maniobra.
 */
export function maneuverConvoyAxleCount(params: {
  unit: Unit | undefined;
  equipments: readonly Equipment[];
}): number | null {
  const { unit, equipments } = params;
  if (!unit) {
    return null;
  }
  const selfContained = isSelfContainedCargoUnit(unit);
  let total = selfContained ? 0 : MANEUVER_TRACTOR_AXLE_COUNT;
  for (const eq of equipments) {
    total += equipmentAxleCount(eq);
  }
  if (selfContained && equipments.length === 0) {
    return null;
  }
  if (total < 2) {
    return null;
  }
  return clampDestinationRateAxles(total);
}