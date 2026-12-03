import { describe, it, expect, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import FiltersSelected from '@/domains/filters/components/FiltersSelected.vue'
import { FilterConfigKey, FilterDataKey, FilterSelectedKey } from '@/domains/filters/utils/filterInjectionKeys'
import { createFilter, createFilterStore, type MakeFilterOption } from '@/domains/filters/composables/filterFactory'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

// DAM searches only visible assets with a file unless the user asks otherwise. Chips of those defaults filled the row
// on every search and pushed the searched text aside, so such a field shows a chip only once its value differs.

let mounted: VueWrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

const fields = [
  { name: 'visible' as const, default: true, render: { selectedAtDefault: false } },
  { name: 'status' as const, default: ['with_file'], render: { selectedAtDefault: false } },
  { name: 'enabled' as const, default: true },
] satisfies MakeFilterOption[]

function mountChips(values: Partial<Record<'visible' | 'status' | 'enabled', unknown>>) {
  const { filterConfig, filterData } = createFilter(fields, createFilterStore(fields))
  Object.assign(filterData, values)
  const filterSelected = ref(
    new Map<string, ValueObjectOption<string | number>[]>(
      fields.map((field) => [field.name, [{ title: field.name, value: field.name }]])
    )
  )
  mounted = mount(FiltersSelected, {
    global: {
      provide: {
        [FilterSelectedKey as symbol]: filterSelected,
        [FilterConfigKey as symbol]: filterConfig,
        [FilterDataKey as symbol]: filterData,
      },
    },
  })
}

const chipLabels = () => mounted!.findAll('.a-selected-filters__label').map((label) => label.text())

describe('FiltersSelected and render.selectedAtDefault', () => {
  it('shows no chip of an opted-in field at its default, and keeps the chip of any other field', async () => {
    mountChips({})
    await flushPromises()

    expect(chipLabels()).toEqual(['enabled:'])
  })

  it('shows the chip once the value differs from the default', async () => {
    mountChips({ visible: false, status: ['with_file', 'draft'] })
    await flushPromises()

    expect(chipLabels()).toEqual(['visible:', 'status:', 'enabled:'])
  })
})
