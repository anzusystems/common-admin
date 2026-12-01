import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { AxiosInstance } from 'axios'
import AAnzuUserDatatable from '@/domains/anzuUser/components/AAnzuUserDatatable.vue'
import ADatatableOrdering from '@/domains/filters/datatable/components/ADatatableOrdering.vue'
import { resetAnzuUserListFilters } from '@/domains/anzuUser/filter/anzuUserFilter'
import { resetCachedPermissionGroupRegistries } from '@/domains/permission/group/composables/cachedPermissionGroups'
import type { AnzuUser } from '@/shared/types/AnzuUser'

const user = (id: number, email: string, groups: number[] = []): AnzuUser =>
  ({
    id,
    email,
    person: { firstName: 'Jozef', lastName: 'Mrkvicka', fullName: 'Jozef Mrkvicka' },
    avatar: { color: '#4CAF50', text: 'JM' },
    enabled: true,
    locale: null,
    roles: [],
    permissions: {},
    permissionGroups: groups,
    resolvedPermissions: {},
    createdBy: 1,
    modifiedBy: 2,
    createdAt: '2026-01-01T00:00:00.000000Z',
    modifiedAt: '2026-01-02T00:00:00.000000Z',
    _resourceName: 'user',
    _system: 'weather',
  }) as unknown as AnzuUser

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', component: { template: '<div />' } }],
})

let mounted: VueWrapper | null = null
let pinia = createPinia()

const mountDatatable = async (slots: Record<string, string> = {}, props: Record<string, unknown> = {}) => {
  const get = vi.fn().mockImplementation((url: string) => {
    // The group cache asks the permission-group endpoint; the list asks the user one.
    if (url.includes('permission-group')) {
      return Promise.resolve({
        status: 200,
        data: { data: [{ id: 7, title: 'Editori', permissions: {} }], totalCount: 1 },
      })
    }
    return Promise.resolve({ status: 200, data: { data: [user(1, 'jozef@sme.sk', [7])], totalCount: 1 } })
  })
  const request = vi.fn().mockResolvedValue({
    status: 200,
    data: { roles: [], defaultGrants: [], config: {}, translation: { subjects: {}, actions: {}, roles: {} } },
  })
  mounted = mount(AAnzuUserDatatable, {
    global: { plugins: [router, pinia] },
    props: {
      client: () => ({ get, request }) as unknown as AxiosInstance,
      system: 'weather',
      detailRoute: () => '/',
      editRoute: () => '/',
      ...props,
    },
    slots,
    attachTo: document.body,
  })
  await flushPromises()
  await vi.waitFor(() => expect(get).toHaveBeenCalled())
  await flushPromises()
  return { wrapper: mounted, get }
}

const listUrls = (get: Mock) =>
  get.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('permission-group'))

const pickOrdering = async (title: string) => {
  // The activator is bound after mount; a click before that opens nothing.
  await flushPromises()
  ;(mounted!.findComponent(ADatatableOrdering).find('.v-btn').element as HTMLElement).click()
  await vi.waitFor(() => {
    if (!document.querySelector('.v-overlay--active .v-list-item')) throw new Error('menu not open')
  })
  const item = Array.from(document.querySelectorAll('.v-overlay--active .v-list-item')).find(
    (el) => el.textContent?.trim() === title
  )
  if (!item) throw new Error(`No option "${title}"`)
  ;(item as HTMLElement).click()
  await flushPromises()
}

beforeEach(async () => {
  // The list keeps its sort in the address and in local storage; a sort picked in one test must not open the next.
  localStorage.clear()
  window.history.replaceState(window.history.state, '', location.pathname + location.search)
  pinia = createPinia()
  setActivePinia(pinia)
  resetAnzuUserListFilters()
  resetCachedPermissionGroupRegistries()
  await router.push('/')
  await router.isReady()
})

afterEach(() => {
  mounted?.unmount()
  mounted = null
})

describe('AAnzuUserDatatable', () => {
  it('lists what the endpoint returned', async () => {
    const { wrapper } = await mountDatatable()

    expect(wrapper.text()).toContain('jozef@sme.sk')
  })

  it('names the permission groups instead of leaving the column empty', async () => {
    // The library draws this column itself. It has the cache, keyed per
    // system, because id 42 in weather and id 42 in blog are different rows.
    // Left to the call sites, the column was blank in every list.
    const { wrapper } = await mountDatatable()
    // `defineCached` debounces its batch by 1.5s, so the default one-second wait is too short.
    await vi.waitFor(() => expect(wrapper.text()).toContain('Editori'), { timeout: 6000 })
  })

  it('shows a group loading, not its bare id, until its title arrives', async () => {
    const { wrapper } = await mountDatatable()
    const chipTexts = () => wrapper.findAll('tbody .v-chip').map((chip) => chip.text().trim())

    expect(chipTexts()).not.toContain('7')
    expect(wrapper.find('tbody .v-chip .v-progress-circular').exists()).toBe(true)
    await vi.waitFor(() => expect(chipTexts()).toContain('Editori'), { timeout: 6000 })
    expect(wrapper.find('tbody .v-chip .v-progress-circular').exists()).toBe(false)
  })

  it('draws no stray line break where an app has no user cache', async () => {
    const { wrapper } = await mountDatatable()

    expect(wrapper.find('tbody br').exists()).toBe(false)
  })

  it('lets an app draw the creator itself', async () => {
    const { wrapper } = await mountDatatable({ createdBy: '<span class="creator">chip</span>' })

    expect(wrapper.find('.creator').exists()).toBe(true)
    expect(wrapper.find('tbody br').exists()).toBe(true)
  })

  it('sorts by id unless the admin says otherwise', async () => {
    // cms ids grow with creation, and its user lists always sorted by them.
    const { get } = await mountDatatable()

    expect(listUrls(get)[0]).toContain('order[id]=desc')
    expect(listUrls(get)[0]).not.toContain('order[createdAt]')
  })

  it('sorts by createdAt when the admin asks for it, both ways', async () => {
    // dam ids come from the SSO, so the newest user is not the highest id.
    const { get } = await mountDatatable({}, { orderingVariant: 'createdAt' })
    expect(listUrls(get)[0]).toContain('order[createdAt]=desc')
    expect(listUrls(get)[0]).not.toContain('order[id]')

    get.mockClear()
    await pickOrdering('Oldest')
    await vi.waitFor(() => expect(listUrls(get).at(-1)).toContain('order[createdAt]=asc'))

    get.mockClear()
    await pickOrdering('Most recent')
    await vi.waitFor(() => expect(listUrls(get).at(-1)).toContain('order[createdAt]=desc'))
  })
})
