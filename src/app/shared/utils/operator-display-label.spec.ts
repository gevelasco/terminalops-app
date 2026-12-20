import {
  formatOperatorFirstGivenNameAndPaternalSurname,
  resolveOperatorTableLabel,
} from './operator-display-label';

describe('operator-display-label', () => {
  it('uses alias when present', () => {
    expect(
      resolveOperatorTableLabel({
        alias: 'JI',
        name: 'Julio Ismael Flores Leal',
      }),
    ).toBe('JI');
  });

  it('shortens legal name for table fallback', () => {
    expect(
      resolveOperatorTableLabel({ name: 'Julio Ismael Flores Leal' }),
    ).toBe('Julio Flores');
  });

  it('handles two-part names', () => {
    expect(formatOperatorFirstGivenNameAndPaternalSurname('Juan Pérez')).toBe(
      'Juan Pérez',
    );
  });
});