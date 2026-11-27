// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream file: app/Support/Analytics/AnalyticsRateLimits.php (V91).

export const PER_ACCOUNT_PER_MINUTE = 30

export const SHARED_PLATFORM_CAPS = Object.freeze({
  x: { maxPerMinute: 600, scope: 'app' },
  tiktok: { maxPerMinute: 500, scope: 'app' },
  bluesky: { maxPerMinute: 500, scope: 'pds' },
  mastodon: { maxPerMinute: 50, scope: 'instance' }
})

export function buildRateLimitBuckets(input = {}) {
  const platform = String(input.platform || '').toLowerCase().trim()
  const accountId = String(input.accountId || '').trim()
  if (!platform || !accountId) {
    return [{ key: 'missing', maxPerMinute: PER_ACCOUNT_PER_MINUTE }]
  }
  const buckets = [{ key: `${platform}:account:${accountId}`, maxPerMinute: PER_ACCOUNT_PER_MINUTE }]
  const shared = SHARED_PLATFORM_CAPS[platform]
  if (shared) {
    const suffix =
      shared.scope === 'pds'
        ? `pds:${String(input.host || 'default')}`
        : shared.scope === 'instance'
          ? `instance:${String(input.host || 'default')}`
          : 'app'
    buckets.push({ key: `${platform}:${suffix}`, maxPerMinute: shared.maxPerMinute })
  }
  return buckets
}

/**
 * Pure 2-tier rate-limit & isolated per-channel cooldown evaluator.
 * One channel hitting 429 ONLY cools down its own (platform, accountId) key, never starving other channels.
 */
export function evaluateChannelRateLimit(input = {}) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const buckets = buildRateLimitBuckets(input)
  const usageByKey = input.usageByKey && typeof input.usageByKey === 'object' ? input.usageByKey : {}
  const cooldowns = input.channelCooldowns && typeof input.channelCooldowns === 'object' ? input.channelCooldowns : {}
  const channelKey = buckets[0].key
  const cooldownUntilMs = cooldowns[channelKey] ? Date.parse(cooldowns[channelKey]) : null

  if (cooldownUntilMs && Number.isFinite(cooldownUntilMs) && cooldownUntilMs > safeNowMs) {
    return {
      allowed: false,
      blockedBy: 'channel_cooldown',
      channelKey,
      retryAfterSec: Math.ceil((cooldownUntilMs - safeNowMs) / 1000),
      isolated: true,
      buckets
    }
  }

  for (const b of buckets) {
    const used = Math.max(0, Math.trunc(Number(usageByKey[b.key] || 0)))
    if (used >= b.maxPerMinute) {
      return {
        allowed: false,
        blockedBy: b.key === channelKey ? 'account_bucket' : 'shared_platform_guard',
        bucketKey: b.key,
        channelKey,
        used,
        maxPerMinute: b.maxPerMinute,
        retryAfterSec: 60,
        isolated: b.key === channelKey,
        buckets
      }
    }
  }

  return {
    allowed: true,
    blockedBy: null,
    channelKey,
    isolated: true,
    buckets
  }
}
