/** Centered card used by the public auth pages and the MFA screens. */
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Outlet } from 'react-router';

import { LocaleSwitcher } from '@/components/layout/locale-switcher';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { env } from '@/lib/env';
import { publicConfigQuery } from '@/lib/queries';

export function AuthLayout() {
  const config = useQuery(publicConfigQuery());
  return (
    <div className="flex min-h-svh flex-col bg-muted/40">
      <header className="flex items-center justify-between px-4 py-3">
        <span className="font-semibold">{config.data?.tenant.name ?? env.appName}</span>
        <LocaleSwitcher />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center p-4">
        <Outlet />
      </main>
    </div>
  );
}

export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {children}
        {footer ? <div className="text-sm text-muted-foreground">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}
