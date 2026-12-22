import { environment } from '../../../environments/environment';
import type { MapPreviewBasemap } from '../../../environments/environment.types';

/** Vista previa estática (3 teselas) del centro operativo. */

export const MAP_PREVIEW_TILE_ZOOM = 16;

export function latLonToTileFloat(
  lat: number,
  lon: number,
  zoom: number,
): { x: number; y: number; fx: number; fy: number } {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    x: Math.floor(x),
    y: Math.floor(y),
    fx: x - Math.floor(x),
    fy: y - Math.floor(y),
  };
}

/**
 * Teselas estándar de OpenStreetMap (carreteras naranja, nombres de vía, mismo aspecto que osm.org).
 * La key de CARTO queda en `environment` por si se usa en otro módulo; esta miniatura prioriza OSM.
 */
export function mapPreviewRasterTileUrl(zoom: number, x: number, y: number): string {
  const style: MapPreviewBasemap = environment.mapPreviewBasemap ?? 'osm-standard';
  const key = environment.cartoBasemapApiKey?.trim();
  if (style === 'carto-voyager' && key) {
    return `https://basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${x}/${y}@2x.png?key=${encodeURIComponent(key)}`;
  }
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

export function buildMapPreviewTileStrip(
  lat: number,
  lon: number,
  zoom: number,
): { tileUrls: string[]; pinLeftPercent: number; pinTopPercent: number } {
  const tile = latLonToTileFloat(lat, lon, zoom);
  const tileUrls = [-1, 0, 1].map((dx) =>
    mapPreviewRasterTileUrl(zoom, tile.x + dx, tile.y),
  );
  return {
    tileUrls,
    pinLeftPercent: ((1 + tile.fx) / 3) * 100,
    pinTopPercent: tile.fy * 100,
  };
}