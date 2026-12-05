/**
 * Accent- and case-insensitive search text, computed in JS so the same `like` works on Postgres
 * and MariaDB (no `unaccent`, no `ILIKE`, no collation tricks; §7.1). Stored text and the user's
 * query go through the same function.
 */

/** Lowercase, without diacritics, punctuation turned into single spaces. */
export function foldForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();
}

/**
 * `icd10_codes.search_text`: code and both descriptions, padded with spaces so a query can match
 * at a word start with `like '% word%'`.
 */
export function icd10SearchText(code: string, en: string, es: string | null): string {
  return ` ${foldForSearch([code, en, es ?? ''].join(' '))} `;
}
