/* eslint-disable vue/no-ref-object-reactivity-loss -- tests read the state of the composable imperatively */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, ref } from 'vue'
import { AxiosError, AxiosHeaders, type AxiosInstance } from 'axios'
import {
  resetSeenRecords,
  useSeenRecords,
  type UseSeenRecordsOptions,
} from '@/domains/filters/datatable/composables/useSeenRecords'
import type { UserAdminConfig, UserAdminConfigDataSeenRecords } from '@/domains/filters/bookmarks/types/UserAdminConfig'
import { defaultApiErrorLogger, setApiErrorLogger } from '@/domains/api/utils/apiErrors'

type Item = { id: number; createdAt?: string }

const USER = 7
const RESOURCE = 'contentHub_externalContent'
const LOCK = `anzu-uac:cms:${USER}:seenRecords:${RESOURCE}`
const SECOND = 1000
const MINUTE = 60 * SECOND
const DAY = 24 * 60 * MINUTE

const httpError = (status: number) =>
  new AxiosError('Request failed with status code ' + status, 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  })

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((res) => (resolve = res))
  return { promise, resolve }
}

const createServer = () => {
  const rows: UserAdminConfig[] = []
  let lastId = 0
  const holds: Record<string, Array<Promise<void>>> = {}
  const afterHolds: Record<string, Array<Promise<void>>> = {}
  const held = async (method: string) => {
    const hold = holds[method]?.shift()
    if (hold) await hold
  }
  const get = vi.fn(async (url: string) => {
    await held('GET')
    const query = new URLSearchParams(url.split('?')[1] ?? '')
    const limit = Number(query.get('limit'))
    const offset = Number(query.get('offset'))
    const found = rows
      .filter((row) =>
        (['user', 'configType', 'layoutType', 'systemResource'] as const).every((field) => {
          const value = query.get(`filter_eq[${field}]`)
          return value === null || String(row[field]) === value
        })
      )
      .sort((a, b) => a.id - b.id)
    return {
      status: 200,
      data: { data: structuredClone(found.slice(offset, offset + limit)), totalCount: found.length },
      config: {},
    }
  })
  const request = vi.fn(async (config: { method: string; url: string; data: string }) => {
    await held(config.method)
    const body = JSON.parse(config.data) as UserAdminConfig
    if (config.method === 'POST') {
      lastId += 1
      rows.push({ ...body, id: lastId })
      return { status: 201, data: structuredClone(rows.at(-1)), config: {} }
    }
    const id = Number(config.url.split('/').pop())
    const index = rows.findIndex((row) => row.id === id)
    if (index < 0) throw httpError(404)
    rows[index] = { ...body, id }
    const answer = structuredClone(rows[index])
    const after = afterHolds[config.method]?.shift()
    if (after) await after
    return { status: 200, data: answer, config: {} }
  })
  const instance = { get, request } as unknown as AxiosInstance

  return {
    rows,
    get,
    request,
    client: () => instance,
    /** The next request of the method is applied at once, but answered only when `resolve` is called. */
    holdAnswerNext: (method: string) => {
      const hold = deferred()
      ;(afterHolds[method] ??= []).push(hold.promise)
      return hold
    },
    /** The next request of the method waits until `resolve` is called. */
    holdNext: (method: string) => {
      const hold = deferred()
      ;(holds[method] ??= []).push(hold.promise)
      return hold
    },
    seed: (data: UserAdminConfigDataSeenRecords) => {
      lastId += 1
      rows.push({
        id: lastId,
        user: USER,
        configType: 'seenRecords',
        layoutType: 'desktop',
        systemResource: RESOURCE,
        customName: '',
        defaultConfig: false,
        data,
        position: 0,
        createdAt: '2026-12-01T10:00:00.000000Z',
        modifiedAt: '2026-12-01T10:00:00.000000Z',
        createdBy: USER,
        modifiedBy: USER,
        _resourceName: 'userAdminConfig',
        _system: 'cms',
      })
    },
    stored: () => rows[0]?.data as UserAdminConfigDataSeenRecords,
    writes: () =>
      request.mock.calls.map(([config]) => ({
        method: config.method,
        data: (JSON.parse(config.data) as UserAdminConfig<UserAdminConfigDataSeenRecords>).data,
      })),
  }
}

