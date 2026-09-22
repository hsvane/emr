/**
 * The capability handlers (spec §11.7): the task types that are not the agent. Each one turns its
 * parameters into a single provider call through `engine.call()`, so gating, deadlines, budget
 * accounting, recording and error mapping stay in the engine; what lives here is reading the input
 * file, shaping the provider request and storing the result.
 *
 * The parameter schemas are exported because `jobs.ts` uses them as each task's `paramsSchema` and
 * the agent validates its tool calls against the very same definitions.
 */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { Type, type Static, type TSchema } from '@sinclair/typebox';

import { newId } from '@mjolnir/db';
import { Id } from '@mjolnir/schemas';
import { ObjectNotFoundError } from '@mjolnir/storage';

import type { AiEngine } from './engine.js';
import { listInteractions, listLessons, type AiLessonRow } from './repository.js';
import type { AiCallMeta, AiCallOutcome, AiTaskSink } from '../../lib/ai.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { relativeKey } from '../../lib/storage.js';
import { findFileById, insertFile } from '../files/repository.js';
import { sanitizeName } from '../files/service.js';

/** Providers cap their uploads well below this; the check stops a huge file before it is read. */
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const EXPORT_PAGE = 500;

// --- parameters ------------------------------------------------------------------------------

export const AnalyzeImageParams = Type.Object({
  fileId: Id,
  prompt: Type.Optional(Type.String({ minLength: 1, maxLength: 4_000 })),
  /** A JSON Schema the answer should follow; best effort, not every driver enforces it. */
  outputSchema: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type AnalyzeImageParams = Static<typeof AnalyzeImageParams>;

export const TranscribeParams = Type.Object({
  fileId: Id,
  /** BCP 47 tag of the spoken language; omitted lets the provider detect it. */
  language: Type.Optional(Type.String({ minLength: 2, maxLength: 16 })),
});
export type TranscribeParams = Static<typeof TranscribeParams>;

export const SynthesizeParams = Type.Object({
  text: Type.String({ minLength: 1, maxLength: 10_000 }),
  voice: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  locale: Type.Optional(Type.String({ minLength: 2, maxLength: 16 })),
  format: Type.Optional(
    Type.Union([Type.Literal('mp3'), Type.Literal('wav'), Type.Literal('ogg')], { default: 'mp3' }),
  ),
});
export type SynthesizeParams = Static<typeof SynthesizeParams>;

export const LearningExportParams = Type.Object({
  from: Type.String({ format: 'date-time' }),
  to: Type.String({ format: 'date-time' }),
});
export type LearningExportParams = Static<typeof LearningExportParams>;

/** What a handler may be given beyond its parameters; a `sync` run passes no task (§11.7). */
export interface AiHandlerOptions {
  task?: AiTaskSink;
  meta?: AiCallMeta;
  /** Wall-clock budget of the provider call; `ai.sync_timeout_ms` on a `sync` run. */
  deadlineMs?: number;
}

/** The task's cancellation signal stands in for the caller's when the run is asynchronous. */
export function handlerMeta(options: AiHandlerOptions): AiCallMeta {
  const signal = options.meta?.signal ?? options.task?.signal;
  return { ...options.meta, ...(signal !== undefined ? { signal } : {}) };
}

export function deadline(options: AiHandlerOptions): { deadlineMs?: number } {
  return options.deadlineMs !== undefined ? { deadlineMs: options.deadlineMs } : {};
}

// --- input files -----------------------------------------------------------------------------

async function readAll(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > limit) {
      stream.destroy();
      throw new AppError({
        status: 413,
        code: 'payload_too_large',
        detail: `limit ${limit} bytes`,
      });
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

interface InputFile {
  content: Buffer;
  mime: string;
  originalName: string;
}

/**
 * The bytes of one of the tenant's files. The row is read through `ctx.db` and the key must carry
 * this tenant's prefix, so a file id from another tenant resolves to nothing (hard rule 2, §6.7).
 */
async function readInputFile(ctx: RequestContext, fileId: string): Promise<InputFile> {
  const notFound = () => new AppError({ status: 404, code: 'not_found', detail: `file ${fileId}` });
  const row = await findFileById(ctx.db.read, fileId);
  if (!row || row.deletedAt) throw notFound();
  if (row.size > MAX_INPUT_BYTES) {
    throw new AppError({
      status: 413,
      code: 'payload_too_large',
      detail: `limit ${MAX_INPUT_BYTES} bytes`,
    });
  }
  const key = relativeKey(ctx.tenant.id, row.storageKey);
  if (key === null) throw notFound();
  try {
    const object = await ctx.storage.get(key);
    return {
      content: await readAll(object.stream, MAX_INPUT_BYTES),
      mime: row.mime,
      originalName: row.originalName,
    };
  } catch (err) {
    if (err instanceof ObjectNotFoundError) throw notFound();
    throw err;
  }
}

function requireMime(file: InputFile, prefixes: readonly string[]): void {
  if (!prefixes.some((prefix) => file.mime.startsWith(prefix))) {
    throw new AppError({ status: 415, code: 'unsupported_media_type', detail: file.mime });
  }
}

// --- image analysis --------------------------------------------------------------------------

/**
 * The prompt used when the caller gives none. Model-facing instructions are fixed text, like the
 * agent's system prompt (§11.7); only the locale varies, so the answer follows the request.
 */
function defaultVisionPrompt(locale: string): string {
  return (
    'Describe the contents of this image, including any legible text. ' +
    `Answer in the language with the BCP 47 tag "${locale}".`
  );
}

export interface AnalyzeImageResult {
  text: string;
  data: unknown;
}

export async function analyzeImage(
  ctx: RequestContext,
  engine: AiEngine,
  params: AnalyzeImageParams,
  options: AiHandlerOptions = {},
): Promise<AiCallOutcome<AnalyzeImageResult>> {
  const file = await readInputFile(ctx, params.fileId);
  requireMime(file, ['image/']);
  const prompt = params.prompt?.trim() || defaultVisionPrompt(ctx.locale);
  const outputSchema = params.outputSchema as TSchema | undefined;
  await options.task?.progress(30, 'analysing the image');
  return engine.call({
    capability: 'vision',
    kind: 'vision',
    // Mirrors what the provider receives: the prompt and the bytes, never the file id (§11.7).
    request: {
      prompt,
      mimeType: file.mime,
      bytes: file.content.length,
      structured: outputSchema !== undefined,
    },
    meta: handlerMeta(options),
    ...deadline(options),
    async invoke({ driver, model, signal }) {
      if (!driver.analyzeImage) {
        throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'vision' });
      }
      const analysis = await driver.analyzeImage({
        image: file.content,
        mimeType: file.mime,
        prompt,
        signal,
        ...(outputSchema !== undefined ? { outputSchema } : {}),
      });
      return {
        result: { text: analysis.text, data: analysis.data ?? null },
        usage: analysis.usage,
        model: analysis.model || model,
      };
    },
  });
}

// --- speech to text --------------------------------------------------------------------------

export interface TranscribeResult {
  text: string;
  language: string;
  segments: { start: number; end: number; text: string }[];
  durationSeconds: number;
}

export async function transcribe(
  ctx: RequestContext,
  engine: AiEngine,
  params: TranscribeParams,
  options: AiHandlerOptions = {},
): Promise<AiCallOutcome<TranscribeResult>> {
  const file = await readInputFile(ctx, params.fileId);
  requireMime(file, ['audio/', 'video/']);
  const language = params.language?.trim();
  await options.task?.progress(30, 'transcribing the audio');
  return engine.call({
    capability: 'stt',
    kind: 'stt',
    request: {
      mimeType: file.mime,
      bytes: file.content.length,
      ...(language !== undefined ? { language } : {}),
    },
    meta: handlerMeta(options),
    ...deadline(options),
    async invoke({ driver, model, signal }) {
      if (!driver.transcribe) {
        throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'stt' });
      }
      const transcription = await driver.transcribe({
        audio: file.content,
        mimeType: file.mime,
        signal,
        ...(language !== undefined ? { language } : {}),
      });
      return {
        result: {
          text: transcription.text,
          language: transcription.language,
          segments: transcription.segments ?? [],
          durationSeconds: transcription.durationSeconds,
        },
        usage: transcription.usage,
        model: transcription.model || model,
      };
    },
  });
}

