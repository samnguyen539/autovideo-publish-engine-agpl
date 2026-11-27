// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveNetworkLimitReset } from '../src/network_limit_reset.mjs'
import { evaluateStuckPostRecovery, planPublishRetry } from '../src/limit_retry_policy.mjs'
import { evaluateFirstCommentGuard, extractPublishCheckpoint, stripExpiredCheckpointsForLimitRetry } from '../src/publish_checkpoint.mjs'
import { evaluateChannelRateLimit } from '../src/analytics_rate_limits.mjs'
import { evaluateCoverPollPolicy, validateMediaForContentType } from '../src/media_validator.mjs'

test('V89 NetworkLimitReset picks latest future instant across Retry-After, epoch, body, and Meta BUC header', () => {
  const nowIso = '2026-11-27T10:00:00.000Z'
  const res = resolveNetworkLimitReset({
    nowIso,
    headers: {
      'Retry-After': '120',
      'x-rate-limit-reset': String(Math.floor(Date.parse('2026-11-27T10:05:00.000Z') / 1000)),
      'X-Business-Use-Case-Usage': JSON.stringify({
        '12345': [{ call_count: 100, estimated_time_to_regain_access: 25 }]
      })
    },
    body: { parameters: { retry_after: 60 } }
  })
  assert.equal(res.winningSource, 'x-business-use-case-usage')
  assert.equal(res.retryAfterSec, 1500)
  assert.equal(res.resetAtIso, '2026-11-27T10:25:00.000Z')
})

test('V90 LimitRetryPolicy enforces 1h->2h->4h backoff, respects reset header capped at 24h, and separates 3 counters', () => {
  const nowIso = '2026-11-27T10:00:00.000Z'
  const r1 = planPublishRetry({ failureClass: 'limit', nowIso, errorContext: {} })
  assert.equal(r1.shouldRetry, true)
  assert.equal(r1.delaySec, 3600)
  assert.equal(r1.nextCount, 1)

  const rCap = planPublishRetry({
    failureClass: 'limit',
    nowIso,
    errorContext: { limit_retries: 1 },
    headers: { 'Retry-After': String(48 * 3600) }
  })
  assert.equal(rCap.delaySec, 86400)

  const rExhausted = planPublishRetry({ failureClass: 'limit', nowIso, errorContext: { limit_retries: 3 } })
  assert.equal(rExhausted.shouldRetry, false)
  assert.equal(rExhausted.action, 'fail_exhausted')

  const proc = planPublishRetry({ failureClass: 'processing', nowIso, errorContext: { retry_count: 2 } })
  assert.equal(proc.counterKey, 'processing_retry_count')
  assert.equal(proc.nextCount, 1)

  const stuckWait = evaluateStuckPostRecovery({ nowIso, updatedAtIso: '2026-11-27T08:00:00.000Z', retryAtIso: '2026-11-27T11:00:00.000Z' })
  assert.equal(stuckWait.action, 'keep_waiting_retry')
  const stuckFail = evaluateStuckPostRecovery({ nowIso, updatedAtIso: '2026-11-27T08:00:00.000Z' })
  assert.equal(stuckFail.action, 'mark_failed_stuck')
})

test('V90/V94 PublishCheckpoint & first-comment unconfirmed guard prevent duplicate resends', () => {
  const ctx = {
    tiktok_publish_id: 'pub_99',
    instagram_workflow: { container_id: 'c_1' },
    instagram_comment_pending: true,
    x_media: { m1: 'xm_1' }
  }
  const cp = extractPublishCheckpoint(ctx)
  assert.equal(cp.tiktokPublishId, 'pub_99')
  assert.equal(cp.instagramCommentUnconfirmed, true)
  assert.equal(cp.canSkipMediaRecheck, true)

  const cleaned = stripExpiredCheckpointsForLimitRetry(ctx)
  assert.equal(cleaned.tiktok_publish_id, undefined)
  assert.equal(cleaned.x_media, undefined)
  assert.deepEqual(cleaned.instagram_workflow, { container_id: 'c_1' })

  const blocked = evaluateFirstCommentGuard({ errorContext: ctx })
  assert.equal(blocked.allowSend, false)
  assert.equal(blocked.status, 'block_unconfirmed_in_flight')
})

test('V91 AnalyticsRateLimits isolates 429 cooldown per (platform, accountId) without blocking other channels', () => {
  const nowIso = '2026-11-27T10:00:00.000Z'
  const cooldowns = { 'tiktok:account:acc_1': '2026-11-27T22:00:00.000Z' }
  const blocked = evaluateChannelRateLimit({ platform: 'tiktok', accountId: 'acc_1', nowIso, channelCooldowns: cooldowns })
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.blockedBy, 'channel_cooldown')
  assert.equal(blocked.isolated, true)

  const otherYt = evaluateChannelRateLimit({ platform: 'youtube', accountId: 'yt_1', nowIso, channelCooldowns: cooldowns })
  assert.equal(otherYt.allowed, true)
})

test('V92 MediaValidator SSOT supports HEIC transcode, refuses HEIC sequence, enforces Shorts 180s + #545 ratio warning & soft cover policy', () => {
  const heicOk = validateMediaForContentType({
    contentType: 'instagram_feed',
    media: [{ kind: 'image', filename: 'IMG_001.HEIC', mime: 'image/heic', width: 1080, height: 1350, sizeBytes: 2 * 1024 * 1024 }]
  })
  assert.equal(heicOk.ok, true)
  assert.equal(heicOk.status, 'needs_transcode')
  assert.equal(heicOk.actions[0].type, 'convert_heic_to_jpeg_orient')

  const heicSeq = validateMediaForContentType({
    contentType: 'instagram_feed',
    media: [{ kind: 'image', filename: 'burst.heic', mime: 'image/heic-sequence', sizeBytes: 1024 }]
  })
  assert.equal(heicSeq.ok, false)

  const ytShort = validateMediaForContentType({
    contentType: 'youtube_short',
    media: [{ kind: 'video', filename: 'clip.mp4', durationSec: 175, width: 1920, height: 1080, sizeBytes: 10 * 1024 * 1024 }]
  })
  assert.equal(ytShort.ok, true)
  assert.equal(ytShort.warnings.length, 1)

  const docRejected = validateMediaForContentType({
    contentType: 'instagram_feed',
    media: [{ kind: 'document', filename: 'deck.pdf', mime: 'application/pdf', sizeBytes: 5 * 1024 * 1024 }]
  })
  assert.equal(docRejected.ok, false)

  const docLinkedInTooBig = validateMediaForContentType({
    contentType: 'linkedin_post',
    media: [{ kind: 'document', filename: 'huge.pdf', mime: 'application/pdf', sizeBytes: 120 * 1024 * 1024 }]
  })
  assert.equal(docLinkedInTooBig.ok, false)

  const coverTimeout = evaluateCoverPollPolicy({ attempt: 30, processingStatus: 'processing' })
  assert.equal(coverTimeout.keepPostPublished, true)
  assert.equal(coverTimeout.nextAction, 'record_soft_warning')
})