// One holder per name, the others wait in the order they asked.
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

let server: ReturnType<typeof createServer>
let locks: ReturnType<typeof createLocks>
const scopes: ReturnType<typeof effectScope>[] = []

const mountList = (options: Partial<UseSeenRecordsOptions<Item>> = {}) => {
  const scope = effectScope()
  scopes.push(scope)
  const seen = scope.run(() =>
    useSeenRecords<Item>({
      client: server.client,
      system: 'cms',
      userId: USER,
      systemResource: RESOURCE,
      key: (item) => item.id,
      ...options,
    })
  )!
  return { seen, unmount: () => scope.stop() }
}

const settle = () => vi.advanceTimersByTimeAsync(0)
const show = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}
const focus = () => window.dispatchEvent(new Event('focus'))
const JOURNAL = `anzu-seenRecords:cms:${USER}:${RESOURCE}`
const journaled = () => Object.keys(JSON.parse(localStorage.getItem(JOURNAL) ?? '{}')).sort()
// The page dies: its timers stop, its lock is released, the next page starts with an empty module state.
const closePage = () => {
  scopes.splice(0).forEach((scope) => scope.stop())
  // Clearing the timers also puts the fake clock back to the real time, which would expire the journaled marks.
  const now = Date.now()
  vi.clearAllTimers()
  vi.setSystemTime(now)
  locks = createLocks()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
  resetSeenRecords()
}
const seenKeys = (data: UserAdminConfigDataSeenRecords | undefined) => Object.keys(data?.seen ?? {}).sort()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'))
  setApiErrorLogger(null)
  server = createServer()
  locks = createLocks()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
  // The tests run in a real browser, where the journal of one test would reach the next.
  localStorage.clear()
  resetSeenRecords()
})

afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  resetSeenRecords()
  vi.restoreAllMocks()
  vi.useRealTimers()
  setApiErrorLogger(defaultApiErrorLogger)
  delete (navigator as { locks?: unknown }).locks
  localStorage.clear()
})

