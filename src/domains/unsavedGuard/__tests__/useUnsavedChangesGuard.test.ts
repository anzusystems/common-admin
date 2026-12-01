import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, unref, watch, type Ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView, useRoute } from 'vue-router'
import { useUnsavedChangesGuard } from '@/domains/unsavedGuard/composables/useUnsavedChangesGuard'

let mounted: VueWrapper | null = null

afterEach(() => {
  mounted?.unmount()
  mounted = null
  vi.useRealTimers()
})

const mountWithGuard = (setup: () => ReturnType<typeof useUnsavedChangesGuard>) => {
  let api!: ReturnType<typeof useUnsavedChangesGuard>
  const Host = defineComponent({
    setup() {
      api = setup()
      return () => h('div')
    },
  })
  mounted = mount(Host)
  return { api, host: mounted }
}

describe('useUnsavedChangesGuard', () => {
  describe('hasUnsavedChanges', () => {
    it('is false when all sources are empty', () => {
      const a = ref(new Set<number>())
      const b = ref<boolean>(false)
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [a, b],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(api.hasUnsavedChanges.value).toBe(false)
    })

    it('is true when any source has content', () => {
      const a = ref(new Set<number>())
      const b = ref<boolean>(true)
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [a, b],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(api.hasUnsavedChanges.value).toBe(true)
    })

    it('reacts to source changes', async () => {
      const a = ref(new Set<number>())
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [a],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(api.hasUnsavedChanges.value).toBe(false)
      a.value = new Set([1])
      await nextTick()
      expect(api.hasUnsavedChanges.value).toBe(true)
    })

    it('treats arrays as truthy when non-empty', () => {
      const a = ref<number[]>([])
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [a],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(api.hasUnsavedChanges.value).toBe(false)
      a.value = [1, 2]
      expect(api.hasUnsavedChanges.value).toBe(true)
    })
  })

  describe('promptOpen + resolvePrompt', () => {
    it('starts closed', () => {
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(false)],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(api.promptOpen.value).toBe(false)
    })

    it('resolvePrompt closes the dialog', () => {
      const { api } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(true)],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      api.promptOpen.value = true
      api.resolvePrompt(true)
      expect(api.promptOpen.value).toBe(false)
    })
  })

  describe('beforeunload guard', () => {
    let addSpy: ReturnType<typeof vi.spyOn>
    let removeSpy: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      addSpy = vi.spyOn(window, 'addEventListener')
      removeSpy = vi.spyOn(window, 'removeEventListener')
    })
    afterEach(() => {
      addSpy.mockRestore()
      removeSpy.mockRestore()
    })

    it('registers a beforeunload listener when guardWindowUnload is true', () => {
      mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(true)],
          guardRoute: false,
          guardWindowUnload: true,
        })
      )
      expect(addSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function))
    })

    it('does not register when guardWindowUnload is false', () => {
      mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(true)],
          guardRoute: false,
          guardWindowUnload: false,
        })
      )
      expect(addSpy).not.toHaveBeenCalledWith('beforeunload', expect.any(Function))
    })

    it('the listener calls preventDefault when dirty', () => {
      const dirty = ref(true)
      mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [dirty],
          guardRoute: false,
          guardWindowUnload: true,
        })
      )
      // Find the registered listener
      const call = addSpy.mock.calls.find((c: unknown[]) => c[0] === 'beforeunload')
      const handler = call?.[1] as (e: BeforeUnloadEvent) => void
      const e = new Event('beforeunload') as BeforeUnloadEvent
      const preventSpy = vi.spyOn(e, 'preventDefault')
      handler(e)
      expect(preventSpy).toHaveBeenCalled()
    })

    it('the listener does nothing when clean', () => {
      const dirty = ref(false)
      mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [dirty],
          guardRoute: false,
          guardWindowUnload: true,
        })
      )
      const call = addSpy.mock.calls.find((c: unknown[]) => c[0] === 'beforeunload')
      const handler = call?.[1] as (e: BeforeUnloadEvent) => void
      const e = new Event('beforeunload') as BeforeUnloadEvent
      const preventSpy = vi.spyOn(e, 'preventDefault')
      handler(e)
      expect(preventSpy).not.toHaveBeenCalled()
    })

    it('removes the SAME listener reference it added on unmount', () => {
      const { host } = mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(true)],
          guardRoute: false,
          guardWindowUnload: true,
        })
      )
      // Capture the exact handler that was added. `expect.any(Function)` would match a DIFFERENT
      // reference too — i.e. the classic leak where the removal silently detaches nothing.
      const added = addSpy.mock.calls.find((c: unknown[]) => c[0] === 'beforeunload')?.[1]
      expect(typeof added).toBe('function')
      host.unmount()
      mounted = null
      expect(removeSpy).toHaveBeenCalledWith('beforeunload', added)
    })
  })

  describe('acknowledge', () => {
    // (A prior "prompt stays closed after acknowledge()" test was removed: `promptOpen` is false
    // without acknowledge() too, so it proved nothing. The dialog-close path below actually consumes
    // the acknowledgement.)

    // The dialog-close watch is the unit-testable consume path for `askToLeave` (route-leave needs a
    // real router). A dirty dialog closing while acknowledged passes silently; otherwise it re-opens
    // and prompts.
    const mountDialogGuard = (dialogModel: Ref<boolean>) =>
      mountWithGuard(() =>
        useUnsavedChangesGuard({
          sources: [ref(true)],
          guardRoute: false,
          guardWindowUnload: false,
          guardDialogModel: dialogModel,
        })
      )

    it('lets a dirty dialog-close pass without prompting once acknowledged', async () => {
      const dialogModel = ref(true)
      const { api } = mountDialogGuard(dialogModel)
      api.acknowledge()
      dialogModel.value = false
      await nextTick()
      await nextTick()
      expect(api.promptOpen.value).toBe(false)
      expect(unref(dialogModel)).toBe(false) // closed, not re-opened
    })

    it('auto-expires the acknowledgement after the TTL (M1 — a failed delete stays guarded)', async () => {
      const dialogModel = ref(true)
      const { api } = mountDialogGuard(dialogModel)
      vi.useFakeTimers()
      api.acknowledge()
      vi.advanceTimersByTime(8001) // TTL elapsed with nothing consuming it (delete never navigated)
      dialogModel.value = false
      await nextTick()
      await nextTick()
      expect(api.promptOpen.value).toBe(true) // now prompts — the stale acknowledge expired
      expect(unref(dialogModel)).toBe(true) // re-opened, awaiting the user's choice
    })

    it('unacknowledge disarms a pending acknowledgement immediately (M1 failure path)', async () => {
      const dialogModel = ref(true)
      const { api } = mountDialogGuard(dialogModel)
      api.acknowledge()
      api.unacknowledge()
      dialogModel.value = false
      await nextTick()
      await nextTick()
      expect(api.promptOpen.value).toBe(true) // disarmed → prompts
    })

    // A consumed acknowledgement cannot produce a "spurious later expiry" through the public API:
    // the TTL callback only writes `acknowledgedOnce = false`, and any FRESH acknowledge() re-clears
    // the pending timer before arming its own — so a stale timer can never disarm a later
    // acknowledgement (verified: the consume→re-arm→advance-past-the-first-deadline shape passes
    // WITH the clear deleted). What the clear does buy is real but narrower: no leaked pending timer.
    // `vi.getTimerCount()` is the only oracle that can see it, and it does kill that mutant.
    it('a consumed acknowledgement leaves no pending TTL timer behind', async () => {
      const dialogModel = ref(true)
      const { api } = mountDialogGuard(dialogModel)
      vi.useFakeTimers()
      expect(vi.getTimerCount()).toBe(0)
      api.acknowledge()
      expect(vi.getTimerCount()).toBe(1) // TTL armed
      dialogModel.value = false // consume it (a dirty close passes silently)
      await nextTick()
      await nextTick()
      expect(api.promptOpen.value).toBe(false)
      expect(vi.getTimerCount()).toBe(0) // consumed → cleared, not left pending
    })

    it('re-arming acknowledge() restarts the TTL: the FIRST deadline must not disarm the fresh one', async () => {
      const dialogModel = ref(true)
      const { api } = mountDialogGuard(dialogModel)
      vi.useFakeTimers()
      api.acknowledge()
      vi.advanceTimersByTime(5000) // 5s into the first acknowledgement's 8s TTL
      api.acknowledge() // re-arm → the TTL restarts here (deadline moves to t=13s)
      vi.advanceTimersByTime(4000) // t=9s: past the FIRST deadline, short of the fresh one
      dialogModel.value = false
      await nextTick()
      await nextTick()
      expect(api.promptOpen.value).toBe(false) // the fresh acknowledgement is still live
      expect(unref(dialogModel)).toBe(false) // closed, not re-opened
    })
  })
})

