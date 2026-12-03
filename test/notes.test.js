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

test('sticky-note canvas layout and drawings version with the board', async () => {
  const dir = dataDir()
  const store = new NotesStore({ dataDir: dir })
  const note = await store.create({ title: 'Sketch', body: '# sketch' })
  const id = note.entry.id
  const versionBeforeCanvas = note.board.version
  const stroke = { color: '#ff8800', width: 3, points: [[10, 10], [40, 50], [90, 20]] }
  const shape = { kind: 'rect', color: '#7ad3ff', width: 2, points: [[5, 6], [120, 90]] }
  const saved = await store.updateCanvas({
    notes: { [id]: { x: 120, y: 80, z: 2, color: '#f0c36b' } },
    background: [stroke, shape],
    drawings: { [id]: [{ color: '#4499ff', width: 2, points: [[5, 5], [60, 60]] }] },
  })
  assert.equal(saved.board.version, versionBeforeCanvas + 1)
  assert.deepEqual(saved.board.canvas.notes[id], { x: 120, y: 80, z: 2, kind: 'sticky', width: 232, height: 176, color: '#f0c36b' })
  const resized = await store.updateCanvas({ notes: { [id]: { x: 120, y: 80, width: 480, height: 320, z: 2 } }, background: [], drawings: {} })
  assert.equal(resized.board.canvas.notes[id].width, 480)
  assert.equal(resized.board.canvas.notes[id].height, 320)
  assert.equal(saved.board.canvas.background.length, 2)
  assert.equal(saved.board.canvas.background[0].kind, 'pen')
  assert.equal(saved.board.canvas.background[1].kind, 'rect')
  assert.equal(saved.board.canvas.drawings[id].length, 1)
  // Connector edges between sticky notes are versioned with the board.
  const linkedNote = await store.create({ title: 'Linked', body: 'linked note' })
  const linkedId = linkedNote.entry.id
  const edgeSaved = await store.updateCanvas({
    notes: {
      [id]: { x: 120, y: 80, width: 232, height: 176, z: 2 },
      [linkedId]: { x: 0, y: 0, width: 232, height: 176, z: 1 },
    },
    background: [],
    drawings: {},
    edges: [{ id: 'eg-1', from: { noteId: id, anchor: 'right' }, to: { noteId: linkedId, anchor: 'left' }, color: '#7aa2ff' }],
  })
  assert.equal(edgeSaved.board.canvas.edges.length, 1)
  assert.equal(edgeSaved.board.canvas.edges[0].from.anchor, 'right')
  assert.equal(edgeSaved.board.canvas.edges[0].to.noteId, linkedId)

  // Normalisation keeps values bounded and rejects gibberish.
  const sanitized = await store.updateCanvas({ notes: { [id]: { x: 'x' } }, background: [{ color: 'nope', points: [[1, 2]] }], drawings: {} })
  assert.equal(sanitized.board.canvas.notes[id].x, 0)
  assert.equal(sanitized.board.canvas.background.length, 0, 'strokes with fewer than two points are dropped')

  // Rewinding to an earlier board version resets layout/drawings too.
  const restored = await store.restore(versionBeforeCanvas)
  assert.equal(restored.restoredFrom, versionBeforeCanvas)
  const board = await store.board()
  assert.deepEqual(board.canvas, { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] })

  // Deleting a note drops its layout and drawings.
  const second = await store.create({ title: 'Delete me', body: 'x' })
  const secondId = second.entry.id
  await store.updateCanvas({ notes: { [secondId]: { x: 1, y: 2 } }, background: [], drawings: { [secondId]: [{ color: '#ffffff', width: 2, points: [[1, 1], [2, 2]] }] } })
  await store.remove(secondId)
  assert.equal((await store.board()).canvas.notes[secondId], undefined)
  assert.equal((await store.board()).canvas.drawings[secondId], undefined)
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


test('full Markdown document notes keep their kind and large document sizes', async () => {
  const store = new NotesStore({ dataDir: dataDir() })
  const created = await store.create({ title: 'Design doc', body: '# Full document', kind: 'doc' })
  assert.equal(created.entry.kind, 'doc')
  const id = created.entry.id
  const saved = await store.updateCanvas({
    notes: { [id]: { x: 40, y: 60, width: 900, height: 720, z: 1, kind: 'doc', color: '#ffffff' } },
    background: [],
    drawings: {},
  })
  assert.equal(saved.board.canvas.notes[id].kind, 'doc')
  assert.equal(saved.board.canvas.notes[id].width, 900)
  assert.equal(saved.board.canvas.notes[id].height, 720)
  const updated = await store.update(id, { title: 'Design doc v2', body: '# Updated', kind: 'doc' })
  assert.equal(updated.entry.kind, 'doc')
})


test('free text elements keep their font colour and size in the canvas', async () => {
  const store = new NotesStore({ dataDir: dataDir() })
  const saved = await store.updateCanvas({
    notes: {},
    background: [],
    drawings: {},
    texts: [{ id: 'tx-1', text: 'Hello\nworld', x: 30, y: 40, width: 280, color: '#ff5f56', fontSize: 26 }],
  })
  assert.deepEqual(saved.board.canvas.texts[0], {
    id: 'tx-1',
    text: 'Hello\nworld',
    x: 30,
    y: 40,
    width: 280,
    color: '#ff5f56',
    fontSize: 26,
  })
  const clamped = await store.updateCanvas({
    notes: {},
    background: [],
    drawings: {},
    texts: [{ id: 'tx-2', text: 'size', x: 0, y: 0, width: 5000, color: 'not-a-color', fontSize: 999 }],
  })
  assert.equal(clamped.board.canvas.texts[0].width, 1200)
  assert.equal(clamped.board.canvas.texts[0].color, '#e6e6e6')
  assert.equal(clamped.board.canvas.texts[0].fontSize, 96)
})

test('table and image windows are normalized and persist in the board canvas', async () => {
  const store = new NotesStore({ dataDir: dataDir() })
  const saved = await store.updateCanvas({
    notes: {},
    background: [],
    drawings: {},
    texts: [],
    windows: [
      { id: 'win-table', kind: 'table', title: 'Plan', x: 20, y: 30, width: 640, height: 320, rows: [['a', 'b'], ['c']] },
      { id: 'win-image', kind: 'image', title: 'Shot', x: 40, y: 50, width: 380, height: 260, src: 'data:image/png;base64,AAAA', alt: 'shot' },
      { id: 'win-bad', kind: 'image', src: 'https://example.com/x.png' },
    ],
  })
  assert.equal(saved.board.canvas.windows.length, 2)
  assert.deepEqual(saved.board.canvas.windows[0].rows, [['a', 'b'], ['c']])
  assert.equal(saved.board.canvas.windows[1].kind, 'image')
  assert.equal(saved.board.canvas.windows[1].src, 'data:image/png;base64,AAAA')
})
