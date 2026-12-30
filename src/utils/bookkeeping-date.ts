/** Validates a public YYYY-MM-DD date and returns its PostgreSQL-safe form. */
export function toPostgresDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1) return null;

  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;

  return value;
}

/** Normalizes a PostgreSQL DATE value without treating it as a timestamp. */
export function databaseDateToISO(value: Date | string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error('Invalid database date value');
    // node-postgres parses DATE values as local midnight Dates. Read their local
    // calendar components so the database day is not shifted by the timezone.
    return `${String(value.getFullYear()).padStart(4, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }

  const normalized = toPostgresDate(value);
  if (normalized) return normalized;
  throw new Error('Invalid database date value');
}

/** Date-only values are exposed by the Bookkeeping API as YYYY-MM-DD. */
export function formatBookkeepingDate(value: Date | string): string {
  return databaseDateToISO(value);
}
