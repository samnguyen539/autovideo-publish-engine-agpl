// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Support/Timezone.php, app/Support/PostingSchedule.php (V95).

export const MAX_TIMES_PER_DAY = 4
export const MAX_INSTANT_MS = Date.parse('2037-12-31T23:59:59Z')
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const fmtCache = new Map()

function getFormatter(timeZone) {
  let f = fmtCache.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    })
    fmtCache.set(timeZone, f)
  }
  return f
}

const LEGACY_TZ_ALIASES = Object.freeze({
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Europe/Kiev': 'Europe/Kyiv',
  'US/Eastern': 'America/New_York',
  'US/Pacific': 'America/Los_Angeles'
})

export function normalizeTimezone(tz) {
  const raw = String(tz || '').trim()
  if (!raw) return 'UTC'
  const mapped = LEGACY_TZ_ALIASES[raw] || raw
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: mapped }).resolvedOptions().timeZone || 'UTC'
    return LEGACY_TZ_ALIASES[resolved] || resolved
  } catch {
    return 'UTC'
  }
}

export function getLocalParts(utcMs, timeZone) {
  const parts = getFormatter(timeZone).formatToParts(new Date(utcMs))
  const m = {}
  for (const p of parts) if (p.type !== 'literal') m[p.type] = Number(p.value)
  const dow = new Date(Date.UTC(m.year, m.month - 1, m.day)).getUTCDay()
  return { year: m.year, month: m.month, day: m.day, hour: m.hour % 24, minute: m.minute, second: m.second, dow }
}

function offsetMsAt(utcMs, timeZone) {
  const p = getLocalParts(utcMs, timeZone)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs
}

function matchesWallClock(utcMs, y, mo, da, hh, mm, timeZone) {
  const p = getLocalParts(utcMs, timeZone)
  return p.year === y && p.month === mo && p.day === da && p.hour === hh && p.minute === mm
}

/**
 * Convert local wall clock (year, month, day, hour, minute) in IANA `timeZone` to UTC epoch ms.
 * Matches TryPost PostingSchedule semantics: DST spring-forward gap shifts forward; fall-back overlap takes first occurrence.
 */
export function zonedWallClockToUtcMs(year, month, day, hour, minute, timeZone) {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0)
  // ±24h spans beyond max IANA offset (±14h) so offBefore/offAfter always straddle any DST transition (incl. UTC>=+12).
  const offBefore = offsetMsAt(targetUtc - 24 * 3600_000, timeZone)
  const offAfter = offsetMsAt(targetUtc + 24 * 3600_000, timeZone)
  const candBefore = targetUtc - offBefore
  if (matchesWallClock(candBefore, year, month, day, hour, minute, timeZone)) return candBefore
  const candAfter = targetUtc - offAfter
  if (matchesWallClock(candAfter, year, month, day, hour, minute, timeZone)) return candAfter
  // DST spring-forward gap: shift forward into the post-transition local clock (targetUtc - offBefore).
  return candBefore
}

export function normalizeWeeklySchedule(daysInput) {
  if (!Array.isArray(daysInput) || daysInput.length !== 7) {
    throw new Error('A posting schedule must contain exactly 7 days (0=Sun..6=Sat).')
  }
  const byDay = new Map()
  for (const entry of daysInput) {
    const day = Number(entry?.day)
    if (!Number.isInteger(day) || day < 0 || day > 6 || byDay.has(day)) throw new Error('Invalid or duplicate day index.')
    const rawTimes = Array.isArray(entry?.times) ? entry.times : []
    const uniq = Array.from(new Set(rawTimes.map((t) => String(t).trim()))).sort()
    for (const t of uniq) if (!TIME_RE.test(t)) throw new Error(`Invalid time format (expected HH:MM): ${t}`)
    if (uniq.length > MAX_TIMES_PER_DAY) throw new Error(`At most ${MAX_TIMES_PER_DAY} times per day.`)
    byDay.set(day, { day, enabled: entry?.enabled !== false, times: uniq })
  }
  return Array.from({ length: 7 }, (_, d) => byDay.get(d))
}

export function computeNextSlots({ days, timezone = 'UTC', afterIso, count = 10 }) {
  const sched = normalizeWeeklySchedule(days)
  const tz = normalizeTimezone(timezone)
  const activeCount = sched.reduce((acc, d) => acc + (d.enabled ? d.times.length : 0), 0)
  if (count <= 0 || activeCount === 0) return { timezone: tz, slots: [] }

  const afterMs = afterIso ? Date.parse(afterIso) : Date.now()
  const startLocal = getLocalParts(afterMs, tz)
  let curDate = new Date(Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day))
  const slots = []

  while (slots.length < count) {
    const y = curDate.getUTCFullYear(), mo = curDate.getUTCMonth() + 1, da = curDate.getUTCDate()
    const entry = sched[curDate.getUTCDay()]
    if (entry.enabled && entry.times.length > 0) {
      const dayInstants = new Set()
      for (const t of entry.times) {
        const [hh, mm] = t.split(':').map(Number)
        dayInstants.add(zonedWallClockToUtcMs(y, mo, da, hh, mm, tz))
      }
      for (const ms of Array.from(dayInstants).sort((a, b) => a - b)) {
        if (ms > MAX_INSTANT_MS) return { timezone: tz, slots }
        if (ms > afterMs) {
          const lp = getLocalParts(ms, tz)
          slots.push({
            utcIso: new Date(ms).toISOString(),
            localLabel: `${lp.year}-${String(lp.month).padStart(2, '0')}-${String(lp.day).padStart(2, '0')} ${String(lp.hour).padStart(2, '0')}:${String(lp.minute).padStart(2, '0')}`
          })
          if (slots.length >= count) return { timezone: tz, slots }
        }
      }
    }
    curDate.setUTCDate(curDate.getUTCDate() + 1)
    if (curDate.getTime() > MAX_INSTANT_MS) break
  }
  return { timezone: tz, slots }
}

export function hasSlotAt(days, timezone, instantMs) {
  const res = computeNextSlots({ days, timezone, afterIso: new Date(instantMs - 1000).toISOString(), count: 1 })
  return res.slots.length > 0 && Date.parse(res.slots[0].utcIso) === instantMs
}
