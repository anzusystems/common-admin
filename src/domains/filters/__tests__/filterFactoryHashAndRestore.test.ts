import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import {
  createFilter,
  createFilterStore,
  useFilterClearHelpers,
  useFilterHelpers,
  type MakeFilterOption,
} from '@/domains/filters/composables/filterFactory'
import { usePagination } from '@/domains/api/composables/pagination'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

const setup = <F extends readonly MakeFilterOption<string>[]>(fields: F, subject = 'subj') => {
  const { filterData, filterConfig } = createFilter(fields, createFilterStore(fields), { system: 'sys', subject })
  const { pagination } = usePagination('id')
  return { filterData, filterConfig, pagination, ...useFilterHelpers(filterData, filterConfig) }
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('submitFilter and the session history', () => {
  const fields = [{ name: 'name', default: '' }] as const satisfies readonly MakeFilterOption[]
  const nav = () => (window as any).navigation

  it('does not push a history entry per submit', () => {
    const types: string[] = []
    const onNavigate = (e: any) => types.push(e.navigationType)
    nav().addEventListener('navigate', onNavigate)
    const indexBefore = nav().currentEntry.index
    const { filterData, pagination, submitFilter, resetFilter } = setup(fields)

    filterData.name = 'a'
    submitFilter(pagination)
    filterData.name = 'b'
    submitFilter(pagination)
    resetFilter(pagination)
    nav().removeEventListener('navigate', onNavigate)

    expect(types).toEqual(['replace', 'replace', 'replace'])
    expect(nav().currentEntry.index).toBe(indexBefore)
  })

  it('does not push one when a visit restores the filter from localStorage either', () => {
    window.history.replaceState(window.history.state, '', location.pathname + location.search)
    localStorage.setItem('tableFilter_sys_visit', 'name=stored~')
    const types: string[] = []
    const onNavigate = (e: any) => types.push(e.navigationType)
    nav().addEventListener('navigate', onNavigate)
    const { pagination, loadStoredFilters } = setup(fields, 'visit')
    loadStoredFilters(pagination)
    nav().removeEventListener('navigate', onNavigate)

    expect(location.hash).toBe('#name=stored~')
    expect(types.filter((t) => t === 'push')).toEqual([])
  })

  it('runs no router navigation, and so none of the app guards, per submit', async () => {
    const history = createWebHistory()
    const router = createRouter({ history, routes: [{ path: '/:p(.*)*', component: { render: () => null } }] })
    const guard = vi.fn()
    router.beforeEach(guard)
    await router.push(location.pathname + location.search)
    guard.mockClear()
    const { filterData, pagination, submitFilter } = setup(fields)

    filterData.name = 'x'
    submitFilter(pagination)
    await new Promise((r) => setTimeout(r, 50))

    expect(location.hash).toBe('#name=x&_sort=id,desc~')
    // Admins hang checkForNewVersion / checkRequirements on the global guards.
    expect(guard).not.toHaveBeenCalled()
    history.destroy()
  })
})

describe('restoring values from the hash', () => {
  it('keeps leading-zero codes strings in a multi-value field', () => {
    const fields = [{ name: 'codes', default: [] as string[] }] as const satisfies readonly MakeFilterOption[]
    const { deserializeFilters } = setup(fields)

    expect(deserializeFilters('#codes=007,008~')?.filters.codes).toEqual(['007', '008'])
  })

  it('gives a string field back as the string that was submitted', () => {
    const fields = [
      { name: 'phone', variant: 'startsWith', default: null, type: 'string' },
    ] as const satisfies readonly MakeFilterOption[]
    const first = setup(fields, 'users')
    first.filterData.phone = '0905'
    first.submitFilter(first.pagination)

    window.location.hash = ''
    const second = setup(fields, 'users')
    second.loadStoredFilters(second.pagination)

    expect(second.filterData.phone).toBe('0905')
  })
})

describe('clearOneFilterSelected with a chip value missing from the data', () => {
  it('leaves the data alone instead of removing its last item', () => {
    const fields = [{ name: 'ids', default: [] as number[] }] as const satisfies readonly MakeFilterOption[]
    const { filterData, filterConfig } = setup(fields)
    filterData.ids = [7, 8]
    // Chip values from the API are strings, while the data came back from the hash as numbers.
    const chips = new Map<string, ValueObjectOption<string | number>[]>([
      [
        'ids',
        [
          { title: 'A', value: '007' },
          { title: 'B', value: '008' },
        ],
      ],
    ])

    useFilterClearHelpers().clearOneFilterSelected('ids', '007', filterData, filterConfig, ref(chips))

    // splice(-1) used to drop 8 and keep 7, the chip that was closed.
    expect(filterData.ids).toEqual([7, 8])
    // The chip stays with the value the query keeps.
    expect(chips.get('ids')).toEqual([
      { title: 'A', value: '007' },
      { title: 'B', value: '008' },
    ])
  })

  it('takes the chip out with the value it names', () => {
    const fields = [{ name: 'ids', default: [] as number[] }] as const satisfies readonly MakeFilterOption[]
    const { filterData, filterConfig } = setup(fields)
    filterData.ids = [7, 8]
    const chips = new Map<string, ValueObjectOption<string | number>[]>([
      [
        'ids',
        [
          { title: 'A', value: 7 },
          { title: 'B', value: 8 },
        ],
      ],
    ])

    useFilterClearHelpers().clearOneFilterSelected('ids', 7, filterData, filterConfig, ref(chips))

    expect(filterData.ids).toEqual([8])
    expect(chips.get('ids')).toEqual([{ title: 'B', value: 8 }])
  })
})

describe('the list entry keeps its hash when the router leaves it', () => {
  const fields = [{ name: 'name', default: '' }] as const satisfies readonly MakeFilterOption[]
  it('comes back with the filter in the url', async () => {
    const history = createWebHistory()
    const router = createRouter({ history, routes: [{ path: '/:p(.*)*', component: { render: () => null } }] })
    await router.push(location.pathname + location.search)
    const { filterData, pagination, submitFilter } = setup(fields, 'keep')
    filterData.name = 'x'
    submitFilter(pagination)
    await new Promise((r) => setTimeout(r, 50))
    await router.push({ path: location.pathname, query: { detail: '1' } })

    const back = new Promise((r) => window.addEventListener('popstate', r, { once: true }))
    window.history.back()
    await back
    expect(location.hash).toBe('#name=x&_sort=id,desc~')
    history.destroy()
  })
})

// A cleared field came back from the hash as its default (#88245 R-09).
describe('a cleared field that has a default', () => {
  const fields = [
    { name: 'status', default: ['new'] as string[], variant: 'in' },
    { name: 'from', default: 'lastYear' as string | null },
  ] as const satisfies readonly MakeFilterOption[]

  it('stays cleared after a reload', () => {
    const page = setup(fields, 'cleared')
    page.filterData.status = []
    page.filterData.from = null
    page.submitFilter(page.pagination)

    const reloaded = setup(fields, 'cleared')
    reloaded.loadStoredFilters(reloaded.pagination)
    expect(reloaded.filterData.status).toEqual([])
    expect(reloaded.filterData.from).toBeNull()
  })

  it('keeps the default when the address does not name it', () => {
    window.history.replaceState(window.history.state, '', '#_sort=id,desc~')
    const page = setup(fields, 'untouched')
    page.loadStoredFilters(page.pagination)
    expect(page.filterData.status).toEqual(['new'])
    expect(page.filterData.from).toBe('lastYear')
  })
})

// The API answers a sort by an unknown field with a 500 (#88245 R-11).
describe('the sort key of the address', () => {
  const fields = [{ name: 'name', default: '' }] as const satisfies readonly MakeFilterOption[]
  const sortFrom = (hash: string, sortKeys?: string[]) => {
    window.history.replaceState(window.history.state, '', hash)
    const { filterData, filterConfig } = createFilter(fields, createFilterStore(fields), { system: 's', subject: 'k' })
    const { pagination } = usePagination('id')
    useFilterHelpers(filterData, filterConfig, sortKeys ? { sortKeys } : {}).loadStoredFilters(pagination)
    return pagination.value.sortBy?.key
  }

  it('is ignored when the list does not know it', () => {
    expect(sortFrom('#_sort=nonexistent,asc~', ['id', 'name'])).toBe('id')
    expect(sortFrom('#_sort=name,asc~', ['id', 'name'])).toBe('name')
  })

  it('is taken as it is when the list names no keys', () => {
    expect(sortFrom('#_sort=anything,asc~')).toBe('anything')
  })
})
