/**
 * Learning (spec §11.7): what the tenant has taught the platform, and how it reaches the next
 * prompt. Lessons are short instructions stored in `ai_lessons`; a `down` rating with a correction
 * and every failure may propose one (disabled, for review) when `ai.learning.auto_lessons` is on.
 *
 * The system prompt is fixed text in code plus `general.name`, the locale, the enabled lessons and
 * a bounded number of interactions rated `up`. It never carries secrets, sensitive settings or
 * anything from another tenant: every piece comes from the caller's own `ctx`.
 */
import { newId } from '@mjolnir/db';
import type { AiLessonTrigger } from '@mjolnir/schemas';

import { requesterId, type AiSettings } from './engine.js';
import {
  insertLesson,
  listEnabledLessons,
  listRatedExamples,
  type AiInteractionRow,
  type AiLessonRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';

/** Lessons are cut off here so a long list can never crowd out the instructions (§11.7). */
export const LESSON_CHARACTER_BUDGET = 4_000;
/** Same idea for the examples: they illustrate, they do not become the prompt. */
export const EXAMPLE_CHARACTER_BUDGET = 4_000;

/** The enabled lessons that apply to `taskKey`, newest first, truncated to the budget. */
export async function promptLessons(
  ctx: RequestContext,
  taskKey: string,
  budget = LESSON_CHARACTER_BUDGET,
): Promise<AiLessonRow[]> {
  const rows = await listEnabledLessons(ctx.db.read, taskKey);
  const kept: AiLessonRow[] = [];
  let used = 0;
  for (const row of rows) {
    const cost = row.instruction.length + 2;
    if (used + cost > budget) break;
    used += cost;
    kept.push(row);
  }
  return kept;
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function asText(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  return truncate(typeof value === 'string' ? value : JSON.stringify(value), max);
}

/** Interactions rated `up` rendered as request/response pairs; `[]` when the setting is `0`. */
export async function fewShotExamples(
  ctx: RequestContext,
  taskKey: string,
  limit: number,
): Promise<AiInteractionRow[]> {
  if (limit <= 0) return [];
  return listRatedExamples(ctx.db.read, taskKey, Math.min(limit, 10));
}

function renderExamples(rows: readonly AiInteractionRow[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const row of rows) {
    // `ai.store_payloads = none` leaves nothing to show; such a row is simply skipped.
    const request = asText(row.request, 600);
    const response = asText(row.response, 600);
    if (!request && !response) continue;
    const block = `Request: ${request}\nGood answer: ${response}`;
    if (used + block.length > EXAMPLE_CHARACTER_BUDGET) break;
    used += block.length;
    lines.push(block);
  }
  return lines.join('\n\n');
}

export interface SystemPromptInput {
  /** The fixed instructions of the capability, written in code. */
  base: string;
  taskKey: string;
  settings: AiSettings;
}

/**
 * Assembles the system prompt: fixed instructions, the tenant's display name and locale, the
 * lessons and the examples. `general.name` is the only tenant datum in it.
 */
export async function buildSystemPrompt(
  ctx: RequestContext,
  input: SystemPromptInput,
): Promise<string> {
  const name = (await ctx.settings.get<string>('general.name')) ?? '';
  const sections = [input.base];
  const organization = name.trim();
  if (organization) sections.push(`You are working for the organization "${organization}".`);
  sections.push(`Write your answers in the language with the BCP 47 tag "${ctx.locale}".`);

  const lessons = await promptLessons(ctx, input.taskKey);
  if (lessons.length > 0) {
    const rendered = lessons.map((lesson) => `- ${lesson.instruction}`).join('\n');
    sections.push(`Lessons learned from earlier corrections; follow them:\n${rendered}`);
  }

  const examples = renderExamples(
    await fewShotExamples(ctx, input.taskKey, input.settings.fewShotExamples),
  );
  if (examples) sections.push(`Examples of answers that were rated as good:\n\n${examples}`);

  return sections.join('\n\n');
}

export interface LessonCandidate {
  trigger: AiLessonTrigger;
  /** `null` applies the lesson to every task type. */
  taskKey: string | null;
  summary: string;
  instruction: string;
  sourceInteractionId: string | null;
}

/**
 * Stores a lesson proposal with `enabled = false` for someone to review (§11.7). Returns the new
 * lesson's id, or `null` when `ai.learning.auto_lessons` is off and nothing was written.
 */
export async function proposeLesson(
  ctx: RequestContext,
  settings: Pick<AiSettings, 'autoLessons'>,
  candidate: LessonCandidate,
): Promise<string | null> {
  if (!settings.autoLessons) return null;
  return createLesson(ctx, { ...candidate, enabled: false });
}

export interface NewLesson extends LessonCandidate {
  enabled: boolean;
}

/** Writes an `ai_lessons` row with its audit entry in the same transaction (hard rule 8). */
export async function createLesson(ctx: RequestContext, lesson: NewLesson): Promise<string> {
  const id = newId();
  const now = new Date();
  await ctx.db.transaction(async (tx) => {
    await insertLesson(tx, {
      id,
      taskKey: lesson.taskKey,
      trigger: lesson.trigger,
      summary: truncate(lesson.summary, 500),
      instruction: truncate(lesson.instruction, 10_000),
      sourceInteractionId: lesson.sourceInteractionId,
      enabled: lesson.enabled,
      createdBy: requesterId(ctx),
      createdAt: now,
      updatedAt: now,
    });
    await ctx.audit({
      action: 'ai.lesson.created',
      entityType: 'ai_lesson',
      entityId: id,
      after: {
        taskKey: lesson.taskKey,
        trigger: lesson.trigger,
        summary: truncate(lesson.summary, 500),
        enabled: lesson.enabled,
      },
    });
  });
  return id;
}

/** The lesson a correction suggests: the user's own words are the instruction. */
export function lessonFromCorrection(
  interaction: AiInteractionRow,
  correction: string,
): LessonCandidate {
  const scope = interaction.taskKey;
  return {
    trigger: 'feedback',
    taskKey: scope,
    summary: truncate(correction, 200),
    instruction: correction,
    sourceInteractionId: interaction.id,
  };
}

/** The lesson a failure suggests; the message is already masked by the engine (hard rule 7). */
export function lessonFromFailure(input: {
  taskKey: string | null;
  interactionId: string | null;
  errorCode: string;
  message: string;
}): LessonCandidate {
  const summary = `${input.taskKey ?? 'ai'}: ${input.errorCode}`;
  return {
    trigger: 'failure',
    taskKey: input.taskKey,
    summary: truncate(summary, 200),
    instruction: `A previous attempt failed with "${input.errorCode}": ${truncate(input.message, 500)}. Avoid what caused it.`,
    sourceInteractionId: input.interactionId,
  };
}
