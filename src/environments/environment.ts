import type { MapPreviewBasemap } from './environment.types';

/**
 * Producción: reemplazar con la URL base de terminalops-api antes del deploy.
 * Debe coincidir con el formato de desarrollo (sin sufijo /v1 salvo que la API lo use).
 */
export const environment = {
  production: true,
  apiUrl: 'https://terminalops-api-production.up.railway.app',
  /** CARTO (opcional; ver `mapPreviewBasemap`). Visible en cliente; restringe dominios en CARTO. */
  cartoBasemapApiKey: 'cb1_5u7j_1_5673acfa203779d1be1fd7f2',
  /** Vista previa centro operativo: estándar OSM como en openstreetmap.org */
  mapPreviewBasemap: 'osm-standard' as MapPreviewBasemap,
};
