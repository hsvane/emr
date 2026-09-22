/**
 * AI › Playground (spec §11.7, §16.2): one form per capability, run against the tenant's own
 * configuration. What a run answers travels in `AiRunResult.result`, which the contract types as
 * `unknown` because every task key returns a different shape, so the shapes are mirrored here from
 * `apps/api/src/modules/ai/capabilities.ts`.
 *
 * The agent keeps no transcript on the server: the conversation lives in this component and
 * travels whole on every turn. A confirmation re-sends exactly the messages that produced the
 * proposal plus the ids the user approved — the API derives those ids from the task key and its
 * arguments, so confirming can never authorise a call other than the one shown.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mic, Square } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import type { AiFeedbackBody, RunAiBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import {
  aiApi,
  aiKeys,
  isAccepted,
  type AiAgentResult,
  type AiChatMessage,
  type AiExecutedToolCall,
  type AiRunResult,
} from './api.js';
import { FeedbackForm } from './feedback-form.js';
import { fileUrlQuery, uploadFile, type FileRecord } from '../files/api.js';

const SELECT_CLASS = 'h-9 rounded-md border bg-background px-2 text-sm';

const SUB_TABS = ['vision', 'stt', 'tts', 'agent'] as const;
type SubTab = (typeof SUB_TABS)[number];

const TTS_FORMATS = ['mp3', 'wav', 'ogg'] as const;
type TtsFormat = (typeof TTS_FORMATS)[number];

/** Result shapes of the capability handlers; the contract carries them as `unknown`. */
interface VisionResult {
  text: string;
  data: unknown;
}

interface TranscribeResult {
  text: string;
  language: string;
  segments: { start: number; end: number; text: string }[];
  durationSeconds: number;
}

interface SynthesizeResult {
  fileId: string;
  mimeType: string;
  bytes: number;
}

export function PlaygroundTab() {
  const { t } = useTranslation('ai');
  const [sub, setSub] = useState<SubTab>('vision');

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-2">
        {SUB_TABS.map((name) => (
          <Button
            key={name}
            role="tab"
            type="button"
            size="sm"
            aria-selected={sub === name}
            variant={sub === name ? 'default' : 'outline'}
            onClick={() => setSub(name)}
          >
            {t(`playground.${name}`)}
          </Button>
        ))}
      </div>
      <div role="tabpanel">
        {sub === 'vision' ? <VisionPanel /> : null}
        {sub === 'stt' ? <SpeechToTextPanel /> : null}
        {sub === 'tts' ? <TextToSpeechPanel /> : null}
        {sub === 'agent' ? <AgentPanel /> : null}
      </div>
    </div>
  );
}

/** Runs one task key and keeps its `200`; a `202` belongs to *Jobs › Tasks*, not to this page. */
function useRunner() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<AiRunResult | null>(null);
  const run = useMutation({
    mutationFn: (body: RunAiBody) => aiApi.run(body),
    onMutate: () => {
      setOutcome(null);
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: aiKeys.all });
      if (isAccepted(data)) void navigate('/jobs?tab=tasks');
      else setOutcome(data);
    },
  });
  return { run, outcome };
}

function useUpload(onUploaded: (record: FileRecord) => void) {
  return useMutation({
    // The playground uploads working material, never something meant to be linked publicly.
    mutationFn: (file: File) => uploadFile(file, { visibility: 'private' }),
    onSuccess: onUploaded,
  });
}

function FileField({
  label,
  accept,
  upload,
  file,
}: {
  label: string;
  accept: string;
  upload: ReturnType<typeof useUpload>;
  file: FileRecord | null;
}) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  return (
    <div className="grid gap-1.5">
      <Field label={label} hint={t('playground.file_help')}>
        {(props) => (
          <Input
            {...props}
            type="file"
            accept={accept}
            disabled={upload.isPending}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) upload.mutate(chosen);
            }}
          />
        )}
      </Field>
      {file ? (
        <p className="text-xs text-muted-foreground">
          {`${file.originalName} · ${file.mime} · ${formatters.bytes(file.size)}`}
        </p>
      ) : null}
      <ErrorAlert error={upload.error} />
    </div>
  );
}

