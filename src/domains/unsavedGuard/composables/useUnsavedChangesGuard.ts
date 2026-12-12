import { computed, getCurrentInstance, inject, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  routerKey,
  type RouteLocation,
  type RouteLocationNormalized,
} from 'vue-router'
import {
  provideUnsavedSectionRegistry,
  type UnsavedSectionDescriptor,
  type UnsavedSectionSource,
} from '@/domains/unsavedGuard/composables/useUnsavedSection'

type UnsavedSource = Ref<boolean | Set<unknown> | unknown[] | null | undefined>

export interface UseUnsavedChangesGuardOptions {
  /**
   * Reactive sources that signal "unsaved" state. Each source's truthiness is
   * checked: a Set/array is "dirty" when non-empty, a boolean when true, null
   * or undefined as not dirty.
   */
  sources: UnsavedSource[]
  /**
   * Block route navigation via `onBeforeRouteLeave`, and `onBeforeRouteUpdate` when the path changes. Default true.
   * Only a literal `false` skips registering the guard. A Ref is
   * read at navigation time, so blocking can be toggled later.
   */
  guardRoute?: boolean | Ref<boolean>
  /**
   * Block window/tab unload via beforeunload. Default true. Like `guardRoute`: only a literal `false`
   * skips the listener, a Ref is read when the unload happens.
   */
  guardWindowUnload?: boolean | Ref<boolean>
  /**
   * Optional Vuetify dialog v-model. When provided, attempts to close the
   * dialog while dirty are intercepted: dialog stays open until the user
   * confirms via the confirm dialog or via `acknowledge()`.
   */
  guardDialogModel?: Ref<boolean>
  /**
   * Named sections owned by the guard host component itself. Descendants use
   * `useUnsavedSection` instead — but a component can't `inject` its own
   * `provide`, so when the host *is* the section owner (e.g. a dialog), pass
   * the sections here.
   */
  ownSections?: UnsavedSectionSource
}

export interface UseUnsavedChangesGuardApi {
  hasUnsavedChanges: ComputedRef<boolean>
  /**
   * Labels of the dirty sections registered by descendants via
   * `useUnsavedSection`. Bind to `AUnsavedConfirmDialog`'s `dirtyLabels` prop
   * so the dialog names *which* parts are unsaved. Empty when no descendant
   * registered a section (dialog falls back to the generic message).
   */
  dirtyLabels: ComputedRef<string[]>
  /**
   * v-model-bound to the confirm dialog. When the guard wants to ask the user
   * to confirm leaving, it sets this to true. The confirm dialog reads it.
   */
  promptOpen: Ref<boolean>
  /**
   * Resolves the confirm prompt with `discard=true` (proceed) or `false`
   * (stay). Called by the confirm dialog.
   */
  resolvePrompt: (discard: boolean) => void
  /**
   * Manually mark the most recent intent as acknowledged so the next
   * route/dialog/unload attempt proceeds without prompting. Useful right
   * before a programmatic navigation that the consumer has already
   * confirmed.
   *
   * The acknowledgement AUTO-EXPIRES after a few seconds if nothing consumes it
   * (see `ACKNOWLEDGE_TTL_MS`): a delete that acknowledges up-front but then FAILS
   * (throws, never navigates) must not leave the guard silently disarmed for the
   * next unrelated navigation. Consuming it (a real leave) clears the timer.
   */
  acknowledge: () => void
  /**
   * Releases the `beforeunload` listener, acknowledge timer and dialog watcher, and settles an open prompt as "stay".
   * Idempotent and called on unmount. Outside a component it is the only way
   * to clean up. The route-leave guard is lifecycle-bound and unaffected.
   */
  stop: () => void
  /**
   * Cancel a pending `acknowledge()` (disarm). Call from a delete's failure path
   * so a failed/aborted delete restores the guard immediately instead of waiting
   * for the TTL. No-op if nothing is acknowledged.
   */
  unacknowledge: () => void
}

// An acknowledgement is meant for an IMMINENT navigation (a delete's router.push after its HTTP
// round-trip — tens to hundreds of ms). If none arrives within this window the delete almost
// certainly failed, so the one-shot expires rather than arming an unrelated later navigation.
// Generously longer than any real delete request so a legitimate slow-success never false-prompts.
const ACKNOWLEDGE_TTL_MS = 8000

const isTruthySource = (value: unknown): boolean => {
  if (value === null || value === undefined) return false
  if (typeof value === 'boolean') return value
  if (value instanceof Set) return value.size > 0
  if (Array.isArray(value)) return value.length > 0
  return Boolean(value)
}

const resolveBool = (v: boolean | Ref<boolean> | undefined, fallback: boolean): boolean => {
  if (v === undefined) return fallback
  if (typeof v === 'boolean') return v
  return v.value
}

