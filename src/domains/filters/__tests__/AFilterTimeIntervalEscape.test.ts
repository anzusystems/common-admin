import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import AFilterTimeInterval from '@/domains/filters/components/AFilterTimeInterval.vue'
import { TimeIntervalQuickOptions } from '@/domains/filters/composables/filterTimeIntervalTools'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import type { FilterConfig, FilterData } from '@/domains/filters/composables/filterFactory'
import type { ValueObjectOption } from '@/shared/types/ValueObject'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the dialog of a custom time range does what its cancel does: closes it and keeps the filter as it was.
// The admins make every dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

let mounted: VueWrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
  clearOverlays()
})

const field = (name: string, related?: string) => ({
  name,
  type: 'timeInterval',
  variant: 'default',
  titleT: 'Created',
  default: null,
  apiName: 'createdAt',
  clearable: true,
  mandatory: false,
  multiple: false,
  advanced: false,
  exclude: false,
  related,
  render: { skip: true, selected: true },
})

const mountButtons = () => {
  const filterData = reactive({ from: null, until: null }) as FilterData
  const filterConfig = reactive({
    general: { system: 'test', subject: 'test', elastic: false },
    touched: false,
    fields: { from: field('from', 'until'), until: field('until') },
  }) as unknown as FilterConfig
  mounted = mount(AFilterTimeInterval, {
    props: { nameFrom: 'from', nameUntil: 'until', allowed: TimeIntervalQuickOptions, variant: 'buttons' },
    attachTo: document.body,
    global: {
      provide: {
        [FilterSubmitResetCounterKey as symbol]: ref(0),
        [FilterSelectedKey as symbol]: ref(new Map<string, ValueObjectOption<string | number>[]>()),
        [FilterConfigKey as symbol]: filterConfig,
        [FilterDataKey as symbol]: filterData,
      },
    },
  })
  return { filterData }
}
const buttons = () => mounted!.findAll('.v-btn-group .v-btn')
const pressed = () => buttons().map((button) => button.attributes('aria-pressed'))

describe('Esc in the dialog of a custom time range', () => {
  it('closes it as its cancel does, and keeps the window picked before', async () => {
    const { filterData } = mountButtons()
    await flushPromises()
    await buttons()[0]!.trigger('click')
    await flushPromises()
    await buttons()[3]!.trigger('click')
    await waitForDialog('[data-cy="button-cancel"]')

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
    expect(filterData.from).toBe(1_440)
    expect(pressed()).toEqual(['true', 'false', 'false', 'false'])
  })

  it('closes only the date picker opened in it', async () => {
    mountButtons()
    await flushPromises()
    await buttons()[3]!.trigger('click')
    await waitForDialog('[data-cy="button-cancel"]')
    document.querySelector<HTMLElement>('.a-datetime-picker__calendar-icon')!.click()
    await expect.poll(() => document.querySelectorAll('.a-datetime-picker-calendar').length).toBe(1)

    await pressEscape()

    await expect.poll(() => document.querySelectorAll('.a-datetime-picker-calendar').length).toBe(0)
    expect(openDialogs()).toHaveLength(1)
  })
})
