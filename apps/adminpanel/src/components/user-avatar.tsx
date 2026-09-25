/**
 * A user's photo (spec §11.1), or their initials when there is none. `avatarUrl` is a signed,
 * short-lived link: when it has expired the image fails and the initials show until the next
 * refetch brings a fresh one.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

export interface AvatarUser {
  name: string;
  email: string;
  avatarUrl: string | null;
}

const SIZES = {
  sm: 'size-6 text-[10px]',
  md: 'size-9 text-xs',
  lg: 'size-20 text-2xl',
} as const;

function initialsOf(user: AvatarUser): string {
  const words = (user.name || user.email).trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase();
}

export function UserAvatar({
  user,
  size = 'md',
  className,
}: {
  user: AvatarUser;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = user.avatarUrl !== null && failed !== user.avatarUrl;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground select-none',
        SIZES[size],
        className,
      )}
    >
      {showImage ? (
        <img
          src={user.avatarUrl ?? undefined}
          alt={t('avatar.alt', { name: user.name || user.email })}
          className="size-full object-cover"
          onError={() => setFailed(user.avatarUrl)}
        />
      ) : (
        <span aria-hidden="true">{initialsOf(user)}</span>
      )}
    </span>
  );
}
