import {
  displayMexicanStateLabel,
  mexicanStateNamesEquivalent,
  mexicanStateSelectOptionsFromGeoFeatureNames,
  normalizeMexicanStateKey,
} from './mexico-state-display.util';

describe('mexico-state-display.util', () => {
  it('treats CDMX aliases as one state', () => {
    expect(normalizeMexicanStateKey('Distrito Federal')).toBe('ciudad de mexico');
    expect(normalizeMexicanStateKey('Ciudad de México')).toBe('ciudad de mexico');
    expect(mexicanStateNamesEquivalent('Distrito Federal', 'Ciudad de México')).toBe(
      true,
    );
  });

  it('shows Ciudad de México in UI for legacy geo name', () => {
    expect(displayMexicanStateLabel('Distrito Federal')).toBe('Ciudad de México');
    expect(displayMexicanStateLabel('Nuevo Leon')).toBe('Nuevo Leon');
  });

  it('builds state select options with canonical CDMX label/value', () => {
    const opts = mexicanStateSelectOptionsFromGeoFeatureNames([
      'Distrito Federal',
      'Jalisco',
    ]);
    const cdmx = opts.find((o) => o.label === 'Ciudad de México');
    expect(cdmx?.value).toBe('Ciudad de México');
    expect(
      opts.filter((o) => normalizeMexicanStateKey(o.label) === 'ciudad de mexico')
        .length,
    ).toBe(1);
  });
});