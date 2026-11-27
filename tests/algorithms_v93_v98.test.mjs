// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateAnalyticsCadence, nextTikTokVideoIdCheck } from '../src/analytics_cadence.mjs'
import { computeNextSlots } from '../src/posting_schedule.mjs'
import { reflowChannelQueue } from '../src/reflow_queue.mjs'
import { computeNextOccurrence, evaluateGbpAndPlatformReconcile, evaluateWebhookAutoPause } from '../src/recurrence_gbp.mjs'

const WEEK_MON_WED_0900 = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day,
  enabled: day === 1 || day === 3,
  times: day === 1 || day === 3 ? ['09:00'] : []
}))

test('V93 SyncCadence enforces 60m first read delay, X cost cadence, FB Reel node flag, and TikTok sweep', () => {
  const tooEarly = evaluateAnalyticsCadence({
    platform: 'youtube',
    publishedAtIso: '2026-11-27T09:30:00.000Z',
    nowIso: '2026-11-27T10:00:00.000Z'
  })
  assert.equal(tooEarly.shouldSync, false)
  assert.equal(tooEarly.reason, 'wait_first_read_delay')

  const fbReel = evaluateAnalyticsCadence({
    platform: 'facebook',
    contentType: 'facebook_reel',
    publishedAtIso: '2026-11-26T08:00:00.000Z',
    nowIso: '2026-11-27T10:00:00.000Z'
  })
  assert.equal(fbReel.shouldSync, true)
  assert.equal(fbReel.requiresReelNodeDeletionConfirm, true)

  const ttSweep = nextTikTokVideoIdCheck({
    publishedAtIso: '2026-11-27T09:50:00.000Z',
    nowIso: '2026-11-27T10:00:00.000Z',
    hasPublicVideoId: false
  })
  assert.equal(ttSweep.shouldCheck, true)
  assert.equal(ttSweep.intervalSec, 600)
})

test('V95 PostingSchedule & ReflowChannelQueue respect IANA timezone, pending_approval reservation, and Top shift', () => {
  const next = computeNextSlots({
    days: WEEK_MON_WED_0900,
    timezone: 'Asia/Ho_Chi_Minh',
    afterIso: '2026-11-30T01:00:00.000Z', // Mon 08:00 ICT
    count: 2
  })
  assert.equal(next.timezone, 'Asia/Ho_Chi_Minh')
  assert.equal(next.slots[0].utcIso, '2026-11-30T02:00:00.000Z') // Mon 09:00 ICT
  assert.equal(next.slots[1].utcIso, '2026-12-02T02:00:00.000Z') // Wed 09:00 ICT

  // Legacy timezone alias normalization (matches TryPost #479/#488)
  const aliased = computeNextSlots({
    days: WEEK_MON_WED_0900,
    timezone: 'Asia/Saigon',
    afterIso: '2026-11-30T01:00:00.000Z',
    count: 1
  })
  assert.equal(aliased.timezone, 'Asia/Ho_Chi_Minh')
  assert.equal(aliased.slots[0].utcIso, '2026-11-30T02:00:00.000Z')

  // DST spring-forward gap (2026-03-08 02:30 America/New_York -> 03:30 EDT = 07:30Z, must NOT shift backward!)
  const sun0230 = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: day === 0, times: day === 0 ? ['02:30'] : [] }))
  const dstSpring = computeNextSlots({
    days: sun0230,
    timezone: 'America/New_York',
    afterIso: '2026-03-08T06:45:00.000Z', // 01:45 EST
    count: 1
  })
  assert.equal(dstSpring.slots[0].utcIso, '2026-03-08T07:30:00.000Z')
  assert.equal(dstSpring.slots[0].localLabel, '2026-03-08 03:30')

  // DST fall-back overlap (2026-11-01 01:30 America/New_York -> first occurrence 05:30Z EDT)
  const sun0130 = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: day === 0, times: day === 0 ? ['01:30'] : [] }))
  const dstFall = computeNextSlots({
    days: sun0130,
    timezone: 'America/New_York',
    afterIso: '2026-11-01T05:00:00.000Z', // 01:00 EDT
    count: 1
  })
  assert.equal(dstFall.slots[0].utcIso, '2026-11-01T05:30:00.000Z')

  // Slot 1 held by pending_approval (cho_duyet) must NOT be stolen by new queued post
  const reflow = reflowChannelQueue({
    days: WEEK_MON_WED_0900,
    timezone: 'Asia/Ho_Chi_Minh',
    nowIso: '2026-11-30T00:00:00.000Z',
    insertPostId: 'post_new',
    position: 'next',
    posts: [
      { id: 'post_pending', status: 'pending_approval', scheduleMode: 'queue', scheduledAtIso: '2026-11-30T02:00:00.000Z' }
    ]
  })
  assert.equal(reflow.assignments.find((a) => a.id === 'post_new').scheduledAtIso, '2026-12-02T02:00:00.000Z')
})

