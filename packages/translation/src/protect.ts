/**
 * Protection of what must survive translation untouched (spec §15.4): placeholders (`{{name}}`,
 * `{name}`, `%s`, `%1$s`), URLs and, for providers without glossary support, glossary terms.
 * Each is replaced by an opaque token `__MJ<n>__` before the call and put back afterwards; a token
 * the provider lost or invented makes the output unusable, and the caller stores nothing.
 */
import { TranslationError } from './errors.js';

const PLACEHOLDER =
  /\{\{[^{}\n]{1,64}\}\}|\{[A-Za-z0-9_.]{1,64}\}|%(?:\d+\$)?[sdif]|https?:\/\/[^\s<>"']+/g;
/** Tolerates the spacing and case changes machine translation sometimes applies to a token. */
const TOKEN = /_{1,2}\s?MJ\s?(\d+)\s?_{1,2}/gi;

export interface ProtectedText {
  text: string;
  /** Token index → the text it stands for in the output (the glossary rendering for terms). */
  replacements: string[];
  /** Indexes of `replacements` that came from the glossary. */
  glossaryTokens: Set<number>;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-sensitive match of a glossary term (letters and digits of any script). */
export function termPattern(term: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'gu');
}

/** Glossary entries whose term occurs in `text`, longest first so "Cleft Care EMR Pro" wins over "Cleft Care EMR". */
export function termsIn(
  text: string,
  glossary: Record<string, string> | undefined,
): [string, string][] {
  return Object.entries(glossary ?? {})
    .filter(([term]) => term.trim().length > 0 && termPattern(term).test(text))
    .sort(([a], [b]) => b.length - a.length);
}

export function protect(
  text: string,
  options: { glossary?: Record<string, string>; maskGlossary: boolean },
): ProtectedText {
  const replacements: string[] = [];
  const glossaryTokens = new Set<number>();
  const tokenFor = (replacement: string, glossary: boolean) => {
    const index = replacements.push(replacement) - 1;
    if (glossary) glossaryTokens.add(index);
    return `__MJ${index}__`;
  };
  let out = text.replace(PLACEHOLDER, (match) => tokenFor(match, false));
  if (options.maskGlossary) {
    for (const [term, rendering] of termsIn(text, options.glossary)) {
      out = out.replace(termPattern(term), () => tokenFor(rendering, true));
    }
  }
  return { text: out, replacements, glossaryTokens };
}

export function restore(provider: string, output: string, prot: ProtectedText): string {
  const seen = new Set<number>();
  let unknown = false;
  const restored = output.replace(TOKEN, (_match, digits: string) => {
    const index = Number(digits);
    const replacement = prot.replacements[index];
    if (replacement === undefined) {
      unknown = true;
      return '';
    }
    seen.add(index);
    return replacement;
  });
  if (unknown) {
    throw new TranslationError(
      'output_rejected',
      provider,
      'the output contains a token that was not in the input',
    );
  }
  for (let index = 0; index < prot.replacements.length; index += 1) {
    if (seen.has(index)) continue;
    throw new TranslationError(
      prot.glossaryTokens.has(index) ? 'glossary_violation' : 'placeholder_lost',
      provider,
      prot.glossaryTokens.has(index)
        ? 'a protected glossary term is missing from the output'
        : 'a placeholder is missing from the output',
    );
  }
  return restored;
}
