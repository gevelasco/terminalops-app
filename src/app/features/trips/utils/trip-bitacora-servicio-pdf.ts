import { jsPDF } from 'jspdf';
import { saveAs } from 'file-saver';
import type { Trip } from '@shared/models/logistics.models';
import {
  normalizeTripCargoCategory,
  tripCargoCategoryLabelMx,
} from '@shared/catalogs/trip-cargo-category-options';
import { tripOperatorDisplayName } from '@features/trips/utils/trip-display-labels';
import { localDateInputValue } from '@features/trips/utils/datetime-local';
import {
  tripArrivalIso,
  tripDepartureIso,
} from '@features/trips/utils/trip-schedule-accessors';
import { fleetBrandDisplayName } from '@shared/utils/fleet/fleet-brand-display';
import type { Unit } from '@shared/models/logistics.models';
import {
  letterheadLogoDrawMm,
  rasterizeLetterheadLogo,
} from '@features/clients/utils/destination-rate-quotation-pdf';

const FONT = 'helvetica';
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 7;
const HEADER_TO_DAY_GRID_GAP_MM = 6;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const HEADER_BG: [number, number, number] = [184, 212, 232];
const INK: [number, number, number] = [25, 35, 45];
const LINE: [number, number, number] = [100, 110, 120];

const DAY_ACTIVITY_ROWS = [
  'CONDUCIENDO',
  'PAUSA',
  'ACTIVIDADES AUXILIARES',
  'CASOS DE EXCEPCIÓN',
  'DESCANSO',
] as const;

const BITACORA_EXCEPTION_CASES = [
  'Percance Vial (accidente)',
  'Averia del vehiculo',
  'Bloqueo carretero',
  'Eventos climatologicos',
] as const;

const BITACORA_AUXILIARY_ACTIVITIES = [
  'Carga o descarga',
  'Limpieza y mantenimiento tecnico unidad',
  'Operativos y/o Retenes (P.F, PGR, SEDENA, etc.)',
  'Carga de combustible',
] as const;

const BITACORA_LOGO_MAX_W_MM = 44;
const BITACORA_LOGO_MAX_H_MM = 21;
/** Espacio superior fijo (logo + separación), con o sin imagen adjunta. */
const BITACORA_LOGO_BAND_H_MM = BITACORA_LOGO_MAX_H_MM + 3;
const BITACORA_PAGE_TOP_Y = 6;
const BITACORA_SERVICE_DAY_COUNT = 5;

