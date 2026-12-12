import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { useUnsavedChangesGuard } from '@/domains/unsavedGuard/composables/useUnsavedChangesGuard'
import { checkForNewVersion, RELOAD_VETO_GRACE } from '@/domains/system/systemBar/utils/appReload'
import { useSystemBar } from '@/domains/system/systemBar/composables/systemBar'

// #88055 B-6: after "Odísť aj tak", the reload for a new version asked the same question again in the browser.

// What the browser would do on `location.reload()`: fire `beforeunload` and see whether a listener vetoes it.
const unloads: BeforeUnloadEvent[] = []
vi.mock('@/domains/system/systemBar/utils/pageReload', () => ({
  reloadPage: () => {
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent
    window.dispatchEvent(event)
    unloads.push(event)
  },
}))

const vetoed = (event: BeforeUnloadEvent) => event.defaultPrevented || event.returnValue === ''

let routed: VueWrapper | null = null
afterEach(async () => {
  routed?.unmount()
  routed = null
  unloads.length = 0
  useSystemBar().newVersion.value = false
  sessionStorage.clear()
  await new Promise((resolve) => setTimeout(resolve, RELOAD_VETO_GRACE))
})

const mountRouted = () => {
  let api!: ReturnType<typeof useUnsavedChangesGuard>
  const dirty = ref(true)
  const Guarded = defineComponent({
    setup() {
      api = useUnsavedChangesGuard({ sources: [dirty] })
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
  // As the admins wire it (admin-blog `beforeEachRoute.ts`): hold the navigation while the reload commits.
  router.beforeEach(() => {
    if (checkForNewVersion()) return new Promise<false>((resolve) => setTimeout(() => resolve(false), 10))
    return true
  })
  routed = mount(defineComponent({ setup: () => () => h(RouterView) }), { global: { plugins: [router] } })
  return { router, api: () => api }
}

describe('a page with unsaved changes, left for a new version', () => {
  it('asks once: the reload after "Odísť aj tak" is not vetoed by the browser prompt', async () => {
    const { router, api } = mountRouted()
    await router.isReady()
    await flushPromises()
    useSystemBar().newVersion.value = true

    const navigation = router.push('/other')
    await flushPromises()
    expect(api().promptOpen.value).toBe(true)
    api().resolvePrompt(true)
    await navigation
    await flushPromises()

    expect(unloads).toHaveLength(1)
    expect(vetoed(unloads[0]!)).toBe(false)
  })

  it('still asks in the browser when the page is closed or reloaded without the dialog', async () => {
    mountRouted()
    await flushPromises()

    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent
    window.dispatchEvent(event)

    expect(vetoed(event)).toBe(true)
  })
})