test('V95 DST transitions handle UTC>=+12 (Pacific/Auckland spring-forward & fall-back)', () => {
  const sun0230 = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: day === 0, times: day === 0 ? ['02:30'] : [] }))
  const nzSpring = computeNextSlots({ days: sun0230, timezone: 'Pacific/Auckland', afterIso: '2026-09-26T13:30:00.000Z', count: 1 })
  assert.equal(nzSpring.slots[0].utcIso, '2026-09-26T14:30:00.000Z')
  assert.equal(nzSpring.slots[0].localLabel, '2026-09-27 03:30')
  const nzFall = computeNextSlots({ days: sun0230, timezone: 'Pacific/Auckland', afterIso: '2026-04-04T13:00:00.000Z', count: 1 })
  assert.equal(nzFall.slots[0].utcIso, '2026-04-04T13:30:00.000Z')
  assert.equal(nzFall.slots[0].localLabel, '2026-04-05 02:30')
})

test('V96 & V98 Recurrence stays drift-free on month-end, GBP holds PendingReview up to 24h, LinkedIn 422 guarded, webhook pauses at 5', () => {
  // Series origin Jan 31 -> Feb 28 -> Mar 31 (no drift to 28!)
  const mar = computeNextOccurrence({
    originAtIso: '2026-01-31T02:00:00.000Z',
    currentAtIso: '2026-02-28T02:00:00.000Z',
    nowIso: '2026-02-28T02:05:00.000Z',
    frequency: 'month',
    interval: 1,
    remaining: 3,
    timezone: 'Asia/Ho_Chi_Minh'
  })
  assert.equal(mar.hasNext, true)
  assert.equal(mar.nextAtIso, '2026-03-31T02:00:00.000Z')

  const gbpPending = evaluateGbpAndPlatformReconcile({
    platform: 'google_business',
    providerState: 'PROCESSING',
    submittedAtIso: '2026-11-27T08:00:00.000Z',
    nowIso: '2026-11-27T10:00:00.000Z'
  })
  assert.equal(gbpPending.publishStatus, 'pending_review')

  const gbpExpired = evaluateGbpAndPlatformReconcile({
    platform: 'google_business',
    providerState: 'PROCESSING',
    submittedAtIso: '2026-11-26T08:00:00.000Z',
    nowIso: '2026-11-27T10:00:00.000Z'
  })
  assert.equal(gbpExpired.publishStatus, 'rejected')

  const li422 = evaluateGbpAndPlatformReconcile({
    platform: 'linkedin',
    httpStatus: 422,
    errorBody: '{"message":"Content is a duplicate of a previous share"}'
  })
  assert.equal(li422.markFailed, false)
  assert.equal(li422.publishStatus, 'needs_reconcile_live_duplicate')

  assert.equal(evaluateWebhookAutoPause(4).shouldPause, false)
  assert.equal(evaluateWebhookAutoPause(5).shouldPause, true)
})
