// SPDX-License-Identifier: AGPL-3.0-only
// AGPL-3.0 §13 Corresponding Source notice & upstream TryPost attribution metadata.

export const ENGINE_VERSION = '0.2.0'
export const RELEASE_TAG = 'v0.2.0'
export const LICENSE_SPDX = 'AGPL-3.0-only'
export const UPSTREAM_REPO = 'https://github.com/trypostit/trypost'
export const UPSTREAM_COMMIT = '43c4561'
export const UPSTREAM_TAG = 'v2.1.0'
export const PUBLIC_SOURCE_REPO =
  process.env.PUBLISH_ENGINE_PUBLIC_SOURCE_URL ||
  'https://github.com/samnguyen539/autovideo-publish-engine-agpl'

export const SUPPORTED_CAPABILITIES = Object.freeze([
  'V89:network-limit-reset',
  'V90:limit-retry-policy',
  'V90:publish-checkpoint',
  'V91:analytics-rate-limits',
  'V92:media-rules-ssot',
  'V92:cover-poll-policy',
  'V93:analytics-sync-cadence',
  'V94:first-comment-guard',
  'V95:iana-posting-schedule',
  'V95:channel-queue-reflow',
  'V96:gbp-pending-review-reconcile',
  'V98:drift-free-recurrence'
])

export function getAgplSourceOffer() {
  return {
    name: 'autovideo-publish-engine-agpl',
    version: ENGINE_VERSION,
    license: LICENSE_SPDX,
    licenseUrl: `${PUBLIC_SOURCE_REPO}/blob/main/LICENSE`,
    correspondingSourceUrl: PUBLIC_SOURCE_REPO,
    archiveDownloadUrl: `${PUBLIC_SOURCE_REPO}/releases/download/${RELEASE_TAG}/autovideo-publish-engine-agpl-${ENGINE_VERSION}.zip`,
    sourceZipUrl: `${PUBLIC_SOURCE_REPO}/archive/refs/tags/${RELEASE_TAG}.zip`,
    modificationsUrl: `${PUBLIC_SOURCE_REPO}/blob/main/MODIFICATIONS.md`,
    upstream: {
      name: 'TryPost',
      url: UPSTREAM_REPO,
      commit: UPSTREAM_COMMIT,
      tag: UPSTREAM_TAG,
      license: LICENSE_SPDX
    },
    agplSection13Notice:
      'This network service runs software licensed under GNU AGPL-3.0. Complete Corresponding Source is freely downloadable from correspondingSourceUrl.',
    capabilities: SUPPORTED_CAPABILITIES
  }
}

export function renderAgplSourceHtml() {
  const o = getAgplSourceOffer()
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<title>AGPL-3.0 Corresponding Source Offer — autovideo-publish-engine-agpl</title></head>',
    '<body style="font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;line-height:1.5">',
    `<h1>${o.name} v${o.version} (${o.license})</h1>`,
    `<p>${o.agplSection13Notice}</p>`,
    `<ul><li>Public Source Repository: <a href="${o.correspondingSourceUrl}">${o.correspondingSourceUrl}</a></li>`,
    `<li>Source Archive (ZIP): <a href="${o.archiveDownloadUrl}">${o.archiveDownloadUrl}</a></li>`,
    `<li>License (AGPL-3.0): <a href="${o.licenseUrl}">${o.licenseUrl}</a></li>`,
    `<li>Modifications Log: <a href="${o.modificationsUrl}">${o.modificationsUrl}</a></li>`,
    `<li>Upstream TryPost: <a href="${o.upstream.url}">${o.upstream.url}</a> (${o.upstream.tag} @ ${o.upstream.commit})</li></ul>`,
    '</body></html>'
  ].join('\n')
}
