#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Standalone loopback HTTP server for autovideo-publish-engine-agpl (process-isolated from proprietary callers).

import http from 'node:http'
import { dispatchCommand, HTTP_PATH_TO_CMD } from '../src/router.mjs'
import { renderAgplSourceHtml } from '../src/agpl_notice.mjs'

const MAX_BODY_BYTES = 256 * 1024
const LOOPBACK_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i

function isAllowedHostHeader(hostHeader) {
  if (!hostHeader) return true
  return LOOPBACK_HOST_RE.test(String(hostHeader).trim())
}

function parseArgs(argv) {
  let host = process.env.PUBLISH_ENGINE_HOST || '127.0.0.1'
  let port = Number(process.env.PUBLISH_ENGINE_PORT || 4891)
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--host' && argv[i + 1]) host = argv[++i]
    else if (argv[i] === '--port' && argv[i + 1]) port = Number(argv[++i])
  }
  return { host, port }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on('data', (c) => {
      total += c.length
      if (total > MAX_BODY_BYTES) {
        const err = new Error('Payload too large')
        err.statusCode = 413
        reject(err)
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        const err = new Error('Invalid JSON body')
        err.statusCode = 400
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

export function createPublishEngineServer() {
  return http.createServer(async (req, res) => {
    if (!isAllowedHostHeader(req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'Forbidden host header' }))
      return
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const cmd = HTTP_PATH_TO_CMD[url.pathname]
    if (!cmd) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'Not found' }))
      return
    }
    if (url.pathname === '/agpl/source' && String(req.headers.accept || '').includes('text/html') && url.searchParams.get('format') !== 'json') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(renderAgplSourceHtml())
      return
    }
    try {
      const payload = req.method === 'POST' ? await readJsonBody(req) : {}
      const data = dispatchCommand(cmd, payload)
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, data }))
    } catch (err) {
      const code = Number(err?.statusCode || 400)
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    }
  })
}

if (import.meta.url.endsWith(process.argv[1]?.replace(/\\/g, '/') || '__never__') || process.argv[1]?.endsWith('server.mjs')) {
  const { host, port } = parseArgs(process.argv.slice(2))
  const server = createPublishEngineServer()
  const shutdown = () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1500).unref()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  server.listen(port, host, () => {
    const addr = server.address()
    const actualPort = typeof addr === 'object' && addr ? addr.port : port
    process.stdout.write(JSON.stringify({ ready: true, pid: process.pid, version: '0.2.0', url: `http://${host}:${actualPort}`, agplSource: `http://${host}:${actualPort}/agpl/source` }) + '\n')
  })
}
