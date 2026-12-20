import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { LatLon } from '@shared/services/osrm-driving-route.service';
import { Observable, of } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';

import { mexicanStateNamesEquivalent } from '@shared/utils/mexico-state-display.util';
import { environment } from '../../../environments/environment';

/** Normaliza abreviaturas comunes en direcciones MX antes de Photon. */
export function normalizeMxAddressSearchQuery(raw: string): string {
  let q = raw.trim().replace(/\s+/g, ' ');
  if (!q) {
    return q;
  }
  q = q.replace(/,\s*Col\.?\s*$/i, ', Colima, México');
  q = q.replace(/,\s*Col\.\s*,/gi, ', Colima,');
  q = q.replace(/,\s*Jal\.?\s*$/i, ', Jalisco, México');
  q = q.replace(/,\s*Mich\.?\s*$/i, ', Michoacán, México');
  if (!/\b(méxico|mexico)\b/i.test(q)) {
    q = `${q}, México`;
  }
  return q;
}

export function extractMxPostalCodeFromAddressText(text: string): string {
  const m = text.match(/\b(\d{5})\b/);
  if (!m) {
    return '';
  }
  return m[1].replace(/\D/g, '');
}

/** Par lat,lon en texto: `19.079932, -104.272652` (también `;` o `|`). */
export function parseLatLonSearchQuery(raw: string): LatLon | null {
  let q = raw.trim().replace(/\s+/g, ' ');
  if (!q) {
    return null;
  }
  q = q.replace(/[;|]/g, ',');
  const m = q.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) {
    return null;
  }
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}

/** Colonia / localidad a partir de la etiqueta legible (p. ej. tras reverse Photon). */
export function settlementHintFromPlaceLabel(label: string): string {
  const text = label.includes('·')
    ? (label.split('·').pop()?.trim() ?? label)
    : label;
  const parts = text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) {
    return '';
  }
  const last = parts[parts.length - 1]!.toLowerCase();
  const isCountry =
    last.includes('méxico') || last.includes('mexico') || last === 'mx';
  if (parts.length >= 4 && isCountry) {
    return parts[parts.length - 3] ?? '';
  }
  if (parts.length === 3 && isCountry) {
    return parts[0] ?? '';
  }
  if (parts.length >= 2) {
    return parts[parts.length - 2] ?? '';
  }
  return parts[0] ?? '';
}

/** Pistas para cruzar con SEPOMex (Photon + partes de la etiqueta). */
export function settlementMatchHintsFromPlace(place: PlaceSuggestion): string[] {
  const hints: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const t = raw.trim();
    if (!t) {
      return;
    }
    const key = t
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    hints.push(t);
  };
  for (const hint of place.settlementHints ?? []) {
    add(hint);
  }
  if (place.settlementHint) {
    add(place.settlementHint);
  }
  add(settlementHintFromPlaceLabel(place.label));
  return hints;
}

export function settlementHintsFromPhotonProperties(
  p: Record<string, string | undefined>,
): string[] {
  const keys = [
    'city',
    'town',
    'village',
    'district',
    'suburb',
    'locality',
    'hamlet',
    'neighbourhood',
    'quarter',
    'municipality',
  ] as const;
  const hints: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const t = (p[key] ?? '').trim();
    if (!t) {
      continue;
    }
    const norm = t
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (seen.has(norm)) {
      continue;
    }
    seen.add(norm);
    hints.push(t);
  }
  return hints;
}

/** Sugerencia para mostrar y guardar como texto de origen/destino. */
export interface PlaceSuggestion {
  /** Texto legible (ciudad, región, país). */
  label: string;
  lat: number;
  lon: number;
  /** Código postal MX cuando Photon lo provee (5 dígitos). */
  postcode?: string;
  /** Colonia / localidad para cruzar con SEPOMex. */
  settlementHint?: string;
  /** CP vistos en reverse (p. ej. carretera 28200 vs colonia 28219). */
  postcodeCandidates?: string[];
  /** Nombres de colonia / localidad reunidos de todas las capas OSM. */
  settlementHints?: string[];
}

export type PhotonMexicanAdminLabels = {
  municipality: string;
  state: string;
};

interface PhotonFeature {
  geometry: { type: string; coordinates: [number, number] };
  properties: Record<string, string | undefined>;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

/**
 * Geocodificación Photon (OSM) vía proxy en terminalops-api (sin CORS ni bloqueos del navegador).
 */
@Injectable({ providedIn: 'root' })
export class PhotonPlaceSearchService {
  private readonly http = inject(HttpClient);

