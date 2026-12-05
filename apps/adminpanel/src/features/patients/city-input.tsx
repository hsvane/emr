/**
 * City of the patient's address: suggestions from the municipality catalog, but any text is
 * accepted. A text equal to a catalog label (case and accents ignored) stores its code; anything
 * else is stored as `cityName` with no code.
 */
import { useId } from 'react';

import { Input } from '@/components/ui/input';
import { labelOf, type CatalogEntry } from '@/features/emr/api';

export interface CityValue {
  code: string;
  name: string;
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

export function CityInput({
  id,
  value,
  options,
  locale,
  onChange,
}: {
  id?: string;
  value: CityValue;
  options: readonly CatalogEntry[];
  locale: string;
  onChange: (value: CityValue) => void;
}) {
  const listId = useId();
  const label = (entry: CatalogEntry) => labelOf(entry.labels, locale, entry.code);
  const selected = value.code ? options.find((entry) => entry.code === value.code) : undefined;
  const text = value.code ? (selected ? label(selected) : value.code) : value.name;
  return (
    <>
      <Input
        id={id}
        className="min-h-11"
        list={listId}
        maxLength={200}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          const typed = event.target.value;
          const match = options.find((entry) => fold(label(entry)) === fold(typed));
          onChange(match ? { code: match.code, name: '' } : { code: '', name: typed });
        }}
      />
      <datalist id={listId}>
        {options.map((entry) => (
          <option key={entry.code} value={label(entry)} />
        ))}
      </datalist>
    </>
  );
}
