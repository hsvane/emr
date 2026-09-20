/**
 * Last-resort boundary (spec §16.4). Errors are reported once through the client error reporter
 * and replaced by a short, translated fallback with a reload action.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { clientErrors } from '@/lib/reporting';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  error: unknown;
  failed: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: undefined, failed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    clientErrors.report(
      error instanceof Error && info.componentStack
        ? Object.assign(error, { stack: `${error.stack ?? error.message}\n${info.componentStack}` })
        : error,
    );
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback ?? <ErrorFallback />;
  }
}

export function ErrorFallback({ requestId }: { requestId?: string | undefined }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center"
    >
      <h1 className="text-2xl font-semibold">{t('error_boundary.title')}</h1>
      <p className="text-muted-foreground">{t('error_boundary.description')}</p>
      {requestId ? (
        <p className="text-muted-foreground text-xs">
          {t('error_boundary.request_id')}: <code>{requestId}</code>
        </p>
      ) : null}
      <Button onClick={() => window.location.reload()}>{t('actions.reload')}</Button>
    </div>
  );
}
