/**
 * Rating and correction of one interaction (spec §11.7). A `down` with a correction is what turns
 * into a lesson, so the correction box opens as soon as the thumb goes down; the lesson itself is
 * always created disabled and reviewed in *Lessons*.
 */
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AiFeedbackBody, AiRating } from '@mjolnir/schemas';

import { Field, SubmitButton } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';

export interface FeedbackFormProps {
  rating: AiRating | null;
  correction: string | null;
  comment: string | null;
  busy: boolean;
  onSubmit: (body: AiFeedbackBody) => void;
}

export function FeedbackForm({ rating, correction, comment, busy, onSubmit }: FeedbackFormProps) {
  const { t } = useTranslation('ai');
  const [choice, setChoice] = useState<AiRating | null>(rating);
  const [correctionText, setCorrectionText] = useState(correction ?? '');
  const [commentText, setCommentText] = useState(comment ?? '');

  return (
    <form
      className="grid gap-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!choice) return;
        onSubmit({
          rating: choice,
          ...(correctionText.trim() ? { correction: correctionText.trim() } : {}),
          ...(commentText.trim() ? { comment: commentText.trim() } : {}),
        });
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t('feedback.title')}</span>
        <Button
          type="button"
          size="sm"
          variant={choice === 'up' ? 'default' : 'outline'}
          aria-pressed={choice === 'up'}
          onClick={() => setChoice('up')}
        >
          <ThumbsUp />
          {t('feedback.up')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={choice === 'down' ? 'destructive' : 'outline'}
          aria-pressed={choice === 'down'}
          onClick={() => setChoice('down')}
        >
          <ThumbsDown />
          {t('feedback.down')}
        </Button>
      </div>
      {choice === 'down' ? (
        <Field label={t('feedback.correction')} hint={t('feedback.correction_help')}>
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              maxLength={10_000}
              value={correctionText}
              onChange={(event) => setCorrectionText(event.target.value)}
            />
          )}
        </Field>
      ) : null}
      <Field label={t('feedback.comment')}>
        {(props) => (
          <Input
            {...props}
            maxLength={2_000}
            value={commentText}
            onChange={(event) => setCommentText(event.target.value)}
          />
        )}
      </Field>
      <div>
        <SubmitButton busy={busy} disabled={!choice}>
          {t('feedback.save')}
        </SubmitButton>
      </div>
    </form>
  );
}
