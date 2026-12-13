import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { h, ref } from 'vue'
import AAssetSelect from '@/domains/dam/assetSelect/components/AAssetSelect.vue'
import AAssetSelectMedia from '@/domains/dam/assetSelect/components/AAssetSelectMedia.vue'
import { DamAssetType } from '@/domains/dam/types/Asset'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the asset pickers does what their X does while nothing is picked: closes them. The X forgets the pick and the
// filters, so with something picked a stray Esc does nothing (#88055). The admins make every dialog persistent
// (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const { reset, selectedCount } = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return { reset: vi.fn(), selectedCount: ref(0) }
})

vi.mock('@/domains/dam/config/composables/damConfigState', () => ({
  useDamConfigState: () => ({
    getOrLoadDamConfigExtSystemByLicences: async (licences: number[]) =>
      licences.map((licence) => ({ licence, extSystem: 1, licenceName: 'Licence' })),
    loadDamConfigAssetCustomFormElements: vi.fn(),
    getDamConfigAssetCustomFormElements: vi.fn(),
  }),
}))

vi.mock('@/domains/dam/composables/commonAdminCoreDamOptions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCommonAdminCoreDamOptions: () => ({ copyToLicenceEnabled: undefined }),
}))

vi.mock('@/domains/dam/assetSelect/composables/assetSelectListActions', () => ({
  useAssetSelectActions: () => ({
    damClient: vi.fn(),
    selectedCount,
    loader: ref(false),
    pagination: ref({}),
    fetchNextPage: vi.fn(),
    fetchNextPageInView: vi.fn(),
    getSelectedData: vi.fn(),
    initStoreContext: vi.fn(),
    detailLoading: ref(false),
    fetchAssetListDebounced: vi.fn(),
    giveUpDetailRead: vi.fn(),
    reset,
  }),
}))

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  clearOverlays()
  reset.mockClear()
  selectedCount.value = 0
})

describe.each([
  ['the image picker', AAssetSelect, { assetType: DamAssetType.Image }],
  ['the media picker', AAssetSelectMedia, {}],
] as const)('Esc in %s', (_name, picker, ownProps) => {
  const open = async () => {
    wrapper = mount(picker as typeof AAssetSelect, {
      attachTo: document.body,
      props: { ...ownProps, selectLicences: [5], minCount: 1, maxCount: 1, skipCurrentUserCheck: true } as never,
      slots: {
        activator: ({ props }: { props: Record<string, unknown> }) => h('button', { class: 'activator', ...props }),
      },
      global: {
        plugins: [createPinia()],
        // The lists, the filter and the detail ask the DAM, and have nothing to do with Esc.
        stubs: {
          AssetSelectListBar: true,
          AssetSelectFilter: true,
          AssetSelectLicencePresetBar: true,
          AssetSelectDetailTabs: true,
          AssetMetadata: true,
          AAssetListInner: true,
        },
      },
    })
    await flushPromises()
    await wrapper.find('.activator').trigger('click')
    await waitForDialog('.subject-select__card')
    reset.mockClear()
    return wrapper
  }

  it('closes it as its X does while nothing is picked', async () => {
    const picker = await open()

    await pressEscape()

    expect(picker.emitted('update:modelValue')?.at(-1)).toEqual([false])
    expect(reset).toHaveBeenCalledTimes(1)
    await expect.poll(() => openDialogs().length).toBe(0)
  })

  it('does nothing while something is picked, so the pick and the filters stay', async () => {
    const picker = await open()
    selectedCount.value = 2
    await flushPromises()

    await pressEscape()

    expect(picker.emitted('update:modelValue')?.at(-1)).toEqual([true])
    expect(reset).not.toHaveBeenCalled()
    expect(openDialogs()).toHaveLength(1)
  })
})
