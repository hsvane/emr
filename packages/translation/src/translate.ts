/**
 * The translation pipeline every driver goes through (spec §15.4):
 *
 * 1. same source and target → the text itself, no call;
 * 2. placeholders and URLs, plus glossary terms for drivers without glossary support, become
 *    protected tokens;
 * 3. the driver translates (receiving the glossary only if it applies it itself);
 * 4. tokens are restored — a lost or invented token rejects the output;
 * 5. post-checks: every glossary term of the source appears in its fixed rendering, and the
 *    output is not suspiciously longer than the input (an LLM that "helpfully" added content).
 *
 * A rejection throws `TranslationError`; the caller stores nothing and retries later.
 */
import { TranslationError } from './errors.js';
import { protect, restore, termPattern, termsIn } from './protect.js';
import type { TranslateInput, TranslateResult, TranslationProvider } from './types.js';

/** An output may be this many times the input (German from English is ~1.3×) before it is rejected. */
const MAX_LENGTH_RATIO = 3;
/** …plus this many characters of slack, so very short inputs are not rejected for one long word. */
const LENGTH_SLACK = 40;

export interface Translator {
  readonly provider: TranslationProvider;
  translate(
    input: Omit<TranslateInput, 'format'> & { format?: TranslateInput['format'] },
  ): Promise<TranslateResult>;
}

/** Throws when a glossary term of the source is missing from the output in its fixed rendering. */
export function checkGlossary(
  provider: string,
  source: string,
  output: string,
  glossary: Record<string, string> | undefined,
): void {
  for (const [term, rendering] of termsIn(source, glossary)) {
    if (!termPattern(rendering).test(output)) {
      throw new TranslationError(
        'glossary_violation',
        provider,
        `glossary term "${term}" was not kept`,
      );
    }
  }
}

/** Throws when the output is empty or implausibly long for the input. */
export function checkNoAdditions(provider: string, source: string, output: string): void {
  if (source.trim().length > 0 && output.trim().length === 0) {
    throw new TranslationError(
      'output_rejected',
      provider,
      'the provider returned an empty translation',
    );
  }
  if (output.length > source.length * MAX_LENGTH_RATIO + LENGTH_SLACK) {
    throw new TranslationError(
      'output_rejected',
      provider,
      'the output is much longer than the input',
    );
  }
}

/** Removes quotes a model wrapped the whole answer in when the source had none. */
function unwrap(source: string, output: string): string {
  const trimmed = output.trim();
  const quoted = /^(["“«'])([\s\S]*)(["”»'])$/.exec(trimmed);
  if (quoted && !/^["“«']/.test(source.trim())) return quoted[2] ?? trimmed;
  return trimmed;
}

export function createTranslator(provider: TranslationProvider): Translator {
  return {
    provider,
    async translate(input) {
      if (input.sourceLocale.toLowerCase() === input.targetLocale.toLowerCase()) {
        return { text: input.text };
      }
      const format = input.format ?? 'text';
      const prot = protect(input.text, {
        ...(input.glossary ? { glossary: input.glossary } : {}),
        maskGlossary: !provider.supportsGlossary,
      });
      const glossary = provider.supportsGlossary ? input.glossary : undefined;
      const result = await provider.translate({
        text: prot.text,
        sourceLocale: input.sourceLocale,
        targetLocale: input.targetLocale,
        format,
        ...(glossary && Object.keys(glossary).length > 0 ? { glossary } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      });
      const text = restore(provider.id, unwrap(prot.text, result.text), prot);
      checkGlossary(provider.id, input.text, text, input.glossary);
      checkNoAdditions(provider.id, input.text, text);
      return { ...result, text };
    },
  };
}
