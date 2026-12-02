# AI

How to connect Cleft Care EMR to a model provider, let the agent run task types, and choose privacy
settings per tenant. The design is in `spec.md` §11.7. This page covers operating it.

## 1. Turning it on

1. Platform: in the system tenant, open *Settings › AI*, turn on `platform.ai.enabled` and set
   `platform.ai.driver` and the provider settings (formerly `AI_*` keys in `mjolnir.config`).
   Changes apply live, with no restart. With `platform.ai.enabled` off, every `/v1/ai/*` route
   answers 404 and the panel shows no *AI* section.
2. Tenant: in *AI › Settings*, turn on `ai.enabled` and pick the capabilities in `ai.features`
   (`vision`, `stt`, `tts`, `agent`). Chat is always on once the tenant enables AI.
3. Press **Test connection** for each capability. Each test records a `kind = test` interaction
   with its tokens and latency.

A tenant can override the provider (`ai.provider`, `ai.provider_base_url`,
`ai.provider_credentials`, `ai.models`) and the speech server (`ai.speech_base_url`,
`ai.speech_credentials`). Writing credentials needs a recent step-up.

## 2. Providers and local servers

| Driver | Chat | Vision | STT | TTS | Tools (agent) |
|---|---|---|---|---|---|
| `openai-compatible` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `anthropic` | ✓ | ✓ | — | — | ✓ |
| `none` | — | — | — | — | — |

The `openai-compatible` driver calls `{platform.ai.base_url}/chat/completions`,
`{platform.ai.speech_base_url}/audio/transcriptions` and `{platform.ai.speech_base_url}/audio/speech`. So the base
URL must include the API prefix, usually `/v1`. The integration suite
(`apps/api/test/ai.test.ts`) runs against a local mock of this protocol. The servers below speak
the same protocol:

| Server | `platform.ai.base_url` (default port) | Notes |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | all four capabilities |
| Azure OpenAI | your deployment's OpenAI-compatible endpoint | model names are deployment names |
| Ollama | `http://localhost:11434/v1` | chat, vision (with a vision model such as `llava` or `llama3.2-vision`) and tools. It has no audio endpoints: point `platform.ai.speech_base_url` at a whisper/TTS server |
| vLLM | `http://localhost:8000/v1` | chat and vision; the agent needs tool calling enabled when the server starts (`--enable-auto-tool-choice` and a `--tool-call-parser` for the model) |
| LM Studio | `http://localhost:1234/v1` | chat, vision and tools, depending on the loaded model |
| LocalAI | `http://localhost:8080/v1` | chat, vision, whisper STT and TTS on one server |

`anthropic` uses `https://api.anthropic.com` unless `platform.ai.base_url` overrides it. It needs
`platform.ai.api_key` (stored encrypted; changing it needs a recent step-up).

**Self-hosted servers need `AI_ALLOW_HOSTS`.** Every provider call goes through `safeFetch`, which
blocks private and loopback addresses. `AI_ALLOW_HOSTS` stays in `mjolnir.config` (run
`./script/reconfigure.sh` after changing it). List the host name of your model server, without scheme or
port, for example `AI_ALLOW_HOSTS=localhost,ollama.internal`. Only AI calls to those hosts skip the
guard, and no tenant setting can widen the list. If `AI_ALLOW_HOSTS` is missing, a call to
`localhost` fails before it leaves the process.

Example, all on one machine (Ollama for chat and vision, LocalAI for speech):

| Setting (*Settings › AI*, system tenant) | Value |
|---|---|
| `platform.ai.enabled` | on |
| `platform.ai.driver` | `openai-compatible` |
| `platform.ai.base_url` | `http://localhost:11434/v1` |
| `platform.ai.speech_base_url` | `http://localhost:8080/v1` |
| `platform.ai.chat_model` | `llama3.1` |
| `platform.ai.vision_model` | `llama3.2-vision` |
| `platform.ai.stt_model` | `whisper-1` |
| `platform.ai.tts_model` | `tts-1` |

and in `mjolnir.config`:

```
AI_ALLOW_HOSTS=localhost
```

`platform.ai.timeout_ms` bounds each provider call. `ai.sync_timeout_ms` bounds a synchronous run
(`504 ai_timeout` when it expires). Local models on CPU are slow, so use `mode: 'async'` (*run in
background* in the playground) for anything long.

## 3. Exposing a task type to the agent

