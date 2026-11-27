// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Actions/Post/ScheduleNextOccurrence.php, app/Enums/Post/RecurrenceFrequency.php,
//                 app/Jobs/ReconcileGoogleBusinessPost.php, app/Services/WebhookService.php (V96 & V98).
// Modification (2026-11-27): added LinkedIn HTTP 422 duplicate guard addressing upstream Issue #537.

import { getLocalParts, MAX_INSTANT_MS, normalizeTimezone, zonedWallClockToUtcMs } from './posting_schedule.mjs'

export const GBP_REVIEW_CEILING_HOURS = 24
export const WEBHOOK_AUTO_PAUSE_FAILURES = 5

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function advanceLocal(origin, frequency, steps, tz) {
  if (frequency === 'day') {
    const d = new Date(Date.UTC(origin.year, origin.month - 1, origin.day + steps))
    return zonedWallClockToUtcMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), origin.hour, origin.minute, tz)
  }
  if (frequency === 'week') {
    const d = new Date(Date.UTC(origin.year, origin.month - 1, origin.day + steps * 7))
    return zonedWallClockToUtcMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), origin.hour, origin.minute, tz)
  }
  if (frequency === 'month') {
    const totalMonths = (origin.month - 1) + steps
    const y = origin.year + Math.floor(totalMonths / 12)
    const m = ((totalMonths % 12) + 12) % 12 + 1
    const day = Math.min(origin.day, daysInMonth(y, m))
    return zonedWallClockToUtcMs(y, m, day, origin.hour, origin.minute, tz)
  }
  if (frequency === 'year') {
    const y = origin.year + steps
    const day = Math.min(origin.day, daysInMonth(y, origin.month))
    return zonedWallClockToUtcMs(y, origin.month, day, origin.hour, origin.minute, tz)
  }
  throw new Error(`Unsupported recurrence frequency: ${frequency}`)
}

/**
 * Drift-free recurrence planner from series origin (preserves month-end/leap-day & local wall clock across DST).
 */
export function computeNextOccurrence(input = {}) {
  const frequency = String(input.frequency || '').toLowerCase()
  const interval = Math.max(1, Math.trunc(Number(input.interval || 1)))
  const remaining = Math.max(0, Math.trunc(Number(input.remaining ?? 0)))
  const tz = normalizeTimezone(input.timezone || 'UTC')
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const curMs = Date.parse(input.currentAtIso)
  if (!Number.isFinite(curMs) || remaining <= 0) return { hasNext: false, nextAtIso: null, remainingAfter: 0 }

  let origin = getLocalParts(curMs, tz)
  let index = 0
  if (input.originAtIso && Number.isFinite(Date.parse(input.originAtIso))) {
    const candOrigin = getLocalParts(Date.parse(input.originAtIso), tz)
    let k = 0
    let occMs = advanceLocal(candOrigin, frequency, 0, tz)
    while (occMs < curMs && k < 5000) {
      k++
      occMs = advanceLocal(candOrigin, frequency, interval * k, tz)
    }
    if (occMs === curMs) {
      origin = candOrigin
      index = k
    }
  }

  let steps = 1
  let nextMs = advanceLocal(origin, frequency, interval * (index + steps), tz)
  while (steps <= remaining && nextMs <= nowMs) {
    steps++
    nextMs = advanceLocal(origin, frequency, interval * (index + steps), tz)
  }
  const left = remaining - steps
  if (left < 0 || nextMs > MAX_INSTANT_MS) return { hasNext: false, nextAtIso: null, remainingAfter: 0 }
  return {
    hasNext: true,
    nextAtIso: new Date(nextMs).toISOString(),
    remainingAfter: left,
    timezone: tz,
    originAtIso: new Date(zonedWallClockToUtcMs(origin.year, origin.month, origin.day, origin.hour, origin.minute, tz)).toISOString()
  }
}

/**
 * Port of ReconcileGoogleBusinessPost.php (24h PendingReview ceiling) + LinkedIn HTTP 422 duplicate guard (#537).
 */
export function evaluateGbpAndPlatformReconcile(input = {}) {
  const platform = String(input.platform || 'google_business').toLowerCase()
  if (platform === 'linkedin') {
    const status = Number(input.httpStatus || 0)
    const msg = String(input.errorBody || '').toLowerCase()
    if (status === 422 && (msg.includes('duplicate') || msg.includes('already exists'))) {
      return {
        publishStatus: 'needs_reconcile_live_duplicate',
        markFailed: false,
        reason: 'LinkedIn HTTP 422 duplicate may already be live (mitigates TryPost #537); verify remote post before marking failed.'
      }
    }
    return { publishStatus: status >= 200 && status < 300 ? 'published' : 'failed', markFailed: status >= 400 }
  }

  const state = String(input.providerState || 'PROCESSING').toUpperCase()
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const submittedMs = input.submittedAtIso ? Date.parse(input.submittedAtIso) : nowMs
  const elapsedHours = (nowMs - submittedMs) / 3_600_000

  if (state === 'LIVE' || state === 'RECURRING') return { publishStatus: 'published', providerState: state }
  if (state === 'REJECTED') return { publishStatus: 'rejected', providerState: state, reason: 'rejected_in_review' }
  if (elapsedHours >= GBP_REVIEW_CEILING_HOURS) {
    return { publishStatus: 'rejected', providerState: state, reason: 'review_unconfirmed_24h_ceiling' }
  }
  return { publishStatus: 'pending_review', providerState: state, recheckAfterSec: 300 }
}

export function evaluateWebhookAutoPause(consecutiveFailures) {
  const count = Math.max(0, Math.trunc(Number(consecutiveFailures || 0)))
  return { shouldPause: count >= WEBHOOK_AUTO_PAUSE_FAILURES, consecutiveFailures: count, threshold: WEBHOOK_AUTO_PAUSE_FAILURES }
}
