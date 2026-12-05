/** Unit tests for the checkpoint registry. */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { CheckpointRegistry } from '../src/registry.js'

let root
let dataDir

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-registry-'))
  dataDir = path.join(root, 'data')
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

test('sessions and checkpoints survive a reload', async () => {
  const registry = new CheckpointRegistry({ dataDir })
  await registry.ensureSession({ sessionId: 'session-1', cwd: '/tmp/ws', title: 'First' })
  const checkpoint = await registry.addCheckpoint('session-1', {
    turn: 1,
    phase: 'after',
    seq: 12,
    snapshot: { tree: 'a'.repeat(40), cwd: '/tmp/ws', repoId: 'repo' },
    files: { total: 1, added: ['x.txt'], modified: [], deleted: [] },
    lastEndSeq: 12,
  })
  assert.match(checkpoint.id, /^cp-/)

  const reloaded = new CheckpointRegistry({ dataDir })
  await reloaded.open()
  const session = reloaded.session('session-1')
  assert.equal(session.cwd, '/tmp/ws')
  assert.equal(session.title, 'First')
  assert.equal(session.lastEndSeq, 12)
  assert.equal(session.checkpoints.length, 1)
  assert.equal(session.checkpoints[0].snapshot.tree, 'a'.repeat(40))

  const found = reloaded.findCheckpoint(checkpoint.id)
  assert.equal(found.sessionId, 'session-1')
  assert.equal(found.checkpoint.seq, 12)
})

test('branch parent facts are recorded and merged', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'branch') })
  await registry.ensureSession({ sessionId: 'parent', cwd: '/tmp/ws' })
  await registry.ensureSession({ sessionId: 'child', cwd: '/tmp/ws', parentSessionId: 'parent', forkAtSeq: 9 })
  await registry.ensureSession({ sessionId: 'child', cwd: '/tmp/ws', parentSessionId: 'parent', forkAtSeq: 9, forkCheckpointId: 'cp-1' })
  const child = registry.session('child')
  assert.equal(child.parentSessionId, 'parent')
  assert.equal(child.forkAtSeq, 9)
  assert.equal(child.forkCheckpointId, 'cp-1')
})

test('old checkpoints are trimmed beyond the configured cap', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'trim'), maxCheckpoints: 3 })
  await registry.ensureSession({ sessionId: 'session-trim', cwd: '/tmp/ws' })
  for (let index = 0; index < 5; index += 1) {
    await registry.addCheckpoint('session-trim', { turn: index, phase: 'after', seq: index, snapshot: null })
  }
  const session = registry.session('session-trim')
  assert.equal(session.checkpoints.length, 3)
  assert.deepEqual(
    session.checkpoints.map((entry) => entry.turn),
    [2, 3, 4],
  )
})

test('adding a checkpoint to an unknown session fails with a stable code', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'unknown') })
  await assert.rejects(registry.addCheckpoint('nope', { phase: 'manual' }), (error) => error.code === 'registry/session-unknown')
})

test('a corrupt document starts a fresh registry instead of throwing', async () => {
  const corruptDir = path.join(dataDir, 'corrupt')
  await fs.mkdir(corruptDir, { recursive: true })
  await fs.writeFile(path.join(corruptDir, 'index.json'), '{ not json')
  const registry = new CheckpointRegistry({ dataDir: corruptDir })
  await registry.ensureSession({ sessionId: 'session-ok', cwd: '/tmp/ws' })
  assert.equal(registry.session('session-ok').cwd, '/tmp/ws')
})

test('workspace opt-in is inherited by subdirectories and survives reload', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'ws-optin') })
  await registry.open()
  assert.equal(registry.isWorkspaceEnabled('/tmp/ws'), false)
  await registry.setWorkspaceEnabled('/tmp/ws', true)
  assert.equal(registry.isWorkspaceEnabled('/tmp/ws'), true)
  // A parent opt-in is inherited, so a nested workspace can never lose files.
  assert.equal(registry.isWorkspaceEnabled('/tmp/ws/sub'), true)
  assert.equal(registry.isWorkspaceEnabled('/tmp/ws/sub/dir'), true)
  assert.equal(registry.workspaceRootFor('/tmp/ws/sub/dir'), '/tmp/ws')
  assert.equal(registry.isWorkspaceEnabled('/tmp/other'), false)

  const reloaded = new CheckpointRegistry({ dataDir: path.join(dataDir, 'ws-optin') })
  await reloaded.open()
  assert.deepEqual(reloaded.workspaces().map((entry) => entry.path), ['/tmp/ws'])
  assert.equal(reloaded.isWorkspaceEnabled('/tmp/ws/sub/dir'), true)
})

