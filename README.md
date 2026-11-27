# autovideo-publish-engine-agpl

Standalone **GNU AGPL-3.0** social publishing algorithm engine (CLI + loopback HTTP microservice) adapted from [TryPost](https://github.com/trypostit/trypost) (`43c4561`, v2.1.0).

## Purpose & Process Isolation

This repository contains **only** the public, AGPL-3.0-licensed social publishing algorithms (rate-limit reset parsing, multi-class retry/backoff, publish checkpoints, per-channel rate limiting, media rules SSOT, cover-polling policy, analytics cadence, IANA weekly posting schedules & queue reflow, drift-free recurrence, Google Business Profile review reconciliation, and comment-duplication guard).

It runs as an **independent OS process** communicating exclusively over minimal JSON stdin/stdout (CLI) or loopback HTTP (`127.0.0.1`), and does not contain any proprietary application code.

## Upstream Attribution & License (AGPL-3.0)

- **License:** GNU Affero General Public License v3.0 — see [LICENSE](./LICENSE).
- **Upstream Source:** [https://github.com/trypostit/trypost](https://github.com/trypostit/trypost) (commit `43c4561`, tag `v2.1.0`, AGPL-3.0).
- **Modifications Log:** See [MODIFICATIONS.md](./MODIFICATIONS.md) and [NOTICE.md](./NOTICE.md).
- **Network Source Offer (AGPL-3.0 §13):** When running as an HTTP service, `GET /agpl/source` (and CLI `source-info`) serves the canonical public source repository URL, commit reference, license link, and modification summary.

## Quick Usage

### 1. Run standalone HTTP service (loopback)

```bash
node bin/server.mjs --host 127.0.0.1 --port 4891
```

Key endpoints:
- `GET /health` — liveness & version
- `GET /agpl/source` — AGPL-3.0 §13 Corresponding Source offer (JSON / HTML)
- `POST /v1/retry/reset` — unified rate-limit reset parser (`NetworkLimitReset`)
- `POST /v1/retry/plan` — multi-class retry/backoff & stuck recovery (`LimitRetryPolicy`, `RecoverStuckPosts`)
- `POST /v1/checkpoint/extract` — publish checkpoint parser & cleanup mask (`PublishCheckpoint`)
- `POST /v1/rate-limit/evaluate` — 2-tier per-channel + shared app rate limiter (`AnalyticsRateLimits`)
- `POST /v1/media/validate` — SSOT media validation (`ContentType`, `ContentTypeCompatibleWithMedia`, `HeicConverter`)
- `POST /v1/media/cover-policy` — YouTube & Facebook Reel soft cover polling policy (`SetYouTubeCover`, `SetFacebookReelCover`)
- `POST /v1/analytics/cadence` — metrics sync cadence & TikTok `publish_id -> video_id` sweep schedule (`SyncCadence`, `ResolveTikTokVideoId`)
- `POST /v1/comment/guard` — unconfirmed first-comment duplicate guard (`InstagramPublisher::publishFirstComment`)
- `POST /v1/schedule/next-slots` — IANA timezone DST-aware weekly posting slots (`PostingSchedule`, `Timezone`)
- `POST /v1/schedule/reflow` — channel queue reflow preserving `pending_approval` slots (`ReflowChannelQueue`)
- `POST /v1/schedule/next-occurrence` — month-end/leap-day/DST drift-free recurrence (`ScheduleNextOccurrence`)
- `POST /v1/gbp/reconcile-state` — Google Business Profile `PendingReview` 24h reconciliation & LinkedIn 422 duplicate guard

### 2. Run single-shot CLI over JSON stdio

```bash
echo '{"headers":{"Retry-After":"120"}}' | node bin/cli.mjs retry-reset
node bin/cli.mjs source-info
```

### 3. Tests

```bash
npm test
npm run check:size
```