// The route-leave guard (onBeforeRouteLeave) is the PRIMARY mechanism — the dialog-close tests above
// only exercise askToLeave's consume path. This harness mounts the guard as a real route component and
// drives actual navigations. (C10 — codex test-review gap.)
describe('useUnsavedChangesGuard — route-leave guard (router harness)', () => {
  let routed: VueWrapper | null = null
  afterEach(() => {
    routed?.unmount()
    routed = null
  })

  const mountRouted = (dirty: Ref<boolean>) => {
    let api!: ReturnType<typeof useUnsavedChangesGuard>
    const Guarded = defineComponent({
      setup() {
        api = useUnsavedChangesGuard({ sources: [dirty], guardWindowUnload: false })
        return () => h('div', 'guarded')
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Guarded },
        { path: '/other', component: defineComponent({ setup: () => () => h('div', 'other') }) },
      ],
    })
    routed = mount(defineComponent({ setup: () => () => h(RouterView) }), {
      global: { plugins: [router] },
    })
    return { router, api: () => api }
  }

  it('blocks a dirty route-leave (prompt opens, navigation held) and proceeds only on discard', async () => {
    const dirty = ref(true)
    const { router, api } = mountRouted(dirty)
    await router.isReady()
    await flushPromises()

    // Navigate away while dirty → onBeforeRouteLeave opens the prompt and holds the navigation on '/'.
    const nav = router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    expect(router.currentRoute.value.path).toBe('/')

    // "Stay" → the navigation aborts.
    api().resolvePrompt(false)
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')

    // Try again, "discard" → the navigation proceeds.
    const nav2 = router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    api().resolvePrompt(true)
    await nav2
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/other')
  })

  // A navigation started while the prompt is open (the browser's Back) asks too; the one before it must not be left
  // waiting for good, its caller never told how it ended.
  it.each([
    [false, '/'],
    [true, '/other'],
  ])('answers every navigation waiting on the prompt (discard: %s)', async (discard, path) => {
    const dirty = ref(true)
    const { router, api } = mountRouted(dirty)
    await router.isReady()
    await flushPromises()

    const settled: string[] = []
    void router.push('/other').then(() => void settled.push('first'))
    await flushPromises()
    void router.push('/other').then(() => void settled.push('second'))
    await flushPromises()
    api().resolvePrompt(discard)
    await flushPromises()
    expect(settled.sort()).toEqual(['first', 'second'])
    expect(router.currentRoute.value.path).toBe(path)
    expect(api().promptOpen.value).toBe(false)
  })

  it('a clean route-leave passes without prompting', async () => {
    const dirty = ref(false)
    const { router, api } = mountRouted(dirty)
    await router.isReady()
    await flushPromises()

    await router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(false)
    expect(router.currentRoute.value.path).toBe('/other')
  })

  // Another item's page on the same route: the view is remounted per path, and the changes went without a question.
  it('asks on a dirty change of the route params, not of the query alone', async () => {
    const dirty = ref(true)
    let api!: ReturnType<typeof useUnsavedChangesGuard>
    const Guarded = defineComponent({
      setup() {
        api = useUnsavedChangesGuard({ sources: [dirty], guardWindowUnload: false })
        return () => h('div', 'guarded')
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/items/:id', component: Guarded }],
    })
    routed = mount(defineComponent({ setup: () => () => h(RouterView) }), { global: { plugins: [router] } })
    await router.push('/items/1')
    await flushPromises()

    const nav = router.push('/items/2')
    await flushPromises()
    expect(api.promptOpen.value).toBe(true)
    api.resolvePrompt(false)
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/items/1')

    await router.push('/items/1?tab=seo')
    await flushPromises()
    expect(api.promptOpen.value).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/items/1?tab=seo')

    // A list's filters live in the hash: Back and Forward on the page change only that.
    await router.push('/items/1?tab=seo#filter')
    await flushPromises()
    expect(api.promptOpen.value).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/items/1?tab=seo#filter')
  })

  // The admins key their view by path: a child route switching remounts the guarded parent too, and its changes went
  // without a question.
  it('asks when a child route switches under a guarded parent in a view keyed by path', async () => {
    const dirty = ref(true)
    let api!: ReturnType<typeof useUnsavedChangesGuard>
    const Guarded = defineComponent({
      setup() {
        api = useUnsavedChangesGuard({ sources: [dirty], guardWindowUnload: false })
        return () => h(RouterView)
      },
    })
    const Child = defineComponent({ setup: () => () => h('div', 'child') })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/items/:id',
          component: Guarded,
          children: [
            { path: 'seo', component: Child },
            { path: 'history', component: Child },
          ],
        },
      ],
    })
    const App = defineComponent({
      setup() {
        const route = useRoute()
        return () => h(RouterView, { key: route.path })
      },
    })
    routed = mount(App, { global: { plugins: [router] } })
    await router.push('/items/1/seo')
    await flushPromises()

    const nav = router.push('/items/1/history')
    await flushPromises()
    expect(api.promptOpen.value).toBe(true)
    api.resolvePrompt(false)
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/items/1/seo')
  })

  it('acknowledge() lets the next dirty route-leave through without prompting', async () => {
    const dirty = ref(true)
    const { router, api } = mountRouted(dirty)
    await router.isReady()
    await flushPromises()

    api().acknowledge()
    await router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(false)
    expect(router.currentRoute.value.path).toBe('/other')
  })
})

