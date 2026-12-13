import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { userEvent } from 'vitest/browser'
import { defineComponent, h, ref } from 'vue'
import { usePagination } from '@/domains/api/composables/pagination'
import { VSelect } from 'vuetify/components'
import ACreateDialog from '@/domains/ui/components/ACreateDialog.vue'
import AFileInputDialog from '@/domains/ui/file/components/AFileInputDialog.vue'
import ASubjectSelect from '@/domains/subjectSelect/components/ASubjectSelect.vue'
import MediaWidgetSimpleDialog from '@/domains/dam/imageWidget/components/MediaWidgetSimpleDialog.vue'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in a dialog of the library does what its close or cancel button does. The admins make every dialog persistent
// (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way: without that, Vuetify would close the
// dialog itself and these tests would prove nothing.
useCommonVuetifyPlugins()

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  clearOverlays()
})

describe('Esc in the create dialog', () => {
  const mountCreate = (content?: () => unknown) =>
    (wrapper = mount(ACreateDialog, {
      attachTo: document.body,
      props: { callCreate: vi.fn() },
      slots: content ? { content } : {},
    }))

  it('closes it as its cancel does', async () => {
    const dialog = mountCreate()
    await dialog.find('[data-cy="button-create"]').trigger('click')
    await waitForDialog('[data-cy="create-panel"]')

    await pressEscape()

    expect(dialog.emitted('update:modelValue')).toEqual([[true], [false]])
    expect(dialog.emitted('close')).toEqual([[]])
  })

  it('closes only an open select in it', async () => {
    const choice = ref<string | null>(null)
    const dialog = mountCreate(() =>
      h(VSelect, {
        modelValue: choice.value,
        'onUpdate:modelValue': (value: string) => (choice.value = value),
        items: ['a', 'b'],
        'data-cy': 'choice',
      })
    )
    await dialog.find('[data-cy="button-create"]').trigger('click')
    await waitForDialog('[data-cy="choice"]')
    await userEvent.click(document.querySelector<HTMLElement>('[data-cy="choice"] .v-field')!)
    await expect.poll(() => document.querySelectorAll('.v-overlay--active.v-menu').length).toBe(1)

    await pressEscape()

    await expect.poll(() => document.querySelectorAll('.v-overlay--active.v-menu').length).toBe(0)
    expect(dialog.emitted('close')).toBeUndefined()
    expect(openDialogs()).toHaveLength(1)
  })
})

describe('Esc in the file choice dialog', () => {
  it('closes it as its X does', async () => {
    const dialog = (wrapper = mount(AFileInputDialog, { attachTo: document.body, props: { modelValue: true } }))
    await waitForDialog('.v-card')

    await pressEscape()

    expect(dialog.emitted('update:modelValue')).toEqual([[false]])
  })
})

describe('Esc in the preview of a media', () => {
  it('closes it as its close button does', async () => {
    const dialog = (wrapper = mount(MediaWidgetSimpleDialog, {
      attachTo: document.body,
      props: { modelValue: true, media: null },
    }))
    await waitForDialog('[data-cy="button-close"]')

    await pressEscape()

    expect(dialog.emitted('close')).toEqual([[]])
  })
})

describe('Esc in the select dialog of articles, galleries and other subjects', () => {
  it.each([
    ['opened by its host', true],
    ['opened by its activator', false],
  ])('closes it as its X does, %s', async (_how, hosted) => {
    const open = ref(false)
    const Host = defineComponent({
      setup: () => () =>
        h(
          ASubjectSelect,
          {
            selectedItems: [],
            pagination: usePagination(null).pagination.value,
            ...(hosted
              ? { modelValue: open.value, 'onUpdate:modelValue': (value: boolean) => (open.value = value) }
              : {}),
          },
          { activator: ({ props }: { props: Record<string, unknown> }) => h('button', { class: 'pick', ...props }) }
        ),
    })
    // The pager needs the pagination of a datatable around it, and has nothing to do with Esc.
    wrapper = mount(Host, { attachTo: document.body, global: { stubs: { ADatatablePagination: true } } })
    if (hosted) open.value = true
    else await wrapper.find('.pick').trigger('click')
    await waitForDialog('.subject-select__card')

    await pressEscape()
    await flushPromises()

    await expect.poll(() => openDialogs().length).toBe(0)
    if (hosted) expect(open).toHaveProperty('value', false)
  })

  // The next open starts the pick anew (`useSubjectSelect`), so a stray Esc would lose it (#88055).
  it('does nothing while something is picked', async () => {
    wrapper = mount(ASubjectSelect, {
      attachTo: document.body,
      props: { selectedItems: [{ id: 1 }], pagination: usePagination(null).pagination.value },
      slots: { activator: ({ props }: { props: Record<string, unknown> }) => h('button', { class: 'pick', ...props }) },
      global: { stubs: { ADatatablePagination: true } },
    })
    await wrapper.find('.pick').trigger('click')
    await waitForDialog('.subject-select__card')

    await pressEscape()

    expect(openDialogs()).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([true])
  })
})
