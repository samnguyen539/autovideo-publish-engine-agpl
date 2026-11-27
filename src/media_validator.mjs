// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream files: app/Rules/ContentTypeCompatibleWithMedia.php, app/Support/HeicConverter.php,
//                 app/Services/Media/MediaOptimizer.php, app/Jobs/SetYouTubeCover.php,
//                 app/Jobs/SetFacebookReelCover.php (V92).

import { getContentTypeRule } from './content_type_rules.mjs'

export const MAX_DECODE_MEMORY_BYTES = 256 * 1024 * 1024
export const COVER_POLL_INTERVAL_SECONDS = 60
export const COVER_POLL_MAX_ATTEMPTS = 30
const HEIC_MIMES = new Set(['image/heic', 'image/heif'])
const HEIC_SEQ_MIMES = new Set(['image/heic-sequence', 'image/heif-sequence'])
const HEIC_EXTS = new Set(['.heic', '.heif'])

function extOf(name) {
  const clean = String(name || '').split(/[?#]/)[0].trim().toLowerCase()
  const idx = clean.lastIndexOf('.')
  return idx >= 0 ? clean.slice(idx) : ''
}

export function planImageOptimization(item, maxBytes, maxWidth = 2048) {
  const w = Number(item.width || 0), h = Number(item.height || 0), bytes = Number(item.sizeBytes || 0)
  const decodeBytes = w > 0 && h > 0 ? w * h * 4 : 0
  if (decodeBytes > MAX_DECODE_MEMORY_BYTES) {
    return { action: 'pass_through_memory_guard', decodeBytes, maxDecodeBytes: MAX_DECODE_MEMORY_BYTES }
  }
  const steps = []
  let curW = w > maxWidth ? maxWidth : w
  let curH = w > maxWidth && w > 0 ? Math.round((h * maxWidth) / w) : h
  let estBytes = bytes
  while (maxBytes && estBytes > maxBytes && curW >= 112 && curH >= 112) {
    curW = Math.floor(curW * 0.9)
    curH = Math.floor(curH * 0.9)
    estBytes = Math.round(estBytes * 0.81)
    steps.push({ width: curW, height: curH, estimatedBytes: estBytes })
  }
  return { action: steps.length > 0 ? 'downscale_10pct_steps' : 'direct', steps, targetWidth: curW, targetHeight: curH }
}

export function validateMediaForContentType(input = {}) {
  const rule = getContentTypeRule(input.contentType)
  if (!rule) return { ok: false, status: 'invalid_format', errors: [`Unknown contentType: ${input.contentType}`], warnings: [], actions: [] }
  const items = Array.isArray(input.media) ? input.media : []
  const errors = [], warnings = [], actions = []

  if (items.length < rule.minMedia) errors.push(`Requires at least ${rule.minMedia} media item(s) for ${input.contentType}.`)
  if (items.length > rule.maxMedia) errors.push(`Exceeds max media count (${rule.maxMedia}) for ${input.contentType}.`)

  for (let i = 0; i < items.length; i++) {
    const m = items[i] || {}, kind = String(m.kind || '').toLowerCase()
    const mime = String(m.mime || '').split(';')[0].trim().toLowerCase(), ext = extOf(m.filename || m.ext)
    if (HEIC_SEQ_MIMES.has(mime)) {
      errors.push(`Item #${i + 1}: Multi-image HEIC/HEIF sequences (bursts/Live Photos) are refused.`)
      continue
    }
    const isHeic = HEIC_MIMES.has(mime) || HEIC_EXTS.has(ext)
    if (isHeic) actions.push({ index: i, type: 'convert_heic_to_jpeg_orient' })

    if (kind === 'video') {
      if (!rule.acceptsVideo) errors.push(`Item #${i + 1}: Video is not supported by ${input.contentType}.`)
      if (rule.maxVideoSec && Number(m.durationSec || 0) > rule.maxVideoSec) {
        errors.push(`Item #${i + 1}: Video duration ${m.durationSec}s exceeds ${rule.maxVideoSec}s limit.`)
      }
      if (rule.maxVideoBytes && Number(m.sizeBytes || 0) > rule.maxVideoBytes) {
        errors.push(`Item #${i + 1}: Video size exceeds platform limit (${Math.round(rule.maxVideoBytes / (1024 * 1024))} MB).`)
      }
      const ratio = m.width && m.height ? Number(m.width) / Number(m.height) : null
      if (ratio && rule.videoRatio && (ratio < rule.videoRatio.min || ratio > rule.videoRatio.max)) {
        errors.push(`Item #${i + 1}: Video aspect ratio ${ratio.toFixed(2)} outside [${rule.videoRatio.min}, ${rule.videoRatio.max}].`)
      }
      if (ratio && rule.strictShortVerticalMaxRatio && input.enforceShortVerticalRatio !== false && ratio > rule.strictShortVerticalMaxRatio) {
        warnings.push(`Item #${i + 1}: Aspect ratio ${ratio.toFixed(2)} is horizontal; YouTube treats non-vertical videos as standard videos, not Shorts (#545).`)
      }
    } else if (kind === 'image') {
      if (!rule.acceptsImage) errors.push(`Item #${i + 1}: Image is not supported by ${input.contentType}.`)
      const isGif = mime === 'image/gif' || ext === '.gif'
      if (isGif && !rule.acceptsGif) errors.push(`Item #${i + 1}: Animated GIF is not supported by ${input.contentType}.`)
      if (rule.maxImageBytes && Number(m.sizeBytes || 0) > rule.maxImageBytes) {
        const plan = planImageOptimization(m, rule.maxImageBytes)
        if (plan.action === 'downscale_10pct_steps') actions.push({ index: i, type: 'optimize_image', plan })
        else errors.push(`Item #${i + 1}: Image size exceeds limit (${Math.round(rule.maxImageBytes / (1024 * 1024))} MB).`)
      }
      const ratio = m.width && m.height ? Number(m.width) / Number(m.height) : null
      if (ratio && !isGif && !rule.autoFitsImage && rule.imageRatio && (ratio < rule.imageRatio.min || ratio > rule.imageRatio.max)) {
        errors.push(`Item #${i + 1}: Image aspect ratio ${ratio.toFixed(2)} outside [${rule.imageRatio.min}, ${rule.imageRatio.max}].`)
      }
      if (rule.minImageWidth && m.width && m.width < rule.minImageWidth) errors.push(`Item #${i + 1}: Image width ${m.width}px < ${rule.minImageWidth}px.`)
      if (rule.minImageHeight && m.height && m.height < rule.minImageHeight) errors.push(`Item #${i + 1}: Image height ${m.height}px < ${rule.minImageHeight}px.`)
    } else if (kind === 'document') {
      if (rule.maxDocBytes === null) errors.push(`Item #${i + 1}: Documents are not supported by ${input.contentType}.`)
      else if (Number(m.sizeBytes || 0) > rule.maxDocBytes) {
        errors.push(`Item #${i + 1}: Document size exceeds limit (${Math.round(rule.maxDocBytes / (1024 * 1024))} MB).`)
      }
    } else {
      errors.push(`Item #${i + 1}: Unsupported media kind "${kind || 'unknown'}".`)
    }
  }
  const status = errors.length > 0 ? 'invalid_format' : actions.length > 0 ? 'needs_transcode' : 'direct_ready'
  return { ok: errors.length === 0, status, contentType: input.contentType, rule, errors, warnings, actions }
}

/**
 * Soft cover-poll policy for YouTube Shorts & Facebook Reels (never fails an already-live post).
 */
export function evaluateCoverPollPolicy(input = {}) {
  const attempt = Math.max(1, Math.trunc(Number(input.attempt || 1)))
  const state = String(input.processingStatus || 'processing').toLowerCase()
  const httpStatus = Number(input.httpStatus || 200)
  if (httpStatus === 404 || state === 'deleted') {
    return { nextAction: 'stop_silent', keepPostPublished: true, thumbnailWarning: null }
  }
  if (state === 'succeeded' || state === 'ready') {
    return { nextAction: 'apply_cover_now', keepPostPublished: true, thumbnailWarning: null }
  }
  const retryable = state === 'processing' || httpStatus >= 500 || httpStatus === 429
  if (retryable && attempt < COVER_POLL_MAX_ATTEMPTS) {
    return {
      nextAction: 'poll_again',
      delaySeconds: COVER_POLL_INTERVAL_SECONDS,
      nextAttempt: attempt + 1,
      maxAttempts: COVER_POLL_MAX_ATTEMPTS,
      keepPostPublished: true,
      thumbnailWarning: null
    }
  }
  return {
    nextAction: 'record_soft_warning',
    keepPostPublished: true,
    thumbnailWarning: state === 'processing' ? 'cover_still_processing_timeout' : httpStatus === 403 ? 'cover_permission_refused' : 'cover_apply_failed'
  }
}