test('a subdirectory can opt out of an inherited parent switch', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'ws-override') })
  await registry.setWorkspaceEnabled('/tmp/parent', true)
  assert.equal(registry.isWorkspaceEnabled('/tmp/parent/child'), true)

  // Unchecking in the nested workspace stores an override; it must not silently
  // stay checked (that was the "already off but still ticked" bug).
  const result = await registry.setWorkspaceEnabled('/tmp/parent/child', false)
  assert.deepEqual(result, { path: '/tmp/parent/child', enabled: false })
  assert.equal(registry.isWorkspaceEnabled('/tmp/parent/child'), false)
  assert.equal(registry.isWorkspaceEnabled('/tmp/parent/child/nested'), false)
  assert.equal(registry.isWorkspaceEnabled('/tmp/parent'), true)
  assert.equal(registry.isWorkspaceEnabled('/tmp/parent/sibling'), true)
  assert.equal(registry.workspaceRootFor('/tmp/parent/child'), null)

  const reloaded = new CheckpointRegistry({ dataDir: path.join(dataDir, 'ws-override') })
  await reloaded.open()
  assert.deepEqual(reloaded.excludedWorkspaces().map((entry) => entry.path), ['/tmp/parent/child'])
  assert.equal(reloaded.isWorkspaceEnabled('/tmp/parent/child'), false)
  assert.equal(reloaded.isWorkspaceEnabled('/tmp/parent'), true)

  // Re-checking the subdirectory clears the override and restores recording.
  await reloaded.setWorkspaceEnabled('/tmp/parent/child', true)
  assert.equal(reloaded.isWorkspaceEnabled('/tmp/parent/child'), true)
  assert.deepEqual(reloaded.excludedWorkspaces(), [])
})

test('disabling a workspace removes it and clears capture errors inside it', async () => {
  const registry = new CheckpointRegistry({ dataDir: path.join(dataDir, 'ws-disable') })
  await registry.setWorkspaceEnabled('/tmp/gone', true)
  await registry.ensureSession({ sessionId: 'session-inside', cwd: '/tmp/gone/project' })
  await registry.updateSession('session-inside', { captureError: 'workspace too large' })
  assert.equal(registry.session('session-inside').captureError, 'workspace too large')
  const result = await registry.setWorkspaceEnabled('/tmp/gone', false)
  assert.deepEqual(result, { path: '/tmp/gone', enabled: false })
  assert.deepEqual(registry.workspaces(), [])
  assert.equal(registry.session('session-inside').captureError, null)
})

test('workspace path selection normalizes, persists and collapses descendants', async () => {
  const dir = path.join(dataDir, 'selection')
  const registry = new CheckpointRegistry({ dataDir: dir })
  await registry.setWorkspaceEnabled('/tmp/ws', true)
  await registry.setWorkspaceExcludePaths('/tmp/ws', ['src', 'src/nested', './docs/', '../evil', '/abs', 'a\\b', 'src'])
  const reloaded = new CheckpointRegistry({ dataDir: dir })
  await reloaded.open()
  assert.deepEqual(reloaded.workspaceSelection('/tmp/ws').excludePaths, ['a/b', 'docs', 'src'])
  assert.deepEqual(reloaded.workspaceSelection('/tmp/ws/sub').excludePaths, ['a/b', 'docs', 'src'])
  assert.deepEqual(reloaded.workspaceSelection('/tmp/other').excludePaths, [])
  await reloaded.setWorkspaceExcludePaths('/tmp/ws', [])
  assert.deepEqual((await reloaded.workspaceSelection('/tmp/ws')).excludePaths, [])
})

test('title snapshots are stored as plain strings', async () => {
  const registry = new CheckpointRegistry({ dataDir })
  await registry.ensureSession({
    sessionId: 'session-title',
    cwd: '/tmp/ws',
    title: { title: 'Snapshot title', eventSeq: 4, updatedAt: 1, messageSeqs: [], source: { kind: 'fallback' } },
  })
  assert.equal(registry.session('session-title').title, 'Snapshot title')
  await registry.updateSession('session-title', { title: { title: 'Renamed', eventSeq: 5, updatedAt: 2, messageSeqs: [], source: { kind: 'user' } } })
  assert.equal(registry.session('session-title').title, 'Renamed')
})
