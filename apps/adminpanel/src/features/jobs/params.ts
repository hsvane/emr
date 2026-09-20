/** Parsing of the task parameters JSON typed in the panel (see `params-editor.tsx`). */
export type ParseResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false };

/** Parses the textarea contents; an empty string means "no params". */
export function parseParams(text: string): ParseResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: {} };
  try {
    const value: unknown = JSON.parse(trimmed);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false };
    return { ok: true, value: value as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}
