/**
 * Anthropic driver (spec §11.7): chat and vision via the Messages API. No native STT/TTS endpoint,
 * so `supports.stt`/`supports.tts` stay false and those methods are omitted. Anthropic has no
 * server-side structured-output mode, so `outputSchema` is appended to the prompt as an instruction
 * and the response is parsed best-effort.
 */
import { AiProviderError } from '../errors.js';
import type { AiFetch, AiHttpResponse } from '../fetch.js';
import type {
  AiDriver,
  AiUsage,
  ChatInput,
  ChatMessage,
  ChatResult,
  ToolCall,
  VisionInput,
  VisionResult,
} from '../types.js';

const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MAX_TOKENS = 4096;

export interface AnthropicConfig {
  baseUrl?: string;
  apiKey: string;
  chatModel: string;
  visionModel?: string;
  fetch: AiFetch;
}

interface AnthropicTextBlock {
  type: 'text';
  text: string;
}

interface AnthropicToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

type AnthropicContentBlock = AnthropicTextBlock | AnthropicToolUseBlock | { type: string };

interface AnthropicMessagesResponse {
  model?: string;
  content?: AnthropicContentBlock[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

function headers(apiKey: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
  };
}

async function errorDetail(response: AiHttpResponse): Promise<string> {
  try {
    return JSON.stringify(await response.json());
  } catch {
    return '';
  }
}

async function readJson(response: AiHttpResponse): Promise<AnthropicMessagesResponse> {
  if (!response.ok) {
    throw new AiProviderError(
      'anthropic',
      response.status,
      `anthropic request failed: ${response.status} ${await errorDetail(response)}`,
    );
  }
  return (await response.json()) as AnthropicMessagesResponse;
}

function toAnthropicMessages(messages: ChatMessage[]): unknown[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }],
      };
    }
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (!m.toolCalls || m.toolCalls.length === 0) return { role, content: m.content };
    // A `tool_result` is only accepted when its `tool_use` is in the preceding assistant turn.
    const content: unknown[] = m.content ? [{ type: 'text', text: m.content }] : [];
    for (const call of m.toolCalls) {
      content.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments ?? {} });
    }
    return { role, content };
  });
}

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function textOf(content: AnthropicContentBlock[]): string {
  return content
    .filter((block): block is AnthropicTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

function toolCallsOf(content: AnthropicContentBlock[]): ToolCall[] | undefined {
  const calls = content
    .filter((block): block is AnthropicToolUseBlock => block.type === 'tool_use')
    .map((block) => ({ id: block.id, name: block.name, arguments: block.input }));
  return calls.length > 0 ? calls : undefined;
}

export function createAnthropicDriver(config: AnthropicConfig): AiDriver {
  const baseUrl = config.baseUrl || DEFAULT_BASE_URL;
  const { fetch } = config;

  async function chat(input: ChatInput): Promise<ChatResult> {
    const started = performance.now();
    const model = config.chatModel;
    const body: Record<string, unknown> = {
      model,
      system: input.system,
      messages: toAnthropicMessages(input.messages),
      max_tokens: input.maxTokens ?? DEFAULT_MAX_TOKENS,
    };
    if (input.tools && input.tools.length > 0) {
      body.tools = input.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.schema,
      }));
    }
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: headers(config.apiKey),
      body: JSON.stringify(body),
      signal: input.signal,
    });
    const json = await readJson(response);
    const content = json.content ?? [];
    const usage: AiUsage = {
      inputTokens: json.usage?.input_tokens ?? 0,
      outputTokens: json.usage?.output_tokens ?? 0,
      durationMs: performance.now() - started,
    };
    const toolCalls = toolCallsOf(content);
    return {
      message: { role: 'assistant', content: textOf(content) },
      ...(toolCalls ? { toolCalls } : {}),
      usage,
      model: json.model ?? model,
    };
  }

  async function analyzeImage(input: VisionInput): Promise<VisionResult> {
    const started = performance.now();
    const model = config.visionModel || config.chatModel;
    const prompt = input.outputSchema
      ? `${input.prompt}\n\nRespond with JSON only, matching this schema: ${JSON.stringify(input.outputSchema)}`
      : input.prompt;
    const body = {
      model,
      max_tokens: DEFAULT_MAX_TOKENS,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: input.mimeType,
                data: input.image.toString('base64'),
              },
            },
          ],
        },
      ],
    };
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: headers(config.apiKey),
      body: JSON.stringify(body),
      signal: input.signal,
    });
    const json = await readJson(response);
    const text = textOf(json.content ?? []);
    const usage: AiUsage = {
      inputTokens: json.usage?.input_tokens ?? 0,
      outputTokens: json.usage?.output_tokens ?? 0,
      durationMs: performance.now() - started,
    };
    return {
      text,
      data: input.outputSchema ? safeParseJson(text) : undefined,
      usage,
      model: json.model ?? model,
    };
  }

  return {
    name: 'anthropic',
    supports: { chat: true, vision: true, stt: false, tts: false, tools: true },
    chat,
    analyzeImage,
  };
}