export type TripBitacoraServicioPdfInput = {
  /** Logo de empresa (misma data URL que el sidemenu / sesión). */
  companyLogoDataUrl?: string | null;
  maneuverCode: string;
  calendarDate: Date;
  modalidad: string;
  marca: string;
  unitYear: string;
  unitVersion: string;
  plates: string;
  operatorName: string;
  licenseNumber: string;
  licenseExpires: string;
  origin: string;
  destination: string;
  departureAt: string;
  arrivalAt: string;
  merchandiseType: string;
  containerIdentification: string;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatBitacoraDateTime(iso: string | null | undefined): string {
  const raw = iso?.trim();
  if (!raw) {
    return '';
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function titleCaseWord(word: string): string {
  const t = word.trim();
  if (!t) {
    return '';
  }
  if (t.length <= 3 && t === t.toUpperCase()) {
    return t;
  }
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

/** Etiqueta «Municipio, Estado» desde `originCityMunicipality` / `destinationCityMunicipality`. */
export function bitacoraRouteMunicipalityState(
  trip: Pick<Trip, 'originCityMunicipality' | 'destinationCityMunicipality'>,
  end: 'origin' | 'destination',
): string {
  const raw =
    end === 'origin'
      ? trip.originCityMunicipality?.trim()
      : trip.destinationCityMunicipality?.trim();
  if (!raw) {
    return '';
  }
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    return '';
  }
  if (parts.length === 1) {
    return titleCaseWord(parts[0]!);
  }
  const city = parts
    .slice(0, -1)
    .join(', ')
    .split(/\s+/)
    .map(titleCaseWord)
    .join(' ');
  const state = titleCaseWord(parts[parts.length - 1]!);
  return `${city}, ${state}`;
}

/** @deprecated Usar {@link bitacoraRouteMunicipalityState}; se mantiene para pruebas. */
export function shortenBitacoraRouteLabel(label: string): string {
  let t = label.trim();
  if (!t || t === '—') {
    return '';
  }
  t = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const comma = t.indexOf(',');
  if (comma >= 0) {
    const city = t.slice(0, comma).trim();
    const state = t.slice(comma + 1).trim().split(/\s+/)[0] ?? '';
    return state ? `${titleCaseWord(city)}, ${titleCaseWord(state)}` : titleCaseWord(city);
  }
  return titleCaseWord(t);
}

function resolveUnitVersionLabel(unit: Unit | null | undefined): string {
  const version = unit?.fleetMeta?.trailerVersion?.trim();
  return version ? version.toUpperCase() : '';
}

/** Día / mes / año calendario de la salida operativa (zona local). */
export function bitacoraCalendarDateFromDeparture(trip: Trip): Date {
  const iso =
    tripDepartureIso(trip) ?? trip.plannedDepartureAt?.trim() ?? trip.createdAt?.trim();
  if (!iso) {
    return new Date();
  }
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    return new Date();
  }
  const ymd = localDateInputValue(instant);
  const [y, m, day] = ymd.split('-').map((part) => parseInt(part, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(day)) {
    return instant;
  }
  return new Date(y, m - 1, day);
}

function resolveUnitBrandName(
  unit: Unit | null | undefined,
  operationalCode: string,
): string {
  if (unit) {
    return fleetBrandDisplayName({
      trailerBrandName: unit.fleetMeta?.trailerBrandName,
      trailerBrandAbbr: unit.trailerBrandAbbr,
    });
  }
  const abbr = operationalCode.split('-')[0]?.trim();
  return abbr ?? '';
}

function resolveUnitYear(
  unit: Unit | null | undefined,
  operationalCode: string,
): string {
  const fromUnit = unit?.trailerYear?.trim();
  if (fromUnit) {
    return fromUnit;
  }
  const parts = operationalCode.split('-').map((p) => p.trim());
  if (parts.length >= 2 && /^\d{4}$/.test(parts[1]!)) {
    return parts[1]!;
  }
  return '';
}

function formatBitacoraLicenseExpires(iso: string | null | undefined): string {
  const t = iso?.trim();
  if (!t) {
    return '';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, m, d] = t.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(`${t}T12:00:00`);
  if (Number.isNaN(d.getTime())) {
    return t;
  }
  const ymd = localDateInputValue(d);
  const [y, m, day] = ymd.split('-');
  return `${day}/${m}/${y}`;
}

function containerNumbersFromTrip(trip: Trip): string[] {
  const fromSlots = (trip.containers ?? [])
    .map((c) => String(c.containerNumber ?? '').trim().toUpperCase())
    .filter(Boolean);
  if (fromSlots.length > 0) {
    return fromSlots;
  }
  const single = trip.containerNumber?.trim().toUpperCase();
  return single ? [single] : [];
}

export function buildTripBitacoraMerchandiseLabel(trip: Trip): {
  merchandiseType: string;
  containerNumbers: string;
} {
  const category = normalizeTripCargoCategory(trip.cargoCategory);
  const base = tripCargoCategoryLabelMx(category);
  const numbers = containerNumbersFromTrip(trip);
  const isContainer =
    category === 'contenedor' ||
    (trip.containerType && trip.containerType !== 'na') ||
    numbers.length > 0;

  if (!isContainer) {
    return { merchandiseType: base.toUpperCase(), containerNumbers: '' };
  }

  return {
    merchandiseType: base.toUpperCase(),
    containerNumbers: numbers.join(' / '),
  };
}

export function buildTripBitacoraServicioPdfInput(
  trip: Trip,
  unit?: Unit | null,
): TripBitacoraServicioPdfInput {
  const calendarDate = bitacoraCalendarDateFromDeparture(trip);

  const operational = trip.unitOperationalCode?.trim() ?? '';
  const { merchandiseType, containerNumbers } = buildTripBitacoraMerchandiseLabel(trip);
  const arrivalIso =
    tripArrivalIso(trip) ?? trip.plannedArrivalAt?.trim() ?? null;

  const modalidad =
    trip.operationConfigurationName?.trim() ||
    trip.operationType?.trim() ||
    '';

  const isContainerCargo = Boolean(containerNumbers.trim());

  return {
    maneuverCode: trip.maneuverCode?.trim() || trip.id,
    calendarDate,
    modalidad: modalidad.toUpperCase(),
    marca: resolveUnitBrandName(unit, operational),
    unitYear: resolveUnitYear(unit, operational),
    unitVersion: resolveUnitVersionLabel(unit),
    plates: trip.unitPlate?.trim().toUpperCase() || '',
    operatorName: tripOperatorDisplayName(trip).toUpperCase(),
    licenseNumber: (trip.operatorLicenseNumber?.trim() ?? '').toUpperCase(),
    licenseExpires: formatBitacoraLicenseExpires(trip.operatorLicenseExpiresOn),
    origin: bitacoraRouteMunicipalityState(trip, 'origin'),
    destination: bitacoraRouteMunicipalityState(trip, 'destination'),
    departureAt: formatBitacoraDateTime(
      tripDepartureIso(trip) ?? trip.plannedDepartureAt ?? null,
    ),
    arrivalAt: formatBitacoraDateTime(arrivalIso),
    merchandiseType,
    containerIdentification: isContainerCargo ? containerNumbers : '',
  };
}

type Rect = { x: number; y: number; w: number; h: number };

function setInk(doc: jsPDF, bold = false): void {
  doc.setFont(FONT, bold ? 'bold' : 'normal');
  doc.setTextColor(INK[0], INK[1], INK[2]);
}

function strokeRect(doc: jsPDF, r: Rect): void {
  doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
  doc.setLineWidth(0.15);
  doc.rect(r.x, r.y, r.w, r.h, 'S');
}

function fillHeaderRect(doc: jsPDF, r: Rect): void {
  doc.setFillColor(HEADER_BG[0], HEADER_BG[1], HEADER_BG[2]);
  doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
  doc.setLineWidth(0.15);
  doc.rect(r.x, r.y, r.w, r.h, 'FD');
}

function labelCell(
  doc: jsPDF,
  r: Rect,
  text: string,
  size = 7.2,
  align: 'left' | 'center' = 'center',
): void {
  fillHeaderRect(doc, r);
  setInk(doc, true);
  doc.setFontSize(size);
  const tw = doc.getTextWidth(text);
  const x =
    align === 'center'
      ? r.x + Math.max(1, (r.w - tw) / 2)
      : r.x + 1.2;
  doc.text(text, x, r.y + r.h * 0.68);
}

function valueCell(
  doc: jsPDF,
  r: Rect,
  text: string,
  size = 8,
  bold = false,
): void {
  strokeRect(doc, r);
  const raw = text.trim();
  if (!raw) {
    return;
  }
  setInk(doc, bold);
  doc.setFontSize(size);
  const lines = raw.split('\n').map((line) => {
    const clipped = line.length > 64 ? `${line.slice(0, 61)}…` : line;
    const maxW = r.w - 2;
    let out = clipped;
    while (out.length > 1 && doc.getTextWidth(out) > maxW) {
      out = out.slice(0, -1);
    }
    return out;
  });
  doc.text(lines, r.x + 1.2, r.y + r.h * 0.55);
}

function drawLabeledValueRow(
  doc: jsPDF,
  y: number,
  segments: readonly { w: number; label?: string; value?: string }[],
): number {
  const rh = 5.2;
  let cx = MARGIN_X;
  for (const seg of segments) {
    const r: Rect = { x: cx, y, w: seg.w, h: rh };
    if (seg.label) {
      labelCell(doc, r, seg.label, 7.2, 'left');
    } else {
      valueCell(doc, r, seg.value ?? '', 8);
    }
    cx += seg.w;
  }
  return y + rh;
}

function drawCompanyLogoPlaceholder(doc: jsPDF, y0: number): void {
  strokeRect(doc, {
    x: MARGIN_X,
    y: y0,
    w: BITACORA_LOGO_MAX_W_MM,
    h: BITACORA_LOGO_MAX_H_MM,
  });
}

async function drawCompanyLogoBand(
  doc: jsPDF,
  logoDataUrl: string | null | undefined,
  y0: number,
): Promise<number> {
  const logo = logoDataUrl?.trim() ?? '';
  if (!logo.startsWith('data:image/')) {
    drawCompanyLogoPlaceholder(doc, y0);
    return y0 + BITACORA_LOGO_BAND_H_MM;
  }
  const raster = await rasterizeLetterheadLogo(logo);
  if (!raster) {
    drawCompanyLogoPlaceholder(doc, y0);
    return y0 + BITACORA_LOGO_BAND_H_MM;
  }
  const { widthMm, heightMm } = letterheadLogoDrawMm(
    raster.width,
    raster.height,
    BITACORA_LOGO_MAX_W_MM,
    BITACORA_LOGO_MAX_H_MM,
  );
  const logoY = y0 + Math.max(0, (BITACORA_LOGO_MAX_H_MM - heightMm) / 2);
  try {
    doc.addImage(raster.dataUrl, raster.format, MARGIN_X, logoY, widthMm, heightMm);
  } catch {
    drawCompanyLogoPlaceholder(doc, y0);
  }
  return y0 + BITACORA_LOGO_BAND_H_MM;
}

function drawBitacoraTitle(doc: jsPDF, bandTop: number): void {
  setInk(doc, true);
  doc.setFontSize(12);
  const title = 'BITÁCORA DE HORAS DE SERVICIO';
  const titleY = bandTop + BITACORA_LOGO_BAND_H_MM * 0.52;
  doc.text(title, PAGE_W / 2, titleY, { align: 'center' });
}

function drawHeaderSection(doc: jsPDF, input: TripBitacoraServicioPdfInput, y0: number): number {
  const x = MARGIN_X;
  const d = input.calendarDate;
  let y = y0;

  const rh = 5.2;
  const w = CONTENT_W;
  const wManLbl = w * 0.12;
  const wManVal = w * 0.2;
  const wFechaLbl = w * 0.1;
  const wDiaLbl = w * 0.07;
  const wDiaVal = w * 0.06;
  const wMesLbl = w * 0.07;
  const wMesVal = w * 0.06;
  const wAnioLbl = w * 0.07;
  const wAnioVal = w - (wManLbl + wManVal + wFechaLbl + wDiaLbl + wDiaVal + wMesLbl + wMesVal + wAnioLbl);

  y = drawLabeledValueRow(doc, y, [
    { w: wManLbl, label: 'Maniobra:' },
    { w: wManVal, value: input.maneuverCode },
    { w: wFechaLbl, label: 'FECHA:' },
    { w: wDiaLbl, label: 'DÍA:' },
    { w: wDiaVal, value: String(d.getDate()) },
    { w: wMesLbl, label: 'MES:' },
    { w: wMesVal, value: pad2(d.getMonth() + 1) },
    { w: wAnioLbl, label: 'AÑO:' },
    { w: wAnioVal, value: String(d.getFullYear()) },
  ]);

  const cw = CONTENT_W / 5;
  const vehHeaders = ['MODALIDAD', 'MARCA', 'AÑO', 'VERSIÓN', 'PLACAS No.'];
  const vehValues = [
    input.modalidad,
    input.marca,
    input.unitYear,
    input.unitVersion,
    input.plates,
  ];
  for (let i = 0; i < 5; i += 1) {
    labelCell(doc, { x: x + cw * i, y, w: cw, h: rh }, vehHeaders[i]!);
  }
  y += rh;
  for (let i = 0; i < 5; i += 1) {
    valueCell(doc, { x: x + cw * i, y, w: cw, h: rh }, vehValues[i]!, 8);
  }
  y += rh;

  const cOp = CONTENT_W / 3;
  for (let i = 0; i < 3; i += 1) {
    const labels = ['NOMBRE DEL CONDUCTOR', 'LICENCIA No.', 'VIGENCIA:'];
    labelCell(doc, { x: x + cOp * i, y, w: cOp, h: rh }, labels[i]!, 7, 'left');
  }
  y += rh;
  valueCell(doc, { x, y, w: cOp, h: rh }, input.operatorName, 8);
  valueCell(doc, { x: x + cOp, y, w: cOp, h: rh }, input.licenseNumber, 8);
  valueCell(doc, { x: x + cOp * 2, y, w: cOp, h: rh }, input.licenseExpires, 8);
  y += rh;

  const cRoute = CONTENT_W / 3;
  const routeHeaders = ['ORIGEN', 'PUNTOS INTERMEDIOS', 'DESTINO'];
  for (let i = 0; i < 3; i += 1) {
    labelCell(doc, { x: x + cRoute * i, y, w: cRoute, h: rh }, routeHeaders[i]!, 7.2);
  }
  y += rh;
  valueCell(doc, { x, y, w: cRoute, h: rh }, input.origin, 8);
  valueCell(doc, { x: x + cRoute, y, w: cRoute, h: rh }, '', 8);
  valueCell(doc, { x: x + cRoute * 2, y, w: cRoute, h: rh }, input.destination, 8);
  y += rh;

  const c4 = CONTENT_W / 4;
  const schedHeaders = ['SALIDA', 'LLEGADA', 'TIPO DE MERCANCIA', 'IDENTIFICACIÓN'];
  for (let i = 0; i < 4; i += 1) {
    labelCell(doc, { x: x + c4 * i, y, w: c4, h: rh }, schedHeaders[i]!, 7);
  }
  y += rh;
  valueCell(doc, { x, y, w: c4, h: rh }, input.departureAt, 7.5, true);
  valueCell(doc, { x: x + c4, y, w: c4, h: rh }, input.arrivalAt, 7.5, true);
  valueCell(doc, { x: x + c4 * 2, y, w: c4, h: rh }, input.merchandiseType, 8);
  valueCell(doc, { x: x + c4 * 3, y, w: c4, h: rh }, input.containerIdentification, 8);
  y += rh + 3;

  return y;
}

function drawDayBlock(doc: jsPDF, day: number, y0: number, gridW: number): number {
  const x = MARGIN_X;
  const labelW = 30;
  const dataW = gridW - labelW;
  const hourCols = 25;
  const hourW = dataW / hourCols;
  const rowH = 4.15;
  let y = y0;

  labelCell(doc, { x, y, w: gridW, h: 4.5 }, `DÍA ${day}`, 8);
  y += 4.5;

  fillHeaderRect(doc, { x, y, w: labelW, h: rowH });
  setInk(doc, true);
  doc.setFontSize(7);
  doc.text('HORAS', x + 4, y + rowH * 0.7);
  for (let h = 0; h < 24; h += 1) {
    const hx = x + labelW + hourW * h;
    labelCell(doc, { x: hx, y, w: hourW, h: rowH }, String(h + 1), 6.2);
  }
  labelCell(doc, { x: x + labelW + hourW * 24, y, w: hourW, h: rowH }, 'TOTAL', 6);
  y += rowH;

  for (const activity of DAY_ACTIVITY_ROWS) {
    labelCell(doc, { x, y, w: labelW, h: rowH }, activity, 5.6, 'left');
    for (let c = 0; c < hourCols; c += 1) {
      strokeRect(doc, {
        x: x + labelW + hourW * c,
        y,
        w: hourW,
        h: rowH,
      });
    }
    y += rowH;
  }

  return y + 1.2;
}

function checklistLabelCell(
  doc: jsPDF,
  r: Rect,
  text: string,
  size = 7,
): void {
  strokeRect(doc, r);
  const raw = text.trim();
  if (!raw) {
    return;
  }
  setInk(doc, false);
  doc.setFontSize(size);
  const maxW = r.w - 2;
  let out = raw;
  while (out.length > 1 && doc.getTextWidth(out) > maxW) {
    out = out.slice(0, -1);
  }
  doc.text(out, r.x + 1.2, r.y + r.h * 0.62);
}

function drawBitacoraExceptionAuxiliaryFooter(doc: jsPDF, y0: number): number {
  const x = MARGIN_X;
  const halfW = CONTENT_W / 2;
  const checkW = 8;
  const headerH = 5.2;
  const rowH = 5.5;
  const rowCount = BITACORA_EXCEPTION_CASES.length;

  labelCell(
    doc,
    { x, y: y0, w: halfW, h: headerH },
    'CASOS DE EXCEPCION',
    7.8,
  );
  labelCell(
    doc,
    { x: x + halfW, y: y0, w: halfW, h: headerH },
    'ACTIVIDADES AUXILIARES',
    7.5,
  );

  let y = y0 + headerH;
  for (let i = 0; i < rowCount; i += 1) {
    const leftLabel = BITACORA_EXCEPTION_CASES[i] ?? '';
    const rightLabel = BITACORA_AUXILIARY_ACTIVITIES[i] ?? '';
    checklistLabelCell(doc, { x, y, w: halfW - checkW, h: rowH }, leftLabel);
    strokeRect(doc, { x: x + halfW - checkW, y, w: checkW, h: rowH });
    checklistLabelCell(doc, { x: x + halfW, y, w: halfW - checkW, h: rowH }, rightLabel);
    strokeRect(doc, { x: x + CONTENT_W - checkW, y, w: checkW, h: rowH });
    y += rowH;
  }

  return y + 2;
}

function formatBitacoraIssuedAt(date: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function drawIssuedAtFootnote(doc: jsPDF, issuedAt: Date): void {
  const label = `Fecha de emisión: ${formatBitacoraIssuedAt(issuedAt)}`;
  setInk(doc, false);
  doc.setFontSize(8);
  doc.text(label, MARGIN_X, PAGE_H - 6);
}

async function renderBitacoraPdf(
  doc: jsPDF,
  input: TripBitacoraServicioPdfInput,
): Promise<void> {
  const gridW = CONTENT_W;
  drawBitacoraTitle(doc, BITACORA_PAGE_TOP_Y);
  let y = BITACORA_PAGE_TOP_Y;
  y = await drawCompanyLogoBand(doc, input.companyLogoDataUrl, y);
  y = drawHeaderSection(doc, input, y);
  y += HEADER_TO_DAY_GRID_GAP_MM;

  for (let day = 1; day <= BITACORA_SERVICE_DAY_COUNT; day += 1) {
    y = drawDayBlock(doc, day, y, gridW);
  }

  drawBitacoraExceptionAuxiliaryFooter(doc, y);
  drawIssuedAtFootnote(doc, new Date());
}

export async function downloadTripBitacoraServicioPdf(
  input: TripBitacoraServicioPdfInput,
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await renderBitacoraPdf(doc, input);

  const d = input.calendarDate;
  const safeCode =
    input.maneuverCode
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\w-]+/g, '_')
      .replace(/^_|_$/g, '') || 'maniobra';
  const stamp = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const fileName = `bitacora_servicio_${safeCode}_${stamp}.pdf`;
  saveAs(doc.output('blob'), fileName);
}