// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Support/Social/PublishCheckpoint.php,
//                 app/Services/Social/InstagramPublisher.php:134-192 (V90 & V94).

export const CHECKPOINT_KEYS = Object.freeze({
  TIKTOK_PUBLISH_ID: 'tiktok_publish_id',
  TIKTOK_STATUS: 'tiktok_status',
  TIKTOK_INIT_AT: 'tiktok_init_at',
  TIKTOK_DERIVATIVE_PATHS: 'tiktok_derivative_paths',
  INSTAGRAM_WORKFLOW: 'instagram_workflow',
  INSTAGRAM_STATUS: 'instagram_status',
  INSTAGRAM_COMMENT_PENDING: 'instagram_comment_pending',
  X_MEDIA: 'x_media'
})

const DROP_ON_LIMIT_RETRY = [
  CHECKPOINT_KEYS.TIKTOK_PUBLISH_ID,
  CHECKPOINT_KEYS.TIKTOK_STATUS,
  CHECKPOINT_KEYS.TIKTOK_INIT_AT,
  CHECKPOINT_KEYS.TIKTOK_DERIVATIVE_PATHS,
  CHECKPOINT_KEYS.X_MEDIA
]

const nonEmptyStr = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null)

export function extractPublishCheckpoint(errorContext = {}) {
  const ctx = errorContext && typeof errorContext === 'object' ? errorContext : {}
  const workflow = ctx[CHECKPOINT_KEYS.INSTAGRAM_WORKFLOW]
  const rawXMedia = ctx[CHECKPOINT_KEYS.X_MEDIA]
  const xMedia = {}
  if (rawXMedia && typeof rawXMedia === 'object' && !Array.isArray(rawXMedia)) {
    for (const [k, v] of Object.entries(rawXMedia)) {
      if (v !== null && v !== undefined && String(v) !== '') xMedia[k] = String(v)
    }
  }
  const threadReplyId = nonEmptyStr(ctx?.thread_progress?.[1]?.id)
  const igCommentUnconfirmed = ctx[CHECKPOINT_KEYS.INSTAGRAM_COMMENT_PENDING] === true && threadReplyId === null
  const tiktokPublishId = nonEmptyStr(ctx[CHECKPOINT_KEYS.TIKTOK_PUBLISH_ID])
  const instagramWorkflow = workflow && typeof workflow === 'object' && Object.keys(workflow).length > 0 ? workflow : null

  return {
    tiktokPublishId,
    tiktokStatus: nonEmptyStr(ctx[CHECKPOINT_KEYS.TIKTOK_STATUS]),
    tiktokInitAt: nonEmptyStr(ctx[CHECKPOINT_KEYS.TIKTOK_INIT_AT]),
    tiktokDerivativePaths: Array.isArray(ctx[CHECKPOINT_KEYS.TIKTOK_DERIVATIVE_PATHS])
      ? ctx[CHECKPOINT_KEYS.TIKTOK_DERIVATIVE_PATHS]
      : [],
    instagramWorkflow,
    instagramStatus: nonEmptyStr(ctx[CHECKPOINT_KEYS.INSTAGRAM_STATUS]),
    instagramCommentUnconfirmed: igCommentUnconfirmed,
    xMedia,
    canSkipMediaRecheck: Boolean(tiktokPublishId || instagramWorkflow)
  }
}

export function stripExpiredCheckpointsForLimitRetry(errorContext = {}) {
  const next = errorContext && typeof errorContext === 'object' ? { ...errorContext } : {}
  for (const key of DROP_ON_LIMIT_RETRY) delete next[key]
  return next
}

/**
 * Port of InstagramPublisher::publishFirstComment duplicate-comment safety guard (V94).
 */
export function evaluateFirstCommentGuard(input = {}) {
  if (input.containerIdOnly === true) {
    return { allowSend: false, status: 'skip_container_id_only', reason: 'Post returned container id only; comment skipped safely.' }
  }
  const cp = extractPublishCheckpoint(input.errorContext)
  if (cp.instagramCommentUnconfirmed) {
    return {
      allowSend: false,
      status: 'block_unconfirmed_in_flight',
      reason: 'A previous first-comment attempt was never confirmed; refusing automatic resend to prevent duplicates.'
    }
  }
  const httpStatus = Number(input.responseStatus || 0)
  if (httpStatus > 0) {
    const isUnconfirmed = httpStatus >= 500 || httpStatus === 408 || input.connectionError === true
    if (isUnconfirmed) {
      return { allowSend: false, status: 'mark_unconfirmed', keepPendingFlag: true, reason: 'Transient/timeout response leaves comment state unconfirmed.' }
    }
    if (httpStatus >= 400) {
      return { allowSend: false, status: 'clear_pending_and_fail', keepPendingFlag: false, reason: 'Documented API rejection confirmed comment was not posted.' }
    }
    if (!nonEmptyStr(input.commentId)) {
      return { allowSend: false, status: 'mark_unconfirmed', keepPendingFlag: true, reason: 'Missing comment id in HTTP 2xx response.' }
    }
    return { allowSend: false, status: 'confirmed', keepPendingFlag: false, commentId: input.commentId }
  }
  return {
    allowSend: true,
    status: 'ready_to_send',
    markPendingPatch: { [CHECKPOINT_KEYS.INSTAGRAM_COMMENT_PENDING]: true }
  }
}
