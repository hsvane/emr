/**
 * AI task types and the history cron (spec §11.7, §12.6).
 *
 * The four capability tasks are the asynchronous face of `ctx.ai.run`: the `tasks` row is what the
 * panel follows, and the handler hands the run straight back to the runner with the task attached,
 * so gating, deadlines, budget accounting, recording and error mapping stay in the engine and are
 * never duplicated per task. `ai.learning.export` reaches no provider, so it runs on its own.
 *
 * They all sit on the `ai` queue, which the worker serialises per tenant (`FAIR_QUEUES`, §12.5), so
 * one tenant's backlog cannot monopolise the provider budget of the others.
 */
import type { TSchema } from '@sinclair/typebox';

import type { Permission } from '@mjolnir/schemas';

import { AgentChatParams } from './agent.js';
import {
  AnalyzeImageParams,
  exportLearning,
  LearningExportParams,
  SynthesizeParams,
  TranscribeParams,
} from './capabilities.js';
import { deleteInteractionsBefore } from './repository.js';
import { defineCron, defineTask, type TaskDefinition } from '../../lib/jobs-registry.js';

/** `deleteInteractionsBefore` deletes at most this many rows per call (its own page size). */
const CLEANUP_PAGE = 1000;

/**
 * One asynchronous capability run. `sideEffects: true` because the provider bills the call: a
 * retry would spend the tokens again, so a failed run stays failed and the user decides (§12.6).
 */
function capabilityTask<P extends Record<string, unknown>>(definition: {
  key: string;
  paramsSchema: TSchema;
  permission?: Permission;
  schedulable?: boolean;
  description: string;
}): TaskDefinition {
  return defineTask<P>({
    key: definition.key,
    queue: 'ai',
    paramsSchema: definition.paramsSchema,
    permission: definition.permission ?? 'ai.use',
    schedulable: definition.schedulable ?? true,
    sideEffects: true,
    description: definition.description,
    async run(ctx, params, task) {
      const outcome = await ctx.ai.run(definition.key, params, { task, taskId: task.id });
      // `run()` never queues again once it is given a task, so this is always the provider's answer.
      if (outcome.mode !== 'sync') {
        throw new Error(`task "${definition.key}" was queued from its own handler`);
      }
      return { result: outcome.result, interactionId: outcome.interactionId, usage: outcome.usage };
    },
  });
}

export const aiAnalyzeImage = capabilityTask<AnalyzeImageParams>({
  key: 'ai.analyze_image',
  paramsSchema: AnalyzeImageParams,
  description: 'Analyses an image file with the vision model and returns its answer.',
});

export const aiTranscribe = capabilityTask<TranscribeParams>({
  key: 'ai.transcribe',
  paramsSchema: TranscribeParams,
  description: 'Transcribes an audio file to text.',
});

export const aiSynthesize = capabilityTask<SynthesizeParams>({
  key: 'ai.synthesize',
  paramsSchema: SynthesizeParams,
  description: 'Synthesises speech from text and stores the audio as a file.',
});

export const aiAgentChat = capabilityTask<AgentChatParams>({
  key: 'ai.agent_chat',
  paramsSchema: AgentChatParams,
  // A conversation turn only makes sense with its transcript, so it is never scheduled (§11.7).
  schedulable: false,
  description: 'Runs one agent turn, executing the task types the tenant allows it.',
});

export const aiLearningExport = defineTask<LearningExportParams>({
  key: 'ai.learning.export',
  queue: 'ai',
  paramsSchema: LearningExportParams,
  permission: 'ai.manage',
  schedulable: true,
  // It only reads and writes a file of its own, so a retry is harmless.
  sideEffects: false,
  description: 'Exports the rated interactions of a date range with their lessons as JSONL.',
  async run(ctx, params, task) {
    return exportLearning(ctx, params, task);
  },
});

export const aiHistoryCleanup = defineCron({
  key: 'ai.history_cleanup',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '0 4 * * *',
  configurable: true,
  // The retention period is the tenant's setting; how often it is applied is not (§11.7).
  tenantAdjustable: false,
  minIntervalMinutes: 60,
  description: 'Deletes AI interactions past ai.retention_days; lessons never expire.',
  async handler(ctx, run) {
    const retentionDays = (await ctx.settings.get<number>('ai.retention_days')) ?? 90;
    const before = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    let deleted = 0;
    for (;;) {
      if (run.signal.aborted) break;
      const page = await deleteInteractionsBefore(ctx.db.write, before);
      deleted += page;
      if (page < CLEANUP_PAGE) break;
    }
    ctx.log.info({ deleted, retentionDays }, 'ai history cleanup done');
  },
});

export default {
  crons: [aiHistoryCleanup],
  tasks: [aiAnalyzeImage, aiTranscribe, aiSynthesize, aiAgentChat, aiLearningExport],
};
