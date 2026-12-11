import { readonly, shallowRef, type Ref } from 'vue'
import { apiErrorStatus } from '@/domains/api/utils/apiErrors'
import { isAnzuApiForbiddenError } from '@/shared/error/AnzuApiForbiddenError'
import { HTTP_STATUS_FORBIDDEN } from '@/shared/statusCodes'

export const USER_ADMIN_CONFIG_RETRY_MS: readonly number[] = [60_000, 120_000, 300_000, 600_000]

export const userAdminConfigRetryMs = (failures: number): number =>
  USER_ADMIN_CONFIG_RETRY_MS[Math.min(Math.max(failures, 1), USER_ADMIN_CONFIG_RETRY_MS.length) - 1] ?? 600_000

export const isUserAdminConfigForbidden = (error: unknown): boolean =>
  isAnzuApiForbiddenError(error) || apiErrorStatus(error) === HTTP_STATUS_FORBIDDEN

export interface UseUserAdminConfigWriterOptions {
  /** Counted from the first unwritten change, not the last. */
  delayMs: number
  /** Web Locks name: the tabs of the browser write one after another. Without Web Locks (http) unlocked. */
  lock?: string
  /** Must look the row up itself, inside the lock, so it sees what another tab saved. */
  write: () => Promise<void>
  /** Once per run of failures, and again for the 403 that stops the writer. */
  onError?: (error: unknown) => void
  /** The writer stops until reload and drops what waited; the caller drops its changes too. */
  onForbidden?: (error: unknown) => void
}

export interface UserAdminConfigWriter {
  schedule: () => void
  flush: () => Promise<void>
  /** Also true while a failed write waits for its retry. */
  pending: Readonly<Ref<boolean>>
  stopped: Readonly<Ref<boolean>>
}

/** Not bound to a component scope on purpose: a write outlives the component that asked for it. */
export function useUserAdminConfigWriter(options: UseUserAdminConfigWriterOptions): UserAdminConfigWriter {
  const pending = shallowRef(false)
  const stopped = shallowRef(false)
  let dirty = false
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
      // Cleared once the lock is held: a change made while waiting for it joins this write.
      dirty = false
      due = false
      clearTimers()
      return options.write()
    }
    // Before the lock request: a rejected request goes to the backoff instead of looping.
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
      // Even after an earlier failure of the run: nothing is saved from now on.
      options.onError?.(error)
      options.onForbidden?.(error)
      return
    }
    dirty = true
    failures += 1
    // A change made during the write has its own timer.
    if (timer === undefined) {
      // A lock refused before the write started left the previous retry running.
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
      // Became due after the loop ended.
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