describe('useSeenRecords', () => {
  it('writes the marks made within 10 s in one write, under the lock of the row', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 5 })
    await vi.advanceTimersByTimeAsync(4 * SECOND)
    seen.markSeen([{ id: 6 }, { id: 7 }])
    await vi.advanceTimersByTimeAsync(6 * SECOND - 1)
    expect(server.request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(server.writes()).toEqual([{ method: 'PUT', data: expect.anything() }])
    expect(seenKeys(server.stored())).toEqual(['5', '6', '7'])
    expect(locks.request).toHaveBeenCalledWith(LOCK, expect.any(Function))
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.request).toHaveBeenCalledTimes(1)
  })

  it('keeps a mark made during a write not bold and writes it in the next write', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 2 })
    const put = server.holdNext('PUT')
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(1)
    seen.markSeen({ id: 3 })
    expect(seen.isUnseen({ id: 3 })).toBe(false)
    put.resolve()
    await settle()
    // The answer of the write is merged, not assigned.
    expect(seen.isUnseen({ id: 3 })).toBe(false)
    expect(seen.isUnseen({ id: 4 })).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.writes().map((write) => seenKeys(write.data))).toEqual([['2'], ['2', '3']])
  })

  it('keeps the marks of two tabs: the second writes after the first, into the row the first created', async () => {
    const tabA = mountList()
    await settle()
    // Another tab: a state of its own, the same row and the same lock.
    resetSeenRecords()
    const tabB = mountList()
    await settle()
    tabA.seen.markSeen({ id: 10 })
    tabB.seen.markSeen({ id: 20 })
    const post = server.holdNext('POST')
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.writes().map((write) => write.method)).toEqual(['POST'])
    post.resolve()
    await settle()
    expect(server.writes().map((write) => write.method)).toEqual(['POST', 'PUT'])
    expect(server.rows).toHaveLength(1)
    expect(seenKeys(server.stored())).toEqual(['10', '20'])
    // The second tab's write looked the row up and knows the first tab's mark.
    expect(tabB.seen.isUnseen({ id: 10 })).toBe(false)
  })

  it('writes a mark lost to the save of another device again after the next lookup', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 5 })
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['5'])
    // Another device looked the row up before that write and saved its own mark over it.
    server.rows[0]!.data = { upTo: 1, seen: { 9: Date.now() } }
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await settle()
    expect(seen.isUnseen({ id: 9 })).toBe(false)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(2)
    expect(seenKeys(server.stored())).toEqual(['5', '9'])
  })

  it('writes again the marks of another device a lookup brought while a write that did not carry them ran', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 5 })
    const put = server.holdNext('PUT')
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(1)
    // Another device saves its mark while this write's PUT, built without it, is on its way.
    server.rows[0]!.data = { upTo: 1, seen: { 9: Date.now() } }
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await settle()
    expect(seen.isUnseen({ id: 9 })).toBe(false)
    put.resolve()
    await settle()
    expect(seenKeys(server.stored())).toEqual(['5'])
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(2)
    expect(seenKeys(server.stored())).toEqual(['5', '9'])
  })

  it('writes again a mark another device saved with an older time', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 5 })
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    const today = server.stored().seen['5']!
    server.rows[0]!.data = { upTo: 1, seen: { 5: today - 6 * DAY } }
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await settle()
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(2)
    expect(server.stored().seen['5']).toBe(today)
  })

  it('sends nothing when the list is disabled while a write looks the row up', async () => {
    server.seed({ upTo: 1, seen: {} })
    const enabled = ref(true)
    const { seen } = mountList({ enabled })
    await settle()
    seen.markSeen({ id: 5 })
    const lookup = server.holdNext('GET')
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    enabled.value = false
    lookup.resolve()
    await settle()
    expect(server.request).not.toHaveBeenCalled()
  })

  it('writes a mark again when a lookup finds it missing while the write that saved it awaits its answer', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 5 })
    const answer = server.holdAnswerNext('PUT')
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['5'])
    // Another device, which looked the row up before, saves it without the mark.
    server.rows[0]!.data = { upTo: 1, seen: {} }
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await settle()
    answer.resolve()
    await settle()
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(2)
    expect(seenKeys(server.stored())).toEqual(['5'])
  })

  it('writes once when the list is closed and the tab hidden before the delay passed', async () => {
    server.seed({ upTo: 1, seen: {} })
    const list = mountList()
    await settle()
    list.seen.markSeen({ id: 5 })
    list.unmount()
    show('hidden')
    await settle()
    expect(server.request).toHaveBeenCalledTimes(1)
    expect(seenKeys(server.stored())).toEqual(['5'])
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.request).toHaveBeenCalledTimes(1)
  })

  it('looks the row up when a list mounts and, while one is shown, when the tab comes back, at most once a minute', async () => {
    server.seed({ upTo: 1, seen: {} })
    const list = mountList()
    await settle()
    expect(server.get).toHaveBeenCalledTimes(1)
    focus()
    show('visible')
    await settle()
    expect(server.get).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    show('visible')
    focus()
    await settle()
    expect(server.get).toHaveBeenCalledTimes(2)
    list.unmount()
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await settle()
    expect(server.get).toHaveBeenCalledTimes(2)
    mountList()
    await settle()
    expect(server.get).toHaveBeenCalledTimes(3)
  })

  it('shows nothing as unseen before the first lookup', async () => {
    server.seed({ upTo: 1, seen: {} })
    const lookup = server.holdNext('GET')
    const { seen } = mountList()
    const unseen = computed(() => seen.isUnseen({ id: 5 }))
    expect(unseen.value).toBe(false)
    lookup.resolve()
    await settle()
    expect(unseen.value).toBe(true)
  })

  it('recovers from a failed first lookup on the backoff', async () => {
    server.seed({ upTo: 1, seen: { 5: Date.now() } })
    server.get.mockRejectedValueOnce(httpError(500)).mockRejectedValueOnce(httpError(503))
    const { seen } = mountList()
    await settle()
    expect(seen.isUnseen({ id: 2 })).toBe(false)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.get).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1)
    expect(server.get).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(server.get).toHaveBeenCalledTimes(3)
    expect(seen.isUnseen({ id: 2 })).toBe(true)
    expect(seen.isUnseen({ id: 5 })).toBe(false)
    expect(seen.isUnseen({ id: 1 })).toBe(false)
  })

  it('shows nothing as unseen on a first visit until the first list sets where it starts', async () => {
    const { seen } = mountList()
    await settle()
    expect(server.get).toHaveBeenCalledTimes(1)
    expect(seen.isUnseen({ id: 20 })).toBe(false)
    seen.initialize([{ id: 15 }])
    expect(seen.isUnseen({ id: 15 })).toBe(false)
    expect(seen.isUnseen({ id: 20 })).toBe(true)
  })

  it("keeps the server's upTo over the first list", async () => {
    server.seed({ upTo: 10, seen: {} })
    const lookup = server.holdNext('GET')
    const { seen } = mountList()
    seen.initialize([{ id: 20 }, { id: 15 }])
    lookup.resolve()
    await settle()
    expect(seen.isUnseen({ id: 10 })).toBe(false)
    expect(seen.isUnseen({ id: 15 })).toBe(true)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.request).not.toHaveBeenCalled()
  })

  it('takes the newest record of the first non-empty list as seen when the server has no upTo', async () => {
    const lookup = server.holdNext('GET')
    const { seen } = mountList()
    seen.initialize([])
    seen.initialize([{ id: 15 }, { id: 20 }, { id: 3 }])
    seen.initialize([{ id: 30 }])
    lookup.resolve()
    await settle()
    expect(seen.isUnseen({ id: 20 })).toBe(false)
    expect(seen.isUnseen({ id: 30 })).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.writes()).toEqual([{ method: 'POST', data: { upTo: 20, seen: {} } }])
    expect(server.rows[0]).toMatchObject({
      user: USER,
      configType: 'seenRecords',
      layoutType: 'desktop',
      systemResource: RESOURCE,
      customName: '',
    })
  })

  it('applies the first list at once when the lookup already found no upTo', async () => {
    const { seen } = mountList()
    await settle()
    seen.initialize([{ id: 4 }])
    expect(seen.isUnseen({ id: 4 })).toBe(false)
    expect(seen.isUnseen({ id: 5 })).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.stored()).toEqual({ upTo: 4, seen: {} })
  })

  it('forgets a record seen longer ago than the TTL and drops it from the row', async () => {
    server.seed({ upTo: 1, seen: { 5: Date.now() - 8 * DAY, 6: Date.now() - DAY } })
    const { seen } = mountList()
    await settle()
    expect(seen.isUnseen({ id: 5 })).toBe(true)
    expect(seen.isUnseen({ id: 6 })).toBe(false)
    seen.markSeen({ id: 7 })
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['6', '7'])
    vi.setSystemTime(Date.now() + 6 * DAY)
    expect(seen.isUnseen({ id: 6 })).toBe(true)
    expect(seen.isUnseen({ id: 7 })).toBe(false)
  })

  it('with a time, shows no record older than the TTL as unseen, so a seen one stays seen when its mark expires', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList({ time: (item) => item.createdAt })
    await settle()
    const now = Date.now()
    const recent = { id: 5, createdAt: new Date(now - DAY).toISOString() }
    expect(seen.isUnseen(recent)).toBe(true)
    expect(seen.isUnseen({ id: 6, createdAt: '2026-12-03T09:59:59.000000Z' })).toBe(false)
    seen.markSeen(recent)
    vi.setSystemTime(now + 7 * DAY)
    expect(seen.isUnseen(recent)).toBe(false)
    expect(seen.isUnseen({ id: 7, createdAt: new Date(now + 6 * DAY).toISOString() })).toBe(true)
  })

  it('with a time, keeps a record seen while the browser clock is behind the server seen when its mark expires', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList({ time: (item) => item.createdAt })
    await settle()
    const now = Date.now()
    const arrived = { id: 5, createdAt: new Date(now + 2 * MINUTE).toISOString() }
    seen.markSeen(arrived)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.stored()?.seen[5]).toBe(now + 2 * MINUTE)
    vi.setSystemTime(now + 7 * DAY + SECOND)
    expect(seen.isUnseen(arrived)).toBe(false)
  })

  it('with a time, ages records by the TTL of the shared state, by which its marks expire', async () => {
    server.seed({ upTo: 1, seen: {} })
    mountList({ ttlDays: 3 })
    const { seen } = mountList({ time: (item) => item.createdAt })
    await settle()
    const now = Date.now()
    const recent = { id: 5, createdAt: new Date(now).toISOString() }
    seen.markSeen(recent)
    vi.setSystemTime(now + 4 * DAY)
    expect(seen.isUnseen(recent)).toBe(false)
  })

  it('with a time, counts a record exactly the TTL old as seen, also given in epoch ms', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList({ time: (item) => item.createdAt })
    const inMs = mountList({ time: (item) => (item.createdAt === undefined ? undefined : Date.parse(item.createdAt)) })
    await settle()
    const edge = { id: 5, createdAt: new Date(Date.now() - 7 * DAY).toISOString() }
    const younger = { id: 6, createdAt: new Date(Date.now() - 7 * DAY + 1).toISOString() }
    expect(seen.isUnseen(edge)).toBe(false)
    expect(seen.isUnseen(younger)).toBe(true)
    expect(inMs.seen.isUnseen(edge)).toBe(false)
    expect(inMs.seen.isUnseen(younger)).toBe(true)
  })

  it('with a time that is missing or does not parse, goes by the mark only', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList({ time: (item) => item.createdAt })
    await settle()
    expect(seen.isUnseen({ id: 5 })).toBe(true)
    expect(seen.isUnseen({ id: 6, createdAt: 'not a date' })).toBe(true)
  })

  it('reads an empty seen stored as [] as empty, and skips a write that changes nothing', async () => {
    server.seed({ upTo: 1, seen: [] as unknown as Record<string, number> })
    const { seen } = mountList()
    await settle()
    expect(seen.isUnseen({ id: 2 })).toBe(true)
    server.rows[0]!.data = { upTo: 1, seen: { 2: Date.now() } }
    // Seen at the same moment as stored: nothing to save.
    seen.markSeen({ id: 2 })
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.get).toHaveBeenCalledTimes(2)
    expect(server.request).not.toHaveBeenCalled()
  })

  it('stops on a 403 of a write: nothing bold, nothing requested', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    expect(seen.isUnseen({ id: 5 })).toBe(true)
    seen.markSeen({ id: 4 })
    server.request.mockRejectedValueOnce(httpError(403))
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(1)
    expect(seen.isUnseen({ id: 5 })).toBe(false)
    seen.markSeen({ id: 6 })
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    show('hidden')
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(server.request).toHaveBeenCalledTimes(1)
    expect(server.get).toHaveBeenCalledTimes(2)
  })

  it('stops on a 403 of a lookup', async () => {
    localStorage.setItem(JOURNAL, JSON.stringify({ 5: Date.now() }))
    server.get.mockRejectedValueOnce(httpError(403))
    const { seen } = mountList()
    await settle()
    seen.markSeen({ id: 6 })
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(server.get).toHaveBeenCalledTimes(1)
    expect(server.request).not.toHaveBeenCalled()
    expect(seen.isUnseen({ id: 6 })).toBe(false)
    expect(journaled()).toEqual(['5'])
  })

  it('requests nothing and shows nothing as unseen while disabled, or without a user', async () => {
    const enabled = ref(false)
    const lists = [mountList({ enabled }), mountList({ userId: 0, systemResource: 'other' })]
    for (const { seen } of lists) {
      seen.initialize([{ id: 3 }])
      seen.markSeen({ id: 4 })
      expect(seen.isUnseen({ id: 5 })).toBe(false)
    }
    await vi.advanceTimersByTimeAsync(MINUTE)
    focus()
    show('hidden')
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.get).not.toHaveBeenCalled()
    expect(server.request).not.toHaveBeenCalled()
  })
})

