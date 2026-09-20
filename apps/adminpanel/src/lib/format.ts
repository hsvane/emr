/** Locale-aware formatting helpers; the active i18n language drives every formatter. */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export function useFormatters() {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const dateTime = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
    const relative = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    return {
      dateTime: (value: string | Date | null | undefined) =>
        value ? dateTime.format(new Date(value)) : '',
      date: (value: string | Date | null | undefined) =>
        value ? date.format(new Date(value)) : '',
      /** "3 minutes ago" style text for timestamps up to a few days old, else the date. */
      ago: (value: string | Date | null | undefined) => {
        if (!value) return '';
        const diff = (new Date(value).getTime() - Date.now()) / 1000;
        const abs = Math.abs(diff);
        if (abs < 60) return relative.format(Math.round(diff), 'second');
        if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
        if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
        if (abs < 86400 * 7) return relative.format(Math.round(diff / 86400), 'day');
        return dateTime.format(new Date(value));
      },
    };
  }, [i18n.language]);
}