// --- text to speech --------------------------------------------------------------------------

const AUDIO_MIME: Record<'mp3' | 'wav' | 'ogg', string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

/**
 * Stores the synthesized audio as a private file of the tenant. An asynchronous run goes through
 * `task.storeResult`, which also links the file to its `tasks` row; a synchronous run has no task,
 * so the row is written here with the same shape (§11.5).
 */
async function storeAudio(
  ctx: RequestContext,
  content: Buffer,
  mimeType: string,
  filename: string,
): Promise<string> {
  const id = newId();
  const originalName = sanitizeName(filename).slice(0, 255);
  const relative = `ai/${id}/${originalName}`;
  const sha256 = createHash('sha256').update(content).digest('hex');
  await ctx.db.transaction(async (tx) => {
    await insertFile(tx, {
      id,
      storageDriver: ctx.storage.kind,
      storageKey: ctx.storage.keyFor(relative),
      originalName,
      mime: mimeType,
      size: content.length,
      sha256,
      visibility: 'private',
      ownerId: ctx.principal.kind === 'user' ? ctx.principal.id : null,
    });
    await ctx.audit({
      action: 'files.upload',
      entityType: 'file',
      entityId: id,
      after: { originalName, mime: mimeType, size: content.length, source: 'ai.synthesize' },
    });
  });
  await ctx.storage.put(relative, Readable.from(content), {
    contentType: mimeType,
    size: content.length,
  });
  return id;
}

