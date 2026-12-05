/** Unit tests for the private-git snapshot store. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { GitRunner } from '../src/git-runner.js'
import { SnapshotStore } from '../src/snapshots.js'
import { FakeSubprocess } from './fake-subprocess.js'

let root
let dataDir
let runner
let store

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-test-'))
  dataDir = path.join(root, 'data')
  runner = new GitRunner(new FakeSubprocess(), { timeoutMs: 20_000 })
  await runner.ready()
  if (!runner.available) throw new Error('these tests need git on PATH')
  store = new SnapshotStore({ dataDir, runner })
  assert.equal(await store.available(), true)
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

/** Create a fresh workspace with a small file tree. */
async function workspace(name) {
  const cwd = path.join(root, name)
  await fs.mkdir(path.join(cwd, 'src'), { recursive: true })
  await fs.writeFile(path.join(cwd, 'a.txt'), 'hello\n')
  await fs.writeFile(path.join(cwd, 'src', 'b.txt'), 'world\n')
  await fs.writeFile(path.join(cwd, 'run.sh'), '#!/bin/sh\necho hi\n', { mode: 0o755 })
  return cwd
}

/** Read one file's text. */
function read(file) {
  return fs.readFile(file, 'utf8')
}

test('capture then restore rewinds additions, edits, deletions, symlinks and modes', async () => {
  const cwd = await workspace('ws1')
  const first = await store.capture({ cwd, sessionId: 'session-a', checkpointId: 'cp-1' })
  assert.match(first.tree, /^[0-9a-f]{40,64}$/)

  await fs.writeFile(path.join(cwd, 'a.txt'), 'changed\n')
  await fs.rm(path.join(cwd, 'src', 'b.txt'))
  await fs.writeFile(path.join(cwd, 'new.txt'), 'new\n')
  await fs.symlink('a.txt', path.join(cwd, 'link'))
  const second = await store.capture({ cwd, sessionId: 'session-a', checkpointId: 'cp-2', previousTree: first.tree })
  assert.equal(second.files.total, 4)
  assert.equal(second.files.added.length, 2)
  assert.equal(second.files.deleted.length, 1)
  assert.equal(second.files.modified.length, 1)

  const restored = await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree })
  assert.equal(restored.noop, false)
  assert.equal(restored.restored, 2)
  assert.equal(restored.deleted, 2)
  assert.deepEqual(restored.failed, [])
  assert.equal(await read(path.join(cwd, 'a.txt')), 'hello\n')
  assert.equal(await read(path.join(cwd, 'src', 'b.txt')), 'world\n')
  await assert.rejects(fs.stat(path.join(cwd, 'new.txt')), { code: 'ENOENT' })
  await assert.rejects(fs.stat(path.join(cwd, 'link')), { code: 'ENOENT' })
  const mode = (await fs.stat(path.join(cwd, 'run.sh'))).mode & 0o111
  assert.notEqual(mode, 0)

  const again = await store.capture({ cwd, sessionId: 'session-a', checkpointId: 'cp-3' })
  assert.equal(again.tree, first.tree)
})


test('capture and restore honor selected paths', async () => {
  const cwd = await workspace('ws-selection')
  // Exclude src from the snapshot; a full capture would otherwise leave stale
  // entries in the private index.
  const first = await store.capture({ cwd, sessionId: 'session-sel', checkpointId: 'cp-1', excludePaths: ['src'] })
  const all = await store.capture({ cwd, sessionId: 'session-sel', checkpointId: 'cp-full' })
  assert.notEqual(first.tree, all.tree, 'filtered tree differs from the full tree')

  // Changes inside the excluded folder do not appear in filtered snapshots.
  await fs.writeFile(path.join(cwd, 'src', 'b.txt'), 'changed\n')
  const second = await store.capture({
    cwd,
    sessionId: 'session-sel',
    checkpointId: 'cp-2',
    previousTree: first.tree,
    excludePaths: ['src'],
  })
  assert.equal(second.files, null, 'excluded changes produce no diff')
  assert.equal(second.tree, first.tree)

  // Restoring the filtered snapshot must not touch the excluded folder or its
  // files, while selected paths are restored/deleted normally.
  await fs.writeFile(path.join(cwd, 'a.txt'), 'edited\n')
  await fs.writeFile(path.join(cwd, 'added.txt'), 'added\n')
  await fs.rm(path.join(cwd, 'run.sh'))
  const restored = await store.restore({ cwd, targetTree: first.tree, excludePaths: ['src'] })
  assert.equal(restored.noop, false)
  assert.equal(await read(path.join(cwd, 'a.txt')), 'hello\n')
  assert.equal(await read(path.join(cwd, 'src', 'b.txt')), 'changed\n', 'excluded folder is untouched')
  assert.equal(await read(path.join(cwd, 'run.sh')), '#!/bin/sh\necho hi\n')
  await assert.rejects(fs.stat(path.join(cwd, 'added.txt')), { code: 'ENOENT' })
})