export function useUnsavedChangesGuard(options: UseUnsavedChangesGuardOptions): UseUnsavedChangesGuardApi {
  // Provide a section registry so descendants can name their dirty sections
  // via `useUnsavedSection`. The dialog reads `dirtyLabels` from this.
  const sectionRegistry = provideUnsavedSectionRegistry()

  // The host component can't inject its own provide, so register its own
  // sections directly.
  if (options.ownSections) {
    const ownSections = options.ownSections
    const id = Symbol('unsaved.section.own')
    const normalized = computed<UnsavedSectionDescriptor[]>(() => {
      const resolved = ownSections()
      return Array.isArray(resolved) ? resolved : [resolved]
    })
    sectionRegistry.register(id, normalized)
  }

  const hasUnsavedChanges = computed<boolean>(
    () => options.sources.some((s) => isTruthySource(s.value)) || sectionRegistry.dirtyLabels.value.length > 0
  )

  const promptOpen = ref<boolean>(false)
  // All navigations waiting on the open prompt. One started
  // meanwhile (browser Back) also waits and gets the same answer.
  let pendingResolvers: ((discard: boolean) => void)[] = []
  let acknowledgedOnce = false
  let acknowledgeTimer: ReturnType<typeof setTimeout> | null = null
  // A global guard's redirect of the agreed leave is a new navigation from this still-dirty page. Each redirect
  // in it has the agreed location (or a record redirect's) as `redirectedFrom`, so it passes without a prompt.
  let agreedLeave: RouteLocation | RouteLocationNormalized | null = null
  // From "leave" in the dialog until the navigation ends: a reload meanwhile (`checkForNewVersion`) asks no more.
  let leaving = false

  const clearAcknowledgeTimer = () => {
    if (acknowledgeTimer !== null) {
      clearTimeout(acknowledgeTimer)
      acknowledgeTimer = null
    }
  }

  const askToLeave = (): Promise<boolean> => {
    if (acknowledgedOnce) {
      acknowledgedOnce = false
      clearAcknowledgeTimer()
      return Promise.resolve(true)
    }
    agreedLeave = null
    return new Promise((resolve) => {
      pendingResolvers.push(resolve)
      promptOpen.value = true
    })
  }

  const resolvePrompt = (discard: boolean) => {
    promptOpen.value = false
    const resolvers = pendingResolvers
    pendingResolvers = []
    resolvers.forEach((resolve) => resolve(discard))
  }

  const acknowledge = () => {
    acknowledgedOnce = true
    // Auto-expire: if the imminent navigation never arrives (e.g. the delete threw), don't leave
    // the guard armed for an unrelated later leave. A real consume (askToLeave) clears this first.
    clearAcknowledgeTimer()
    acknowledgeTimer = setTimeout(() => {
      acknowledgedOnce = false
      acknowledgeTimer = null
    }, ACKNOWLEDGE_TTL_MS)
  }

  const unacknowledge = () => {
    acknowledgedOnce = false
    clearAcknowledgeTimer()
  }

  // Disposers are collected, not tied to `onBeforeUnmount`, because outside a component that hook is a silent no-op.
  const disposers: Array<() => void> = [clearAcknowledgeTimer]
  let stopped = false

  // `onBeforeRouteLeave` and `onBeforeRouteUpdate` only work inside a route component. Outside one they are no-ops.
  // A Ref option is read at event time.
  if (options.guardRoute !== false && getCurrentInstance()) {
    try {
      const guardLeave = async (to: RouteLocationNormalized) => {
        if (!resolveBool(options.guardRoute, true) || !hasUnsavedChanges.value) return true
        if (agreedLeave !== null && to.redirectedFrom === agreedLeave) return true
        const discard = await askToLeave()
        if (discard) {
          agreedLeave = to.redirectedFrom ?? to
          leaving = true
        }
        return discard
      }
      onBeforeRouteLeave(guardLeave)
      // A redirect runs no afterEach, so `leaving` holds through it. `inject`: no warning without a router.
      const router = inject(routerKey, null)
      if (router) {
        const endLeaving = () => {
          leaving = false
        }
        disposers.push(router.afterEach(endLeaving), router.onError(endLeaving))
      }
      // A path change within the same route (another article's edit page) also drops this page's changes.
      // Admins key their view by path and remount it, including child routes under a guarded parent.
      // Any path change asks. Where the view is not keyed by path, this is one
      // extra prompt, never lost changes. Query and hash changes keep the page.
      onBeforeRouteUpdate((to, from) => (to.path === from.path ? true : guardLeave(to)))
    } catch {
      // Not in a route context — skip silently.
    }
  }

  // Browsers ignore custom `beforeunload` messages but show a generic confirm when `returnValue` is set.
  if (options.guardWindowUnload !== false) {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!resolveBool(options.guardWindowUnload, true) || !hasUnsavedChanges.value || leaving) return
      e.preventDefault()
      e.returnValue = ''
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', onBeforeUnload)
      disposers.push(() => window.removeEventListener('beforeunload', onBeforeUnload))
    }
  }

  // Dialog guard — when the parent dialog tries to close while dirty, intercept
  // and ask the user to confirm. The parent dialog model goes from false→true
  // (open) to true→false (closing); we re-open it while we await the prompt.
  if (options.guardDialogModel) {
    const dialogModel = options.guardDialogModel
    let suppressNext = false
    const stopDialogWatch = watch(dialogModel, async (now, prev) => {
      if (suppressNext) {
        suppressNext = false
        return
      }
      if (prev === true && now === false && hasUnsavedChanges.value) {
        // Re-open the dialog while we wait for the user's choice.
        suppressNext = true
        dialogModel.value = true
        const discard = await askToLeave()
        // A teardown mid-prompt must not fall through and mutate the caller's dialog model.
        if (stopped) return
        if (discard) {
          suppressNext = true
          dialogModel.value = false
        }
      }
    })
    disposers.push(stopDialogWatch)
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    agreedLeave = null
    leaving = false
    // An open prompt would leave whoever awaits askToLeave() pending forever; "stay" is safe.
    resolvePrompt(false)
    disposers.forEach((dispose) => dispose())
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(stop)
  }

  return {
    hasUnsavedChanges,
    dirtyLabels: sectionRegistry.dirtyLabels,
    promptOpen,
    resolvePrompt,
    acknowledge,
    unacknowledge,
    stop,
  }
}