// #87744: in-component leave guards run before the app's global `beforeEach`, so a page the user may not open is
// refused only after they agreed to leave. Its redirect starts a new navigation from the still-dirty page.
describe('useUnsavedChangesGuard — a global guard redirects the agreed leave', () => {
  let routed: VueWrapper | null = null
  afterEach(() => {
    routed?.unmount()
    routed = null
  })

  const mountWithAcl = (dirty: Ref<boolean>) => {
    let api!: ReturnType<typeof useUnsavedChangesGuard>
    const prompts = ref(0)
    const Guarded = defineComponent({
      setup() {
        api = useUnsavedChangesGuard({ sources: [dirty], guardWindowUnload: false })
        watch(
          api.promptOpen,
          (open) => {
            if (open) prompts.value++
          },
          { flush: 'sync' }
        )
        return () => h('div', 'guarded')
      },
    })
    const Page = defineComponent({ setup: () => () => h('div', 'page') })
    const unauthorizedOpens = ref(true)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Guarded },
        { path: '/items/:id', component: Guarded },
        { path: '/other', component: Page },
        { path: '/forbidden', component: Page, meta: { deniedTo: '/unauthorized' } },
        { path: '/forbidden-too', component: Page, meta: { deniedTo: '/unauthorized' } },
        { path: '/expired', component: Page, meta: { deniedTo: '/forbidden' } },
        { path: '/old', redirect: '/forbidden' },
        { path: '/closed', component: Page, beforeEnter: () => false },
        { path: '/unauthorized', component: Page, beforeEnter: () => unauthorizedOpens.value },
      ],
    })
    router.beforeEach((to) => {
      if (to.query.deny) return '/unauthorized'
      return to.meta.deniedTo as string | undefined
    })
    // beforeResolve runs after the update guards, the only global guard that does.
    router.beforeResolve((to) => (to.params.id === 'denied' ? '/unauthorized' : undefined))
    routed = mount(defineComponent({ setup: () => () => h(RouterView) }), { global: { plugins: [router] } })
    return { router, api: () => api, prompts, unauthorizedOpens }
  }

  it.each([
    ['/forbidden', 'a page the user may not open'],
    ['/old', 'a record redirect to it'],
    ['/expired', 'a redirect of the redirect'],
  ])('asks once for %s (%s) and ends on the redirect', async (path) => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    const nav = router.push(path)
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    api().resolvePrompt(true)
    await flushPromises()
    // A second prompt would hold the redirect, so check before awaiting the navigation.
    expect(prompts.value).toBe(1)
    expect(api().promptOpen.value).toBe(false)
    await nav
    expect(router.currentRoute.value.path).toBe('/unauthorized')
  })

  it('stays on the page when the user cancels', async () => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    const nav = router.push('/forbidden')
    await flushPromises()
    api().resolvePrompt(false)
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(api().promptOpen.value).toBe(false)
    expect(prompts.value).toBe(1)
  })

  it('asks once when the path change is redirected after the update guard', async () => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/items/1')
    await flushPromises()

    const nav = router.push('/items/denied')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    api().resolvePrompt(true)
    await flushPromises()
    expect(prompts.value).toBe(1)
    expect(api().promptOpen.value).toBe(false)
    await nav
    expect(router.currentRoute.value.path).toBe('/unauthorized')
  })

  it('asks again on a later leave after the redirect passed', async () => {
    const { router, api, prompts, unauthorizedOpens } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    // The redirect passes this page's guard, then the denial page itself refuses: the page stays, still dirty.
    unauthorizedOpens.value = false
    const nav = router.push('/forbidden')
    await flushPromises()
    api().resolvePrompt(true)
    await flushPromises()
    expect(prompts.value).toBe(1)
    expect(api().promptOpen.value).toBe(false)
    await nav
    expect(router.currentRoute.value.path).toBe('/')

    unauthorizedOpens.value = true
    const again = router.push('/forbidden')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    expect(prompts.value).toBe(2)
    api().resolvePrompt(false)
    await again
    await flushPromises()

    const other = router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    expect(prompts.value).toBe(3)
    api().resolvePrompt(false)
    await other
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('asks for a redirect of another navigation than the agreed one', async () => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    // Agreed, then refused by the route itself: the agreement outlives it until the next prompt.
    const closed = router.push('/closed')
    await flushPromises()
    api().resolvePrompt(true)
    await closed
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')

    // A query change keeps the page without asking; its redirect leaves the page and was not agreed to.
    const denied = router.push('/?deny=1')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    expect(prompts.value).toBe(2)
    api().resolvePrompt(false)
    await denied
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('lets the redirect of the later of two leaves waiting on one prompt through', async () => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    void router.push('/forbidden')
    await flushPromises()
    const nav = router.push('/forbidden-too')
    await flushPromises()
    api().resolvePrompt(true)
    await flushPromises()
    expect(prompts.value).toBe(1)
    expect(api().promptOpen.value).toBe(false)
    await nav
    expect(router.currentRoute.value.path).toBe('/unauthorized')
    expect(router.currentRoute.value.redirectedFrom?.path).toBe('/forbidden-too')
  })

  it('asks again on the page opened anew after the redirect', async () => {
    const { router, api, prompts } = mountWithAcl(ref(true))
    await router.push('/')
    await flushPromises()

    const nav = router.push('/forbidden')
    await flushPromises()
    api().resolvePrompt(true)
    await flushPromises()
    expect(prompts.value).toBe(1)
    await nav
    expect(router.currentRoute.value.path).toBe('/unauthorized')

    await router.push('/')
    await flushPromises()
    const again = router.push('/forbidden')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    expect(prompts.value).toBe(2)
    api().resolvePrompt(false)
    await again
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })
})