describe('useSeenRecords journal of the browser', () => {
  it('writes on the next page the marks of a tab closed before its write', async () => {
    server.seed({ upTo: 1, seen: {} })
    const first = mountList()
    await settle()
    first.seen.markSeen({ id: 5 })
    // The write on hidden never gets its row: the tab is gone.
    server.holdNext('GET')
    show('hidden')
    await settle()
    closePage()

    show('visible')
    const next = mountList()
    await settle()
    expect(next.seen.isUnseen({ id: 5 })).toBe(false)
    expect(next.seen.isUnseen({ id: 6 })).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(server.request).toHaveBeenCalledTimes(1)
    expect(seenKeys(server.stored())).toEqual(['5'])
  })

  it('keeps the marks another tab left when this tab journals and writes its own', async () => {
    server.seed({ upTo: 1, seen: {} })
    const open = mountList()
    await settle()
    // Another tab marked 20 and was closed before its write.
    localStorage.setItem(JOURNAL, JSON.stringify({ 20: Date.now() }))
    open.seen.markSeen({ id: 10 })
    expect(journaled()).toEqual(['10', '20'])
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['10'])
    expect(journaled()).toEqual(['10', '20'])
    closePage()

    const next = mountList()
    await settle()
    expect(next.seen.isUnseen({ id: 20 })).toBe(false)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['10', '20'])
  })

  it('ignores a journal it cannot read, values that are no times and marks past the TTL', async () => {
    server.seed({ upTo: 1, seen: {} })
    localStorage.setItem(JOURNAL, '{not json')
    const first = mountList()
    await settle()
    expect(first.seen.isUnseen({ id: 5 })).toBe(true)
    closePage()

    localStorage.setItem(JOURNAL, JSON.stringify({ 5: 'x', 6: Date.now() - 8 * DAY, 7: Date.now() - DAY }))
    const next = mountList()
    await settle()
    expect(next.seen.isUnseen({ id: 5 })).toBe(true)
    expect(next.seen.isUnseen({ id: 6 })).toBe(true)
    expect(next.seen.isUnseen({ id: 7 })).toBe(false)
    next.seen.markSeen({ id: 8 })
    expect(journaled()).toEqual(['7', '8'])
  })

  it('writes nothing for a journal whose marks the row has, and journals nothing while disabled', async () => {
    const at = Date.now()
    server.seed({ upTo: 1, seen: { 5: at } })
    localStorage.setItem(JOURNAL, JSON.stringify({ 5: at }))
    mountList()
    await settle()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(server.get).toHaveBeenCalledTimes(1)
    expect(server.request).not.toHaveBeenCalled()
    closePage()

    localStorage.clear()
    const disabled = mountList({ enabled: ref(false) })
    disabled.seen.markSeen({ id: 6 })
    expect(localStorage.getItem(JOURNAL)).toBeNull()
  })

  // Not dropped: the journal also holds the marks of other tabs, and a later page with the right writes them.
  it('keeps its journal on a 403 and journals nothing more on that page', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    // Another tab marked 20 and was closed before its write.
    localStorage.setItem(JOURNAL, JSON.stringify({ 20: Date.now() }))
    seen.markSeen({ id: 4 })
    server.request.mockRejectedValueOnce(httpError(403))
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(journaled()).toEqual(['20', '4'])
    seen.markSeen({ id: 6 })
    expect(journaled()).toEqual(['20', '4'])
  })

  it('still marks and writes when the storage refuses the journal', async () => {
    server.seed({ upTo: 1, seen: {} })
    const { seen } = mountList()
    await settle()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => seen.markSeen({ id: 5 })).not.toThrow()
    expect(seen.isUnseen({ id: 5 })).toBe(false)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(seenKeys(server.stored())).toEqual(['5'])
  })
})
