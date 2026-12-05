/**
 * Unit tests for the workspace constraints store: per-workspace lists,
 * persistence, update/delete and ancestor lookup data.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { ConstraintsStore } from '../src/constraints.js'

async function dataDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'timeback-constraints-'))
}

test('workspace constraints persist per workspace', async () => {
  const dir = await dataDir()
  try {
    const first = new ConstraintsStore({ dataDir: dir })
    const added = await first.add('/tmp/ws-a', '所有实验必须打印日志')
    assert.equal(added.text, '所有实验必须打印日志')
    assert.equal((await first.list('/tmp/ws-a')).length, 1)
    assert.equal((await first.list('/tmp/ws-b')).length, 0)
    const updated = await first.update('/tmp/ws-a', added.id, '不要修改 secret.txt')
    assert.equal(updated.text, '不要修改 secret.txt')
    const all = await first.listAll()
    assert.equal(all.length, 1)
    assert.equal(all[0].workspace, '/tmp/ws-a')

    const reloaded = new ConstraintsStore({ dataDir: dir })
    const list = await reloaded.list('/tmp/ws-a')
    assert.equal(list.length, 1)
    assert.equal(list[0].text, '不要修改 secret.txt')
    await reloaded.remove('/tmp/ws-a', added.id)
    assert.equal((await reloaded.list('/tmp/ws-a')).length, 0)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('workspace constraints reject empty text and unknown ids', async () => {
  const dir = await dataDir()
  try {
    const store = new ConstraintsStore({ dataDir: dir })
    await assert.rejects(store.add('/tmp/ws', '   '), { code: 'timeback/constraint-empty' })
    await assert.rejects(store.update('/tmp/ws', 'wc-missing', 'x'), { code: 'timeback/constraint-unknown' })
    await assert.rejects(store.remove('/tmp/ws', 'wc-missing'), { code: 'timeback/constraint-unknown' })
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})


test('session constraints persist separately from workspace constraints', async () => {
  const dir = await dataDir()
  try {
    const store = new ConstraintsStore({ dataDir: dir })
    const added = await store.addSession('session-a', '本会话打印详细日志')
    assert.equal(added.text, '本会话打印详细日志')
    assert.equal((await store.listSession('session-a')).length, 1)
    assert.equal((await store.listSession('session-b')).length, 0)
    assert.equal((await store.list('/tmp/ws-a')).length, 0)
    await store.updateSessionConstraint('session-a', added.id, '本会话不要重构')
    assert.equal((await store.listSession('session-a'))[0].text, '本会话不要重构')
    const reloaded = new ConstraintsStore({ dataDir: dir })
    assert.equal((await reloaded.listSession('session-a')).length, 1)
    await reloaded.removeSession('session-a', added.id)
    assert.equal((await reloaded.listSession('session-a')).length, 0)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})
