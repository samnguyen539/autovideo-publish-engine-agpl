// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Support/Social/LimitRetryPolicy.php, app/Jobs/PublishToSocialPlatform.php,
//                 app/Console/Commands/RecoverStuckPosts.php (V90).

import { resolveNetworkLimitReset } from './network_limit_reset.mjs'

export const LIMIT_BACKOFF_SECONDS = Object.freeze([3600, 7200, 14400])
export const MAX_LIMIT_DELAY_SECONDS = 86400
export const DEFAULT_OUTAGE_RETRY_DELAY_SECONDS = 300
export const MAX_OUTAGE_RETRIES = 3
export const STUCK_IN_FLIGHT_CEILING_SECONDS = 3600

export function withSeparateRetryCounters(context = {}) {
  const ctx = context && typeof context === 'object' ? { ...context } : {}
  if (!('max_retries' in ctx) || 'processing_retry_count' in ctx) return ctx
  return {
    ...ctx,
    processing_retry_count: Number(ctx.retry_count || 0),
    retry_count: 0
  }
}

export function nextLimitAttemptAt(retriesSoFar, networkResetMs, nowMs) {
  const backoff = LIMIT_BACKOFF_SECONDS[retriesSoFar]
  if (backoff === undefined) return null
  const retryAtMs = nowMs + backoff * 1000
  if (networkResetMs === null || networkResetMs <= retryAtMs) return retryAtMs
  const ceilingMs = nowMs + MAX_LIMIT_DELAY_SECONDS * 1000
  return networkResetMs > ceilingMs ? ceilingMs : networkResetMs
}

/**
 * Pure retry planner supporting 3 separate retry classes (limit, processing, outage).
 */
export function planPublishRetry(input = {}) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const failureClass = input.failureClass || 'outage'
  const prev = withSeparateRetryCounters(input.errorContext || {})

  if (failureClass === 'limit') {
    const retriesSoFar = Math.max(0, Math.trunc(Number(prev.limit_retries || 0)))
    const headerReset = input.networkResetIso
      ? { resetAtIso: input.networkResetIso }
      : resolveNetworkLimitReset({ headers: input.headers, body: input.body, nowIso: new Date(safeNowMs).toISOString() })
    const resetMs = headerReset.resetAtIso ? Date.parse(headerReset.resetAtIso) : null
    const nextMs = nextLimitAttemptAt(retriesSoFar, Number.isFinite(resetMs) ? resetMs : null, safeNowMs)
    if (nextMs === null) {
      return { shouldRetry: false, action: 'fail_exhausted', counterKey: 'limit_retries', nextCount: retriesSoFar, retryAtIso: null, delaySec: null }
    }
    return {
      shouldRetry: true,
      action: 'wait_limit_retry',
      counterKey: 'limit_retries',
      nextCount: retriesSoFar + 1,
      retryAtIso: new Date(nextMs).toISOString(),
      delaySec: Math.ceil((nextMs - safeNowMs) / 1000),
      dropCheckpoints: ['tiktok_publish_id', 'tiktok_status', 'tiktok_init_at', 'tiktok_derivative_paths', 'x_media']
    }
  }

  const isProcessing = failureClass === 'processing'
  const counterKey = isProcessing ? 'processing_retry_count' : 'retry_count'
  const maxRetries = Number(input.maxRetries ?? (isProcessing ? 120 : MAX_OUTAGE_RETRIES))
  const delaySec = Number(input.retryDelaySeconds ?? (isProcessing ? 60 : DEFAULT_OUTAGE_RETRY_DELAY_SECONDS))
  const nextCount = Math.max(0, Math.trunc(Number(prev[counterKey] || 0))) + 1

  if (nextCount > maxRetries) {
    return { shouldRetry: false, action: 'fail_exhausted', counterKey, nextCount, retryAtIso: null, delaySec: null }
  }
  const nextMs = safeNowMs + Math.max(1, delaySec) * 1000
  return {
    shouldRetry: true,
    action: isProcessing ? 'reschedule_processing' : 'reschedule_outage',
    counterKey,
    nextCount,
    retryAtIso: new Date(nextMs).toISOString(),
    delaySec: Math.max(1, delaySec),
    dropCheckpoints: []
  }
}

/**
 * Port of RecoverStuckPosts.php: recover only posts stuck >1h with no scheduled retry_at waiting.
 */
export function evaluateStuckPostRecovery(input = {}) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const thresholdSec = Number(input.thresholdSeconds ?? STUCK_IN_FLIGHT_CEILING_SECONDS)
  const retryAtMs = input.retryAtIso ? Date.parse(input.retryAtIso) : null
  if (retryAtMs && Number.isFinite(retryAtMs) && retryAtMs > safeNowMs) {
    return { action: 'keep_waiting_retry', reason: 'retry_at_in_future' }
  }
  const updatedMs = input.updatedAtIso ? Date.parse(input.updatedAtIso) : null
  if (!updatedMs || !Number.isFinite(updatedMs)) {
    return { action: 'mark_failed_stuck', reason: 'missing_timestamp' }
  }
  const ageSec = Math.floor((safeNowMs - updatedMs) / 1000)
  if (ageSec < thresholdSec) {
    return { action: 'keep_in_flight', reason: 'within_ceiling', ageSec, thresholdSec }
  }
  return { action: 'mark_failed_stuck', reason: 'exceeded_stuck_ceiling', ageSec, thresholdSec }
}