  private readonly searchUrl = `${environment.apiUrl}/geo/photon/search`;
  private readonly reverseUrl = `${environment.apiUrl}/geo/photon/reverse`;
  private readonly reverseCache = new Map<string, PhotonMexicanAdminLabels | null>();
  private readonly searchPickCache = new Map<string, LatLon | null>();

  /** Photon solo admite `default`, `de`, `en`, `fr` (no `es`). */
  private readonly photonLang = 'default';

  /** Bounding box México (WGS84): minLon, minLat, maxLon, maxLat — acota resultados Photon. */
  private readonly mexicoBbox = '-118.5,14.5,-86.5,32.75';

  /**
   * Municipio y estado aproximados por coordenada (OSM vía Photon).
   * Caché en memoria por sesión.
   */
  reverseMexicanAdminLabels(
    lat: number,
    lon: number,
  ): Observable<PhotonMexicanAdminLabels | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return of(null);
    }
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (this.reverseCache.has(key)) {
      return of(this.reverseCache.get(key) ?? null);
    }
    const params = new HttpParams()
      .set('lat', String(lat))
      .set('lon', String(lon))
      .set('lang', this.photonLang);
    return this.http
      .get<PhotonResponse>(this.reverseUrl, { params })
      .pipe(
        map((body) => {
          const features = body?.features ?? [];
          const mxFeatures = features.filter((f) => this.isMexico(f.properties));
          const labels = this.extractMexicanAdminFromReverseFeatures(mxFeatures);
          if (!labels) {
            this.reverseCache.set(key, null);
            return null;
          }
          this.reverseCache.set(key, labels);
          return labels;
        }),
        catchError(() => {
          this.reverseCache.set(key, null);
          return of(null);
        }),
      );
  }

  /** Primera coincidencia en México (geocodificación rápida para CP / colonia). */
  firstCoordinates(query: string): Observable<LatLon | null> {
    const q = query.trim();
    if (q.length < 3) {
      return of(null);
    }
    return this.search(q).pipe(
      map((list) =>
        list.length > 0 ? { lat: list[0].lat, lon: list[0].lon } : null,
      ),
    );
  }

  /**
   * Una consulta acotada (máx. 2 con/sin bbox). Resultados cacheados por query en sesión.
   */
  firstCoordinatesForMexicanSepomex(
    query: string,
    hints: { state: string; municipality: string; settlement: string },
  ): Observable<LatLon | null> {
    const h = {
      state: hints.state.trim(),
      municipality: hints.municipality.trim(),
      settlement: hints.settlement.trim(),
    };
    const primary = [h.settlement, h.municipality, h.state, 'México']
      .filter((x) => x.length > 0)
      .join(', ');
    const q = primary.length >= 3 ? primary : query.trim();
    if (q.length < 3) {
      return of(null);
    }
    return this.photonGetAndPick(q, h, true).pipe(
      switchMap((picked) => (picked ? of(picked) : this.photonGetAndPick(q, h, false))),
    );
  }

  /** GET Photon + scoring SEPOMex; `useBbox` acota a México (a veces 0 hits → reintentar sin bbox). */
  private photonGetAndPick(
    q: string,
    hints: { state: string; municipality: string; settlement: string },
    useBbox: boolean,
  ): Observable<LatLon | null> {
    const cacheKey = `${useBbox ? 'b' : 'o'}|${q}`;
    const cached = this.searchPickCache.get(cacheKey);
    if (cached !== undefined) {
      return of(cached);
    }
    let params = new HttpParams()
      .set('q', q)
      .set('limit', '20')
      .set('lang', this.photonLang);
    if (useBbox) {
      params = params.set('bbox', this.mexicoBbox);
    }
    return this.http.get<PhotonResponse>(this.searchUrl, { params }).pipe(
      map((res) => this.pickBestLatLonForSettlement(res.features ?? [], hints)),
      tap((picked) => this.searchPickCache.set(cacheKey, picked)),
      catchError(() => {
        this.searchPickCache.set(cacheKey, null);
        return of(null);
      }),
    );
  }

  search(query: string, limit = 15): Observable<PlaceSuggestion[]> {
    const q = query.trim();
    if (q.length < 2) {
      return of([]);
    }
    const params = new HttpParams()
      .set('q', q)
      .set('limit', String(Math.min(Math.max(limit, 1), 25)))
      .set('lang', this.photonLang)
      .set('bbox', this.mexicoBbox);
    return this.http.get<PhotonResponse>(this.searchUrl, { params }).pipe(
      map((res) =>
        (res.features ?? [])
          .filter((f) => this.isMexico(f.properties))
          .map((f) => this.toSuggestion(f)),
      ),
      catchError(() => of([])),
    );
  }

  /** Inversa Photon → sugerencia con etiqueta legible (mantiene lat/lon exactos). */
  reversePlaceSuggestion(lat: number, lon: number): Observable<PlaceSuggestion[]> {
    const coordLabel = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    const params = new HttpParams()
      .set('lat', String(lat))
      .set('lon', String(lon))
      .set('lang', this.photonLang);
    return this.http.get<PhotonResponse>(this.reverseUrl, { params }).pipe(
      map((body) => {
        const features = body?.features ?? [];
        const mxFeatures = features.filter((f) => this.isMexico(f.properties));
        const displayFeature = this.pickBestReverseDisplayFeature(mxFeatures) ?? features[0];
        if (displayFeature) {
          const postcodeCandidates = this.collectPostcodeCandidates(mxFeatures);
          const settlementHints = this.collectSettlementHintsFromFeatures(mxFeatures);
          const primaryCp = postcodeCandidates[0];
          const displayPlace = this.toSuggestion(displayFeature);
          const settlementHint =
            settlementHints.find((h) => !this.looksLikeStreetName(h)) ??
            settlementHints[0] ??
            displayPlace.settlementHint;
          const humanLabel = this.formatCoordinateHumanLabel(
            displayFeature.properties,
            primaryCp,
          );
          return [
            {
              label: `Coordenadas ${coordLabel} · ${humanLabel}`,
              lat,
              lon,
              postcode: primaryCp ?? displayPlace.postcode,
              postcodeCandidates,
              settlementHints,
              settlementHint,
            },
          ];
        }
        return [
          {
            label: `Usar coordenadas ${coordLabel}`,
            lat,
            lon,
          },
        ];
      }),
      catchError(() =>
        of([
          {
            label: `Usar coordenadas ${coordLabel}`,
            lat,
            lon,
          },
        ]),
      ),
    );
  }

  /** Dirección libre, o par `lat, lon`; reintenta con texto normalizado. */
  searchMexicanAddress(raw: string): Observable<PlaceSuggestion[]> {
    const trimmed = raw.trim();
    const coords = parseLatLonSearchQuery(trimmed);
    if (coords) {
      return this.reversePlaceSuggestion(coords.lat, coords.lon);
    }
    if (trimmed.length < 3) {
      return of([]);
    }
    const normalized = normalizeMxAddressSearchQuery(trimmed);
    const cpHint = extractMxPostalCodeFromAddressText(trimmed);
    return this.search(normalized, 20).pipe(
      switchMap((primary) => {
        const ranked = this.rankPlaceSuggestionsByPostalHint(primary, cpHint);
        if (ranked.length > 0) {
          return of(ranked);
        }
        if (normalized === trimmed) {
          return of([]);
        }
        return this.search(trimmed, 20).pipe(
          switchMap((fallback) => {
            const ranked = this.rankPlaceSuggestionsByPostalHint(fallback, cpHint);
            if (ranked.length > 0) {
              return of(ranked);
            }
            return this.firstCoordinates(normalized).pipe(
              map((coords) =>
                coords
                  ? [
                      {
                        label: trimmed,
                        lat: coords.lat,
                        lon: coords.lon,
                        postcode: cpHint.length === 5 ? cpHint : undefined,
                      },
                    ]
                  : [],
              ),
            );
          }),
        );
      }),
    );
  }

  private rankPlaceSuggestionsByPostalHint(
    list: PlaceSuggestion[],
    cpHint: string,
  ): PlaceSuggestion[] {
    if (!cpHint || list.length === 0) {
      return list;
    }
    return [...list].sort((a, b) => {
      const aMatch = a.postcode === cpHint ? 1 : 0;
      const bMatch = b.postcode === cpHint ? 1 : 0;
      return bMatch - aMatch;
    });
  }

  private isMexico(p: Record<string, string | undefined>): boolean {
    const cc = (p['countrycode'] ?? '').trim().toUpperCase();
    if (cc === 'MX') {
      return true;
    }
    const country = (p['country'] ?? '').toLowerCase();
    return (
      country.includes('méxico') ||
      country.includes('mexico') ||
      country === 'mx'
    );
  }

  private toSuggestion(f: PhotonFeature): PlaceSuggestion {
    const [lon, lat] = f.geometry.coordinates;
    const p = f.properties;
    const postcodeRaw = (p['postcode'] ?? '').trim().replace(/\D/g, '');
    const settlementHint = (
      p['city'] ??
      p['town'] ??
      p['village'] ??
      p['district'] ??
      p['suburb'] ??
      ''
    ).trim();
    return {
      label: this.formatLabel(p),
      lat,
      lon,
      postcode: postcodeRaw.length === 5 ? postcodeRaw : undefined,
      settlementHint: settlementHint || undefined,
    };
  }

  private extractMexicanAdminFromReverseFeatures(
    mxFeatures: PhotonFeature[],
  ): PhotonMexicanAdminLabels | null {
    const feature = this.pickBestReverseDisplayFeature(mxFeatures);
    if (!feature) {
      return null;
    }
    let municipality = this.municipalityFromPhotonProperties(feature.properties);
    const state = (feature.properties['state'] ?? '').trim();
    if (!municipality) {
      for (const f of mxFeatures) {
        municipality = this.municipalityFromPhotonProperties(f.properties);
        if (municipality) {
          break;
        }
      }
    }
    if (!municipality && !state) {
      return null;
    }
    return { municipality, state };
  }

  /** Municipio OSM: en México suele venir en `county`, no en `city` (colonia). */
  private municipalityFromPhotonProperties(
    p: Record<string, string | undefined>,
  ): string {
    return (
      p['county'] ??
      p['municipality'] ??
      p['town'] ??
      p['city'] ??
      p['village'] ??
      ''
    )
      .trim();
  }

  private pickBestReverseDisplayFeature(
    mxFeatures: PhotonFeature[],
  ): PhotonFeature | undefined {
    if (mxFeatures.length === 0) {
      return undefined;
    }
    return [...mxFeatures].sort(
      (a, b) => this.reverseFeatureRank(a) - this.reverseFeatureRank(b),
    )[0];
  }

  private reverseFeatureRank(f: PhotonFeature): number {
    const p = f.properties;
    const osmKey = (p['osm_key'] ?? '').toLowerCase();
    const osmValue = (p['osm_value'] ?? '').toLowerCase();
    const type = (p['type'] ?? '').toLowerCase();
    const tag = osmKey === 'place' ? osmValue : type;
    let rank = 40;
    if (['suburb', 'neighbourhood', 'quarter', 'hamlet', 'village'].includes(tag)) {
      rank = 8;
    } else if (['city', 'town', 'municipality', 'locality'].includes(tag)) {
      rank = 14;
    } else if (['house', 'building', 'residential'].includes(tag)) {
      rank = 10;
    } else if (
      ['highway', 'street', 'road', 'primary', 'secondary', 'tertiary', 'trunk'].includes(
        tag,
      ) ||
      osmKey === 'highway'
    ) {
      rank = 90;
    }
    const cp = (p['postcode'] ?? '').replace(/\D/g, '');
    if (cp.length === 5) {
      rank -= 4;
    }
    return rank;
  }

  private collectPostcodeCandidates(mxFeatures: PhotonFeature[]): string[] {
    const byCp = new Map<string, number>();
    for (const f of mxFeatures) {
      const cp = (f.properties['postcode'] ?? '').replace(/\D/g, '').slice(0, 5);
      if (cp.length !== 5) {
        continue;
      }
      const rank = this.reverseFeatureRank(f);
      const prev = byCp.get(cp);
      if (prev === undefined || rank < prev) {
        byCp.set(cp, rank);
      }
    }
    return [...byCp.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([cp]) => cp);
  }

  private collectSettlementHintsFromFeatures(mxFeatures: PhotonFeature[]): string[] {
    const hints: string[] = [];
    const seen = new Set<string>();
    const sorted = [...mxFeatures].sort(
      (a, b) => this.reverseFeatureRank(a) - this.reverseFeatureRank(b),
    );
    for (const f of sorted) {
      for (const h of settlementHintsFromPhotonProperties(f.properties)) {
        const key = h
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        hints.push(h);
      }
    }
    return hints;
  }

  private looksLikeStreetName(name: string): boolean {
    const n = name.toLowerCase();
    return (
      n.includes('libramiento') ||
      n.includes('carretera') ||
      n.includes('boulevard') ||
      n.includes('blvd') ||
      n.includes('avenida') ||
      n.includes('calle ') ||
      n.startsWith('c. ')
    );
  }

  /** Etiqueta tipo «Tapeixtles, 28219 Manzanillo, Col.» para el dropdown. */
  private formatCoordinateHumanLabel(
    p: Record<string, string | undefined>,
    cp: string | undefined,
  ): string {
    const colonia = (
      settlementHintsFromPhotonProperties(p).find((h) => !this.looksLikeStreetName(h)) ??
      p['city'] ??
      p['town'] ??
      p['suburb'] ??
      p['village'] ??
      ''
    ).trim();
    const muni = this.municipalityFromPhotonProperties(p);
    const state = (p['state'] ?? '').trim().replace(/,?\s*méxico$/i, '');
    const stateShort = state.replace(/jalisco/i, 'Jal.').replace(/colima/i, 'Col.');
    const parts: string[] = [];
    if (colonia) {
      parts.push(colonia);
    }
    if (cp && muni) {
      parts.push(`${cp} ${muni}`);
    } else if (cp) {
      parts.push(cp);
    } else if (muni) {
      parts.push(muni);
    }
    const tail = stateShort || state;
    if (tail) {
      parts.push(tail.endsWith('.') ? tail : `${tail}.`);
    }
    return parts.join(', ') || this.formatLabel(p);
  }

  private formatLabel(p: Record<string, string | undefined>): string {
    const name = (p['name'] ?? '').trim();
    const street = (p['street'] ?? '').trim();
    const main = name || street;
    const city = (p['city'] ?? p['town'] ?? p['village'] ?? p['county'] ?? '').trim();
    const state = (p['state'] ?? '').trim();
    const country = (p['country'] ?? '').trim();

    const parts: string[] = [];
    if (main) {
      parts.push(main);
    }
    if (city && city !== main) {
      parts.push(city);
    }
    if (state && !parts.includes(state)) {
      parts.push(state);
    }
    if (country && !parts.includes(country)) {
      parts.push(country);
    }

    const joined = parts.join(', ');
    return joined || main || city || '—';
  }

  private static normMx(s: string): string {
    return s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private pickBestLatLonForSettlement(
    features: PhotonFeature[],
    hints: { state: string; municipality: string; settlement: string },
  ): LatLon | null {
    const stateH = PhotonPlaceSearchService.normMx(hints.state);
    const muniH = PhotonPlaceSearchService.normMx(hints.municipality);
    const asenH = PhotonPlaceSearchService.normMx(hints.settlement);

    let best: { score: number; lat: number; lon: number } | null = null;

    for (const f of features) {
      if (!this.isMexico(f.properties)) {
        continue;
      }
      const p = f.properties;
      const st = PhotonPlaceSearchService.normMx(p['state'] ?? '');
      const cityBlob = PhotonPlaceSearchService.normMx(
        [p['city'], p['town'], p['village'], p['county']].filter(Boolean).join(' '),
      );
      const nameBlob = PhotonPlaceSearchService.normMx(
        [p['name'], p['street']].filter(Boolean).join(' '),
      );

      let score = 0;
      if (
        stateH &&
        st &&
        (mexicanStateNamesEquivalent(hints.state, p['state'] ?? '') ||
          st.includes(stateH) ||
          stateH.includes(st))
      ) {
        score += 14;
      }
      if (muniH && cityBlob && (cityBlob.includes(muniH) || muniH.includes(cityBlob))) {
        score += 10;
      }
      if (asenH && nameBlob && (nameBlob.includes(asenH) || asenH.includes(nameBlob))) {
        score += 8;
      }

      const [featureLon, featureLat] = f.geometry.coordinates;
      if (!Number.isFinite(featureLat) || !Number.isFinite(featureLon)) {
        continue;
      }
      if (!best || score > best.score) {
        best = { score, lat: featureLat, lon: featureLon };
      }
    }

    if (best && best.score >= 12) {
      return { lat: best.lat, lon: best.lon };
    }

    if (stateH) {
      return null;
    }

    const fallback = features.find((x) => this.isMexico(x.properties));
    if (!fallback) {
      return null;
    }
    const [lon, lat] = fallback.geometry.coordinates;
    return { lat, lon };
  }
}