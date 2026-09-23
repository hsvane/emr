/**
 * OpenAI-compatible driver (spec §11.7): chat and vision via `/chat/completions` (vision as an
 * image content part on a single-turn request), speech-to-text via `/audio/transcriptions`,
 * text-to-speech via `/audio/speech`. `speechBaseUrl`/`speechApiKey` let the tenant point STT/TTS
 * at a different server than chat/vision; both default to the chat ones.
 */
import { AiProviderError } from '../errors.js';
import type { AiFetch, AiHttpResponse } from '../fetch.js';
import type {
  AiDriver,
  AiUsage,
  ChatInput,
  ChatMessage,
  ChatResult,
  Segment,
  SpeechToTextInput,
  SpeechToTextResult,
  TextToSpeechInput,
  TextToSpeechResult,
  ToolCall,
  VisionInput,
  VisionResult,
} from '../types.js';

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  apiKey?: string;
  speechBaseUrl?: string;
  speechApiKey?: string;
  chatModel: string;
  visionModel?: string;
  sttModel?: string;
  ttsModel?: string;
  fetch: AiFetch;
}

interface OpenAiToolCall {
  id: string;
  function?: { name: string; arguments: string };
}

interface OpenAiChatResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string; tool_calls?: OpenAiToolCall[] } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

interface OpenAiTranscriptionResponse {
  text?: string;
  language?: string;
  duration?: number;
  segments?: Array<{ start: number; end: number; text: string }>;
}

function authHeaders(apiKey: string | undefined): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

function safeParseJson(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function errorDetail(response: AiHttpResponse): Promise<string> {
  try {
    return JSON.stringify(await response.json());
  } catch {
    return '';
  }
}

async function readJson<T>(response: AiHttpResponse): Promise<T> {
  if (!response.ok) {
    throw new AiProviderError(
      'openai-compatible',
      response.status,
      `openai-compatible request failed: ${response.status} ${await errorDetail(response)}`,
    );
  }
  return (await response.json()) as T;
}

function toOpenAiMessages(system: string, messages: ChatMessage[]): unknown[] {
  const out: unknown[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    } else if (m.toolCalls && m.toolCalls.length > 0) {
      // A tool answer is only accepted after the assistant turn that asked for it.
      out.push({
        role: m.role,
        content: m.content,
        tool_calls: m.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
        })),
      });
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

export function createOpenAiCompatibleDriver(config: OpenAiCompatibleConfig): AiDriver {
  const { baseUrl, fetch } = config;
  const speechBaseUrl = config.speechBaseUrl || baseUrl;
  const speechApiKey = config.speechApiKey ?? config.apiKey;

  async function chat(input: ChatInput): Promise<ChatResult> {
    const started = performance.now();
    const model = config.chatModel;
    const body: Record<string, unknown> = {
      model,
      messages: toOpenAiMessages(input.system, input.messages),
    };
    if (input.maxTokens) body.max_tokens = input.maxTokens;
    if (input.tools && input.tools.length > 0) {
      body.tools = input.tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.schema },
      }));
      body.tool_choice = 'auto';
    }
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(config.apiKey) },
      body: JSON.stringify(body),
      signal: input.signal,
    });
    const json = await readJson<OpenAiChatResponse>(response);
    const message = json.choices?.[0]?.message ?? {};
    const toolCalls: ToolCall[] | undefined = message.tool_calls?.map((call) => ({
      id: call.id,
      name: call.function?.name ?? '',
      arguments: safeParseJson(call.function?.arguments),
    }));
    const usage: AiUsage = {
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      durationMs: performance.now() - started,
    };
    return {
      message: { role: 'assistant', content: message.content ?? '' },
      ...(toolCalls ? { toolCalls } : {}),
      usage,
      model: json.model ?? model,
    };
  }

  async function analyzeImage(input: VisionInput): Promise<VisionResult> {
    const started = performance.now();
    const model = config.visionModel || config.chatModel;
    const dataUrl = `data:${input.mimeType};base64,${input.image.toString('base64')}`;
    const body: Record<string, unknown> = {
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: input.prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    };
    if (input.outputSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'result', schema: input.outputSchema, strict: true },
      };
    }
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(config.apiKey) },
      body: JSON.stringify(body),
      signal: input.signal,
    });
    const json = await readJson<OpenAiChatResponse>(response);
    const text = json.choices?.[0]?.message?.content ?? '';
    const usage: AiUsage = {
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      durationMs: performance.now() - started,
    };
    return {
      text,
      data: input.outputSchema ? safeParseJson(text) : undefined,
      usage,
      model: json.model ?? model,
    };
  }

  async function transcribe(input: SpeechToTextInput): Promise<SpeechToTextResult> {
    const started = performance.now();
    const model = config.sttModel || 'whisper-1';
    const form = new FormData();
    form.append('file', new Blob([input.audio], { type: input.mimeType }), 'audio');
    form.append('model', model);
    form.append('response_format', 'verbose_json');
    if (input.language) form.append('language', input.language);
    const response = await fetch(`${speechBaseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: authHeaders(speechApiKey),
      body: form,
      signal: input.signal,
    });
    const json = await readJson<OpenAiTranscriptionResponse>(response);
    const segments: Segment[] | undefined = json.segments?.map((s) => ({
      start: s.start,
      end: s.end,
      text: s.text,
    }));
    const usage: AiUsage = {
      inputTokens: 0,
      outputTokens: 0,
      durationMs: performance.now() - started,
    };
    return {
      text: json.text ?? '',
      language: json.language ?? input.language ?? '',
      ...(segments ? { segments } : {}),
      durationSeconds: json.duration ?? 0,
      usage,
      model,
    };
  }

  async function synthesize(input: TextToSpeechInput): Promise<TextToSpeechResult> {
    const started = performance.now();
    const model = config.ttsModel || 'tts-1';
    const response = await fetch(`${speechBaseUrl}/audio/speech`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(speechApiKey) },
      body: JSON.stringify({
        model,
        input: input.text,
        voice: input.voice || 'alloy',
        response_format: input.format,
      }),
      signal: input.signal,
    });
    if (!response.ok) {
      throw new AiProviderError(
        'openai-compatible',
        response.status,
        `openai-compatible request failed: ${response.status} ${await errorDetail(response)}`,
      );
    }
    const audio = Buffer.from(await response.arrayBuffer());
    const mimeType =
      input.format === 'mp3' ? 'audio/mpeg' : input.format === 'wav' ? 'audio/wav' : 'audio/ogg';
    const usage: AiUsage = {
      inputTokens: 0,
      outputTokens: 0,
      durationMs: performance.now() - started,
    };
    return { audio, mimeType, usage, model };
  }

  return {
    name: 'openai-compatible',
    supports: { chat: true, vision: true, stt: true, tts: true, tools: true },
    chat,
    analyzeImage,
    transcribe,
    synthesize,
  };
}