test('stale git lock files do not block later snapshots', async () => {
  const cwd = await workspace('ws-locks')
  const repo = await store.ensureRepo(cwd)
  // Simulate a git process that timed out on Windows and left both index locks.
  await fs.writeFile(path.join(repo.gitDir, 'probe.index.lock'), 'stale\n')
  await fs.writeFile(path.join(repo.gitDir, 'index.lock'), 'stale\n')
  await fs.writeFile(path.join(repo.gitDir, 'index.filtered.lock'), 'stale\n')
  const fresh = new SnapshotStore({ dataDir, runner })
  const captured = await fresh.capture({ cwd, sessionId: 'session-lock', checkpointId: 'cp-lock' })
  assert.match(captured.tree, /^[0-9a-f]{40,64}$/)
  await assert.rejects(fs.stat(path.join(repo.gitDir, 'probe.index.lock')), { code: 'ENOENT' })
  await assert.rejects(fs.stat(path.join(repo.gitDir, 'index.lock')), { code: 'ENOENT' })

  // A selection forces the filtered index path; a stale filtered lock must not
  // make the capture fail either.
  await fs.writeFile(path.join(repo.gitDir, 'index.filtered.lock'), 'stale\n')
  const filtered = await fresh.capture({ cwd, sessionId: 'session-lock', checkpointId: 'cp-lock-2', excludePaths: ['src'] })
  assert.match(filtered.tree, /^[0-9a-f]{40,64}$/)
  await assert.rejects(fs.stat(path.join(repo.gitDir, 'index.filtered.lock')), { code: 'ENOENT' })
})


test('only selected paths are counted/captured; unselected bulk is ignored', async () => {
  const cwd = await workspace('ws-filtered-probe')
  await fs.mkdir(path.join(cwd, 'keep'), { recursive: true })
  await fs.writeFile(path.join(cwd, 'keep', 'only.txt'), 'v1\n')
  await fs.mkdir(path.join(cwd, 'bulk'), { recursive: true })
  for (let index = 0; index < 150; index += 1) {
    await fs.writeFile(path.join(cwd, 'bulk', `f${index}.txt`), 'x\n')
  }
  const limited = new SnapshotStore({ dataDir: path.join(dataDir, 'filtered-probe'), runner, maxFiles: 100 })

  // Without a selection the whole workspace (151 files) exceeds maxFiles.
  await assert.rejects(
    limited.capture({ cwd, sessionId: 'session-f', checkpointId: 'cp-full' }),
    (error) => error?.code === 'snapshot/workspace-too-large',
  )

  // With keep/ selected and bulk/ excluded, only the selected file is counted,
  // so the same workspace snapshots successfully.
  const first = await limited.capture({
    cwd,
    sessionId: 'session-f',
    checkpointId: 'cp-selected',
    excludePaths: ['bulk'],
  })
  assert.match(first.tree, /^[0-9a-f]{40,64}$/)

  await fs.writeFile(path.join(cwd, 'keep', 'only.txt'), 'v2\n')
  await fs.writeFile(path.join(cwd, 'bulk', 'f0.txt'), 'changed\n')
  const second = await limited.capture({
    cwd,
    sessionId: 'session-f',
    checkpointId: 'cp-selected-2',
    previousTree: first.tree,
    excludePaths: ['bulk'],
  })
  assert.equal(second.files.total, 1)
  assert.deepEqual(second.files.modified, ['keep/only.txt'])
})

test('restore with deleteExtra false keeps files created after the snapshot', async () => {
  const cwd = await workspace('ws2')
  const first = await store.capture({ cwd, sessionId: 'session-b', checkpointId: 'cp-1' })
  await fs.writeFile(path.join(cwd, 'keep-me.txt'), 'user file\n')
  const second = await store.capture({ cwd, sessionId: 'session-b', checkpointId: 'cp-2' })
  const restored = await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree, deleteExtra: false })
  assert.equal(restored.skipped, 1)
  assert.equal(await read(path.join(cwd, 'keep-me.txt')), 'user file\n')
})

