/**
 * Candidacy status and flag pills in the wireframe's colors (design/README.md): Candidate gray,
 * On hold orange, Ready green, Scheduled blue, Operated violet, Out of town yellow, overdue red.
 */
import { useTranslation } from 'react-i18next';

import type { CandidacyStatus } from '@mjolnir/schemas';

import { cn } from '@/lib/utils';

const STATUS_CLASSES: Record<CandidacyStatus, string> = {
  candidate: 'bg-[#e9edf0] text-[#3a4a56]',
  on_hold: 'bg-[#fdebd3] text-[#6b2c00]',
  ready: 'bg-[#ddf1e4] text-[#1c5e35]',
  scheduled: 'bg-[#dcecf3] text-[#0b5e7e]',
  operated: 'bg-[#ece6f7] text-[#4b2e83]',
};

const FLAG_CLASSES = {
  out_of_town: 'bg-[#fff1cc] text-[#5c4300]',
  overdue: 'bg-[#f9dcdc] text-[#a4161a]',
  neutral: 'bg-[#e9edf0] text-[#3a4a56]',
} as const;

const pill =
  'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap';

export function StatusBadge({
  status,
  className,
}: {
  status: CandidacyStatus;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <span className={cn(pill, STATUS_CLASSES[status], className)}>{t(`emr_status.${status}`)}</span>
  );
}

/** A small pill for flags (out of town, overdue) with caller-provided text. */
export function FlagBadge({
  tone,
  children,
  className,
}: {
  tone: keyof typeof FLAG_CLASSES;
  children: React.ReactNode;
  className?: string;
}) {
  return <span className={cn(pill, FLAG_CLASSES[tone], className)}>{children}</span>;
}
