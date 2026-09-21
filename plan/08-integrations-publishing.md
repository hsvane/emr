# Stage 8 — Meta integrations: publishing

## Goal

Tenants author posts once, target Facebook Pages and Instagram accounts, publish immediately or on schedule, see per-target status and basic insights, all from a calendar in the panel.

## Scope

`social_posts` and `social_post_targets`, `PublishingConnector` for Pages and Instagram, media policy, scheduling, insights cron, publishing UI.

## Depends on

Stage 7.

## Tasks

### Schema (§7.5)
- [x] Tenant tables `social_posts`, `social_post_targets`; migrations; spec checked.

### Connectors (§13.7)
- [ ] `facebook.ts` `PublishingConnector`: text, link, single photo, multi-photo (unpublished photos attached to a feed post), video (resumable upload), delete, insights.
- [ ] `instagram.ts` `PublishingConnector`: image, carousel (child containers), reel (`media_type=REELS`), container status polling with timeout, `media_publish`, delete, insights.
- [ ] Temporary public media URLs: signed public URL from storage valid 1 h for Instagram container creation (`s3` pre-signed or `/files/<token>` with `visibility` override); revoked after publish.
- [ ] `MediaPolicy` per target type (aspect ratio, size, duration, format) with localized violation messages.

### Pipeline (§13.7)
- [ ] Routes `/v1/posts`: CRUD (`posts.read`/`posts.write`), targets selection, validate (runs `MediaPolicy` for every target), publish now (`posts.publish`), schedule (`scheduled_at`, stored in UTC, displayed in `publishing.default_timezone`), cancel, retry failed targets, delete published (remote delete per target when possible).
- [ ] Job `publishing.publish` per target with the durable marker (`external_post_id`) checked before any provider call; status transitions `draft → scheduled → publishing → published | partially_failed | failed`.
- [ ] Scheduler: cron `publishing.scheduler` declared with `defineCron({ scope: 'tenant', schedule: '* * * * *', configurable: false })` (§12.6) enqueues due posts of the tenant; the per-minute schedule is fixed for everyone and the cron is neither disabled nor edited from the panel.

### Insights (§13.8)
- [ ] Cron `publishing.insights` declared with `defineCron({ scope: 'tenant', schedule: every 6 h, configurable: true, tenantAdjustable: true, minIntervalMinutes: 60 })` (§12.6) for targets published in the last 30 days; stored in `social_post_targets.insights`; rate-limit aware.

### Panel (§16.2)
- [ ] Publishing feature: composer (text, media from file manager, link preview, per-network preview), target picker, validation feedback, schedule picker with timezone, calendar (month/week) and list views, post detail with per-target status, errors, retry, insights cards.

### Tests
- [ ] Contract tests for both connectors (success, container `IN_PROGRESS` → `FINISHED`, `ERROR`, rate limit, token invalid).
- [ ] Integration: policy violations, partial failure marking, idempotent republish after worker crash, scheduled post published within a minute of its time, delete removes remote targets.
- [ ] Isolation manifest updated for `/v1/posts/*`.

## Deliverables

- Publishing module, connectors, calendar UI, insights.

## Acceptance criteria

1. A post with one image targeting a Facebook test Page and an Instagram test account publishes to both; the detail page shows each `external_post_id` and, after the insights cron runs, impressions and reach.
2. A post scheduled 2 minutes ahead is published automatically; cancelling before the time prevents publication.
3. A 4:5 image accepted by Instagram but a 30 MB video rejected by policy are reported at author time, not at publish time.
4. Killing the worker during `publishing.publish` and restarting does not create a duplicate remote post.
5. Failure of the Instagram target leaves the Facebook target published and the post `partially_failed`; retry publishes only the failed target.
6. Isolation suite green.

## Out of scope

Comment moderation, ads, stories, LinkedIn/X/TikTok, AI captioning.

## Spec refs

§7.5, §11.5, §12.5, §12.6, §13.7, §13.8, §16.2.
