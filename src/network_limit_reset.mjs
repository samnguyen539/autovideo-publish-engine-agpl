// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream file: app/Support/Social/NetworkLimitReset.php (V89).

const EPOCH_THRESHOLD = 1_000_000_000

const RESET_HEADERS = [
  'retry-after',
  'x-rate-limit-reset',
  'x-user-limit-24hour-reset',
  'x-app-limit-24hour-reset',
  'ratelimit-reset',
  'x-ratelimit-reset'
]

function normalizeHeaders(headers) {
  const out = {}
  if (!headers || typeof headers !== 'object') return out
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || v === null) continue
    out[String(k).toLowerCase()] = Array.isArray(v) ? String(v[0] ?? '') : String(v)
  }
  return out
}

function secondsFromNow(value, nowMs) {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  if (!Number.isFinite(num) || num <= 0) return null
  return nowMs + Math.ceil(num) * 1000
}

function parseResetValue(raw, nowMs) {
  const value = String(raw ?? '').trim()
  if (!value) return null
  if (/^[+-]?\d+(\.\d+)?$/.test(value)) {
    const num = Number(value)
    if (!Number.isFinite(num)) return null
    return num >= EPOCH_THRESHOLD ? Math.trunc(num) * 1000 : secondsFromNow(num, nowMs)
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function parseMetaRegainAccess(headerRaw, nowMs) {
  if (!headerRaw) return null
  let usage
  try {
    usage = typeof headerRaw === 'string' ? JSON.parse(headerRaw) : headerRaw
  } catch {
    return null
  }
  if (!usage || typeof usage !== 'object') return null
  let maxMinutes = null
  for (const entries of Object.values(usage)) {
    if (!Array.isArray(entries)) continue
    for (const item of entries) {
      const m = Number(item?.estimated_time_to_regain_access)
      if (Number.isFinite(m) && m > 0 && (maxMinutes === null || m > maxMinutes)) {
        maxMinutes = m
      }
    }
  }
  return maxMinutes === null ? null : secondsFromNow(maxMinutes * 60, nowMs)
}

/**
 * Resolve the latest future network rate-limit reset instant from response headers & JSON body.
 * @param {{ headers?: Record<string, string | string[]>, body?: Record<string, unknown>, nowIso?: string }} input
 */
export function resolveNetworkLimitReset(input = {}) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const hdrs = normalizeHeaders(input.headers)
  const body = input.body && typeof input.body === 'object' ? input.body : {}
  const candidates = []

  for (const name of RESET_HEADERS) {
    const ms = parseResetValue(hdrs[name], safeNowMs)
    if (ms !== null) candidates.push({ source: name, ms })
  }
  const resetAfter = secondsFromNow(hdrs['x-ratelimit-reset-after'], safeNowMs)
  if (resetAfter !== null) candidates.push({ source: 'x-ratelimit-reset-after', ms: resetAfter })

  const bodyRetry = secondsFromNow(body.retry_after, safeNowMs)
  if (bodyRetry !== null) candidates.push({ source: 'body.retry_after', ms: bodyRetry })

  const paramRetry = secondsFromNow(body?.parameters?.retry_after, safeNowMs)
  if (paramRetry !== null) candidates.push({ source: 'body.parameters.retry_after', ms: paramRetry })

  const metaMs = parseMetaRegainAccess(hdrs['x-business-use-case-usage'], safeNowMs)
  if (metaMs !== null) candidates.push({ source: 'x-business-use-case-usage', ms: metaMs })

  const future = candidates.filter((c) => c.ms > safeNowMs).sort((a, b) => a.ms - b.ms)
  if (future.length === 0) {
    return { resetAtIso: null, retryAfterSec: null, winningSource: null, candidateCount: 0 }
  }
  const winner = future[future.length - 1]
  return {
    resetAtIso: new Date(winner.ms).toISOString(),
    retryAfterSec: Math.ceil((winner.ms - safeNowMs) / 1000),
    winningSource: winner.source,
    candidateCount: future.length
  }
}
