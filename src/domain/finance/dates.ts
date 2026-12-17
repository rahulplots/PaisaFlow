/**
 * Timezone-safe calendar date helpers for financial boundaries.
 *
 * Financial records use calendar `YYYY-MM-DD` dates in the user's configured IANA timezone
 * (default: Asia/Kolkata) so midnight timestamps never shift dates across UTC boundaries.
 */

export type WeekStartDay =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

const DAY_INDEX: Record<WeekStartDay, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a string is a real YYYY-MM-DD calendar date.
 */
export function isValidIsoDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Formats a Date into a human-friendly calendar string (e.g. "Thu, 17 Dec 2026")
 * in the user's configured IANA timezone (default Asia/Kolkata).
 */
export function formatTodayDisplay(date: Date = new Date(), timeZone = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Formats a Date into YYYY-MM-DD in the given IANA timezone (default Asia/Kolkata).
 */
export function getLocalDateString(date: Date = new Date(), timeZone = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Unable to resolve date in timezone ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes either a plain YYYY-MM-DD string or an ISO-8601 timestamp into YYYY-MM-DD
 * within the specified user timezone.
 */
export function normalizeDateInTimezone(value: string, timeZone = 'Asia/Kolkata'): string {
  const trimmed = value.trim();
  if (DATE_PATTERN.test(trimmed)) {
    if (!isValidIsoDate(trimmed)) {
      throw new Error(`Invalid calendar date: ${trimmed}`);
    }
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid timestamp: ${value}`);
  }
  return getLocalDateString(parsed, timeZone);
}

/**
 * Inclusive calendar date range check: startDate <= dateStr <= endDate.
 */
export function isDateInRange(dateStr: string, startDate: string, endDate: string): boolean {
  if (!isValidIsoDate(dateStr) || !isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    throw new Error('Invalid date provided to isDateInRange');
  }
  return dateStr >= startDate && dateStr <= endDate;
}

/**
 * Shifts a YYYY-MM-DD calendar date by `deltaDays` using pure UTC calendar math.
 */
export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  if (!isValidIsoDate(dateStr)) {
    throw new Error(`Invalid calendar date: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns inclusive [start, end] YYYY-MM-DD dates for the week containing `anchorDateStr`.
 */
export function getWeekBounds(
  anchorDateStr: string,
  weekStartDay: WeekStartDay = 'monday'
): { start: string; end: string } {
  if (!isValidIsoDate(anchorDateStr)) {
    throw new Error(`Invalid anchor date: ${anchorDateStr}`);
  }
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const targetStart = DAY_INDEX[weekStartDay];
  const offset = (utcDay - targetStart + 7) % 7;

  const start = addDaysToIsoDate(anchorDateStr, -offset);
  const end = addDaysToIsoDate(start, 6);
  return { start, end };
}

/**
 * Returns inclusive [start, end] YYYY-MM-DD dates for the calendar month containing `anchorDateStr`.
 */
export function getMonthBounds(anchorDateStr: string): { start: string; end: string } {
  if (!isValidIsoDate(anchorDateStr)) {
    throw new Error(`Invalid anchor date: ${anchorDateStr}`);
  }
  const [y, m] = anchorDateStr.split('-').map(Number);
  const start = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

/**
 * Returns inclusive [start, end] YYYY-MM-DD dates for the calendar year containing `anchorDateStr`.
 */
export function getYearBounds(anchorDateStr: string): { start: string; end: string } {
  if (!isValidIsoDate(anchorDateStr)) {
    throw new Error(`Invalid anchor date: ${anchorDateStr}`);
  }
  const year = anchorDateStr.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}
