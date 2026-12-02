/**
 * Command palette (spec §16.1): Ctrl/Cmd+K opens a filterable list of the navigation entries the
 * session may reach plus the account actions (profile, language, sign out). Built on the shared
 * dialog and input so it needs no extra dependency; arrow keys move, Enter runs, Escape closes.
 */
import { LogOut, Languages, Search, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { Locale } from '@mjolnir/i18n';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useLogout } from '@/features/auth/session';
import { changeLocale } from '@/i18n';
import { env } from '@/lib/env';

import { useAdminItems, useNavItems } from './nav-items.js';

interface Command {
  id: string;
  label: string;
  group: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
}

/** Accent-insensitive substring match so `configuracion` finds "Configuración". */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function CommandPalette({ onLocaleChange }: { onLocaleChange?: (locale: Locale) => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const logout = useLogout();
  const mainItems = useNavItems();
  const adminItems = useAdminItems();
  const navItems = useMemo(() => [...mainItems, ...adminItems], [mainItems, adminItems]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => void navigate(to);
    const pages: Command[] = navItems.map((item) => ({
      id: `nav:${item.to}`,
      label: item.label,
      group: t('palette.pages'),
      icon: item.icon,
      run: go(item.to),
    }));
    const account: Command[] = [
      {
        id: 'profile',
        label: t('nav.profile'),
        group: t('palette.account'),
        icon: UserRound,
        run: go('/profile'),
      },
      ...env.locales.supported
        .filter((locale) => locale !== i18n.language)
        .map((locale) => ({
          id: `locale:${locale}`,
          label: t('palette.switch_locale', { locale: t(`locale.${locale}`) }),
          group: t('palette.account'),
          icon: Languages,
          run: () => void changeLocale(locale).then(() => onLocaleChange?.(locale)),
        })),
      {
        id: 'logout',
        label: t('nav.logout'),
        group: t('palette.account'),
        icon: LogOut,
        run: () => logout.mutate(),
      },
    ];
    return [...pages, ...account];
  }, [navItems, t, i18n.language, navigate, logout, onLocaleChange]);

  const needle = normalize(query.trim());
  const visible = needle
    ? commands.filter((command) => normalize(command.label).includes(needle))
    : commands;
  const current = Math.min(active, Math.max(visible.length - 1, 0));

  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(0);
  };
  const run = (command: Command) => {
    close();
    command.run();
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="text-muted-foreground hidden gap-2 md:inline-flex"
        onClick={() => setOpen(true)}
        aria-label={t('palette.open')}
      >
        <Search />
        <span>{t('palette.open')}</span>
        <kbd className="bg-muted rounded border px-1 font-mono text-[10px]">Ctrl K</kbd>
      </Button>
      <Dialog open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
        <DialogContent className="gap-2 p-2 sm:max-w-lg">
          <DialogTitle className="sr-only">{t('palette.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('palette.description')}</DialogDescription>
          <Input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={visible[current] ? `command-${visible[current].id}` : undefined}
            placeholder={t('palette.placeholder')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((value) => Math.min(value + 1, visible.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((value) => Math.max(value - 1, 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const command = visible[current];
                if (command) run(command);
              }
            }}
          />
          <ul
            id="command-palette-list"
            role="listbox"
            className="max-h-72 overflow-y-auto text-sm"
            aria-label={t('palette.title')}
          >
            {visible.length === 0 ? (
              <li className="text-muted-foreground px-2 py-6 text-center">
                {t('palette.no_results')}
              </li>
            ) : null}
            {visible.map((command, index) => {
              const first = index === 0 || visible[index - 1]?.group !== command.group;
              const Icon = command.icon;
              return (
                <li key={command.id} role="presentation">
                  {first ? (
                    <div className="text-muted-foreground px-2 pt-2 pb-1 text-xs font-medium">
                      {command.group}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    id={`command-${command.id}`}
                    role="option"
                    aria-selected={index === current}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${
                      index === current ? 'bg-accent text-accent-foreground' : ''
                    }`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => run(command)}
                  >
                    <Icon className="size-4" />
                    {command.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
