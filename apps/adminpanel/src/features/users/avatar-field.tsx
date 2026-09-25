/**
 * Photo of a user with upload and removal (spec §11.1), used by the user detail page (any user,
 * `users.write`) and the profile page (oneself). The API crops and re-encodes the image.
 */
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import { UserAvatar, type AvatarUser } from '@/components/user-avatar';

const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';

export function AvatarField({
  user,
  disabled = false,
  upload,
  remove,
  onChanged,
}: {
  user: AvatarUser;
  disabled?: boolean;
  upload: (file: File) => Promise<unknown>;
  remove: () => Promise<unknown>;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const save = useMutation({ mutationFn: upload, onSuccess: onChanged });
  const clear = useMutation({ mutationFn: remove, onSuccess: onChanged });
  const busy = save.isPending || clear.isPending;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <UserAvatar user={user} size="lg" />
        {disabled ? null : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                {user.avatarUrl ? t('avatar.change') : t('avatar.upload')}
              </Button>
              {user.avatarUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => clear.mutate()}
                >
                  {t('avatar.remove')}
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{t('avatar.hint')}</p>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) save.mutate(file);
              }}
            />
          </div>
        )}
      </div>
      <ErrorAlert error={save.error ?? clear.error} />
    </div>
  );
}
