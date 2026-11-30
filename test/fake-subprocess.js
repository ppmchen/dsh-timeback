/** Test-only subprocess capability backed by node:child_process. */
import { spawn } from 'node:child_process'

/** Retains one stream's text as it arrives. */
function collector() {
  let text = ''
  return {
    write(chunk) {
      text += chunk.toString('utf8')
    },
    readFrom(offset) {
      return { text: text.slice(offset), nextOffset: text.length, lossy: false }
    },
    get value() {
      return text
    },
  }
}

/** Minimal implementation of the Harness `ctx.subprocess` surface GitRunner uses. */
export class FakeSubprocess {
  constructor(executable = 'git') {
    this.executable = executable
  }

  async resolveExecutable(command) {
    if (this.executable === null) throw new Error(`${command} not found`)
    return this.executable
  }

  spawn(spec) {
    if (typeof spec.cwd !== 'string' || spec.cwd === '') {
      throw new TypeError('FakeSubprocess.spawn requires an absolute cwd, like the real provider')
    }
    const child = spawn(spec.argv[0], spec.argv.slice(1), {
      cwd: spec.cwd,
      env: spec.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const stdout = collector()
    const stderr = collector()
    child.stdout.on('data', (chunk) => stdout.write(chunk))
    child.stderr.on('data', (chunk) => stderr.write(chunk))
    const stdin = spec.stdio?.stdin
    if (stdin && typeof stdin === 'object' && 'data' in stdin) child.stdin.end(stdin.data)
    else child.stdin.end()
    const done = new Promise((resolve) => child.on('close', (exitCode, signal) => resolve({ exitCode, signal })))
    return {
      done,
      collected: {
        stdout: { readFrom: (offset) => stdout.readFrom(offset ?? 0) },
        stderr: { readFrom: (offset) => stderr.readFrom(offset ?? 0) },
      },
      terminate: () => child.kill(),
      waitForExit: () => done,
    }
  }
}

export default FakeSubprocess