function RunControls({
  busy,
  background,
  onBackground,
  disabled,
}: {
  busy: boolean;
  background: boolean;
  onBackground: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('ai');
  return (
    <div className="flex flex-wrap items-center gap-4">
      <SubmitButton busy={busy} disabled={disabled}>
        {t('playground.run')}
      </SubmitButton>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <Checkbox
          checked={background}
          onCheckedChange={(checked) => onBackground(checked === true)}
        />
        {t('playground.background')}
      </label>
    </div>
  );
}

/** Tokens, latency and the rating every result carries (§16.2). */
function ResultCard({ outcome, children }: { outcome: AiRunResult; children: ReactNode }) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const feedback = useMutation({
    mutationFn: (body: AiFeedbackBody) => aiApi.feedback(outcome.interactionId, body),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: aiKeys.all });
    },
  });

  return (
    <div className="grid gap-3 rounded-md border p-4">
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span>
          {`${t('interactions.tokens')}: ${formatters.number(outcome.usage.inputTokens)} / ${formatters.number(outcome.usage.outputTokens)}`}
        </span>
        <span>{t('interactions.ms', { ms: outcome.usage.durationMs })}</span>
      </div>
      {children}
      <ErrorAlert error={feedback.error} />
      {saved ? (
        <p className="text-xs text-muted-foreground">{t('playground.feedback_saved')}</p>
      ) : (
        <FeedbackForm
          rating={null}
          correction={null}
          comment={null}
          busy={feedback.isPending}
          onSubmit={(body) => feedback.mutate(body)}
        />
      )}
    </div>
  );
}

function Answer({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap text-sm">{text}</p>;
}

function Json({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium">{label}</span>
      <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

// --- image analysis ----------------------------------------------------------------------------

function VisionPanel() {
  const { t } = useTranslation('ai');
  const [file, setFile] = useState<FileRecord | null>(null);
  const [prompt, setPrompt] = useState('');
  const [schema, setSchema] = useState('');
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [background, setBackground] = useState(false);
  const upload = useUpload(setFile);
  const { run, outcome } = useRunner();
  const result = outcome ? (outcome.result as VisionResult) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    let outputSchema: Record<string, unknown> | undefined;
    if (schema.trim()) {
      try {
        outputSchema = JSON.parse(schema) as Record<string, unknown>;
      } catch {
        setSchemaError(t('playground.schema_invalid'));
        return;
      }
    }
    setSchemaError(null);
    run.mutate({
      taskKey: 'ai.analyze_image',
      mode: background ? 'async' : 'sync',
      params: {
        fileId: file.id,
        ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
        ...(outputSchema ? { outputSchema } : {}),
      },
    });
  }

  return (
    <div className="grid gap-4">
      <form className="grid gap-4" onSubmit={submit}>
        <FileField label={t('playground.image')} accept="image/*" upload={upload} file={file} />
        <Field label={t('playground.prompt')} hint={t('playground.prompt_help')}>
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              maxLength={4_000}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t('playground.output_schema')}
          hint={t('playground.output_schema_help')}
          error={schemaError ?? undefined}
        >
          {(props) => (
            <Textarea
              {...props}
              rows={4}
              className="font-mono"
              value={schema}
              onChange={(event) => setSchema(event.target.value)}
            />
          )}
        </Field>
        <RunControls
          busy={run.isPending}
          disabled={!file}
          background={background}
          onBackground={setBackground}
        />
      </form>
      <ErrorAlert error={run.error} />
      {outcome && result ? (
        <ResultCard key={outcome.interactionId} outcome={outcome}>
          <Answer text={result.text} />
          <Json label={t('playground.structured')} value={result.data} />
        </ResultCard>
      ) : null}
    </div>
  );
}

// --- speech to text ----------------------------------------------------------------------------

/**
 * Microphone capture (§16.2). `MediaRecorder` writes WebM in every browser the panel supports,
 * which the API accepts as `audio/*`; the tracks are stopped so the recording indicator goes away.
 */
function useRecorder(onRecorded: (file: File) => void) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const instance = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      instance.ondataavailable = (event) => chunks.push(event.data);
      instance.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        const type = instance.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        onRecorded(new File([blob], `recording-${Date.now()}.webm`, { type }));
        setRecording(false);
      };
      recorder.current = instance;
      instance.start();
      setRecording(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
      setRecording(false);
    }
  }

  function stop() {
    recorder.current?.stop();
  }

  return { recording, error, start, stop };
}

