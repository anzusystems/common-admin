import { describe, it, expect, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import AFilterValueObjectOptionsSelect from '@/domains/filters/components/AFilterValueObjectOptionsSelect.vue'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import type { FilterConfig, FilterData } from '@/domains/filters/composables/filterFactory'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

// This was the only filter without a `dataCy` prop.
// All of them rendered data-cy="filter-value", so e2e locators matched two filters in one bar.
// The default must stay "filter-value": the admins address dozens of these selects by it.

let mounted: VueWrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

const field = (name: string) => ({
  name,
  type: 'custom',
  variant: 'in',
  titleT: 'Status',
  default: [],
  apiName: name,
  clearable: true,
  mandatory: false,
  multiple: true,
  advanced: false,
  exclude: false,
  render: { skip: false, selected: true },
})

function mountSelect(props: Record<string, unknown> = {}, multiple = true) {
  const filterData = reactive({ status: multiple ? [] : null }) as unknown as FilterData
  const filterConfig = reactive({
    general: { system: 'test', subject: 'test', elastic: false },
    touched: false,
    fields: { status: { ...field('status'), multiple, default: multiple ? [] : null } },
  }) as unknown as FilterConfig
  const filterSelected = ref(new Map<string, ValueObjectOption<string | number>[]>())
  mounted = mount(AFilterValueObjectOptionsSelect, {
    props: { name: 'status', items: [] as ValueObjectOption<string | number>[], ...props },
    attachTo: document.body,
    global: {
      provide: {
        [FilterSubmitResetCounterKey as symbol]: ref(0),
        [FilterSelectedKey as symbol]: filterSelected,
        [FilterConfigKey as symbol]: filterConfig,
        [FilterDataKey as symbol]: filterData,
      },
    },
  })
  return { wrapper: mounted, filterData, filterConfig, filterSelected }
}

const dataCyOf = (wrapper: VueWrapper) => wrapper.find('[data-cy]').attributes('data-cy')

describe('AFilterValueObjectOptionsSelect', () => {
  it('keeps rendering data-cy="filter-value" when nothing is passed', async () => {
    const { wrapper } = mountSelect()
    await flushPromises()

    expect(dataCyOf(wrapper)).toBe('filter-value')
  })

  it('renders the data-cy it is given, so two selects on one bar can be told apart', async () => {
    const { wrapper } = mountSelect({ dataCy: 'filter-ext-system' })
    await flushPromises()

    expect(dataCyOf(wrapper)).toBe('filter-ext-system')
  })
})

describe('AFilterValueObjectOptionsSelect with variant="buttons"', () => {
  const items: ValueObjectOption<number>[] = [
    { value: 1_200, title: '1200 px' },
    { value: 1_920, title: '1920 px' },
  ]
  const buttons = () => mounted!.findAll('.v-btn-group .v-btn')
  const pressed = () => buttons().map((button) => button.attributes('aria-pressed'))

  it('sets the value on a click and restores the default on a second click', async () => {
    const { filterData, filterConfig, filterSelected } = mountSelect({ items, variant: 'buttons' }, false)
    await flushPromises()

    await buttons()[1]!.trigger('click')
    await flushPromises()
    expect(filterData.status).toBe(1_920)
    expect(pressed()).toEqual(['false', 'true'])
    expect(filterSelected.value.get('status')).toEqual([{ value: 1_920, title: '1920 px' }])

    filterConfig.touched = false
    await buttons()[1]!.trigger('click')
    await flushPromises()
    expect(filterData.status).toBeNull()
    expect(pressed()).toEqual(['false', 'false'])
    expect(filterSelected.value.has('status')).toBe(false)
    expect(filterConfig.touched).toBe(true)
  })

  it('adds and removes an option on a multiple field', async () => {
    const { filterData } = mountSelect({ items, variant: 'buttons' })
    await flushPromises()

    await buttons()[0]!.trigger('click')
    await buttons()[1]!.trigger('click')
    await flushPromises()
    expect(filterData.status).toEqual([1_200, 1_920])

    await buttons()[0]!.trigger('click')
    await flushPromises()
    expect(filterData.status).toEqual([1_920])
    expect(pressed()).toEqual(['false', 'true'])
  })
})
