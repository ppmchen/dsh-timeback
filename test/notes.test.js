/**
 * Unit tests for the Markdown notes board store: CRUD, durable versions and
 * restoring the board to the version a checkpoint saw.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { NotesStore } from '../src/notes.js'

let counter = 0
function dataDir() {
  counter += 1
  return path.join(os.tmpdir(), `timeback-notes-${process.pid}-${counter}`)
}

test('notes CRUD persists across reloads', async () => {
  const dir = dataDir()
  const store = new NotesStore({ dataDir: dir })
  await store.open()
  assert.equal(store.version, 0)

  const first = await store.create({ title: 'Plan', body: '# Step 1', source: 'user' })
  assert.equal(first.entry.title, 'Plan')
  assert.equal(first.board.version, 1)
  assert.equal(first.board.entries.length, 1)

  const second = await store.create({ title: 'Session note', body: 'from the agent', source: 'agent', sessionId: 'session-1' })
  assert.equal(second.board.version, 2)
  assert.equal(second.board.entries[1].source, 'agent')

  const updated = await store.update(first.entry.id, { body: '# Step 1\n\nmore' })
  assert.equal(updated.board.version, 3)
  assert.ok(updated.entry.body.includes('more'))

  const reloaded = new NotesStore({ dataDir: dir })
  await reloaded.open()
  const board = await reloaded.board()
  assert.equal(board.version, 3)
  assert.equal(board.entries.length, 2)
  assert.equal(board.entries[0].body, '# Step 1\n\nmore')

  const removed = await reloaded.remove(second.entry.id)
  assert.equal(removed.board.entries.length, 1)
  assert.equal(removed.board.version, 4)
})

test('restore rolls the board back to an earlier version and stays durable', async () => {
  const dir = dataDir()
  const store = new NotesStore({ dataDir: dir })
  const a = await store.create({ title: 'A', body: '# A' })
  const versionWithA = a.board.version
  const b = await store.create({ title: 'B', body: '# B' })
  assert.equal(b.board.entries.length, 2)

  const restored = await store.restore(versionWithA)
  assert.equal(restored.restoredFrom, versionWithA)
  assert.equal(restored.entries, 1)
  assert.ok(restored.version > b.board.version, 'restores are new versions so history stays monotonic')
  const board = await store.board()
  assert.deepEqual(board.entries.map((entry) => entry.title), ['A'])

  const reloaded = new NotesStore({ dataDir: dir })
  await reloaded.open()
  assert.deepEqual((await reloaded.board()).entries.map((entry) => entry.title), ['A'])

  // Restoring an unknown version changes nothing.
  assert.equal(await reloaded.restore(9999), null)
  assert.deepEqual((await reloaded.board()).entries.map((entry) => entry.title), ['A'])

  // Version 0 is the implicit empty board, so rewinding to a checkpoint taken
  // before any note existed clears the board.
  const emptied = await reloaded.restore(0)
  assert.equal(emptied.restoredFrom, 0)
  assert.deepEqual((await reloaded.board()).entries, [])
})

test('history pruning keeps versions referenced by checkpoints', async () => {
  const dir = dataDir()
  const store = new NotesStore({ dataDir: dir })
  for (let index = 0; index < 30; index += 1) await store.create({ title: `n${index}`, body: `body ${index}` })
  const referenced = 5
  await store.pruneHistory(new Set([referenced]), 10)
  const history = await fs.readdir(path.join(dir, 'notes-history'))
  assert.ok(history.includes(`${referenced}.json`), 'referenced snapshot survives')
  assert.ok(history.length >= 10, 'newest unreferenced snapshots are kept')
  assert.ok(history.length < 30, 'older unreferenced snapshots are removed')
})
