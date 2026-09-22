/** Status badges and channel labels shared by the calendar, list, composer and detail views. */
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import type { Channel } from '@/features/channels/api';
import { cn } from '@/lib/utils';

import type { PostStatus, PostTarget, PostTargetStatus } from './api';

type Variant = 'default' | 'outline' | 'secondary' | 'destructive';

const POST_VARIANTS: Record<PostStatus, Variant> = {
  draft: 'outline',
  scheduled: 'secondary',
  publishing: 'secondary',
  published: 'default',
  partially_failed: 'destructive',
  failed: 'destructive',
};

const POST_DOTS: Record<PostStatus, string> = {
  draft: 'bg-muted-foreground/50',
  scheduled: 'bg-blue-500',
  publishing: 'bg-amber-500',
  published: 'bg-emerald-500',
  partially_failed: 'bg-destructive',
  failed: 'bg-destructive',
};

const TARGET_VARIANTS: Record<PostTargetStatus, Variant> = {
  pending: 'outline',
  publishing: 'secondary',
  published: 'default',
  failed: 'destructive',
};

/** `compact` renders a colored dot with the status as its accessible name (calendar cells). */
export function PostStatusBadge({
  status,
  compact = false,
}: {
  status: PostStatus;
  compact?: boolean;
}) {
  const { t } = useTranslation('enums');
  const label = t(`post_status.${status}`);
  if (compact) {
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={cn('inline-block size-2 shrink-0 rounded-full', POST_DOTS[status])}
      />
    );
  }
  return <Badge variant={POST_VARIANTS[status]}>{label}</Badge>;
}

export function TargetStatusBadge({ status }: { status: PostTargetStatus }) {
  const { t } = useTranslation('enums');
  return <Badge variant={TARGET_VARIANTS[status]}>{t(`post_target_status.${status}`)}</Badge>;
}

/** Only these channel types can publish posts (spec §13.7). */
export const PUBLISHING_CHANNEL_TYPES: readonly Channel['type'][] = ['facebook', 'instagram'];

export function isPublishingChannel(channel: Channel): boolean {
  return PUBLISHING_CHANNEL_TYPES.includes(channel.type);
}

export function useChannelTypeLabel() {
  const { t } = useTranslation();
  return (type: string | undefined) => {
    switch (type) {
      case 'facebook':
        return t('channels:facebook');
      case 'instagram':
        return t('channels:instagram');
      case 'whatsapp':
        return t('channels:whatsapp');
      default:
        return type ?? '';
    }
  };
}

/** `Name · Facebook Page` for a target, falling back to the channel id when the channel is gone. */
export function useTargetLabel() {
  const typeLabel = useChannelTypeLabel();
  return (target: Pick<PostTarget, 'channelId' | 'channelName' | 'channelType'>) => {
    const name = target.channelName ?? target.channelId.slice(0, 8);
    return target.channelType ? `${name} · ${typeLabel(target.channelType)}` : name;
  };
}
