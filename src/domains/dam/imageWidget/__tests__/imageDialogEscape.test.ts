import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import ImageDetailDialogMetadata from '@/domains/dam/imageWidget/components/ImageDetailDialogMetadata.vue'
import { DamAssetType } from '@/domains/dam/types/Asset'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the dialog of an image or a medium of a widget does what its X does: tells the widget to close it.
// The admins make every dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

vi.mock('@/domains/dam/composables/uploadValidations', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useImageValidation: () => ({ v$: ref({ $touch: () => undefined, $invalid: false, image: undefined }) }),
}))
vi.mock('@/domains/dam/composables/commonAdminCoreDamOptions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCommonAdminCoreDamOptions: () => ({ damClient: () => ({}), endPointAsset: '/asset' }),
}))
vi.mock('@/domains/dam/config/composables/damConfigState', () => ({
  useDamConfigState: () => ({ getDamConfigExtSystem: () => undefined, getExtSystemByLicence: async () => 1 }),
}))

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  clearOverlays()
})

describe('Esc in the dialog of an image of a widget', () => {
  it.each([
    ['an image', DamAssetType.Image],
    ['a medium', DamAssetType.Video],
  ])('of %s closes it as its X does', async (_what, type) => {
    const dialog = (wrapper = mount(ImageDetailDialogMetadata, {
      attachTo: document.body,
      // Loading: the form, which asks the DAM, is not there yet.
      props: { modelValue: true, saving: false, loading: true, type } as never,
      global: { stubs: { AImageWidgetSimple: true, DamAdminAssetLink: true } },
    }))
    await waitForDialog('.v-progress-circular')

    await pressEscape()

    expect(dialog.emitted('close')).toEqual([[]])
  })
})
