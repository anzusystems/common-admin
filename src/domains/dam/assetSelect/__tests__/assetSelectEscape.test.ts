import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { h, ref } from 'vue'
import AAssetSelect from '@/domains/dam/assetSelect/components/AAssetSelect.vue'
import AAssetSelectMedia from '@/domains/dam/assetSelect/components/AAssetSelectMedia.vue'
import { DamAssetType } from '@/domains/dam/types/Asset'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the asset pickers does what their X does: closes them and forgets the pick. The admins make every dialog
// persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const { reset } = vi.hoisted(() => ({ reset: vi.fn() }))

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
    selectedCount: ref(0),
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
})

describe.each([
  ['the image picker', AAssetSelect, { assetType: DamAssetType.Image }],
  ['the media picker', AAssetSelectMedia, {}],
] as const)('Esc in %s', (_name, picker, ownProps) => {
  it('closes it as its X does, and forgets the pick', async () => {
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

    await pressEscape()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    expect(reset).toHaveBeenCalledTimes(1)
    await expect.poll(() => openDialogs().length).toBe(0)
  })
})
