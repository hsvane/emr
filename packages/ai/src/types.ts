/**
 * Provider interfaces (spec §11.7). A driver implements whichever of these it can; `AiDriver`
 * groups them behind a single `supports` map so the caller (the `ai` API module) can gate a
 * capability before ever building a request.
 */
import type { TSchema } from '@sinclair/typebox';

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  costUsd?: number;
}

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /**
   * Set on an `assistant` message that requested tools. Both providers reject a tool answer whose
   * call is not in the preceding assistant turn, so a replayed transcript must carry them back.
   */
  toolCalls?: ToolCall[];
  /** Set on a `tool` message: the call this message answers. */
  toolCallId?: string;
  /** Set on a `tool` message: the tool that was called. */
  toolName?: string;
}

/** A task type exposed to the agent (spec §11.7): `schema` is the task's own `paramsSchema`. */
export interface ToolSpec {
  name: string;
  description: string;
  schema: TSchema;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface ChatInput {
  system: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  maxTokens?: number;
  signal: AbortSignal;
}

export interface ChatResult {
  message: ChatMessage;
  toolCalls?: ToolCall[];
  usage: AiUsage;
  model: string;
}

export interface ChatProvider {
  chat(input: ChatInput): Promise<ChatResult>;
}

export interface VisionInput {
  image: Buffer;
  mimeType: string;
  prompt: string;
  /** Best-effort: not every driver can enforce structured output server-side. */
  outputSchema?: TSchema;
  signal: AbortSignal;
}

export interface VisionResult {
  text: string;
  data?: unknown;
  usage: AiUsage;
  model: string;
}

export interface VisionProvider {
  analyzeImage(input: VisionInput): Promise<VisionResult>;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
}

export interface SpeechToTextInput {
  audio: Buffer;
  mimeType: string;
  language?: string;
  signal: AbortSignal;
}

export interface SpeechToTextResult {
  text: string;
  language: string;
  segments?: Segment[];
  durationSeconds: number;
  usage: AiUsage;
  model: string;
}

export interface SpeechToTextProvider {
  transcribe(input: SpeechToTextInput): Promise<SpeechToTextResult>;
}

export interface TextToSpeechInput {
  text: string;
  voice?: string;
  locale: string;
  format: 'mp3' | 'wav' | 'ogg';
  signal: AbortSignal;
}

export interface TextToSpeechResult {
  audio: Buffer;
  mimeType: string;
  usage: AiUsage;
  model: string;
}

export interface TextToSpeechProvider {
  synthesize(input: TextToSpeechInput): Promise<TextToSpeechResult>;
}

export interface AiCapabilities {
  chat: boolean;
  vision: boolean;
  stt: boolean;
  tts: boolean;
  tools: boolean;
}

/**
 * A configured driver: `supports` tells the caller what it can ask for before it asks, and only
 * the methods a capability enables are present (spec §11.7 "every driver declares `supports`").
 */
export interface AiDriver {
  readonly name: 'none' | 'openai-compatible' | 'anthropic';
  readonly supports: AiCapabilities;
  chat?: ChatProvider['chat'];
  analyzeImage?: VisionProvider['analyzeImage'];
  transcribe?: SpeechToTextProvider['transcribe'];
  synthesize?: TextToSpeechProvider['synthesize'];
}