export interface SynthesizeResult {
  fileId: string;
  mimeType: string;
  bytes: number;
}

export async function synthesize(
  ctx: RequestContext,
  engine: AiEngine,
  params: SynthesizeParams,
  options: AiHandlerOptions = {},
): Promise<AiCallOutcome<SynthesizeResult>> {
  const text = params.text.trim();
  const locale = params.locale?.trim() || ctx.locale;
  const voice = params.voice?.trim();
  const format = params.format ?? 'mp3';
  await options.task?.progress(30, 'synthesizing the audio');
  const outcome = await engine.call({
    capability: 'tts',
    kind: 'tts',
    request: {
      text,
      locale,
      format,
      characters: text.length,
      ...(voice !== undefined ? { voice } : {}),
    },
    meta: handlerMeta(options),
    ...deadline(options),
    async invoke({ driver, model, signal }) {
      if (!driver.synthesize) {
        throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'tts' });
      }
      const speech = await driver.synthesize({
        text,
        locale,
        format,
        signal,
        ...(voice !== undefined ? { voice } : {}),
      });
      return {
        result: speech,
        usage: speech.usage,
        model: speech.model || model,
        // The audio never reaches `ai_interactions`; only its shape does.
        response: { mimeType: speech.mimeType, bytes: speech.audio.length },
      };
    },
  });

  await options.task?.progress(80, 'storing the audio');
  const mimeType = outcome.result.mimeType || AUDIO_MIME[format];
  const filename = `speech-${new Date().toISOString().slice(0, 10)}.${format}`;
  const fileId = options.task
    ? await options.task.storeResult(outcome.result.audio, { filename, mimeType })
    : await storeAudio(ctx, outcome.result.audio, mimeType, filename);
  return {
    result: { fileId, mimeType, bytes: outcome.result.audio.length },
    interactionId: outcome.interactionId,
    usage: outcome.usage,
  };
}

// --- learning export -------------------------------------------------------------------------

/** Every lesson of the tenant indexed by the interaction it came from. */
async function lessonsBySource(ctx: RequestContext): Promise<Map<string, AiLessonRow>> {
  const index = new Map<string, AiLessonRow>();
  let after: { createdAt: Date; id: string } | undefined;
  for (;;) {
    const rows = await listLessons(
      ctx.db.read,
      {},
      after ? { after, limit: EXPORT_PAGE } : { limit: EXPORT_PAGE },
    );
    const page = rows.slice(0, EXPORT_PAGE);
    for (const row of page) {
      if (row.sourceInteractionId) index.set(row.sourceInteractionId, row);
    }
    const last = page[page.length - 1];
    if (rows.length <= EXPORT_PAGE || !last) return index;
    after = { createdAt: new Date(last.createdAt), id: last.id };
  }
}

export interface LearningExportResult {
  interactions: number;
  fileId: string;
}

/**
 * The training corpus of §11.7 as JSONL: one line per interaction with what was asked, what came
 * back, how the user rated it and the lesson it produced. Asynchronous only — it writes a file and
 * calls no provider, so it leaves no `ai_interactions` row.
 */
export async function exportLearning(
  ctx: RequestContext,
  params: LearningExportParams,
  task: AiTaskSink,
): Promise<LearningExportResult> {
  const from = new Date(params.from);
  const to = new Date(params.to);
  const lessons = await lessonsBySource(ctx);
  const lines: string[] = [];
  let after: { createdAt: Date; id: string } | undefined;
  for (;;) {
    if (task.signal.aborted) throw new Error('cancelled');
    const rows = await listInteractions(
      ctx.db.read,
      { from, to },
      after ? { after, limit: EXPORT_PAGE } : { limit: EXPORT_PAGE },
    );
    const page = rows.slice(0, EXPORT_PAGE);
    for (const row of page) {
      const lesson = lessons.get(row.id);
      lines.push(
        JSON.stringify({
          input: row.request ?? null,
          output: row.response ?? null,
          rating: row.rating,
          correction: row.correction,
          lesson: lesson ? lesson.instruction : null,
        }),
      );
    }
    await task.progress(Math.min(90, lines.length / 100), `${lines.length} interactions`);
    const last = page[page.length - 1];
    if (rows.length <= EXPORT_PAGE || !last) break;
    after = { createdAt: new Date(last.createdAt), id: last.id };
  }
  const body = Buffer.from(lines.join('\n') + (lines.length > 0 ? '\n' : ''), 'utf8');
  const fileId = await task.storeResult(body, {
    filename: `ai-learning-${to.toISOString().slice(0, 10)}.jsonl`,
    mimeType: 'application/x-ndjson',
  });
  return { interactions: lines.length, fileId };
}
