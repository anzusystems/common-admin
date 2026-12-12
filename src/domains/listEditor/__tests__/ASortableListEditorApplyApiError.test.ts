import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import ASortableListEditor from '@/domains/listEditor/components/ASortableListEditor.vue'
import { AnzuApiAxiosError } from '@/shared/error/AnzuApiAxiosError'
import { AnzuApiTimeoutError } from '@/shared/error/AnzuApiTimeoutError'

// #88055 B-3, U-2: a failed apply showed the library's English "API request failed" in the toolbar.

interface Row {
  id: number
  position: number
  title: string
}

const rows = (): Row[] => [
  { id: 1, position: 1, title: 'First' },
  { id: 2, position: 2, title: 'Second' },
  { id: 3, position: 3, title: 'Third' },
]

const mountEditor = (onReorderApply: (rows: Row[]) => Promise<void>) => {
  const model = ref<Row[]>(rows())
  const mode = ref<'view' | 'reorder'>('view')
  const Host = defineComponent({
    setup() {
      return () =>
        h(ASortableListEditor<Row>, {
          modelValue: model.value,
          'onUpdate:modelValue': (value: Row[]) => {
            model.value = value
          },
          mode: mode.value,
          'onUpdate:mode': (value: 'view' | 'reorder') => {
            mode.value = value
          },
          factory: (): Row => ({ id: -1, position: 0, title: '' }),
          compactField: 'title',
          onReorderApply,
        })
    },
  })
  return { wrapper: mount(Host), mode }
}

const button = (wrapper: VueWrapper, matches: (b: ReturnType<VueWrapper['find']>) => boolean) =>
  wrapper.findAll('button').find((b) => matches(b))!

const moveFirstRowAndApply = async (wrapper: VueWrapper) => {
  await button(
    wrapper,
    (b) =>
      b.text().toLowerCase().includes('reorder') ||
      (b.find('.mdi-sort').exists() && !b.classes().includes('v-btn--disabled'))
  ).trigger('click')
  await wrapper.findAll('.a-le-action--down')[0]!.trigger('click')
  await button(wrapper, (b) => b.text().toLowerCase().includes('apply')).trigger('click')
  await flushPromises()
}

describe('ASortableListEditor, an api failure of onReorderApply', () => {
  it.each([
    [
      'a refused or failed request',
      () => new AnzuApiAxiosError({ isAxiosError: true, response: { status: 400 } } as never),
    ],
    ['a timeout', () => new AnzuApiTimeoutError(new Error('timeout of 30000ms exceeded'))],
  ])('says the order was not saved instead of the library English message of %s', async (_, failure) => {
    const error = failure()
    const apply = vi.fn().mockRejectedValue(error)
    const { wrapper, mode } = mountEditor(apply)

    await moveFirstRowAndApply(wrapper)

    expect(apply).toHaveBeenCalledTimes(1)
    expect(mode.value).toBe('reorder')
    const status = wrapper.find('.a-le-toolbar-status').text()
    // The test i18n runs in English.
    expect(status).toContain('The order could not be saved.')
    expect(status).not.toContain(error.message)
  })
})
