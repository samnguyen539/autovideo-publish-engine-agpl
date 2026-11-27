// SPDX-License-Identifier: AGPL-3.0-only
// Ported and adapted on 2026-11-27 from TryPost (https://github.com/trypostit/trypost @ 43c4561)
// Upstream file: app/Enums/PostPlatform/ContentType.php (V92).
// Modification (2026-11-27): added optional vertical aspect-ratio rule for youtube_short (upstream #545).

const MB = 1024 * 1024
const GB = 1024 * MB
const DEC_MB = 1_000_000

export const CONTENT_TYPE_RULES = Object.freeze({
  instagram_feed: {
    platform: 'instagram', minMedia: 1, maxMedia: 10, maxVideoSec: 60,
    maxImageBytes: 8 * MB, maxVideoBytes: 100 * MB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: { min: 0.75, max: 1.91 }, videoRatio: { min: 0.01, max: 10.0 }
  },
  instagram_reel: {
    platform: 'instagram', minMedia: 1, maxMedia: 1, maxVideoSec: 900,
    maxImageBytes: null, maxVideoBytes: 300 * MB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: { min: 0.01, max: 10.0 }
  },
  instagram_story: {
    platform: 'instagram', minMedia: 1, maxMedia: 1, maxVideoSec: 60,
    maxImageBytes: 8 * MB, maxVideoBytes: 100 * MB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    autoFitsImage: true, imageRatio: null, videoRatio: { min: 0.1, max: 10.0 }
  },
  facebook_post: {
    platform: 'facebook', minMedia: 0, maxMedia: 10, maxVideoSec: 14400,
    maxImageBytes: 4 * MB, maxVideoBytes: 10 * GB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  facebook_reel: {
    platform: 'facebook', minMedia: 1, maxMedia: 1, maxVideoSec: 90,
    maxImageBytes: null, maxVideoBytes: 1 * GB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: { min: 0.5, max: 0.6 }
  },
  facebook_story: {
    platform: 'facebook', minMedia: 1, maxMedia: 1, maxVideoSec: 60,
    maxImageBytes: 10 * MB, maxVideoBytes: 1 * GB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    autoFitsImage: true, imageRatio: null, videoRatio: { min: 0.5, max: 0.6 }
  },
  tiktok_video: {
    platform: 'tiktok', minMedia: 1, maxMedia: 1, maxVideoSec: 600,
    maxImageBytes: null, maxVideoBytes: 4 * GB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  tiktok_photo: {
    platform: 'tiktok', minMedia: 1, maxMedia: 35, maxVideoSec: null,
    maxImageBytes: 20 * MB, maxVideoBytes: null, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: false, acceptsGif: false, acceptsMov: false,
    imageRatio: null, videoRatio: null
  },
  youtube_short: {
    platform: 'youtube', minMedia: 1, maxMedia: 1, maxVideoSec: 180,
    maxImageBytes: null, maxVideoBytes: 256 * GB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: null, strictShortVerticalMaxRatio: 1.0
  },
  youtube_video: {
    platform: 'youtube', minMedia: 1, maxMedia: 1, maxVideoSec: 43200,
    maxImageBytes: null, maxVideoBytes: 256 * GB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  threads_post: {
    platform: 'threads', minMedia: 0, maxMedia: 10, maxVideoSec: 300,
    maxImageBytes: 8 * MB, maxVideoBytes: 1 * GB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: { min: 0.1, max: 10.0 }, videoRatio: null
  },
  linkedin_post: {
    platform: 'linkedin', minMedia: 0, maxMedia: 10, maxVideoSec: 600,
    maxImageBytes: 5 * MB, maxVideoBytes: 5 * GB, maxDocBytes: 100 * MB,
    acceptsImage: true, acceptsVideo: true, acceptsGif: true, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  pinterest_pin: {
    platform: 'pinterest', minMedia: 1, maxMedia: 1, maxVideoSec: null,
    maxImageBytes: 20 * MB, maxVideoBytes: null, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: false, acceptsGif: false, acceptsMov: false,
    imageRatio: null, videoRatio: null
  },
  pinterest_video_pin: {
    platform: 'pinterest', minMedia: 1, maxMedia: 1, maxVideoSec: 900,
    maxImageBytes: null, maxVideoBytes: 2 * GB, maxDocBytes: null,
    acceptsImage: false, acceptsVideo: true, acceptsGif: false, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  pinterest_carousel: {
    platform: 'pinterest', minMedia: 2, maxMedia: 5, maxVideoSec: null,
    maxImageBytes: 20 * MB, maxVideoBytes: null, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: false, acceptsGif: false, acceptsMov: false,
    imageRatio: null, videoRatio: null
  },
  google_business_post: {
    platform: 'google_business', minMedia: 0, maxMedia: 1, maxVideoSec: null,
    maxImageBytes: 5 * MB, maxVideoBytes: null, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: false, acceptsGif: false, acceptsMov: false,
    imageRatio: null, videoRatio: null, minImageWidth: 250, minImageHeight: 250
  },
  x_post: {
    platform: 'x', minMedia: 0, maxMedia: 4, maxVideoSec: 1200,
    maxImageBytes: 5 * MB, maxVideoBytes: 8 * GB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: true, acceptsMov: true,
    imageRatio: null, videoRatio: null
  },
  bluesky_post: {
    platform: 'bluesky', minMedia: 0, maxMedia: 4, maxVideoSec: 600,
    maxImageBytes: 2 * MB, maxVideoBytes: 300 * DEC_MB, maxDocBytes: null,
    acceptsImage: true, acceptsVideo: true, acceptsGif: true, acceptsMov: true,
    imageRatio: null, videoRatio: null
  }
})

export function getContentTypeRule(contentType) {
  return CONTENT_TYPE_RULES[String(contentType || '').toLowerCase().trim()] || null
}

export function listContentTypes() {
  return Object.keys(CONTENT_TYPE_RULES)
}
