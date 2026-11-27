// SPDX-License-Identifier: AGPL-3.0-only
// Mechanical Lego file-size gate (<= 150 physical lines per source module).
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIRS = ['src', 'bin', 'scripts']
const MAX_LINES = 150
const violations = []
let checked = 0

for (const dir of DIRS) {
  const full = path.join(ROOT, dir)
  if (!fs.existsSync(full)) continue
  for (const name of fs.readdirSync(full)) {
    if (!name.endsWith('.mjs')) continue
    const fp = path.join(full, name)
    const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/).length
    checked++
    if (lines > MAX_LINES) violations.push({ file: `${dir}/${name}`, lines })
  }
}

if (violations.length > 0) {
  console.error('SIZE_GATE_FAIL:', JSON.stringify(violations))
  process.exit(2)
}
console.log(`SIZE_GATE_PASS: ${checked} files all <= ${MAX_LINES} lines`)