function SpeechToTextPanel() {
  const { t } = useTranslation('ai');
  const [file, setFile] = useState<FileRecord | null>(null);
  const [language, setLanguage] = useState('');
  const [background, setBackground] = useState(false);
  const upload = useUpload(setFile);
  const recorder = useRecorder((recorded) => upload.mutate(recorded));
  const { run, outcome } = useRunner();
  const formatters = useFormatters();
  const result = outcome ? (outcome.result as TranscribeResult) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    run.mutate({
      taskKey: 'ai.transcribe',
      mode: background ? 'async' : 'sync',
      params: {
        fileId: file.id,
        ...(language.trim() ? { language: language.trim() } : {}),
      },
    });
  }

  return (
    <div className="grid gap-4">
      <form className="grid gap-4" onSubmit={submit}>
        <FileField
          label={t('playground.audio')}
          accept="audio/*,video/*"
          upload={upload}
          file={file}
        />
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {recorder.recording ? (
              <Button type="button" size="sm" variant="destructive" onClick={recorder.stop}>
                <Square />
                {t('playground.record_stop')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={upload.isPending}
                onClick={() => void recorder.start()}
              >
                <Mic />
                {t('playground.record')}
              </Button>
            )}
            <span className="text-xs text-muted-foreground">{t('playground.record_help')}</span>
          </div>
          <ErrorAlert error={recorder.error} />
        </div>
        <Field label={t('playground.language')} hint={t('playground.language_help')}>
          {(props) => (
            <Input
              {...props}
              maxLength={16}
              placeholder="es-ES"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            />
          )}
        </Field>
        <RunControls
          busy={run.isPending}
          disabled={!file}
          background={background}
          onBackground={setBackground}
        />
      </form>
      <ErrorAlert error={run.error} />
      {outcome && result ? (
        <ResultCard key={outcome.interactionId} outcome={outcome}>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>{result.language || '—'}</span>
            <span>
              {t('status.seconds', { seconds: formatters.number(result.durationSeconds) })}
            </span>
          </div>
          <Answer text={result.text} />
          {result.segments.length > 0 ? (
            <Json label={t('playground.segments')} value={result.segments} />
          ) : null}
        </ResultCard>
      ) : null}
    </div>
  );
}

// --- text to speech ----------------------------------------------------------------------------

