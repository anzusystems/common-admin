import { readonly, shallowRef, type Ref } from 'vue'
import { apiErrorStatus } from '@/domains/api/utils/apiErrors'
import { isAnzuApiForbiddenError } from '@/shared/error/AnzuApiForbiddenError'
import { HTTP_STATUS_FORBIDDEN } from '@/shared/statusCodes'

/** Waits before the retries of a failed write: 1, 2 and 5 minutes, then every 10 minutes. */
export const USER_ADMIN_CONFIG_RETRY_MS: readonly number[] = [60_000, 120_000, 300_000, 600_000]

/** The wait before the retry that follows the given number of failures in a row (1 for the first). */
export const userAdminConfigRetryMs = (failures: number): number =>
  USER_ADMIN_CONFIG_RETRY_MS[Math.min(Math.max(failures, 1), USER_ADMIN_CONFIG_RETRY_MS.length) - 1] ?? 600_000

export const isUserAdminConfigForbidden = (error: unknown): boolean =>
  isAnzuApiForbiddenError(error) || apiErrorStatus(error) === HTTP_STATUS_FORBIDDEN

export interface UseUserAdminConfigWriterOptions {
  /** The wait from the first unwritten change to its write. Changes made meanwhile join it. */
  delayMs: number
  /**
   * A Web Locks name: the writes of all tabs of the browser under one name run one after another, so each looks the
   * row up after the previous one saved it. Without Web Locks (an insecure context, e.g. a local stack over http)
   * the writes run unlocked.
   */
  lock?: string
  /**
   * Writes what changed: looks the row up, applies the changes, saves it. A rejection is retried, except a 403.
   * The changes made before it started are written by it; those made while it runs get a write of their own.
   */
  write: () => Promise<void>
  /** Called once per run of failures, and again for the 403 that stops the writer; a successful write ends the run. */
  onError?: (error: unknown) => void
  /** A 403: the writer stops until the page is reloaded and forgets what waited, so the caller drops its changes. */
  onForbidden?: (error: unknown) => void
}

export interface UserAdminConfigWriter {
  /** A change to write: the write starts `delayMs` after the first change not yet written. */
  schedule: () => void
  /** Writes now what waits, its delay or a retry; resolves when the writes started so far are done. */
  flush: () => Promise<void>
  /** From `schedule` until the change is written, also while a failed write waits for its retry. */
  pending: Readonly<Ref<boolean>>
  /** A write got a 403: nothing is written until the page is reloaded. */
  stopped: Readonly<Ref<boolean>>
}

/**
 * Writes a user admin config row in the background, one write at a time. Usable outside a component (plain timers,
 * nothing bound to a scope), so a write outlives the component that asked for it. A failed write is retried after
 * 1, 2, 5, then every 10 minutes, and by the next `schedule`; a 403 stops it.
 */
export function useUserAdminConfigWriter(options: UseUserAdminConfigWriterOptions): UserAdminConfigWriter {
  const pending = shallowRef(false)
  const stopped = shallowRef(false)
  // Changes no write has taken yet.
  let dirty = false
  // A write is due: its delay passed, its retry came or `flush` asked for it.
  let due = false
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined = undefined
  let worker: Promise<void> | undefined = undefined
  let failures = 0
  let reported = false

  const sync = () => {
    pending.value = !stopped.value && (dirty || worker !== undefined)
  }

  const clearTimers = () => {
    clearTimeout(timer)
    clearTimeout(retryTimer)
    timer = undefined
    retryTimer = undefined
  }

  const writeOnce = () => {
    const run = () => {
      // Taken when the write starts, not when it was asked for: a change made while waiting for the lock joins it.
      dirty = false
      due = false
      clearTimers()
      return options.write()
    }
    // Not due any more while the lock is asked for: a request the browser rejects goes to the backoff, not round again.
    due = false
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (options.lock !== undefined && locks) return locks.request(options.lock, run)
    return run()
  }

  const fail = (error: unknown) => {
    const first = !reported
    reported = true
    if (isUserAdminConfigForbidden(error)) {
      stopped.value = true
      dirty = false
      due = false
      clearTimers()
      sync()
      // Told also after an earlier failure of the run: from now on nothing is saved.
      options.onError?.(error)
      options.onForbidden?.(error)
      return
    }
    // What the write took is still not saved.
    dirty = true
    failures += 1
    // A change made during the write already has its own write coming.
    if (timer === undefined) {
      // An attempt the browser refused before its write started left the earlier retry running.
      clearTimeout(retryTimer)
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        due = true
        void kick()
      }, userAdminConfigRetryMs(failures))
    }
    if (first) options.onError?.(error)
  }

  const work = async () => {
    while (due && dirty && !stopped.value) {
      try {
        await writeOnce()
        failures = 0
        reported = false
      } catch (error) {
        fail(error)
        return
      }
    }
  }

  const kick = (): Promise<void> => {
    worker ??= work().finally(() => {
      worker = undefined
      sync()
      // Asked for after the last write ended but before this ran.
      if (due && dirty && !stopped.value) void kick()
    })
    sync()
    return worker
  }

  const schedule = () => {
    if (stopped.value) return
    dirty = true
    timer ??= setTimeout(() => {
      timer = undefined
      due = true
      void kick()
    }, options.delayMs)
    sync()
  }

  const flush = () => {
    if (stopped.value || !dirty) return worker ?? Promise.resolve()
    clearTimers()
    due = true
    return kick()
  }

  return {
    schedule,
    flush,
    pending: readonly(pending),
    stopped: readonly(stopped),
  }
}
