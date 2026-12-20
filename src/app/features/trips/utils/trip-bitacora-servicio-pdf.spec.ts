import type { Trip, Unit } from '@shared/models/logistics.models';
import {
  bitacoraCalendarDateFromDeparture,
  bitacoraRouteMunicipalityState,
  buildTripBitacoraMerchandiseLabel,
  buildTripBitacoraServicioPdfInput,
  shortenBitacoraRouteLabel,
} from './trip-bitacora-servicio-pdf';

describe('trip-bitacora-servicio-pdf', () => {
  const baseTrip = {
    id: '1',
    maneuverCode: 'AFTD-713',
    clientName: 'Cliente',
    clientId: 'c1',
    unitId: 'u1',
    operatorId: 'o1',
    operatorName: 'José Conductor',
    unitPlate: '98BL2L',
    unitOperationalCode: 'FRE-2012-98BL2L',
    operatorLicenseNumber: 'SLP0017953',
    operatorLicenseExpiresOn: '2027-06-15',
    status: 'in_transit',
    createdAt: '2026-06-01T12:00:00.000Z',
    plannedDepartureAt: '2026-06-06T08:30:00.000Z',
    plannedArrivalAt: '2026-06-06T18:00:00.000Z',
    plannedCompletionAt: '2026-06-06T20:00:00.000Z',
    operationType: 'sencillo',
    operationConfigurationName: 'Sencillo',
    loadType: 'lleno',
    cargoCategory: 'contenedor',
    containerType: '40hc',
    containerNumber: 'HLBU1869605',
    approximateWeightTons: '20',
    equipment: [],
    departureAt: null,
    arrivedAt: null,
    returnAt: null,
    creditDays: 0,
    hasIncident: false,
    originCityMunicipality: 'Manzanillo, Colima',
    destinationCityMunicipality: 'Monterrey, Nuevo León',
  } as Trip;

  const sampleUnit = {
    id: 'u1',
    plate: '98BL2L',
    capacityKg: 1,
    status: 'available',
    trailerBrandAbbr: 'FRE',
    trailerYear: '2012',
    fleetMeta: { trailerBrandName: 'Freightliner', trailerVersion: 'Cascadia' },
    transportType: 'tractocamion',
  } as Unit;

  it('builds merchandise with container number for contenedor cargo', () => {
    const { merchandiseType, containerNumbers } = buildTripBitacoraMerchandiseLabel(baseTrip);
    expect(merchandiseType).toBe('CONTENEDOR');
    expect(containerNumbers).toContain('HLBU1869605');
  });

  it('uses municipality and state for route labels', () => {
    expect(bitacoraRouteMunicipalityState(baseTrip, 'origin')).toBe('Manzanillo, Colima');
    expect(bitacoraRouteMunicipalityState(baseTrip, 'destination')).toBe(
      'Monterrey, Nuevo León',
    );
  });

  it('shortens legacy endpoint strings', () => {
    expect(shortenBitacoraRouteLabel('(Sector 4) Manzanillo, Colima (CP 28219)')).toBe(
      'Manzanillo, Colima',
    );
  });

  it('maps trip fields into pdf input with full unit brand', () => {
    const input = buildTripBitacoraServicioPdfInput(baseTrip, sampleUnit);
    expect(input.maneuverCode).toBe('AFTD-713');
    expect(input.plates).toBe('98BL2L');
    expect(input.modalidad).toBe('SENCILLO');
    expect(input.marca).toBe('Freightliner');
    expect(input.unitYear).toBe('2012');
    expect(input.unitVersion).toBe('CASCADIA');
    expect(input.origin).toBe('Manzanillo, Colima');
    expect(input.destination).toBe('Monterrey, Nuevo León');
    expect(input.containerIdentification).toContain('HLBU1869605');
    expect(input.departureAt).toMatch(/\d/);
  });

  it('uses departure calendar day for FECHA row', () => {
    const cal = bitacoraCalendarDateFromDeparture(baseTrip);
    expect(cal.getDate()).toBe(6);
    expect(cal.getMonth()).toBe(5);
    expect(cal.getFullYear()).toBe(2026);
  });
});