import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, onMounted } from 'vue'
import {
  createFilter,
  createFilterStore,
  useDatatableList,
  useFilterHelpers,
  type FilterData,
  type MakeFilterOption,
} from '@/domains/filters/composables/filterFactory'
import { usePagination } from '@/domains/api/composables/pagination'

// #88055 B-7: a filter link pasted into the tab that shows the list changes only the hash, and the list ignored it.

const fields = [{ name: 'status', default: null }] as const satisfies readonly MakeFilterOption<string>[]

const debounced = () => new Promise((resolve) => setTimeout(resolve, 260))

let wrapper: VueWrapper | undefined
const startPath = window.location.pathname
beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  window.history.replaceState(window.history.state, '', startPath)
  window.location.hash = ''
})

// `filterHelpers`: a list wired by hand, as the anzu user, permission group and log lists.
const mountList = (wiring: 'datatableList' | 'filterHelpers' = 'datatableList') => {
  const fetches: unknown[] = []
  let filterData: FilterData<typeof fields> | undefined
  let filterConfig: { touched: boolean } | undefined
  wrapper = mount(
    defineComponent(() => {
      const filter = createFilter(fields, createFilterStore(fields), { system: 'sys', subject: 'news' })
      filterData = filter.filterData
      filterConfig = filter.filterConfig
      const { pagination } = usePagination('id')
      const fetchList = () => {
        fetches.push(filter.filterData.status)
      }
      if (wiring === 'datatableList') {
        useDatatableList(filter.filterData, filter.filterConfig, pagination, fetchList)
      } else {
        const { loadStoredFilters } = useFilterHelpers(filter.filterData, filter.filterConfig)
        onMounted(() => loadStoredFilters(pagination, fetchList))
      }
      return () => null
    })
  )
  return { fetches, filterData: () => filterData!, filterConfig: () => filterConfig! }
}

describe('a filter link opened in the tab that shows its list', () => {
  it.each(['datatableList', 'filterHelpers'] as const)(
    'applies the filter of the new hash and loads the list again (%s)',
    async (wiring) => {
      const { fetches, filterData } = mountList(wiring)
      await debounced()
      expect(fetches).toEqual([null])

      window.location.hash = '#status=active&_sort=id,desc~'
      await debounced()

      expect(filterData().status).toBe('active')
      expect(fetches).toEqual([null, 'active'])
    }
  )

  it('leaves the list and the address alone for a fragment that is no filter', async () => {
    const { fetches, filterData } = mountList()
    await debounced()
    window.location.hash = '#status=active&_sort=id,desc~'
    await debounced()

    window.location.hash = '#section-3'
    await debounced()

    expect(window.location.hash).toBe('#section-3')
    expect(filterData().status).toBe('active')
    expect(fetches).toEqual([null, 'active'])
  })

  it('takes the link like a submitted filter', async () => {
    const { filterConfig } = mountList()
    await debounced()
    filterConfig().touched = true

    window.location.hash = '#status=active&_sort=id,desc~'
    await debounced()

    expect(filterConfig().touched).toBe(false)
  })

  // Browser Back to another list fires `hashchange` while this list is still mounted.
  it('leaves the hash of another path to its own list', async () => {
    const { fetches, filterData } = mountList()
    await debounced()
    window.history.replaceState(window.history.state, '', '/other-list')

    window.location.hash = '#status=active&_sort=id,desc~'
    await debounced()

    expect(filterData().status).toBeNull()
    expect(fetches).toEqual([null])
  })

  it('stops listening once the list is gone', async () => {
    const { fetches } = mountList()
    await debounced()
    wrapper!.unmount()
    wrapper = undefined

    window.location.hash = '#status=active&_sort=id,desc~'
    await debounced()

    expect(fetches).toEqual([null])
  })
})
