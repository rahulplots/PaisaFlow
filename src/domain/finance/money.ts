/**
 * Integer-paise monetary utilities for PaisaFlow.
 *
 * Financial correctness rule:
 * All monetary arithmetic uses safe integers in paise (100 paise = ₹1.00).
 * Floating-point numbers are never used in ledger calculations.
 */

export const PAISE_PER_INR = 100;

/**
 * Validates that a value is a finite safe integer representing paise.
 *
 * @param paise - Monetary amount in integer paise.
 * @param label - Descriptive label for error messages.
 * @returns The validated integer paise value.
 */
export function assertSafePaise(paise: number, label = 'amount'): number {
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`Invalid ${label}: expected safe integer paise, received ${String(paise)}`);
  }
  return paise;
}

/**
 * Parses an INR string or numeric value into exact integer paise without float multiplication drift.
 * Accepts up to 2 decimal places (e.g. "1234.56" -> 123456, "100.5" -> 10050, "700" -> 70000).
 *
 * @param input - INR value as string or number.
 * @param options - Optional flags for allowing negative or zero values.
 * @returns Exact integer paise.
 */
export function parseInrToPaise(
  input: string | number,
  options: { allowNegative?: boolean; allowZero?: boolean } = {}
): number {
  const { allowNegative = false, allowZero = true } = options;
  const raw = typeof input === 'number' ? String(input) : input;
  const normalized = raw.trim().replace(/,/g, '').replace(/^₹\s*/, '');

  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error(`Invalid INR amount "${raw}". Enter a valid number with up to 2 decimal places.`);
  }

  const isNegative = normalized.startsWith('-');
  if (isNegative && !allowNegative) {
    throw new Error(`Amount "${raw}" cannot be negative.`);
  }

  const unsigned = normalized.replace(/^[+-]/, '');
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');

  const wholeBig = BigInt(wholePart) * 100n;
  const fracBig = BigInt(paddedFrac);
  const combined = isNegative ? -(wholeBig + fracBig) : wholeBig + fracBig;

  if (combined > BigInt(Number.MAX_SAFE_INTEGER) || combined < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error(`Amount "${raw}" exceeds safe integer precision.`);
  }

  const paise = Number(combined);
  if (!allowZero && paise === 0) {
    throw new Error('Amount must be greater than zero.');
  }

  return paise;
}

/**
 * Safely adds multiple integer-paise amounts.
 */
export function addPaise(...amounts: number[]): number {
  let total = 0n;
  for (const amount of amounts) {
    assertSafePaise(amount, 'addend');
    total += BigInt(amount);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Sum exceeds safe integer paise range.');
  }
  return Number(total);
}

/**
 * Safely subtracts `subtrahend` from `minuend` in integer paise.
 */
export function subtractPaise(minuend: number, subtrahend: number): number {
  assertSafePaise(minuend, 'minuend');
  assertSafePaise(subtrahend, 'subtrahend');
  const diff = BigInt(minuend) - BigInt(subtrahend);
  if (diff > BigInt(Number.MAX_SAFE_INTEGER) || diff < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Difference exceeds safe integer paise range.');
  }
  return Number(diff);
}

/**
 * Computes `basePaise * bps / 10000` using BigInt arithmetic and HALF_UP rounding.
 * Used for TDS and percentage calculations without floating-point inaccuracy.
 *
 * @param basePaise - Base monetary amount in integer paise (must be >= 0).
 * @param bps - Basis points (e.g., 100 bps = 1.00%, 250 bps = 2.50%).
 * @returns Rounded integer paise.
 */
export function bpsOfPaise(basePaise: number, bps: number): number {
  assertSafePaise(basePaise, 'basePaise');
  if (!Number.isInteger(bps) || bps < 0) {
    throw new Error(`Invalid basis points: ${bps}`);
  }
  if (basePaise < 0) {
    throw new Error('Base amount for basis-points calculation cannot be negative.');
  }
  if (basePaise === 0 || bps === 0) return 0;

  const numerator = BigInt(basePaise) * BigInt(bps) + 5000n;
  const result = numerator / 10000n;
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Basis-points result exceeds safe integer range.');
  }
  return Number(result);
}

/**
 * Converts integer paise to a numeric rupee value strictly for charting libraries or CSV numeric columns.
 * Never use the output for further arithmetic.
 */
export function paiseToInrNumber(paise: number): number {
  assertSafePaise(paise, 'paise');
  return paise / PAISE_PER_INR;
}

export interface FormatInrOptions {
  showPaise?: boolean;
  format?: 'indian_grouped' | 'standard';
  signDisplay?: 'auto' | 'always' | 'never';
}

/**
 * Formats integer paise into a human-readable INR currency string (e.g., ₹1,23,456.78).
 * Formats integer and fractional parts separately to guarantee exactness.
 */
export function formatInr(paise: number, options: FormatInrOptions = {}): string {
  assertSafePaise(paise, 'paise');
  const { showPaise = true, format = 'indian_grouped', signDisplay = 'auto' } = options;

  const isNegative = paise < 0;
  const absBig = BigInt(Math.abs(paise));
  const roundedPaise = showPaise ? absBig : ((absBig + 50n) / 100n) * 100n;
  const whole = roundedPaise / 100n;
  const frac = Number(roundedPaise % 100n)
    .toString()
    .padStart(2, '0');

  const locale = format === 'indian_grouped' ? 'en-IN' : 'en-US';
  const groupedWhole = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(whole);

  const amountBody = showPaise ? `₹${groupedWhole}.${frac}` : `₹${groupedWhole}`;

  if (isNegative && signDisplay !== 'never') {
    return `-${amountBody}`;
  }
  if (!isNegative && paise > 0 && signDisplay === 'always') {
    return `+${amountBody}`;
  }
  return amountBody;
}
