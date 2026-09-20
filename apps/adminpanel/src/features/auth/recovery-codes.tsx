/** One-time display of recovery codes (spec §9.3): shown once, copyable, then gone. */
import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function RecoveryCodes({ codes }: { codes: string[] }) {
  const { t } = useTranslation('auth');
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the codes stay visible on screen.
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <Alert>
        <AlertTitle>{t('recovery.title')}</AlertTitle>
        <AlertDescription>{t('recovery.description')}</AlertDescription>
      </Alert>
      <ul className="grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-3 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? t('recovery.copied') : t('recovery.copy')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <Download />
          {t('recovery.download')}
        </Button>
      </div>
    </div>
  );
}
