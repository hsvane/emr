/**
 * Meta OAuth asset selection (spec §13.2): decode session token, list available Meta assets
 * (WhatsApp/Facebook/Instagram), let user select which to connect as channels, submit selection.
 */
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ApiError } from '@/lib/api';

interface Asset {
  externalId: string;
  name: string;
  type: 'whatsapp' | 'facebook' | 'instagram';
  picture?: string;
}

interface SessionData {
  token: string;
  assets: Asset[];
  tenantId: string;
  expiresAt: number;
}

function getAssetTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    whatsapp: 'channels.whatsapp',
    facebook: 'channels.facebook',
    instagram: 'channels.instagram',
  };
  return labels[type] || type;
}

export function SelectAssetsPage() {
  const { t } = useTranslation('channels');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedAssets, setSelectedAssets] = useState<Set<string>>(new Set());

  // Decode session from URL params (avoid setState in effect; use useMemo for pure decoding)
  const { sessionData, decodeError } = useMemo(() => {
    const session = searchParams.get('session');
    if (!session) {
      return { sessionData: null, decodeError: 'Missing session token' };
    }

    try {
      const decoded = Buffer.from(session, 'base64').toString('utf-8');
      const data: SessionData = JSON.parse(decoded);

      // eslint-disable-next-line react-hooks/purity
      if (Date.now() > data.expiresAt) {
        return {
          sessionData: null,
          decodeError: 'Session expired. Please start the connection process again.',
        };
      }

      return { sessionData: data, decodeError: null };
    } catch (error) {
      return {
        sessionData: null,
        decodeError: `Failed to decode session: ${error instanceof Error ? error.message : 'unknown error'}`,
      };
    }
  }, [searchParams]);

  const submit = useMutation({
    mutationFn: async () => {
      if (!sessionData) throw new Error('No session data');
      const selected = Array.from(selectedAssets).map((externalId) => {
        const asset = sessionData.assets.find((a) => a.externalId === externalId);
        if (!asset) throw new Error(`Asset not found: ${externalId}`);
        return { externalId: asset.externalId, type: asset.type };
      });
      // This endpoint is not in the OpenAPI schema, so we use fetch directly
      const response = await fetch(
        new URL('/v1/integrations/meta/assets/select', window.location.origin).href,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionToken: searchParams.get('session') || '',
            selectedAssets: selected,
          }),
        },
      );
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new ApiError(error);
      }
      return response.json();
    },
    onSuccess: () => {
      navigate('/channels', { replace: true });
    },
  });

  if (decodeError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Connection Failed" description={decodeError} />
        <Card className="p-6">
          <Button onClick={() => navigate('/channels')}>{t('common:actions.back')}</Button>
        </Card>
      </div>
    );
  }

  if (!sessionData) {
    return (
      <div className="space-y-6">
        <PageHeader title="Loading..." />
      </div>
    );
  }

  const isAllSelected = selectedAssets.size === sessionData.assets.length;

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description="Select which accounts to connect as channels" />

      <ErrorAlert error={submit.error} />

      <Card className="p-6">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Checkbox
              id="select-all"
              checked={isAllSelected}
              onCheckedChange={() => {
                if (isAllSelected) {
                  setSelectedAssets(new Set());
                } else {
                  setSelectedAssets(new Set(sessionData.assets.map((a) => a.externalId)));
                }
              }}
            />
            <label htmlFor="select-all" className="font-semibold cursor-pointer">
              Select all
            </label>
          </div>

          <div className="border-t pt-4 space-y-3">
            {sessionData.assets.map((asset) => (
              <div
                key={asset.externalId}
                className="flex items-center gap-3 p-3 rounded-lg border hover:bg-muted/50"
              >
                <Checkbox
                  id={asset.externalId}
                  checked={selectedAssets.has(asset.externalId)}
                  onCheckedChange={() => {
                    const newSelected = new Set(selectedAssets);
                    if (newSelected.has(asset.externalId)) {
                      newSelected.delete(asset.externalId);
                    } else {
                      newSelected.add(asset.externalId);
                    }
                    setSelectedAssets(newSelected);
                  }}
                />
                {asset.picture && (
                  <img src={asset.picture} alt={asset.name} className="h-8 w-8 rounded" />
                )}
                <div className="flex-1">
                  <label htmlFor={asset.externalId} className="font-medium cursor-pointer block">
                    {asset.name}
                  </label>
                  <p className="text-sm text-muted-foreground">
                    {t(getAssetTypeLabel(asset.type))}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between gap-2 border-t pt-4">
            <Button
              variant="outline"
              onClick={() => navigate('/channels')}
              disabled={submit.isPending}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              onClick={() => submit.mutate()}
              disabled={submit.isPending || selectedAssets.size === 0}
            >
              {submit.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Connecting...
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Connect {selectedAssets.size} {selectedAssets.size === 1 ? 'account' : 'accounts'}
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
