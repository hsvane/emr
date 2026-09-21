/**
 * Channel management (spec §13.2-13.3): list connected channels, manage status, toggle MFA sender,
 * disconnect, and initiate OAuth connect flow.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MessageSquare, RotateCcw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { useAuth } from '@/features/auth/session';
import { env } from '@/lib/env';
import { publicConfigQuery } from '@/lib/queries';

import { channelsApi, channelsKeys, channelsQuery, type Channel } from './api';

const CHANNEL_TYPES = ['whatsapp', 'facebook', 'instagram'] as const;

function getChannelLabel(type: string): string {
  const labels: Record<string, string> = {
    whatsapp: 'channels.whatsapp',
    facebook: 'channels.facebook',
    instagram: 'channels.instagram',
  };
  return labels[type] || type;
}

function StatusBadge({ status }: { status: Channel['status'] }) {
  const { t } = useTranslation('channels');
  const variants: Record<Channel['status'], 'default' | 'outline' | 'secondary' | 'destructive'> = {
    active: 'default',
    needs_reauth: 'destructive',
    disabled: 'secondary',
  };
  const statusKey: Record<Channel['status'], string> = {
    active: 'channels.active',
    needs_reauth: 'channels.needs_reauth',
    disabled: 'channels.disabled',
  };
  return <Badge variant={variants[status]}>{t(statusKey[status])}</Badge>;
}

function ChannelCard({ channel, onRefresh }: { channel: Channel; onRefresh: () => void }) {
  const { t } = useTranslation('channels');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();

  const [mfaLoading, setMfaLoading] = useState(false);
  const disconnect = useMutation({
    mutationFn: () => channelsApi.disconnect(channel.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: channelsKeys.list() });
    },
  });

  const toggleMfa = useMutation({
    mutationFn: () => channelsApi.update(channel.id, { mfaSender: !channel.mfaSender }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: channelsKeys.detail(channel.id) });
      queryClient.invalidateQueries({ queryKey: channelsKeys.list() });
    },
  });

  const syncTemplates = useMutation({
    mutationFn: () => channelsApi.syncTemplates(channel.id),
  });

  async function handleDisconnect() {
    const ok = await confirm({
      title: t('disconnect'),
      description: t('disconnect_confirm'),
      confirmLabel: t('disconnect'),
    });
    if (ok) {
      disconnect.mutate();
    }
  }

  async function handleToggleMfa() {
    setMfaLoading(true);
    try {
      await toggleMfa.mutateAsync();
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleSyncTemplates() {
    try {
      await syncTemplates.mutateAsync();
      // Success toast would be shown by the caller
      onRefresh();
    } catch {
      // Error handled by mutation
    }
  }

  const canManage = can('channels.write');
  const canManageChannels = can('channels.manage');

  return (
    <Card className="p-6">
      <div className="space-y-4">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h3 className="font-semibold">{channel.name}</h3>
            <p className="text-sm text-muted-foreground">{t(getChannelLabel(channel.type))}</p>
          </div>
          <StatusBadge status={channel.status} />
        </div>

        {channel.picture && (
          <img src={channel.picture} alt={channel.name} className="h-12 w-12 rounded" />
        )}

        <div className="flex items-center gap-2">
          <Checkbox
            id={`mfa-${channel.id}`}
            checked={channel.mfaSender}
            onCheckedChange={handleToggleMfa}
            disabled={!canManage || mfaLoading}
          />
          <label htmlFor={`mfa-${channel.id}`} className="text-sm cursor-pointer">
            {t('mfa_sender')}
          </label>
        </div>

        <div className="flex gap-2">
          {channel.type === 'whatsapp' && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncTemplates}
              disabled={!canManage || syncTemplates.isPending}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              {t('sync_templates')}
            </Button>
          )}
          {canManageChannels && (
            <Button
              size="sm"
              variant="destructive"
              onClick={handleDisconnect}
              disabled={disconnect.isPending}
            >
              <LogOut className="mr-2 h-4 w-4" />
              {t('disconnect')}
            </Button>
          )}
        </div>

        <ErrorAlert error={disconnect.error ?? toggleMfa.error ?? syncTemplates.error} />
      </div>
    </Card>
  );
}

export function ChannelsPage() {
  const { t } = useTranslation('channels');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { data: channels = [], error, isPending } = useQuery(channelsQuery());
  const { data: config } = useQuery(publicConfigQuery());
  const metaEnabled = config?.meta.enabled ?? false;

  const handleConnect = useCallback((type: string) => {
    // Navigate to OAuth authorize endpoint (302 redirect); this is necessary for OAuth flow
    window.location.href = `${env.apiUrl}/v1/integrations/meta/authorize?type=${type}`;
  }, []);

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: channelsKeys.list() });
  };

  const canManage = can('channels.manage');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          canManage && metaEnabled ? (
            <div className="flex gap-2">
              {CHANNEL_TYPES.map((type) => (
                <Button key={type} onClick={() => handleConnect(type)}>
                  <MessageSquare className="mr-2 h-4 w-4" />
                  {t(`channels.connect`)} {t(getChannelLabel(type))}
                </Button>
              ))}
            </div>
          ) : null
        }
      />

      {canManage && !metaEnabled && (
        <Card className="p-4 text-sm text-muted-foreground">{t('meta_disabled')}</Card>
      )}

      <ErrorAlert error={error} />

      {isPending ? (
        <div className="text-sm text-muted-foreground">{t('common:state.loading')}</div>
      ) : channels.length === 0 ? (
        <Card className="p-12 text-center">
          <p className="mb-4 text-muted-foreground">{t('no_channels')}</p>
          <p className="text-sm text-muted-foreground">{t('connect_description')}</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {channels.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} onRefresh={handleRefresh} />
          ))}
        </div>
      )}
    </div>
  );
}
