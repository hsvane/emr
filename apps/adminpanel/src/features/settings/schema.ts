/**
 * Reads the JSON Schema each setting carries (spec §11.4) and decides which control renders it,
 * plus the conversions between the control text and the JSON value the API expects.
 */

export interface JsonSchema {
  type?: string;
  anyOf?: JsonSchema[];
  const?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  items?: JsonSchema;
}

export type ControlKind =
  | { kind: 'boolean' }
  | { kind: 'enum'; options: string[] }
  | { kind: 'integer'; min?: number | undefined; max?: number | undefined }
  | { kind: 'string'; nullable: boolean; maxLength?: number | undefined }
  | { kind: 'list' }
  | { kind: 'map' }
  | { kind: 'json' };

/** Union of literals (`anyOf` of `const`) → select; `string | null` → optional text. */
export function controlOf(schema: unknown): ControlKind {
  const s = (schema ?? {}) as JsonSchema;
  if (s.type === 'boolean') return { kind: 'boolean' };
  if (s.type === 'integer' || s.type === 'number') {
    return { kind: 'integer', min: s.minimum, max: s.maximum };
  }
  if (s.type === 'string') return { kind: 'string', nullable: false, maxLength: s.maxLength };
  if (s.type === 'array') return { kind: 'list' };
  if (s.type === 'object') return { kind: 'map' };
  if (s.anyOf) {
    const literals = s.anyOf.filter((m) => m.const !== undefined);
    if (literals.length === s.anyOf.length) {
      return { kind: 'enum', options: literals.map((m) => String(m.const)) };
    }
    const string = s.anyOf.find((m) => m.type === 'string');
    if (string && s.anyOf.some((m) => m.type === 'null')) {
      return { kind: 'string', nullable: true, maxLength: string.maxLength };
    }
  }
  return { kind: 'json' };
}

/** Settings whose literal values have labels in the `enums` namespace. */
export const ENUM_NAMES: Record<string, string> = {
  'security.mfa_policy': 'mfa_policy',
  'translation.provider': 'translation_provider',
  'translation.mode': 'translation_mode',
  'ai.provider': 'ai_provider',
  'ai.store_payloads': 'ai_store_payloads',
};

/** Text shown in the control for `value`. */
export function toText(control: ControlKind, value: unknown): string {
  switch (control.kind) {
    case 'list':
      return Array.isArray(value) ? value.map(String).join('\n') : '';
    case 'map':
      return value && typeof value === 'object'
        ? Object.entries(value as Record<string, unknown>)
            .map(([k, v]) => `${k} = ${String(v)}`)
            .join('\n')
        : '';
    case 'json':
      return JSON.stringify(value ?? null, null, 2);
    default:
      return value === null || value === undefined ? '' : String(value);
  }
}

/** JSON value for the control text; `undefined` when the text cannot be parsed. */
export function fromText(control: ControlKind, text: string): unknown {
  switch (control.kind) {
    case 'boolean':
      return text === 'true';
    case 'integer': {
      if (text.trim() === '') return undefined;
      const n = Number(text);
      return Number.isFinite(n) ? n : undefined;
    }
    case 'string':
      return control.nullable && text === '' ? null : text;
    case 'enum':
      return text;
    case 'list':
      return text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    case 'map': {
      const out: Record<string, string> = {};
      for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const at = line.indexOf('=');
        if (at <= 0) return undefined;
        out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
      return out;
    }
    case 'json':
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return undefined;
      }
  }
}

/** Groups in registry order, each with its settings in registry order. */
export function groupSettings<T extends { group: string }>(settings: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const setting of settings) {
    map.set(setting.group, [...(map.get(setting.group) ?? []), setting]);
  }
  return [...map.entries()];
}

/** Keys whose change needs a fresh re-authentication (spec §9.5); mirrors the API's own list. */
export function needsStepUp(key: string): boolean {
  return (
    key.startsWith('email.smtp.') ||
    key.startsWith('files.') ||
    key === 'ai.provider_credentials' ||
    key === 'ai.speech_credentials' ||
    key === 'translation.provider_credentials' ||
    key === 'translation.provider_base_url'
  );
}

/** `general.name` → `keys.general.name` (the i18n path of its label and help). */
export function messagePath(key: string): string {
  return `keys.${key}`;
}