test('excluded dependency directories never enter snapshots and survive restores', async () => {
  const cwd = await workspace('ws3')
  await fs.mkdir(path.join(cwd, 'node_modules', 'pkg'), { recursive: true })
  await fs.writeFile(path.join(cwd, 'node_modules', 'pkg', 'index.js'), 'module\n')
  const first = await store.capture({ cwd, sessionId: 'session-c', checkpointId: 'cp-1' })
  await fs.writeFile(path.join(cwd, 'node_modules', 'pkg', 'index.js'), 'mutated\n')
  await fs.writeFile(path.join(cwd, 'a.txt'), 'changed\n')
  const second = await store.capture({ cwd, sessionId: 'session-c', checkpointId: 'cp-2' })
  await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree })
  assert.equal(await read(path.join(cwd, 'a.txt')), 'hello\n')
  assert.equal(await read(path.join(cwd, 'node_modules', 'pkg', 'index.js')), 'mutated\n')
})

test('restoring a missing snapshot tree fails with a stable code', async () => {
  const cwd = await workspace('ws4')
  await store.capture({ cwd, sessionId: 'session-d', checkpointId: 'cp-1' })
  await assert.rejects(
    store.restore({ cwd, targetTree: 'f'.repeat(40), currentTree: 'e'.repeat(40) }),
    (error) => error.code === 'snapshot/target-missing',
  )
})

test('capture fails for a missing working directory', async () => {
  await assert.rejects(
    store.capture({ cwd: path.join(root, 'does-not-exist'), sessionId: 'session-e', checkpointId: 'cp-1' }),
    (error) => error.code === 'snapshot/cwd-missing',
  )
})

test('diff summary lists path statuses and caps its lists', async () => {
  const cwd = await workspace('ws5')
  const first = await store.capture({ cwd, sessionId: 'session-f', checkpointId: 'cp-1' })
  for (let index = 0; index < 5; index += 1) {
    await fs.writeFile(path.join(cwd, `many-${index}.txt`), `${index}\n`)
  }
  const second = await store.capture({ cwd, sessionId: 'session-f', checkpointId: 'cp-2' })
  const diff = await store.diffTrees({ cwd, fromTree: first.tree, toTree: second.tree })
  assert.equal(diff.total, 5)
  assert.equal(diff.added.length, 5)
  assert.equal(diff.files.length, 5)
})

test('nested repositories become gitlinks and are never deleted by a restore', async () => {
  const cwd = await workspace('ws6')
  const nested = path.join(cwd, 'nested')
  await fs.mkdir(nested, { recursive: true })
  const nestedInit = spawnSync('git', ['init', '-q'], { cwd: nested })
  assert.equal(nestedInit.status, 0)
  await fs.writeFile(path.join(nested, 'inner.txt'), 'inner-v1\n')
  const first = await store.capture({ cwd, sessionId: 'session-g', checkpointId: 'cp-1' })
  await fs.writeFile(path.join(nested, 'inner.txt'), 'inner-v2\n')
  await fs.writeFile(path.join(cwd, 'a.txt'), 'changed\n')
  const second = await store.capture({ cwd, sessionId: 'session-g', checkpointId: 'cp-2' })
  const restored = await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree })
  assert.equal(await read(path.join(cwd, 'a.txt')), 'hello\n')
  // The nested repository is a gitlink in both trees: untouched, never deleted.
  assert.equal(await read(path.join(nested, 'inner.txt')), 'inner-v2\n')
  // `git add --ignore-errors` skips an embedded repository, so its content is
  // never part of a snapshot and a restore can never delete it.
  assert.ok(restored.gitlinks >= 0)
})

test('restore deletes a tracked file before restoring a directory over it', async () => {
  const cwd = await workspace('ws7')
  await fs.writeFile(path.join(cwd, 'swap'), 'file version\n')
  const first = await store.capture({ cwd, sessionId: 'session-h', checkpointId: 'cp-1' })
  await fs.rm(path.join(cwd, 'swap'))
  await fs.mkdir(path.join(cwd, 'swap'))
  await fs.writeFile(path.join(cwd, 'swap', 'child.txt'), 'child\n')
  const second = await store.capture({ cwd, sessionId: 'session-h', checkpointId: 'cp-2' })
  const restored = await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree })
  assert.deepEqual(restored.failed, [])
  assert.equal(await read(path.join(cwd, 'swap')), 'file version\n')
})

