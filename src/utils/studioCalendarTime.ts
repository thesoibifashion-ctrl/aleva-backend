export function studioCalendarDateTime(date: string, time: string, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' });
  const offsetName = formatter.formatToParts(new Date(`${date}T12:00:00Z`)).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  if (offsetName === 'GMT' || offsetName === 'UTC') return `${date}T${time}:00Z`;
  const match = /^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(offsetName);
  if (!match) throw new Error(`Unable to determine timezone offset for ${timeZone}`);
  return `${date}T${time}:00${match[1]}${match[2]!.padStart(2, '0')}:${match[3] ?? '00'}`;
}
