// SPDX-License-Identifier: AGPL-3.0-only
// Command & HTTP JSON dispatcher for autovideo-publish-engine-agpl.

import { ENGINE_VERSION, getAgplSourceOffer } from './agpl_notice.mjs'
import { resolveNetworkLimitReset } from './network_limit_reset.mjs'
import { evaluateStuckPostRecovery, planPublishRetry } from './limit_retry_policy.mjs'
import { evaluateFirstCommentGuard, extractPublishCheckpoint, stripExpiredCheckpointsForLimitRetry } from './publish_checkpoint.mjs'
import { evaluateChannelRateLimit } from './analytics_rate_limits.mjs'
import { listContentTypes } from './content_type_rules.mjs'
import { evaluateCoverPollPolicy, validateMediaForContentType } from './media_validator.mjs'
import { evaluateAnalyticsCadence, nextTikTokVideoIdCheck } from './analytics_cadence.mjs'
import { computeNextSlots } from './posting_schedule.mjs'
import { reflowChannelQueue } from './reflow_queue.mjs'
import { computeNextOccurrence, evaluateGbpAndPlatformReconcile, evaluateWebhookAutoPause } from './recurrence_gbp.mjs'

export const ROUTES = Object.freeze({
  'source-info': () => getAgplSourceOffer(),
  'health': () => ({
    ok: true,
    name: 'autovideo-publish-engine-agpl',
    version: ENGINE_VERSION,
    license: 'AGPL-3.0-only',
    pid: process.pid,
    rssBytes: process.memoryUsage().rss,
    uptimeSec: Math.round(process.uptime()),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version
  }),
  'retry-reset': (p) => resolveNetworkLimitReset(p),
  'retry-plan': (p) => planPublishRetry(p),
  'stuck-recovery': (p) => evaluateStuckPostRecovery(p),
  'checkpoint-extract': (p) => ({
    ...extractPublishCheckpoint(p?.errorContext ?? p),
    cleanedForLimitRetry: stripExpiredCheckpointsForLimitRetry(p?.errorContext ?? p)
  }),
  'comment-guard': (p) => evaluateFirstCommentGuard(p),
  'rate-limit-evaluate': (p) => evaluateChannelRateLimit(p),
  'media-types': () => ({ contentTypes: listContentTypes() }),
  'media-validate': (p) => validateMediaForContentType(p),
  'media-cover-policy': (p) => evaluateCoverPollPolicy(p),
  'analytics-cadence': (p) => evaluateAnalyticsCadence(p),
  'tiktok-video-id-check': (p) => nextTikTokVideoIdCheck(p),
  'schedule-next-slots': (p) => computeNextSlots(p),
  'schedule-reflow': (p) => reflowChannelQueue(p),
  'schedule-next-occurrence': (p) => computeNextOccurrence(p),
  'gbp-reconcile': (p) => evaluateGbpAndPlatformReconcile(p),
  'webhook-auto-pause': (p) => evaluateWebhookAutoPause(p?.consecutiveFailures)
})

export const HTTP_PATH_TO_CMD = Object.freeze({
  '/health': 'health',
  '/agpl/source': 'source-info',
  '/v1/retry/reset': 'retry-reset',
  '/v1/retry/plan': 'retry-plan',
  '/v1/retry/stuck-recovery': 'stuck-recovery',
  '/v1/checkpoint/extract': 'checkpoint-extract',
  '/v1/comment/guard': 'comment-guard',
  '/v1/rate-limit/evaluate': 'rate-limit-evaluate',
  '/v1/media/types': 'media-types',
  '/v1/media/validate': 'media-validate',
  '/v1/media/cover-policy': 'media-cover-policy',
  '/v1/analytics/cadence': 'analytics-cadence',
  '/v1/analytics/tiktok-video-id-check': 'tiktok-video-id-check',
  '/v1/schedule/next-slots': 'schedule-next-slots',
  '/v1/schedule/reflow': 'schedule-reflow',
  '/v1/schedule/next-occurrence': 'schedule-next-occurrence',
  '/v1/gbp/reconcile-state': 'gbp-reconcile',
  '/v1/webhook/auto-pause': 'webhook-auto-pause'
})

export function dispatchCommand(cmd, payload = {}) {
  const fn = ROUTES[cmd]
  if (!fn) {
    const err = new Error(`Unknown command: ${cmd}`)
    err.statusCode = 404
    throw err
  }
  return fn(payload || {})
}
