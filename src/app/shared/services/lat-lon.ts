import type { LatLon } from '@shared/services/osrm-driving-route.service';

export function parseFiniteCoord(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) {
      return n;
    }
  }
  return null;
}

export function isValidLatLon(value: LatLon | null | undefined): value is LatLon {
  return (
    value != null &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lon)
  );
}

/** Distancia aproximada en km (esfera WGS84). */
export function haversineKm(a: LatLon, b: LatLon): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function latLonFromPrefill(
  latitude: unknown,
  longitude: unknown,
): LatLon | null {
  const lat = parseFiniteCoord(latitude);
  const lon = parseFiniteCoord(longitude);
  if (lat == null || lon == null) {
    return null;
  }
  return { lat, lon };
}
