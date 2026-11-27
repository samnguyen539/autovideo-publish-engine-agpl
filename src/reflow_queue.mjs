// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream file: app/Actions/Post/Queue/ReflowChannelQueue.php (V95).

import { computeNextSlots, getLocalParts, hasSlotAt, normalizeTimezone, normalizeWeeklySchedule, zonedWallClockToUtcMs } from './posting_schedule.mjs'

function sameLocalClockMs(utcMs, fromTz, toTz) {
  const p = getLocalParts(utcMs, fromTz)
  return zonedWallClockToUtcMs(p.year, p.month, p.day, p.hour, p.minute, toTz)
}

function* iterSlotsAfter(days, tz, afterMs) {
  let cursorMs = afterMs
  while (true) {
    const batch = computeNextSlots({ days, timezone: tz, afterIso: new Date(cursorMs).toISOString(), count: 64 }).slots
    for (const s of batch) yield Date.parse(s.utcIso)
    if (batch.length < 64) return
    cursorMs = Date.parse(batch[batch.length - 1].utcIso)
  }
}

/**
 * Pure ReflowChannelQueue algorithm:
 * - Preserves slots held by scheduled AND pending_approval posts (cho_duyet).
 * - Position `next` takes first free slot; `top` shifts contiguous queued run up to first gap.
 * - On timezone change, tries same local wall clock in new zone first.
 */
export function reflowChannelQueue(input = {}) {
  const days = normalizeWeeklySchedule(input.days)
  const tz = normalizeTimezone(input.timezone || 'UTC')
  const prevTz = input.previousTimezone ? normalizeTimezone(input.previousTimezone) : null
  const tzChanged = Boolean(prevTz && prevTz !== tz)
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now()
  const afterMs = nowMs + 60_000
  const position = input.position === 'top' ? 'top' : 'next'
  const insertId = input.insertPostId ? String(input.insertPostId) : null

  const rawPosts = Array.isArray(input.posts) ? input.posts : []
  const queued = rawPosts
    .filter((p) => {
      if (!p?.id || String(p.id) === insertId) return false
      const at = Date.parse(p.scheduledAtIso)
      if (!Number.isFinite(at) || at <= afterMs) return false
      if (p.scheduleMode === 'queue' && p.status === 'scheduled') return true
      return tzChanged && p.scheduleMode === 'queue' && p.status === 'pending_approval'
    })
    .sort((a, b) => Date.parse(a.scheduledAtIso) - Date.parse(b.scheduledAtIso) || String(a.id).localeCompare(String(b.id)))

  const queuedIds = new Set(queued.map((p) => String(p.id)))
  const taken = new Set()
  for (const p of rawPosts) {
    if (!p?.id || String(p.id) === insertId) continue
    if (tzChanged && queuedIds.has(String(p.id))) continue
    const at = Date.parse(p.scheduledAtIso)
    if (!Number.isFinite(at) || at <= afterMs) continue
    if (p.status === 'scheduled' || p.status === 'pending_approval') taken.add(at)
  }

  const placed = new Map()
  const displaced = []
  for (const post of queued) {
    const baseMs = Date.parse(post.scheduledAtIso)
    const slotMs = tzChanged ? sameLocalClockMs(baseMs, prevTz, tz) : baseMs
    if (slotMs > afterMs && hasSlotAt(days, tz, slotMs) && !placed.has(slotMs) && !(tzChanged && taken.has(slotMs))) {
      placed.set(slotMs, post)
      taken.add(slotMs)
    } else {
      displaced.push(post)
    }
  }

  const targets = new Map()
  if (insertId && position === 'top') {
    const run = [{ id: insertId }]
    for (const slotMs of iterSlotsAfter(days, tz, afterMs)) {
      if (placed.has(slotMs)) {
        run.push(placed.get(slotMs))
        placed.delete(slotMs)
        targets.set(String(run.shift().id), slotMs)
        continue
      }
      if (!taken.has(slotMs)) {
        targets.set(String(run.shift().id), slotMs)
        taken.add(slotMs)
        run.length = 0
        break
      }
    }
    displaced.unshift(...run)
  } else if (insertId) {
    displaced.push({ id: insertId })
  }

  for (const [ms, post] of placed.entries()) targets.set(String(post.id), ms)
  if (displaced.length > 0) {
    for (const slotMs of iterSlotsAfter(days, tz, afterMs)) {
      if (taken.has(slotMs)) continue
      targets.set(String(displaced.shift().id), slotMs)
      taken.add(slotMs)
      if (displaced.length === 0) break
    }
  }

  const assignments = []
  const allTargetIds = new Set([...queued.map((p) => String(p.id)), ...(insertId ? [insertId] : [])])
  for (const id of Array.from(allTargetIds).sort()) {
    const ms = targets.get(id) ?? null
    assignments.push({
      id,
      scheduledAtIso: ms ? new Date(ms).toISOString() : null,
      scheduleMode: ms ? 'queue' : 'custom'
    })
  }
  return { timezone: tz, assignments }
}