The agent (`ai.agent_chat`) offers the model a tool for every task type that is in **all** of the
following:

1. **The task registry.** It is declared with `defineTask` in a module's `jobs.ts` (§12.6). The
   tool's name is the task key with `.` replaced by `__` (`users.export` → `users__export`), its
   description is the task's `description`, and its parameters are the task's `paramsSchema`. So
   write both for a model to read: say what the task does and describe each parameter.
2. **`ai.agent.allowed_task_types`**, the tenant's allow-list. It is empty by default, so the agent
   can do nothing until someone adds a key.
3. **The caller's permissions.** The task's `permission` must be one the user holds. The agent
   never runs as anyone but the caller.

These task types are never offered, whatever the allow-list says:

- `ai.agent_chat` itself
- task types whose permission needs step-up

`GET /v1/ai/status` lists, under `agent.allowedTaskTypes`, the tools the current user would get.

**Confirmation.** A task type declared with `sideEffects: true` always asks the user before it
runs. With `ai.agent.require_confirmation = true` (the default), every tool call asks. Declare
`sideEffects: false` only for task types that change nothing but produce their own output, such as
exports.

A confirmed call becomes a normal task:

- It has `origin = agent` and appears in *Jobs › Tasks*.
- It writes an audit entry `ai.agent.tool_call`.
- The model is told only that the call was queued. The task id never goes to the provider.

**Unknown or invalid calls.** When the model calls a tool that is not offered, or passes invalid
parameters, the error goes back to the model once so it can correct itself. A second failure is
recorded as a failed interaction. With `ai.learning.auto_lessons` on, that failure also becomes a
disabled lesson for review.

## 4. Privacy by provider

What any provider receives:

- the prompt and the image or audio bytes
- the locale
- the tenant's lessons and few-shot examples in the system prompt

Tenant, user, file, task and interaction ids are never sent. The integration suite asserts this on
every mock request. How much of the content itself you can send depends on the provider:

| Provider | Where data goes | Suitable for |
|---|---|---|
| Self-hosted (Ollama, vLLM, LM Studio, LocalAI) | your own network | sensitive and regulated data (health, legal, HR), provided the model server is on infrastructure you control and `AI_ALLOW_HOSTS` names only that host |
| OpenAI / Anthropic API | the provider's cloud | business data under the provider's API terms (no training on API data by default); personal data only with a signed DPA, and check the data-retention and region options of your account |
| Azure OpenAI | your Azure region | like the cloud APIs, plus regional residency; use it when data must stay in a region |

Guidelines:

- Decide per tenant. A tenant with regulated data sets `ai.provider` to a self-hosted server, even
  if the platform default is a cloud API.
- Use `ai.features` to limit the surface. For example, keep `stt` off if recorded calls must never
  leave the network.
- Remember that lessons and up-rated examples become part of every later prompt. Review lessons
  before you enable them, and keep `ai.learning.few_shot_examples` at `0` when the answers contain
  personal data.
- Provider credentials are encrypted at rest (§14.4) and are never returned by the API.

## 5. `ai.store_payloads`

Every call writes an `ai_interactions` row. The row always holds tokens, latency, status and
error. This setting decides whether it also holds the prompt and the answer:

| Value | Stored | Use when |
|---|---|---|
| `redacted` (default) | the payloads, with values under secret-looking keys masked and deep structures cut | most tenants: enough to debug and rate answers |
| `full` | the payloads as sent and received | you need exact replays or plan to export a fine-tuning dataset (`ai.learning.export`), and the data is not sensitive |
| `none` | no prompt or answer | regulated data. Ratings and corrections still work, but reviewers cannot see what was asked |

`ai.retention_days` (default 90) applies to every setting. The daily cron `ai.history_cleanup`
deletes older interactions. Lessons never expire. Lower the retention period rather than switching
to `full` when you only need recent history.

## 6. Budget and observability

- `ai.monthly_token_budget` (`0` = unlimited) counts input and output tokens since the start of
  the month. Once the budget is spent, calls return `429 ai_budget_exceeded` with `Retry-After`.
  Each tenant has its own budget.
- Every call logs one `ai call` line in the service log, with counts and timings only. It emits
  `ai.slow` and `ai.high_tokens` to `performance.jsonl` above the thresholds `perf.ai_slow_ms` and
  `perf.ai_max_tokens`.
- `GET /v1/ai/status` shows the effective provider and model per capability, and the budget used.
