import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { userEvent } from 'vitest/browser'
import AFilterTimeInterval from '@/domains/filters/components/AFilterTimeInterval.vue'
import ADatatableSidePanel from '@/domains/filters/datatable/components/ADatatableSidePanel.vue'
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

// #88055: Esc did nothing in the dialog of a custom time range, as `commonDefaults()` makes it persistent.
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

const mountFilter = (variant: 'buttons' | 'select' = 'buttons') => {
  const filterData = reactive({ from: null, until: null }) as FilterData
  const filterConfig = reactive({
    general: { system: 'test', subject: 'test', elastic: false },
    touched: false,
    fields: { from: field('from', 'until'), until: field('until') },
  }) as unknown as FilterConfig
  mounted = mount(AFilterTimeInterval, {
    props: { nameFrom: 'from', nameUntil: 'until', allowed: TimeIntervalQuickOptions, variant },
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
    const { filterData } = mountFilter()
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
    mountFilter()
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

// #88055: the dialog or the list closed on the key before it reached the panel, which then closed too.
describe('Esc next to the side panel of a list', () => {
  const mountPanel = () => mount(ADatatableSidePanel, { props: { open: true, width: 360 }, attachTo: document.body })

  it('closes the dialog of a custom time range, not the panel', async () => {
    const panel = mountPanel()
    try {
      mountFilter()
      await flushPromises()
      await buttons()[3]!.trigger('click')
      await waitForDialog('[data-cy="button-cancel"]')
      // The dialog takes the focus once it has opened; waitForDialog returns sooner.
      document.querySelector<HTMLElement>('.v-overlay--active.v-dialog [data-cy="button-cancel"]')!.focus()
      expect(document.activeElement?.closest('.v-overlay')).not.toBeNull()

      await pressEscape()

      await expect.poll(() => openDialogs().length).toBe(0)
      expect(panel.emitted('close')).toBeUndefined()
    } finally {
      panel.unmount()
    }
  })

  it('closes the list of the time filter, not the panel', async () => {
    const panel = mountPanel()
    try {
      mountFilter('select')
      await flushPromises()
      await userEvent.click(mounted!.find('.v-field').element as HTMLElement)
      await expect.poll(() => document.querySelectorAll('.v-overlay--active.v-menu').length).toBe(1)
      expect(document.activeElement?.closest('.v-field')).not.toBeNull()

      await pressEscape()

      await expect.poll(() => document.querySelectorAll('.v-overlay--active.v-menu').length).toBe(0)
      expect(panel.emitted('close')).toBeUndefined()

      await pressEscape()

      expect(panel.emitted('close')).toHaveLength(1)
    } finally {
      panel.unmount()
    }
  })
})