function TextToSpeechPanel() {
  const { t } = useTranslation('ai');
  const [text, setText] = useState('');
  const [voice, setVoice] = useState('');
  const [locale, setLocale] = useState('');
  const [format, setFormat] = useState<TtsFormat>('mp3');
  const [background, setBackground] = useState(false);
  const { run, outcome } = useRunner();
  const formatters = useFormatters();
  const result = outcome ? (outcome.result as SynthesizeResult) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    run.mutate({
      taskKey: 'ai.synthesize',
      mode: background ? 'async' : 'sync',
      params: {
        text: text.trim(),
        format,
        ...(voice.trim() ? { voice: voice.trim() } : {}),
        ...(locale.trim() ? { locale: locale.trim() } : {}),
      },
    });
  }

  return (
    <div className="grid gap-4">
      <form className="grid gap-4" onSubmit={submit}>
        <Field label={t('playground.text')}>
          {(props) => (
            <Textarea
              {...props}
              required
              rows={5}
              maxLength={10_000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('playground.voice')} hint={t('playground.voice_help')}>
            {(props) => (
              <Input
                {...props}
                maxLength={120}
                value={voice}
                onChange={(event) => setVoice(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('playground.locale')} hint={t('playground.language_help')}>
            {(props) => (
              <Input
                {...props}
                maxLength={16}
                placeholder="es-ES"
                value={locale}
                onChange={(event) => setLocale(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('playground.format')}>
            {(props) => (
              <select
                {...props}
                className={`${SELECT_CLASS} w-full`}
                value={format}
                onChange={(event) => setFormat(event.target.value as TtsFormat)}
              >
                {TTS_FORMATS.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {candidate}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <RunControls
          busy={run.isPending}
          disabled={text.trim().length === 0}
          background={background}
          onBackground={setBackground}
        />
      </form>
      <ErrorAlert error={run.error} />
      {outcome && result ? (
        <ResultCard key={outcome.interactionId} outcome={outcome}>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>{result.mimeType}</span>
            <span>{formatters.bytes(result.bytes)}</span>
          </div>
          <AudioPlayer fileId={result.fileId} />
        </ResultCard>
      ) : null}
    </div>
  );
}

function AudioPlayer({ fileId }: { fileId: string }) {
  const { t } = useTranslation('ai');
  const url = useQuery(fileUrlQuery(fileId));
  if (url.isError) return <ErrorAlert error={url.error} />;
  if (!url.data) return <p className="text-xs text-muted-foreground">{t('playground.loading')}</p>;
  return <audio className="w-full" controls src={url.data.url} />;
}

// --- agent chat --------------------------------------------------------------------------------

function AgentPanel() {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [executed, setExecuted] = useState<AiExecutedToolCall[]>([]);
  const [outcome, setOutcome] = useState<AiRunResult | null>(null);
  const [background, setBackground] = useState(false);
  // The exact turn that produced a proposal, kept so the confirmation re-sends it unchanged.
  const [pending, setPending] = useState<{ sent: AiChatMessage[]; result: AiAgentResult } | null>(
    null,
  );

  const chat = useMutation({
    mutationFn: async (input: { sent: AiChatMessage[]; confirmed?: string[] }) => {
      const data = await aiApi.run({
        taskKey: 'ai.agent_chat',
        mode: background ? 'async' : 'sync',
        params: {
          messages: input.sent,
          ...(conversationId ? { conversationId } : {}),
          ...(input.confirmed ? { confirmedToolCallIds: input.confirmed } : {}),
        },
      });
      return { data, sent: input.sent };
    },
    onSuccess: ({ data, sent }) => {
      void queryClient.invalidateQueries({ queryKey: aiKeys.all });
      if (isAccepted(data)) {
        void navigate('/jobs?tab=tasks');
        return;
      }
      const result = data.result as AiAgentResult;
      setOutcome(data);
      setConversationId(result.conversationId);
      setExecuted(result.executedToolCalls);
      if (result.status === 'needs_confirmation') {
        // Nothing ran yet: the turn stays where it is until the user answers the dialog.
        setMessages(sent);
        setPending({ sent, result });
      } else {
        setMessages([...sent, { role: 'assistant', content: result.message }]);
        setPending(null);
      }
    },
  });

  function send(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;
    const sent: AiChatMessage[] = [...messages, { role: 'user', content }];
    setDraft('');
    chat.mutate({ sent });
  }

  function accept() {
    if (!pending) return;
    chat.mutate({
      sent: pending.sent,
      confirmed: pending.result.pendingToolCalls.map((call) => call.id),
    });
  }

  function decline() {
    if (!pending) return;
    setMessages([...pending.sent, { role: 'assistant', content: pending.result.message }]);
    setPending(null);
  }

  function reset() {
    setMessages([]);
    setConversationId(null);
    setExecuted([]);
    setOutcome(null);
    setPending(null);
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('playground.agent_empty')}</p>
        ) : (
          messages.map((message, index) => (
            <div
              key={`${index}-${message.role}`}
              className={cn(
                'grid gap-1 rounded-md border p-2',
                message.role === 'user' ? 'bg-muted' : '',
              )}
            >
              <span className="text-xs text-muted-foreground">
                {t(`playground.role_${message.role}`)}
              </span>
              <p className="whitespace-pre-wrap text-sm">{message.content}</p>
            </div>
          ))
        )}
      </div>
      {executed.length > 0 ? (
        <div className="grid gap-1">
          <span className="text-xs font-medium">{t('playground.executed')}</span>
          {executed.map((call) => (
            <div key={call.id} className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant={call.taskId ? 'default' : 'destructive'}>{call.taskKey}</Badge>
              {call.taskId ? (
                <Link className="underline" to="/jobs?tab=tasks">
                  {t('playground.open_task', { id: call.taskId })}
                </Link>
              ) : (
                <span className="text-destructive">{call.errorCode ?? '—'}</span>
              )}
            </div>
          ))}
        </div>
      ) : null}
      <form className="grid gap-4" onSubmit={send}>
        <Field label={t('playground.message')}>
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              maxLength={100_000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <RunControls
            busy={chat.isPending}
            disabled={draft.trim().length === 0}
            background={background}
            onBackground={setBackground}
          />
          <Button type="button" size="sm" variant="ghost" onClick={reset}>
            {t('playground.agent_reset')}
          </Button>
        </div>
      </form>
      <ErrorAlert error={chat.error} />
      {outcome && !pending ? (
        <ResultCard key={outcome.interactionId} outcome={outcome}>
          <p className="text-xs text-muted-foreground">{t('playground.agent_rate')}</p>
        </ResultCard>
      ) : null}
      {pending ? (
        <Dialog open onOpenChange={(open) => !open && decline()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('playground.confirm_title')}</DialogTitle>
              <DialogDescription>{t('playground.confirm_help')}</DialogDescription>
            </DialogHeader>
            <div className="grid max-h-[50vh] gap-2 overflow-auto">
              <p className="whitespace-pre-wrap text-sm">{pending.result.message}</p>
              {pending.result.pendingToolCalls.map((call) => (
                <div key={call.id} className="grid gap-1 rounded-md border p-2">
                  <span className="text-sm font-medium">{call.taskKey}</span>
                  <pre className="max-h-32 overflow-auto rounded bg-muted p-2 text-xs">
                    {JSON.stringify(call.arguments, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={decline}>
                {t('playground.confirm_decline')}
              </Button>
              <Button type="button" disabled={chat.isPending} onClick={accept}>
                {t('playground.confirm_accept')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
