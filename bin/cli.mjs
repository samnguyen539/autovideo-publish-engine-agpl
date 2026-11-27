#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Standalone JSON-stdio CLI for autovideo-publish-engine-agpl (process-isolated from proprietary callers).

import { dispatchCommand, ROUTES } from '../src/router.mjs'

async function readStdin() {
  if (process.stdin.isTTY) return ''
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8').trim()
}

const NO_PAYLOAD_CMDS = new Set(['source-info', 'health', 'media-types'])

async function main() {
  const cmd = process.argv[2] || ''
  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write(JSON.stringify({ ok: true, commands: Object.keys(ROUTES) }) + '\n')
    return
  }
  const argPayload = process.argv[3]
  const raw = argPayload !== undefined ? argPayload : (NO_PAYLOAD_CMDS.has(cmd) ? '' : await readStdin())
  const payload = raw ? JSON.parse(raw) : {}
  const data = dispatchCommand(cmd, payload)
  process.stdout.write(JSON.stringify({ ok: true, data }) + '\n')
}

main().catch((err) => {
  process.stderr.write(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }) + '\n')
  process.exit(1)
})