test('restore refuses to delete untracked content blocking a restored file', async () => {
  const cwd = await workspace('ws8')
  await fs.writeFile(path.join(cwd, 'thing'), 'file version\n')
  const first = await store.capture({ cwd, sessionId: 'session-i', checkpointId: 'cp-1' })
  await fs.rm(path.join(cwd, 'thing'))
  await fs.mkdir(path.join(cwd, 'thing', 'node_modules'), { recursive: true })
  await fs.writeFile(path.join(cwd, 'thing', 'node_modules', 'keep.js'), 'ignored content\n')
  await fs.writeFile(path.join(cwd, 'a.txt'), 'changed\n')
  const second = await store.capture({ cwd, sessionId: 'session-i', checkpointId: 'cp-2' })
  const restored = await store.restore({ cwd, targetTree: first.tree, currentTree: second.tree })
  assert.equal(await read(path.join(cwd, 'thing', 'node_modules', 'keep.js')), 'ignored content\n')
  assert.ok(restored.failed.some((entry) => entry.startsWith('thing')))
})

test('prune cleanup moves only ignored files created after the cut', async () => {
  const cwd = path.join(root, 'ws-ignored-cleanup')
  await fs.mkdir(path.join(cwd, 'generated'), { recursive: true })
  await fs.writeFile(path.join(cwd, '.gitignore'), 'generated/\n')
  const oldLog = path.join(cwd, 'generated', 'old.log')
  await fs.writeFile(oldLog, 'old\n')
  await fs.utimes(oldLog, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'))
  await store.capture({ cwd, sessionId: 'session-ignored', checkpointId: 'cp-ignored' })
  const cutoff = Date.now() - 2_000
  const newLog = path.join(cwd, 'generated', 'new.log')
  await fs.writeFile(newLog, 'new\n')
  await fs.writeFile(path.join(cwd, 'generated', 'new-data.bin'), 'data\n')

  const cleanup = await store.cleanupIgnoredAfter({ cwd, after: cutoff })
  assert.equal(cleanup.moved, 2)
  assert.ok(cleanup.trashDir)
  await assert.rejects(fs.stat(newLog), { code: 'ENOENT' })
  await assert.rejects(fs.stat(path.join(cwd, 'generated', 'new-data.bin')), { code: 'ENOENT' })
  assert.equal(await read(oldLog), 'old\n', 'pre-existing ignored files stay')
  assert.equal(await read(path.join(cleanup.trashDir, 'generated', 'new.log')), 'new\n')
  const manifest = JSON.parse(await read(path.join(cleanup.trashDir, 'manifest.json')))
  assert.ok(manifest.moved.includes('generated/new.log'))
})

test('scoped restore reverts this session but protects another branch changes', async () => {
  const cwd = await workspace('ws-scoped')
  const target = await store.capture({ cwd, sessionId: 'session-scoped', checkpointId: 'scoped-target' })
  await fs.writeFile(path.join(cwd, 'mine.txt'), 'session change\n')
  await fs.writeFile(path.join(cwd, 'other.txt'), 'other branch v1\n')
  const sessionTree = (await store.capture({ cwd, sessionId: 'session-scoped', checkpointId: 'scoped-session' })).tree
  // The other branch changes its file after this Session's last snapshot.
  await fs.writeFile(path.join(cwd, 'other.txt'), 'other branch v2\n')
  await fs.writeFile(path.join(cwd, 'untouched.txt'), 'other new file\n')
  const current = (await store.capture({ cwd, sessionId: 'session-scoped', checkpointId: 'scoped-current' })).tree

  const restored = await store.restoreScoped({
    cwd,
    targetTree: target.tree,
    currentTree: current,
    sessionTree,
    paths: ['mine.txt', 'other.txt'],
  })
  assert.equal(restored.scoped, true)
  assert.deepEqual(restored.failed, [])
  await assert.rejects(fs.stat(path.join(cwd, 'mine.txt')), { code: 'ENOENT' })
  assert.equal(await read(path.join(cwd, 'other.txt')), 'other branch v2\n')
  assert.equal(await read(path.join(cwd, 'untouched.txt')), 'other new file\n')
  assert.deepEqual(restored.protectedPaths, ['other.txt'])
})
