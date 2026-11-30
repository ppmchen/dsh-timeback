#!/usr/bin/env node
/**
 * Generate a format-1 DSH plugin-market index for this repository.
 *
 * Run after every release (`npm run market:index`), then commit `market/`.
 * The index points at the current git commit, so the code it installs is
 * exactly the code that was verified.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const repositoryUrl = String(pkg.repository?.url || '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '')
if (!repositoryUrl) {
  console.error('package.json is missing repository.url')
  process.exit(1)
}
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error(`unexpected git commit: ${commit}`)
  process.exit(1)
}
const useNpm = process.argv.includes('--npm')
const version = {
  version: pkg.version,
  publishTimestamp: Math.floor(Date.now() / 1000),
  source: useNpm
    ? { type: 'npm', registry: 'https://registry.npmjs.org/' }
    : { type: 'git', url: `${repositoryUrl}.git`, commit },
  engines: pkg.engines?.dsh ? { dsh: pkg.engines.dsh } : undefined,
}
const index = {
  format: 1,
  title: 'ppmchen DSH plugins',
  description: 'DeepSeek Harness plugins by ppmchen.',
  plugins: [
    {
      name: pkg.name,
      title: 'Timeback',
      description:
        'Conversation map with per-workspace file checkpoints: branch, rewind, restore files and delete-after, all from one canvas.',
      author: 'ppmchen',
      homepage: pkg.homepage,
      repository: { url: `${repositoryUrl}.git` },
      icon: undefined,
      metadata: {
        category: 'session',
        keywords: pkg.keywords ?? [],
      },
      versions: [version],
    },
  ],
}
// Drop undefined fields so the strict format-1 validator never sees them.
const clean = JSON.parse(JSON.stringify(index))
mkdirSync('market', { recursive: true })
writeFileSync('market/index.json', `${JSON.stringify(clean, null, 2)}\n`)
console.log(`wrote market/index.json (${pkg.name}@${pkg.version}, ${useNpm ? 'npm' : `git ${commit.slice(0, 8)}`})`)
