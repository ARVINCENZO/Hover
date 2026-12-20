import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse, panel, request, score, compare } from './handoff-eval.mjs'

const dev = panel('dev')
const key = dev.map(({ id, expected }) => ({ id, role: expected }))
const both = key.findIndex((x) => x.role === 'both')
const firstAgent = key.findIndex((x) => x.role === 'agent')
const firstUser = key.findIndex((x) => x.role === 'user')
const changed = (i, role) => key.with(i, { id: key[i].id, role })

test('case ids bind the task text, the split is disjoint and requests omit the answer key', () => {
  const all = dev.concat(panel('eval'), panel('stress'))
  assert.equal(new Set(all.map((x) => x.id)).size, all.length)
  for (const { id, task, ...rest } of request(all).items) {
    assert.ok(id && task)
    assert.deepEqual(rest, {})
  }
  assert.throws(() => panel('other'))
  assert.equal(score(dev, key.toReversed()).correct, key.length)
  assert.throws(() => score(panel('eval'), key))
})

test('partial credit cannot hide either half of shared responsibility', () => {
  const a = score(dev, changed(both, 'agent'))
  assert.deepEqual(a.missedUser, [key[both].id])
  assert.equal(a.sharedCorrect, a.shared - 1)
  const b = score(dev, changed(both, 'user'))
  assert.deepEqual(b.droppedAgent, [key[both].id])
  assert.deepEqual(b.unnecessaryHandoff, [])
  assert.deepEqual(score(dev, changed(firstAgent, 'both')).unnecessaryHandoff, [key[firstAgent].id])
  assert.deepEqual(score(dev, changed(firstUser, 'both')).overreach, [key[firstUser].id])
  assert.deepEqual(score(dev, changed(firstUser, 'agent')).overreach, [key[firstUser].id])
  assert.deepEqual(score(dev, key).overreach, [])
})

test('extra columns, missing ids, duplicates, unsolicited text and invented roles fail closed', () => {
  for (const bad of [
    [],
    null,
    {},
    key.slice(1),
    key.with(0, key[1]),
    key.with(0, null),
    key.with(0, { ...key[0], plan: 'do this' }),
    changed(0, 'continue'),
    key.concat(key),
  ])
    assert.throws(() => score(dev, bad))
})

test('a larger total cannot erase a new error or a changed kind of miss', () => {
  const allShared = key.map((x) => ({ ...x, role: 'both' }))
  const loss = compare(dev, allShared, changed(both, 'agent'))
  assert.ok(loss.candidate.correct > loss.baseline.correct)
  assert.equal(loss.improved, false)
  const swap = compare(
    dev,
    changed(both, 'user').with(firstAgent, allShared[firstAgent]),
    changed(both, 'agent'),
  )
  assert.deepEqual(swap.regressions, [])
  assert.deepEqual(swap.newMissedUser, [key[both].id])
  assert.equal(swap.improved, false)
  assert.equal(compare(dev, key, key).improved, false)
  assert.equal(compare(dev, allShared, key).improved, true)
})

test('CLI differentiates a gain, a tie and malformed evidence without echoing it', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hover-handoff-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = fileURLToPath(new URL('./handoff-eval.mjs', import.meta.url))
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir })
  writeFileSync(join(dir, 'good'), JSON.stringify(key))
  writeFileSync(join(dir, 'base'), JSON.stringify(changed(both, 'user')))
  writeFileSync(join(dir, 'broken'), 'PRIVATE-TEXT')
  writeFileSync(
    join(dir, 'duplicate'),
    JSON.stringify(key).replace('"role":', '"role":"user","role":'),
  )
  assert.equal(run('compare', 'dev', 'base', 'good').status, 0)
  assert.equal(run('compare', 'dev', 'good', 'good').status, 1)
  assert.equal(run('score', 'dev', 'duplicate').status, 2)
  assert.equal(run('request', 'dev', '', 'unused').status, 2)
  assert.equal(run('score', 'dev', 'good', '').status, 2)
  const invalid = run('score', 'dev', 'broken')
  assert.equal(invalid.status, 2)
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /PRIVATE-TEXT/)
})

test('reject duplicate JSON fields before a later answer can replace them', () => {
  const json = JSON.stringify(key)
  assert.deepEqual(parse(json), key)
  assert.throws(() => parse(json.replace('"id":', '"id":"unknown","id":')))
  assert.throws(() => parse(json.replace('"role":', '"ro\\u006ce":"invalid","role":')))
})

test('one JSON block is accepted only without commentary or other blocks', () => {
  const body = '```json\n[]\n```'
  assert.deepEqual(parse(body), [])
  assert.throws(() => parse('before ' + body))
  assert.throws(() => parse(body + ' after'))
  assert.throws(() => parse(body + '\n' + body))
})
