import {
  normalizeTripContainerType,
  tripContainerTypeLabelMx,
} from './trip-container-type-options';

describe('normalizeTripContainerType', () => {
  it('maps 20ST pedimento code to 20dc', () => {
    expect(normalizeTripContainerType('20ST')).toBe('20dc');
  });

  it('preserves open top and reefer', () => {
    expect(normalizeTripContainerType('40OT')).toBe('40ot');
    expect(normalizeTripContainerType('20rf')).toBe('20rf');
  });
});

describe('tripContainerTypeLabelMx', () => {
  it('describes reefer equipment', () => {
    expect(tripContainerTypeLabelMx('40rf')).toContain('reefer');
  });
});