/**
 * "Test connection" of the translation settings (spec §15.4): asks the API whether the tenant's
 * effective provider (its override, or the platform default) answers, and which locales it has.
 */
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import { translationsApi } from './api.js';

export function TranslationHealthCard() {
  const { t } = useTranslation('translations');
  const check = useMutation({ mutationFn: () => translationsApi.health() });
  const result = check.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('health.title')}</CardTitle>
        <CardDescription>{t('health.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() => check.mutate()}
          disabled={check.isPending}
        >
          {t('health.test')}
        </Button>
        {result ? (
          <>
            <Badge variant={result.ok ? 'default' : 'destructive'}>
              {result.ok ? t('health.ok') : t('health.failed')}
            </Badge>
            <span className="text-sm text-muted-foreground">
              {t(`enums:translation_provider.${result.provider}`)}
              {result.supportedLocales.length > 0
                ? ` · ${t('health.locales', { locales: result.supportedLocales.join(', ') })}`
                : ''}
            </span>
          </>
        ) : null}
        <ErrorAlert error={check.error} />
      </CardContent>
    </Card>
  );
}
