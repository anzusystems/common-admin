import { getCurrentScope, onScopeDispose, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'
import type { AxiosClientFn } from '@/domains/api/utils/client'
import type { IntegerId } from '@/shared/types/common'
import { isNumber, isObject, isString } from '@/shared/utils/common'
import { compareLiveListingKeys, type LiveListingKey } from '@/domains/filters/datatable/composables/useLiveListing'
import { useUserAdminConfigApi, type UserAdminConfigOwn } from '@/domains/filters/bookmarks/api/userAdminConfigApi'
import { useUserAdminConfigFactory } from '@/domains/filters/bookmarks/factory/UserAdminConfigFactory'
import {
  type UserAdminConfig,
  type UserAdminConfigDataSeenRecords,
  UserAdminConfigLayoutType,
  UserAdminConfigType,
} from '@/domains/filters/bookmarks/types/UserAdminConfig'
import {
  isUserAdminConfigForbidden,
  type UserAdminConfigWriter,
  useUserAdminConfigWriter,
  userAdminConfigRetryMs,
} from '@/domains/filters/bookmarks/composables/useUserAdminConfigWriter'

export interface UseSeenRecordsOptions<T> {
  client: AxiosClientFn
  system: string
  userId: IntegerId
  /** Lists under one resource share what was seen. */
  systemResource: string
  /** An autoincrement id, or a UTC datetime string in one format. */
  key: (item: T) => LiveListingKey
  /** When the record came, e.g. its `createdAt` (UTC datetime or epoch ms): older than `ttlDays` counts as seen. */
  time?: (item: T) => string | number | null | undefined
  /** `false`: nothing shows as unseen and nothing is requested. */
  enabled?: MaybeRefOrGetter<boolean>
  ttlDays?: number
  delayMs?: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const LOOKUP_GAP_MS = 60_000

interface SeenRecordsState {
  ttlMs: number
  setEnabled: (enabled: () => boolean) => void
  isUnseen: (key: LiveListingKey) => boolean
  markSeen: (marks: Array<{ key: LiveListingKey; at: number }>) => void
  initialize: (newest: LiveListingKey) => void
  mount: () => () => void
  requestLookup: () => void
  flush: () => Promise<void>
}

const readSeenRecordsData = (data: unknown): UserAdminConfigDataSeenRecords => {
  const raw = (isObject(data) ? data : {}) as Partial<Record<keyof UserAdminConfigDataSeenRecords, unknown>>
  const seen: Record<string, number> = {}
  // An empty `seen` may come back as `[]`.
  if (isObject(raw.seen)) {
    for (const [key, at] of Object.entries(raw.seen)) {
      if (isNumber(at) && Number.isFinite(at)) seen[key] = at
    }
  }
  return {
    upTo: isNumber(raw.upTo) || isString(raw.upTo) ? raw.upTo : null,
    seen,
  }
}

const sameSeen = (a: Record<string, number>, b: Record<string, number>) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

const createState = (options: {
  client: AxiosClientFn
  system: string
  userId: IntegerId
  systemResource: string
  ttlMs: number
  delayMs: number
}): SeenRecordsState => {
  const { createUserAdminConfig, fetchOwnUserAdminConfig, updateUserAdminConfig } = useUserAdminConfigApi(
    options.client,
    options.system
  )
  const { createDefaultUserAdminConfig } = useUserAdminConfigFactory()
  const own: UserAdminConfigOwn = {
    user: options.userId,
    configType: UserAdminConfigType.SeenRecords,
    // Always desktop: what was seen does not depend on the layout.
    layoutType: UserAdminConfigLayoutType.Desktop,
    systemResource: options.systemResource,
  }

  const upTo = shallowRef<LiveListingKey | null>(null)
  const seen = shallowRef<Record<string, number>>({})
  // Until the first lookup nothing is unseen, so the list does not flash bold.
  const lookedUp = shallowRef(false)
  const stopped = shallowRef(false)
  let enabled = () => true
  // Becomes `upTo` when the server has none (first visit).
  let firstNewest: LiveListingKey | undefined = undefined
  let mounted = 0
  let lookingUp = false
  let lastLookupAt = -Infinity
  let lookupFailures = 0
  let lookupRetry: ReturnType<typeof setTimeout> | undefined = undefined

  const active = () => !stopped.value && enabled()
  const fresh = (at: number, now: number) => now - at < options.ttlMs

  // What this browser marked: a tab closed before its write leaves its marks to the next page. Expired marks are
  // ignored when read and dropped by the next mark.
  const journalKey = `anzu-seenRecords:${options.system}:${options.userId}:${options.systemResource}`
  const readJournal = (): Record<string, number> => {
    try {
      return readSeenRecordsData({ seen: JSON.parse(localStorage.getItem(journalKey) ?? 'null') }).seen
    } catch {
      return {}
    }
  }
  // Read, merged, written: another tab's marks stay. Never cleared, so a write cannot drop a closed tab's marks.
  const journal = (marks: Array<{ key: LiveListingKey; at: number }>) => {
    try {
      const now = Date.now()
      const next = Object.fromEntries(Object.entries(readJournal()).filter(([, at]) => fresh(at, now)))
      for (const { key, at } of marks) next[String(key)] = Math.max(next[String(key)] ?? at, at)
      localStorage.setItem(journalKey, JSON.stringify(next))
    } catch {
      // Blocked or full storage: a closed tab loses its last marks, as before.
    }
  }

  const stop = () => {
    stopped.value = true
    clearTimeout(lookupRetry)
    lookupRetry = undefined
    // Refused marks: kept, every next page would send them again to be refused.
    try {
      localStorage.removeItem(journalKey)
    } catch {
      // Blocked storage holds no journal.
    }
  }

  const merge = (stored: UserAdminConfigDataSeenRecords) => {
    const now = Date.now()
    const next: Record<string, number> = {}
    for (const [key, at] of [...Object.entries(seen.value), ...Object.entries(stored.seen)]) {
      const known = next[key]
      if (fresh(at, now) && (known === undefined || at > known)) next[key] = at
    }
    if (!sameSeen(next, seen.value)) seen.value = next
    if (stored.upTo !== null) upTo.value = stored.upTo
  }

  // Marks lost to another device's save: missing in the row, or older there.
  const rowLacks = (stored: UserAdminConfigDataSeenRecords) =>
    (upTo.value !== null && stored.upTo === null) ||
    Object.entries(seen.value).some(([key, at]) => {
      const storedAt = stored.seen[key]
      return storedAt === undefined || storedAt < at
    })

  const applyLookup = (row: UserAdminConfig | null, inWrite: boolean) => {
    const stored = readSeenRecordsData(row?.data)
    merge(stored)
    lookedUp.value = true
    lookupFailures = 0
    clearTimeout(lookupRetry)
    lookupRetry = undefined
    let firstVisit = false
    if (upTo.value === null && firstNewest !== undefined) {
      upTo.value = firstNewest
      firstVisit = true
    }
    // A write saves what it merged itself.
    if (inWrite) return
    // Also while a write is pending: it carries only what it merged before this lookup.
    if (firstVisit || rowLacks(stored)) writer.schedule()
  }

  const lookup = async () => {
    lookingUp = true
    lastLookupAt = Date.now()
    try {
      const row = await fetchOwnUserAdminConfig(own)
      if (!stopped.value) applyLookup(row, false)
    } catch (error) {
      if (isUserAdminConfigForbidden(error)) {
        stop()
        return
      }
      if (lookedUp.value) return
      // Retried only until the first lookup succeeds: without it nothing shows as unseen.
      lookupFailures += 1
      clearTimeout(lookupRetry)
      lookupRetry = setTimeout(() => {
        lookupRetry = undefined
        if (mounted > 0 && active() && !lookedUp.value && !lookingUp) void lookup()
      }, userAdminConfigRetryMs(lookupFailures))
    } finally {
      lookingUp = false
    }
  }

  const requestLookup = () => {
    if (mounted === 0 || !active() || lookingUp || Date.now() - lastLookupAt < LOOKUP_GAP_MS) return
    void lookup()
  }

  const write = async () => {
    if (!active()) return
    const row = await fetchOwnUserAdminConfig<UserAdminConfigDataSeenRecords>(own)
    if (!active()) return
    applyLookup(row, true)
    const data: UserAdminConfigDataSeenRecords = { upTo: upTo.value, seen: { ...seen.value } }
    if (row) {
      const stored = readSeenRecordsData(row.data)
      if (stored.upTo === data.upTo && sameSeen(stored.seen, data.seen)) return
    } else if (data.upTo === null && Object.keys(data.seen).length === 0) {
      return
    }
    const saved = row
      ? await updateUserAdminConfig(row.id, { ...row, data })
      : await createUserAdminConfig({
          ...createDefaultUserAdminConfig(options.system),
          user: own.user,
          configType: own.configType,
          layoutType: own.layoutType,
          systemResource: own.systemResource,
          data,
        })
    // Merged, never assigned: a mark made while the write ran stays.
    const written = readSeenRecordsData(saved.data)
    merge(written)
    // A lookup during the write may have brought marks this write did not carry.
    if (rowLacks(written)) writer.schedule()
  }

  const writer: UserAdminConfigWriter = useUserAdminConfigWriter({
    delayMs: options.delayMs,
    lock: `anzu-uac:${options.system}:${options.userId}:seenRecords:${options.systemResource}`,
    write,
    // No onError: the api layer logs failures, and a seen mark is not worth an alert.
    onForbidden: stop,
  })

  // Without `upTo`: the first visit is decided as without a journal. The first lookup writes the marks its row lacks.
  merge({ upTo: null, seen: readJournal() })

  return {
    ttlMs: options.ttlMs,
    setEnabled: (value) => {
      enabled = value
    },
    isUnseen: (key) => {
      // Nothing is unseen until the first visit is known.
      if (!lookedUp.value || stopped.value || upTo.value === null) return false
      if (compareLiveListingKeys(key, upTo.value) <= 0) return false
      const at = seen.value[String(key)]
      return at === undefined || !fresh(at, Date.now())
    },
    markSeen: (marks) => {
      if (!active() || marks.length === 0) return
      const next = { ...seen.value }
      for (const { key, at } of marks) next[String(key)] = Math.max(next[String(key)] ?? at, at)
      seen.value = next
      writer.schedule()
      journal(marks)
    },
    initialize: (newest) => {
      if (!active() || upTo.value !== null || firstNewest !== undefined) return
      firstNewest = newest
      // The first lookup applies it, unless the server has an `upTo`.
      if (!lookedUp.value) return
      upTo.value = newest
      writer.schedule()
    },
    mount: () => {
      mounted += 1
      requestLookup()
      let done = false
      return () => {
        if (done) return
        done = true
        mounted -= 1
      }
    },
    requestLookup,
    flush: writer.flush,
  }
}

const states = new Map<string, SeenRecordsState>()
let listening = false

// Outside any component: a list closed just before the tab is hidden still gets its marks saved.
const listen = () => {
  if (listening || typeof document === 'undefined') return
  listening = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      states.forEach((state) => void state.flush())
      return
    }
    states.forEach((state) => state.requestLookup())
  })
  window.addEventListener('focus', () => states.forEach((state) => state.requestLookup()))
}

