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
  /** The client of the system that keeps the user admin configs. */
  client: AxiosClientFn
  system: string
  /** The signed-in user; without one nothing is requested. */
  userId: IntegerId
  /** The row's resource, e.g. `contentHub_externalContent`. Lists under one resource share what was seen. */
  systemResource: string
  /** An autoincrement id, or a UTC datetime string in one format. */
  key: (item: T) => LiveListingKey
  /** `false`: nothing shows as unseen and nothing is requested, e.g. without the right to save the row. */
  enabled?: MaybeRefOrGetter<boolean>
  /** How long a record stays seen. Default 7 days. */
  ttlDays?: number
  /** The wait from the first unsaved mark to its write. Default 10 s. */
  delayMs?: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const LOOKUP_GAP_MS = 60_000

interface SeenRecordsState {
  setEnabled: (enabled: () => boolean) => void
  isUnseen: (key: LiveListingKey) => boolean
  markSeen: (keys: LiveListingKey[]) => void
  initialize: (newest: LiveListingKey) => void
  mount: () => () => void
  requestLookup: () => void
  flush: () => Promise<void>
}

/** Reads the data of a stored row; anything malformed counts as empty. */
const readSeenRecordsData = (data: unknown): UserAdminConfigDataSeenRecords => {
  const raw = (isObject(data) ? data : {}) as Partial<Record<keyof UserAdminConfigDataSeenRecords, unknown>>
  const seen: Record<string, number> = {}
  // An empty `seen` may come back as `[]`, which is no object here.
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
    // One row for every screen size: what was seen does not depend on the layout.
    layoutType: UserAdminConfigLayoutType.Desktop,
    systemResource: options.systemResource,
  }

  const upTo = shallowRef<LiveListingKey | null>(null)
  const seen = shallowRef<Record<string, number>>({})
  // Nothing shows as unseen before the first successful lookup, so the list does not flash bold.
  const lookedUp = shallowRef(false)
  const stopped = shallowRef(false)
  let enabled = () => true
  // The newest record of the first non-empty list: the first visit's `upTo` once a lookup finds none on the server.
  let firstNewest: LiveListingKey | undefined = undefined
  let mounted = 0
  let lookingUp = false
  let lastLookupAt = -Infinity
  let lookupFailures = 0
  let lookupRetry: ReturnType<typeof setTimeout> | undefined = undefined

  const active = () => !stopped.value && enabled()
  const fresh = (at: number, now: number) => now - at < options.ttlMs

  const stop = () => {
    stopped.value = true
    clearTimeout(lookupRetry)
    lookupRetry = undefined
  }

  /** Union of the marks, the later time of a record wins, expired ones go; the server's `upTo` wins when set. */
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

  // What this page holds and the row lacks or holds older: lost to a save of another device that did not know it yet.
  const rowLacks = (stored: UserAdminConfigDataSeenRecords) =>
    (upTo.value !== null && stored.upTo === null) ||
    Object.entries(seen.value).some(([key, at]) => {
      const storedAt = stored.seen[key]
      return storedAt === undefined || storedAt < at
    })

  /** After every successful lookup, also a write's. */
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
    // Also while a write waits or runs: one already on its way carries what it merged before this lookup.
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
      // Without a first lookup nothing shows as unseen, so it is tried again, on the writer's backoff.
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
    // A lookup during the write may have brought marks of another device this write did not carry.
    if (rowLacks(written)) writer.schedule()
  }

  const writer: UserAdminConfigWriter = useUserAdminConfigWriter({
    delayMs: options.delayMs,
    lock: `anzu-uac:${options.system}:${options.userId}:seenRecords:${options.systemResource}`,
    write,
    // No alert: the api layer reports what failed unexpectedly, and a seen record is not worth interrupting for.
    onForbidden: stop,
  })

  return {
    setEnabled: (value) => {
      enabled = value
    },
    isUnseen: (key) => {
      // Before the first list sets the first visit, everything shown counts as seen.
      if (!lookedUp.value || stopped.value || upTo.value === null) return false
      if (compareLiveListingKeys(key, upTo.value) <= 0) return false
      const at = seen.value[String(key)]
      return at === undefined || !fresh(at, Date.now())
    },
    markSeen: (keys) => {
      if (!active() || keys.length === 0) return
      const at = Date.now()
      const next = { ...seen.value }
      for (const key of keys) next[String(key)] = at
      seen.value = next
      writer.schedule()
    },
    initialize: (newest) => {
      if (!active() || upTo.value !== null || firstNewest !== undefined) return
      firstNewest = newest
      // Otherwise the first successful lookup applies it, unless the server has an `upTo`.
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

// Once per page, outside any component: a list closed just before the tab is hidden still gets its marks saved.
const listen = () => {
  if (listening || typeof document === 'undefined') return
  listening = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // Best effort: a tab being closed may not finish the requests.
      states.forEach((state) => void state.flush())
      return
    }
    states.forEach((state) => state.requestLookup())
  })
  window.addEventListener('focus', () => states.forEach((state) => state.requestLookup()))
}

/** For tests: forgets every state, so the next call starts as another page would. States handed out keep working. */
export const resetSeenRecords = (): void => {
  states.clear()
}

/**
 * The records of a list the user has not seen yet, kept in the user's admin config row on the server, so they follow
 * the user to other tabs and devices. On the first visit the first non-empty list counts as seen, so only what comes
 * later stands out.
 *
 * One state per system, user and resource, for the page's lifetime. Called in a component, the list counts as shown
 * until its scope ends: the row is looked up when a list is shown and, while one is, when the user comes back to the
 * tab, at most once a minute. Marks are written `delayMs` after the first unsaved one, by one tab of the browser at
 * a time, and when the tab is hidden.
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

  /** Newer than the first visit and not seen within the TTL. */
  const isUnseen = (item: T) => isEnabled() && current.isUnseen(options.key(item))

  /** Records the record as seen now, also one seen before, and schedules the write. */
  const markSeen = (item: T | readonly T[]) => {
    if (!isEnabled()) return
    const items = (Array.isArray(item) ? item : [item]) as readonly T[]
    current.markSeen(items.map((one) => options.key(one)))
  }

  /** Called with every full load of the list; the first non-empty one is the first visit, all of it seen. */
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
