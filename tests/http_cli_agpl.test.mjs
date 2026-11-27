// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { createPublishEngineServer } from '../bin/server.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')

test('HTTP server exposes /health, AGPL §13 /agpl/source (JSON + HTML), and /v1 endpoints over loopback', async () => {
  const srv = createPublishEngineServer()
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const { port } = srv.address()
  const base = `http://127.0.0.1:${port}`
  try {
    const health = await fetch(`${base}/health`).then((r) => r.json())
    assert.equal(health.ok, true)
    assert.equal(health.data.license, 'AGPL-3.0-only')
    assert.equal(health.data.version, '0.2.0')
    assert.equal(typeof health.data.pid, 'number')
    assert.ok(health.data.rssBytes > 0)

    const rebindStatus = await new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path: '/health', headers: { Host: 'evil.example.com' } }, (res) => {
        res.resume()
        resolve(res.statusCode)
      })
      r.on('error', reject)
      r.end()
    })
    assert.equal(rebindStatus, 403)

    const agplJson = await fetch(`${base}/agpl/source?format=json`).then((r) => r.json())
    assert.equal(agplJson.ok, true)
    assert.match(agplJson.data.upstream.url, /github\.com\/trypostit\/trypost/)
    assert.match(agplJson.data.correspondingSourceUrl, /autovideo-publish-engine-agpl/)

    const agplHtml = await fetch(`${base}/agpl/source`, { headers: { Accept: 'text/html' } }).then((r) => r.text())
    assert.match(agplHtml, /AGPL-3\.0/)
    assert.match(agplHtml, /trypostit\/trypost/)

    const reset = await fetch(`${base}/v1/retry/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ headers: { 'Retry-After': '90' }, nowIso: '2026-11-27T10:00:00.000Z' })
    }).then((r) => r.json())
    assert.equal(reset.ok, true)
    assert.equal(reset.data.retryAfterSec, 90)
  } finally {
    await new Promise((r) => srv.close(r))
  }
})

test('Standalone CLI executes in isolated OS process over JSON stdio', () => {
  const out = execFileSync(
    process.execPath,
    [path.join(ROOT, 'bin/cli.mjs'), 'retry-reset', JSON.stringify({ headers: { 'Retry-After': '45' }, nowIso: '2026-11-27T10:00:00.000Z' })],
    { encoding: 'utf8' }
  )
  const parsed = JSON.parse(out)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.retryAfterSec, 45)

  const srcOut = execFileSync(process.execPath, [path.join(ROOT, 'bin/cli.mjs'), 'source-info'], { encoding: 'utf8' })
  const srcParsed = JSON.parse(srcOut)
  assert.equal(srcParsed.data.license, 'AGPL-3.0-only')
})
