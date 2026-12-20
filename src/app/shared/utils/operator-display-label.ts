/** Etiqueta corta en tablas: alias o primer nombre + primer apellido. */
export function formatOperatorFirstGivenNameAndPaternalSurname(
  fullName: string,
): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '';
  }
  if (parts.length === 1) {
    return parts[0]!;
  }
  if (parts.length === 2) {
    return `${parts[0]} ${parts[1]}`;
  }
  if (parts.length === 3) {
    return `${parts[0]} ${parts[1]}`;
  }
  return `${parts[0]} ${parts[2]}`;
}

export function resolveOperatorTableLabel(input: {
  name?: string;
  alias?: string;
}): string {
  const alias = input.alias?.trim();
  if (alias) {
    return alias;
  }
  const name = input.name?.trim();
  if (!name) {
    return '';
  }
  return formatOperatorFirstGivenNameAndPaternalSurname(name);
}