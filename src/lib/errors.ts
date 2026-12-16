/**
 * Extracts a human-readable error message from standard Error instances as well as
 * plain Supabase PostgrestError / AuthError objects ({ message, code, details, hint }).
 */
export function getErrorMessage(err: unknown, fallback = 'Unexpected error.'): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  if (err && typeof err === 'object') {
    const record = err as {
      message?: unknown;
      code?: unknown;
      details?: unknown;
      hint?: unknown;
      error_description?: unknown;
    };
    const msg =
      typeof record.message === 'string' && record.message.trim()
        ? record.message.trim()
        : typeof record.error_description === 'string' && record.error_description.trim()
        ? record.error_description.trim()
        : null;

    if (msg) {
      const codePrefix =
        typeof record.code === 'string' && record.code.trim() ? `[${record.code.trim()}] ` : '';
      const hintSuffix =
        typeof record.hint === 'string' && record.hint.trim() ? ` (${record.hint.trim()})` : '';
      return `${codePrefix}${msg}${hintSuffix}`;
    }
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  return fallback;
}
