// Fails when the README makes a claim the verification record does not back.
//
//   node scripts/check-claims.mjs
//
// Three rules:
// 1. Every evidence mark in the README (`V12`) names a row in docs/VERIFICATION.md.
// 2. The README never says an untested platform was tested or works, unless
//    the same sentence says it was not.
// 3. Every local link and image in the README and docs points at a file that exists.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const read = (path) => readFileSync(path, 'utf8')
const readme = read('README.md')
const record = read('docs/VERIFICATION.md')
const faults = []

const rows = new Set([...record.matchAll(/^\| (V\d+) \|/gm)].map((m) => m[1]))
for (const mark of new Set([...readme.matchAll(/`(V\d+)`/g)].map((m) => m[1])))
  if (!rows.has(mark)) faults.push(`README cites ${mark}, which is not a row in docs/VERIFICATION.md`)
if (rows.size < 10) faults.push('docs/VERIFICATION.md has fewer records than expected')

const overclaims = [
  /\b(?:tested|verified|proven|confirmed)\s+on\s+(?:a\s+)?(?:real\s+)?(?:windows|linux)\b/i,
  /\b(?:windows|linux)\s+(?:is\s+)?(?:fully\s+)?(?:supported|works|tested)\b/i,
  /\bfaster than skydive\b/i,
  /\bworks on every (?:site|website|app)\b/i,
]
const denies = /\b(?:not|never|no one|nobody|without|un(?:verified|tested)|experimental|preview|expected)\b/i
for (const sentence of readme.replace(/\n(?!\n)/g, ' ').split(/(?<=[.!?])\s+|\n\n/)) {
  for (const pattern of overclaims)
    if (pattern.test(sentence) && !denies.test(sentence))
      faults.push(`README overclaims: "${sentence.trim().slice(0, 140)}"`)
}

for (const file of ['README.md', 'docs/VERIFICATION.md', 'docs/DECISION-2.md', 'docs/LINUX.md', 'INTEGRATIONS.md', 'TESTING.md']) {
  if (!existsSync(file)) continue
  const text = read(file)
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/src="([^"]+)"/g)].map((m) => m[1])
  for (const link of links) {
    if (/^(?:https?:|mailto:|#)/.test(link)) continue
    const target = resolve(dirname(file), link.split('#')[0])
    if (link.split('#')[0] && !existsSync(target)) faults.push(`${file} links to a missing file: ${link}`)
  }
}

if (/\u2014|\u2013/.test(readme + record)) faults.push('Use a comma or a period instead of a long dash')

if (faults.length) {
  console.error(faults.join('\n'))
  process.exit(1)
}
console.log(`Claims check passed: ${rows.size} verification records, ${new Set([...readme.matchAll(/`(V\d+)`/g)].map((m) => m[1])).size} cited from the README`)
