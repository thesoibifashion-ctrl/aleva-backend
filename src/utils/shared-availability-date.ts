export function formatSharedAvailabilityDate(value: unknown): string {
  const isoDate = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new RangeError('Shared availability date must be serialized as YYYY-MM-DD');
  }
  return isoDate;
}
