# Stage 18 — WhatsApp (Baileys) and note translation (Roadmap phase 4)

**Goal.** Message patient families in bulk from any smart list through a dedicated WhatsApp number linked with Baileys, respecting a per-number rate limit and the "BAJA" opt-out; translate clinical notes on demand.

**Depends on.** Stages 5 (jobs), 11 (content translation), 15.

**Product refs.** `docs/product/SPEC.md` §17, §18 · `docs/product/DATA-MODEL.md` §8 · wireframe screen 07.

## Decisions

- Baileys runs **inside the existing worker** (`apps/api` worker) as a driver behind an interface `WaSender` (`packages/integrations/src/baileys/`), not as a separate process. Session credentials are stored encrypted (`packages/crypto`, AAD table/column/id) in `emr_wa_senders.auth_state`, never on disk. One worker holds the socket of a number at a time (`LockProvider` lease, §12.4).
- Sending is a job per message (`whatsapp.send`, payload carries `tenantId`, idempotent on `emr_wa_messages.id`); pacing is a `RateLimitStore` token bucket per sender (N per X s) plus random jitter between `jitter_min_s` and `jitter_max_s`.
- New dependency `@whiskeysockets/baileys` — justification: the product has no Meta WhatsApp Business API; Baileys is the only option named by the client (SPEC §18).
- Note translation reuses §15.4 (`content_translations`, provider Groq through `packages/translation`); only the note body is sent.

## Tables (prefixed `emr_wa_` because the Meta integration already owns `wa_templates`)

`emr_wa_senders` (organization_id, phone, label, status, auth_state (encrypted), rate_messages, rate_seconds, jitter_min_s, jitter_max_s, last_seen_at) · `emr_wa_templates` (organization_id, name, locale) · `emr_wa_template_variants` (template_id, body, sort) · `emr_wa_campaigns` (organization_id, sender_id, template_id, created_by, source (json filter), only_replied_before, status, counts) · `emr_wa_messages` (campaign_id, patient_id, contact_id, phone, variant_id, rendered_body, status `queued|sent|failed|skipped`, skip_reason, sent_at, error) · `emr_wa_inbound` (sender_id, phone, body, received_at).

## Rules

- Variables `{patient}`, `{guardian}`, `{date}`, `{time}`, `{hospital}`; variants rotate round-robin.
- Every message ends with the opt-out line in the template's locale. Inbound "BAJA" (case/accents-insensitive, trimmed) sets `patient_contacts.whatsapp_opted_out_at` for every contact with that number; opted-out contacts are skipped (`skip_reason = opted_out`).
- "Only contacts who replied before" filters by `emr_wa_inbound`.
- Every send is audited (campaign creation) and logged per message.

## Endpoints

`GET/POST/PATCH /v1/wa/senders`, `POST /v1/wa/senders/:id/link` (QR over SSE) · `GET/POST/PATCH /v1/wa/templates` · `POST /v1/wa/campaigns/preview`, `POST /v1/wa/campaigns`, `GET /v1/wa/campaigns[/:id]` · `GET /v1/notes/:id?translate=<locale>` (from §15.4).

## Tasks

- [x] Tables + migrations.
- [x] Template rendering + rate limiter + opt-out detection, unit-tested (rate limit test is mandatory per the product).
- [ ] Baileys driver + link flow (QR over SSE). Done: the `WaDriver` seam (`apps/api/src/modules/whatsapp/driver.ts`), the paced `whatsapp.send` job and the `whatsapp.inbound` job (records replies, applies "BAJA"); without a driver every send is logged `failed: driver_unavailable`. Pending: the socket itself, which needs a real linked phone to verify.
- [x] Panel: WhatsApp group message (screen 07), Admin › WhatsApp numbers and templates.
  Follow-up: senders have no `active` flag.