/** For tests: the next call starts as on a new page. */
export const resetSeenRecords = (): void => {
  states.clear()
}

/**
 * Kept in the user's admin config row, so it follows the user to other devices. On the first visit the first
 * non-empty list counts as seen. Every mark is also kept in the browser's localStorage, so the next page writes
 * the marks of a tab closed before its write. The row is looked up only while a component using it is mounted.
 */
export function useSeenRecords<T>(options: UseSeenRecordsOptions<T>) {
  const isEnabled = () => options.userId > 0 && toValue(options.enabled ?? true)
  const id = `${options.system}:${options.userId}:${options.systemResource}`
  let state = states.get(id)
  if (!state) {
    state = createState({
      client: options.client,
      system: options.system,
      userId: options.userId,
      systemResource: options.systemResource,
      ttlMs: (options.ttlDays ?? 7) * DAY_MS,
      delayMs: options.delayMs ?? 10_000,
    })
    states.set(id, state)
  }
  const current = state
  current.setEnabled(isEnabled)
  listen()

  if (getCurrentScope()) onScopeDispose(current.mount())

  const newestKey = (items: readonly T[]) =>
    items.reduce<LiveListingKey | null>((newest, item) => {
      const key = options.key(item)
      return newest === null || compareLiveListingKeys(key, newest) > 0 ? key : newest
    }, null)

  const timeOf = (item: T) => {
    const time = options.time?.(item)
    if (time === null || time === undefined) return Number.NaN
    return typeof time === 'number' ? time : Date.parse(time)
  }

  // The state's TTL, by which its marks expire: another caller's `ttlDays` would open a gap.
  const isOld = (item: T) => {
    const came = timeOf(item)
    return Number.isFinite(came) && Date.now() - came >= current.ttlMs
  }

  const isUnseen = (item: T) => isEnabled() && !isOld(item) && current.isUnseen(options.key(item))

  // Never before the record came, even with a lagging browser clock: the mark expires only once the record is old.
  const markSeen = (item: T | readonly T[]) => {
    if (!isEnabled()) return
    const items = (Array.isArray(item) ? item : [item]) as readonly T[]
    const now = Date.now()
    current.markSeen(
      items.map((one) => {
        const came = timeOf(one)
        return { key: options.key(one), at: Number.isFinite(came) ? Math.max(now, came) : now }
      })
    )
  }

  /** Call with every full load of the list; the first non-empty one sets the first visit. */
  const initialize = (items: readonly T[]) => {
    if (!isEnabled()) return
    const newest = newestKey(items)
    if (newest !== null) current.initialize(newest)
  }

  return {
    isUnseen,
    markSeen,
    initialize,
  }
}
