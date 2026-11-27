// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Support/Analytics/SyncCadence.php, app/Jobs/ResolveTikTokVideoId.php,
//                 app/Console/Commands/ResolveTikTokVideoIds.php (V93).

export const METRICS_WINDOW_DAYS = 30
export const MASTODON_METRICS_WINDOW_DAYS = 31
export const X_METRICS_DAYS = Object.freeze([2, 3, 7, 14, 28])
export const FIRST_READ_DELAY_MINUTES = 60
export const TIKTOK_FIRST_RESOLVE_DELAY_SECONDS = 60

export function metricsWindowDays(platform) {
  const p = String(platform || '').toLowerCase().trim()
  if (p === 'x') return Math.max(...X_METRICS_DAYS)
  if (p === 'mastodon') return MASTODON_METRICS_WINDOW_DAYS
  return METRICS_WINDOW_DAYS
}

/**
 * Determine next metrics sync action & TikTok publish_id -> video_id sweep delay.
 */
export function evaluateAnalyticsCadence(input = {}) {
  const platform = String(input.platform || '').toLowerCase().trim()
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const pubMs = input.publishedAtIso ? Date.parse(input.publishedAtIso) : null
  if (!pubMs || !Number.isFinite(pubMs)) {
    return { shouldSync: false, reason: 'missing_published_at' }
  }
  const ageMin = Math.floor((nowMs - pubMs) / 60_000)
  const ageDays = Math.floor((nowMs - pubMs) / 86_400_000)
  const windowDays = metricsWindowDays(platform)

  if (input.deletedOnNetwork === true) {
    return { shouldSync: false, reason: 'deleted_on_network', windowDays }
  }
  if (ageMin < FIRST_READ_DELAY_MINUTES) {
    return {
      shouldSync: false,
      reason: 'wait_first_read_delay',
      nextCheckAtIso: new Date(pubMs + FIRST_READ_DELAY_MINUTES * 60_000).toISOString(),
      windowDays
    }
  }
  if (ageDays > windowDays) {
    return { shouldSync: false, reason: 'outside_metrics_window', ageDays, windowDays }
  }
  if (platform === 'x' && ageDays >= 2 && !X_METRICS_DAYS.includes(ageDays)) {
    return { shouldSync: false, reason: 'x_cost_cadence_skip', ageDays, allowedDays: X_METRICS_DAYS }
  }
  return {
    shouldSync: true,
    reason: 'eligible',
    ageDays,
    windowDays,
    requiresReelNodeDeletionConfirm: platform === 'facebook' && input.contentType === 'facebook_reel'
  }
}

/**
 * TikTok publish_id -> publicly_available_post_id sweep schedule: 60s -> 10m -> 1h -> 24h up to 30 days.
 */
export function nextTikTokVideoIdCheck(input = {}) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const pubMs = input.publishedAtIso ? Date.parse(input.publishedAtIso) : nowMs
  const ageSec = Math.max(0, Math.floor((nowMs - pubMs) / 1000))
  const maxAgeSec = METRICS_WINDOW_DAYS * 86400
  if (input.hasPublicVideoId) return { shouldCheck: false, reason: 'already_resolved' }
  if (ageSec > maxAgeSec) return { shouldCheck: false, reason: 'exceeded_30d_sweep_window' }

  const intervalSec = ageSec < 600 ? 60 : ageSec < 3600 ? 600 : ageSec < 86400 ? 3600 : 86400
  const lastMs = input.lastReconciledAtIso ? Date.parse(input.lastReconciledAtIso) : null
  if (!lastMs || !Number.isFinite(lastMs)) {
    const dueMs = pubMs + TIKTOK_FIRST_RESOLVE_DELAY_SECONDS * 1000
    return { shouldCheck: nowMs >= dueMs, intervalSec, nextCheckAtIso: new Date(Math.max(nowMs, dueMs)).toISOString() }
  }
  const nextMs = lastMs + intervalSec * 1000
  return { shouldCheck: nowMs >= nextMs, intervalSec, nextCheckAtIso: new Date(nextMs).toISOString() }
}
