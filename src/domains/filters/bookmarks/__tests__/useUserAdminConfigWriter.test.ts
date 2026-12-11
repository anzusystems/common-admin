import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useUserAdminConfigWriter,
  type UseUserAdminConfigWriterOptions,
} from '@/domains/filters/bookmarks/composables/useUserAdminConfigWriter'
import { AnzuApiForbiddenError } from '@/shared/error/AnzuApiForbiddenError'

// The writer of a user admin config row, shared by the seen records and the pinned widgets of admin-cms. It runs at
// module level, outside any component, and the tabs of one browser write one after another under a Web Lock.

const MINUTE = 60_000

// Web Locks as the browser grants them: one holder per name, the others wait in the order they asked.
const createLocks = () => {
  const tails = new Map<string, Promise<unknown>>()
  return {
    request: vi.fn((name: string, callback: () => Promise<unknown>) => {
      const result = (tails.get(name) ?? Promise.resolve()).then(() => callback())
      tails.set(
        name,
        result.then(
          () => undefined,
          () => undefined
        )
      )
      return result
    }),
  }
}

const stubLocks = (locks: unknown) => Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })

const deferred = () => {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const setup = (options: Partial<UseUserAdminConfigWriterOptions> = {}) => {
  const write = vi.fn(async () => {})
  const onError = vi.fn()
  const onForbidden = vi.fn()
  const writer = useUserAdminConfigWriter({ delayMs: 1000, write, onError, onForbidden, ...options })
  return { writer, write, onError, onForbidden }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  delete (navigator as { locks?: unknown }).locks
})

describe('useUserAdminConfigWriter', () => {
  it('writes the changes of one window once, delayMs after the first, and is pending until then', async () => {
    const { writer, write } = setup()
    expect(writer.pending.value).toBe(false)
    writer.schedule()
    expect(writer.pending.value).toBe(true)
    await vi.advanceTimersByTimeAsync(600)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(399)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('gives a change made during a write a write of its own after it, never alongside', async () => {
    const first = deferred()
    const { writer, write } = setup()
    write.mockImplementationOnce(() => first.promise)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(write).toHaveBeenCalledTimes(1)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(3000)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(true)
    first.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenCalledTimes(2)
    expect(writer.pending.value).toBe(false)
  })

  it('stays pending while a failed write waits for its retry, after 1, 2, 5, then every 10 minutes', async () => {
    const { writer, write, onError } = setup()
    write.mockRejectedValue(new Error('offline'))
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(true)
    for (const [wait, calls] of [
      [MINUTE, 2],
      [2 * MINUTE, 3],
      [5 * MINUTE, 4],
      [10 * MINUTE, 5],
      [10 * MINUTE, 6],
    ]) {
      await vi.advanceTimersByTimeAsync(wait! - 1)
      expect(write).toHaveBeenCalledTimes(calls! - 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(write).toHaveBeenCalledTimes(calls!)
      expect(writer.pending.value).toBe(true)
    }
    expect(onError).toHaveBeenCalledTimes(1)
    write.mockResolvedValue(undefined)
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(writer.pending.value).toBe(false)
    // A new run of failures is reported again.
    write.mockRejectedValueOnce(new Error('offline'))
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(onError).toHaveBeenCalledTimes(2)
  })

  it('retries a failed write with the next change, without waiting for the backoff', async () => {
    const { writer, write } = setup()
    write.mockRejectedValueOnce(new Error('offline'))
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(write).toHaveBeenCalledTimes(2)
    expect(writer.pending.value).toBe(false)
  })

  it('stops on a 403, clears pending, tells the caller and writes nothing more', async () => {
    const forbidden = new AnzuApiForbiddenError()
    const { writer, write, onError, onForbidden } = setup()
    write.mockRejectedValueOnce(forbidden)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(writer.pending.value).toBe(false)
    expect(writer.stopped.value).toBe(true)
    expect(onForbidden).toHaveBeenCalledWith(forbidden)
    expect(onError).toHaveBeenCalledTimes(1)
    writer.schedule()
    await writer.flush()
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(false)
  })

  it('tells the caller of a 403 also after an earlier failure of the run was reported', async () => {
    const forbidden = new AnzuApiForbiddenError()
    const { writer, write, onError, onForbidden } = setup()
    write.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(forbidden)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(onError).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(write).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith(forbidden)
    expect(onForbidden).toHaveBeenCalledWith(forbidden)
    expect(writer.stopped.value).toBe(true)
  })

  it('writes at once on flush and not again when the delay would have passed', async () => {
    const { writer, write } = setup()
    writer.schedule()
    await writer.flush()
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('runs the writes of two writers under one lock one after another', async () => {
    const locks = createLocks()
    stubLocks(locks)
    const order: string[] = []
    const firstWrite = deferred()
    const a = setup({
      lock: 'anzu-uac:cms:1:pinnedWidgets:articleKind',
      write: vi.fn(async () => {
        order.push('a start')
        await firstWrite.promise
        order.push('a end')
      }),
    })
    const b = setup({
      lock: 'anzu-uac:cms:1:pinnedWidgets:articleKind',
      write: vi.fn(async () => {
        order.push('b')
      }),
    })
    a.writer.schedule()
    await vi.advanceTimersByTimeAsync(500)
    b.writer.schedule()
    await vi.advanceTimersByTimeAsync(5000)
    expect(order).toEqual(['a start'])
    expect(b.writer.pending.value).toBe(true)
    firstWrite.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual(['a start', 'a end', 'b'])
    expect(locks.request).toHaveBeenCalledTimes(2)
    expect(locks.request.mock.calls[0]![0]).toBe('anzu-uac:cms:1:pinnedWidgets:articleKind')
    expect(b.writer.pending.value).toBe(false)
  })

  it('puts a lock request the browser rejects on the backoff instead of asking again at once', async () => {
    const request = vi.fn(() => Promise.reject(new Error('lock refused')))
    stubLocks({ request })
    const { writer, write, onError } = setup({ lock: 'anzu-uac:cms:1:seenRecords:list' })
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(request).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(true)
    await vi.advanceTimersByTimeAsync(MINUTE - 1)
    expect(request).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('keeps one retry timer when a lock request is refused after an earlier failure', async () => {
    let call = 0
    const request = vi.fn((_name: string, callback: () => Promise<unknown>) => {
      call += 1
      return call === 2 ? Promise.reject(new Error('lock refused')) : callback()
    })
    stubLocks({ request })
    const { writer, write } = setup({ lock: 'anzu-uac:cms:1:seenRecords:list' })
    write.mockRejectedValueOnce(new Error('offline'))
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(request).toHaveBeenCalledTimes(2)
    // The first retry (1 min) was replaced by the second (2 min).
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(request).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(request).toHaveBeenCalledTimes(3)
    expect(writer.pending.value).toBe(false)
  })

  it('writes unlocked where the browser has no Web Locks (an insecure context)', async () => {
    stubLocks(undefined)
    const { writer, write } = setup({ lock: 'anzu-uac:cms:1:seenRecords:list' })
    writer.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.pending.value).toBe(false)
  })
})
