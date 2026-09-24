# Meta App Setup & Operations

This runbook covers setting up a Meta app for Mjolnir, managing permissions, App Review, webhooks, and privacy compliance.

## Quick Start

1. Create a Meta app at [developers.facebook.com](https://developers.facebook.com)
2. Configure `mjolnir.config` with app credentials and webhook URLs
3. Run `./script/reconfigure.sh` to generate `.env` files
4. Register webhook URLs and privacy/data-deletion URLs in Meta app settings
5. Subscribe to webhooks for each asset (phone number, page, IG account)
6. Begin testing with test users or your own assets

## Configuration

These are platform settings (formerly `META_*` keys in `mjolnir.config`). Set them in the system
tenant under *Settings › Messaging*; secrets are stored encrypted and changing them needs a recent
step-up:

| Setting | Value |
|---|---|
| `platform.meta.enabled` | on |
| `platform.meta.app_id` | your app id |
| `platform.meta.app_secret` | your app secret |
| `platform.meta.graph_version` | `v23.0` |
| `platform.meta.login_config_id` | Facebook Login for Business config id |
| `platform.meta.wa_embedded_signup_config_id` | WhatsApp Embedded Signup config id |
| `platform.meta.webhook_verify_token` | a random value you choose; enter the same value in the Meta app dashboard |

The webhook and OAuth routes answer 404 until `platform.meta.enabled` is on and the app id and
secret are set. The check and the credentials are read on every request, so enabling Meta or
changing these values applies at once, with no restart.

## Required Permissions

Request these permissions in the Meta app; note the approval status for each in your App Review plan:

### WhatsApp Cloud API
- `whatsapp_business_management` — manage WhatsApp Business Accounts
- `whatsapp_business_messaging` — send and receive messages

### Facebook Pages
- `pages_show_list` — list pages the user can access
- `pages_messaging` — send and receive Page messages
- `pages_manage_posts` — publish posts to pages
- `pages_read_engagement` — read page insights

### Instagram
- `instagram_basic` — access Instagram profile info
- `instagram_manage_messages` — send and receive DMs
- `instagram_content_publish` — publish to Instagram
- `instagram_manage_insights` — read Instagram insights

### Business Management
- `business_management` — manage business accounts, assets and webhooks

## Webhook URLs

Register these URLs in Meta app → Settings → Webhooks:

```
POST https://<api-url>/webhooks/meta
GET  https://<api-url>/webhooks/meta (for subscription)
```

Use these URLs for privacy/data deletion callbacks (Meta app → Webhooks):

```
GET  https://<api-url>/webhooks/meta/deauthorize
POST https://<api-url>/webhooks/meta/deauthorize

GET  https://<api-url>/webhooks/meta/data-deletion
POST https://<api-url>/webhooks/meta/data-deletion
```

Update `APP_API_URL` in `mjolnir.config` to ensure these URLs are publicly accessible.

### Webhook Subscription

After asset selection (OAuth → asset picker), Mjolnir subscribes to webhooks for:
- WhatsApp: `messages`, `message_template_status_update`
- Messenger: `messages`, `messaging_postbacks`, `message_reads`
- Instagram: `messages`, `messaging_postbacks`, `message_reads`

## App Review Checklist

### Before Submission

- [ ] App purpose clearly documented (e.g., "Customer messaging platform")
- [ ] Privacy Policy published at a public URL (e.g., `https://your-domain.com/privacy`)
- [ ] Data Deletion Policy published at a public URL (e.g., `https://your-domain.com/data-deletion`)
- [ ] Webhook URLs verified and responding to verification challenges
- [ ] Test users created and OAuth flow tested end-to-end
- [ ] Messages sent and received from test numbers/pages
- [ ] All scopes justified in app description

### Privacy & Data Deletion

Meta requires explicit data deletion capabilities:

**Privacy Policy** must include:
- What data you collect (phone numbers, messages, contact names)
- How long you retain it (e.g., "30 days for message history, indefinitely for contacts")
- How users can request access/deletion

**Data Deletion Policy** must document:
- The endpoint users should contact (`https://your-domain.com/contact`)
- How requests are processed (confirmation within 30 days)
- What data is deleted (messages, contacts, conversation history)

In Mjolnir, the data deletion webhook callback at `GET/POST /webhooks/meta/data-deletion` accepts deletion requests with:
```json
{
  "object": "user",
  "entry": [
    {
      "id": "user_id",
      "changes": [
        {
          "field": "identities",
          "value": ["phone_number", "psid", "igsid"]
        }
      ]
    }
  ]
}
```

Respond with a confirmation code Meta sends back to verify receipt.

## Test Users

For development and testing:

1. Create test users in Meta app → Roles → Test Users
2. Assign WhatsApp, Messenger, or Instagram test assets
3. Send messages between test users to verify bidirectional flow
4. Test template sending with approved test templates
5. Simulate token expiry by revoking and re-authorizing

### Test Assets

- **Test WhatsApp number**: Request via Meta app → WhatsApp → Create Test Asset
- **Test Facebook Page**: Create a test page in your Facebook account (not a real business page)
- **Test Instagram account**: Create a test IG account and link to test page

## Multi-Tenant Setup (Mode: multi)

In multi-tenant mode:

- **Platform**: One Meta app (shared configuration) in `mjolnir.config`
- **Tenants**: Each tenant connects their own WhatsApp/Pages/IG accounts via OAuth
- **Tokens**: Stored encrypted per tenant with `channels.access_token_enc` (AAD: `channels|access_token_enc|<channelId>`)
- **Rate Limiting**: Per-tenant outbound rate limits (settings: `messaging.rate_limits.whatsapp_qpm`)

Tenants see only their own channels and conversations in the inbox.

## Webhook Signature Verification

Meta signs webhooks with `X-Hub-Signature-256: sha256=<hmac>`.

Verification (done automatically in Mjolnir):
```
1. Get raw request body as bytes
2. Compute HMAC-SHA256(app_secret, body)
3. Compare with header using constant-time equal
4. Reject if mismatch (401)
5. Process if match
```

## Token Lifecycle

### OAuth Exchange
1. User redirects to `GET /v1/integrations/meta/authorize?type=whatsapp`
2. Returns to `GET /v1/integrations/meta/callback?code=...&state=...`
3. Mjolnir exchanges code for long-lived token, fetches user's assets
4. User selects assets in panel
5. Mjolnir creates channels and subscribes to webhooks

### Token Expiry Check (Daily Cron)
- Cron: `channels.token_check` (runs daily, tenant-scoped)
- Calls `debug_token` for each active channel
- If expiring within 7 days or invalid:
  - Transition channel to `needs_reauth`
  - Emit event
  - Email tenant admins once
  - Stop sending on that channel

### Reconnect (OAuth Flow Again)
- User clicks "Reconnect" on the channel in the panel
- Initiates OAuth flow again
- New token replaces old token
- Channel transitions back to `active`
- Sending resumes

## Rate Limiting

Outbound rate limits per tenant (configurable settings):

- **WhatsApp**: Default 80 msg/s per WABA (aggregate across channels)
- **Messenger**: Default 200 msg/min per page
- **Instagram**: Default 200 msg/min per account

Enforced via `RateLimitStore` (Redis if configured, else SQL).

When limit is hit, messages return `429 Too Many Requests` and are queued for retry by `messaging.send` job.

## Troubleshooting

### Webhook Not Received
- [ ] Verify webhook URL is publicly accessible: `curl https://<api-url>/health/live`
- [ ] Check Meta app webhooks subscription list in app settings
- [ ] Verify `platform.meta.webhook_verify_token` matches the verify token in the Meta app
- [ ] Check logs: `tail -f logs/api.jsonl | grep webhooks`

### Messages Not Sending
- [ ] Verify channel status is `active` (not `needs_reauth`)
- [ ] Check token validity: run `channels.token_check` manually
- [ ] Verify recipient format (E.164 for WhatsApp, user ID for Messenger/IG)
- [ ] Check message window (24h for WhatsApp; templates required after)
- [ ] Review rate limits: `tail -f logs/api.jsonl | grep rate_limit`

### OAuth Failure
- [ ] Verify redirect URI registered in Meta app (should match `APP_API_URL/v1/integrations/meta/callback`)
- [ ] Confirm `platform.meta.login_config_id` and `platform.meta.wa_embedded_signup_config_id` are correct
- [ ] Check logs for state validation errors

### Missing Messages
- [ ] Verify webhook is subscribed (run template sync or manually subscribe)
- [ ] Check if contact's phone number/PSID/IGSID is stored correctly in `contact_identities`
- [ ] Review `webhook_events` table for dedupe (message should only process once)
- [ ] Check `conversations.window_expires_at` to ensure message is within window

## Monitoring

Key metrics to track:

- `webhooks.meta` job latency and error rate
- `messaging.send` job success rate and retries
- Conversation response time (last inbound to first outbound)
- Channel token expiry transitions (should increase gradually, not spike)
- Rate limit hits per tenant
- Media download failures (storage connectivity)

## Security Considerations

1. **Secrets**: `platform.meta.app_secret`, the webhook verify token and channel tokens are encrypted at rest (spec §14.4)
2. **Webhook Verification**: All inbound webhooks must have valid signature (spec §14.8)
3. **SSRF**: Media URLs are downloaded through `safeFetch` with DNS resolution and range checks (spec §14.5)
4. **Tenant Isolation**: No cross-tenant data leakage via webhook routing (spec §6.7)
5. **Audit**: All channel connections, disconnections and message sends are audited (spec §11.3)

## References

- [Meta Graph API Documentation](https://developers.facebook.com/docs/graph-api)
- [WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api)
- [Messenger Platform](https://developers.facebook.com/docs/messenger-platform)
- [Instagram Graph API](https://developers.facebook.com/docs/instagram-api)
- [Webhooks Best Practices](https://developers.facebook.com/docs/webhooks/best-practices)
