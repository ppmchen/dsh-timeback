/**
 * Minimal git runner over the Harness Host subprocess capability.
 *
 * Every command runs with a scrubbed environment, a bounded stdout, a hard
 * timeout, and a caller-owned AbortSignal. A nonzero exit is a result, not an
 * exception; infrastructure failures (timeout, abort, unavailable git) throw.
 */

import { existsSync } from 'node:fs'

/** Common Homebrew/MacPorts git locations omitted from a GUI app's PATH. */
const DARWIN_GIT_CANDIDATES = ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/opt/local/bin/git', '/usr/bin/git']

/** Milliseconds a git child gets to exit after termination starts. */
const TERMINATE_GRACE_MS = 2_000
/** Retained stderr tail for diagnostics. */
const STDERR_TAIL_BYTES = 16 * 1024
/** Output retained for one command unless the call overrides it. */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024
/** Default per-command deadline. */
const DEFAULT_TIMEOUT_MS = 30_000

/** A command that could not settle as an ordinary result. */
export class GitCommandError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'GitCommandError'
    this.gitArgs = details.args
    this.exitCode = details.exitCode
    this.stderr = details.stderr
  }
}

/** True when an error value is an abort. */
function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR'
}

/**
 * Runner for one resolved git executable.
 */
export class GitRunner {
  /**
   * @param subprocess - Harness `ctx.subprocess` capability.
   * @param options - limits and plugin lifetime.
   */
  constructor(subprocess, options = {}) {
    this.subprocess = subprocess
    this.timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS
    this.maxBytes = Number.isFinite(options.maxBytes) ? options.maxBytes : DEFAULT_MAX_BYTES
    this.lifetime = options.lifetime
    this.logger = options.logger
    this.executable = undefined
    this.resolveError = undefined
  }

  /**
   * Resolve the git executable once.
   * @returns {Promise<string|null>} the executable, or null when unavailable.
   */
  async ready() {
    if (this.executable !== undefined) return this.executable
    const signal = this.lifetime?.signal
    try {
      if (signal?.aborted) throw new Error('plugin lifetime ended')
      let resolved = null
      let usable = false
      try {
        resolved = await this.subprocess.resolveExecutable('git', undefined, signal ?? new AbortController().signal)
        usable = await this.isUsableGit(resolved, signal)
      } catch (error) {
        this.resolveError = error
      }
      // Desktop apps launched from Finder often inherit a minimal PATH, so a
      // Homebrew git is invisible while /usr/bin/git is only the Xcode stub.
      if ((!resolved || !usable) && process.platform === 'darwin') {
        for (const candidate of DARWIN_GIT_CANDIDATES) {
          if (!existsSync(candidate)) continue
          if (await this.isUsableGit(candidate, signal)) {
            resolved = candidate
            usable = true
            this.resolveError = undefined
            break
          }
        }
      }
      this.executable = resolved && usable ? resolved : null
      if (this.executable === null && !this.resolveError) {
        this.resolveError = new Error('git executable not available')
      }
      if (this.executable === null && this.logger) {
        this.logger.warn?.('timeback: git is unavailable; file rollback is disabled')
      }
    } catch (error) {
      this.executable = null
      this.resolveError = error
      if (this.logger) this.logger.warn?.(`timeback: git is unavailable (${error?.message ?? error}); file rollback is disabled`)
    }
    return this.executable
  }

  /**
   * On macOS `/usr/bin/git` is an Xcode developer-tools stub that opens an
   * installer dialog instead of running; probe it before trusting it.
   * @returns {Promise<boolean>} whether the executable behaves as git.
   */
  async isUsableGit(executable, signal) {
    if (process.platform !== 'darwin' || executable !== '/usr/bin/git') return true
    try {
      const probe = this.subprocess.spawn({
        argv: ['/usr/bin/xcode-select', '-p'],
        cwd: process.cwd(),
        stdio: { stdin: 'ignore', stdout: { maxBytes: 4096 }, stderr: { maxBytes: 4096 } },
        graceMs: 1_000,
        signal: signal ?? new AbortController().signal,
      })
      const outcome = await probe.done.catch(() => ({ exitCode: null }))
      return outcome?.exitCode === 0
    } catch {
      return false
    }
  }

  /** @returns {boolean} whether a usable git was resolved. */
  get available() {
    return typeof this.executable === 'string'
  }

  /**
   * Run `git <args>` to completion.
   * @param args - git arguments; never shell-interpreted.
   * @param options - cwd, extra environment, stdin data, cancellation, output cap.
   * @returns {Promise<{exitCode: number|null, stdout: string, stderr: string, truncated: boolean}>}
   */
  async run(args, options) {
    const executable = await this.ready()
    if (executable === null) throw new GitCommandError('git is not available on this Host', { args })
    const lifetime = this.lifetime?.signal
    const timeout = AbortSignal.timeout(
      Number.isSafeInteger(options?.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : this.timeoutMs,
    )
    const signals = [timeout]
    if (lifetime) signals.push(lifetime)
    if (options?.signal) signals.push(options.signal)
    const signal = AbortSignal.any(signals)
    const env = {
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      LC_ALL: 'C',
      ...(options?.env ?? {}),
    }
    let handle
    try {
      handle = this.subprocess.spawn({
        argv: [executable, ...args],
        cwd: options?.cwd ?? process.cwd(),
        stdio: {
          stdin: options?.stdin === undefined ? 'ignore' : { data: options.stdin },
          stdout: { maxBytes: options?.maxBytes ?? this.maxBytes },
          stderr: { maxBytes: STDERR_TAIL_BYTES },
        },
        graceMs: TERMINATE_GRACE_MS,
        signal,
        env,
      })
    } catch (error) {
      if (isAbortError(error) || timeout.aborted || lifetime?.aborted) {
        throw new GitCommandError(`git ${args[0]} was cancelled`, { args })
      }
      throw new GitCommandError(`git ${args[0]} could not start: ${error?.message ?? error}`, { args })
    }
    let outcome
    try {
      outcome = await handle.done
    } catch (error) {
      throw new GitCommandError(`git ${args[0]} did not settle: ${error?.message ?? error}`, { args })
    }
    if (timeout.aborted) {
      const limit = Number.isSafeInteger(options?.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : this.timeoutMs
      throw new GitCommandError(`git ${args.join(' ')} timed out after ${limit}ms`, { args })
    }
    if (lifetime?.aborted) throw new GitCommandError(`git ${args.join(' ')} was cancelled (plugin disposal)`, { args })
    if (options?.signal?.aborted) throw new GitCommandError(`git ${args.join(' ')} was cancelled`, { args })
    const collected = handle.collected?.stdout
    const stdout = collected?.readFrom(0) ?? { text: '', lossy: false }
    const stderr = handle.collected?.stderr?.readFrom(0)?.text ?? ''
    return { exitCode: outcome?.exitCode ?? null, stdout: stdout.text, stderr, truncated: Boolean(stdout.lossy) }
  }
}

export default GitRunner
