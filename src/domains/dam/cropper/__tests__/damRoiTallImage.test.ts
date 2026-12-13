import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { AxiosInstance } from 'axios'
import { wait } from '@/domains/dam/cropper/__tests__/support/cropperHarness'

/**
 * The region editor ("Fókus") of a picture far taller than wide (#88055).
 * The detail link of a file is its rendition 1920 px wide. For a 20×2000 px picture that is 1920×192000 px, which
 * imageadmin cannot draw: it answers 500 and the editor never opened. Here the dev server stands in for imageadmin.
 * It has the rendition 600 px high of such a picture (6×600 px) and nothing under the size of the detail.
 */

vi.mock('@/domains/dam/api/damImageRoiApi', () => ({ updateRoi: vi.fn() }))
vi.mock('@/domains/dam/api/damImageApi', () => ({ fetchImageFile: vi.fn() }))

const EXT_SYSTEM = 1
const MANIPULATED = '2026-01-01T00:00:00.000Z'
const DETAIL = '/playground/image/w1920-h0-c0/cropper-tall.png'
const BOUND_BY_HEIGHT = `/playground/image/w0-h600-c0/cropper-tall.png?manipulated=${MANIPULATED}`

const tallFile = () =>
  ({
    id: 'image-1',
    asset: 'asset-1',
    manipulatedAt: MANIPULATED,
    _resourceName: 'imageFile',
    imageAttributes: { width: 20, height: 2000 },
    links: {
      image_detail: { url: DETAIL, requestedWidth: 1920, requestedHeight: 0, title: 'detail', type: 'image' },
    },
  }) as never

// The full width of the picture, in the middle of its height, 16:9.
const roi = () =>
  ({
    id: 'roi-1',
    title: 'default',
    position: 0,
    image: 'image-1',
    pointX: 0,
    pointY: 994,
    percentageWidth: 1,
    percentageHeight: 0.006,
    links: { image_roi_example: [] },
  }) as never

let view: { wrapper: VueWrapper; host: HTMLElement } | undefined
afterEach(() => {
  view?.wrapper.unmount()
  view?.host.remove()
  view = undefined
})

const mountRoiSelect = async (readonly = false) => {
  const pinia = createPinia()
  setActivePinia(pinia)

  const { initCommonAdminCoreDamOptions } = await import('@/domains/dam/composables/commonAdminCoreDamOptions')
  initCommonAdminCoreDamOptions({
    configs: {
      default: { damClient: () => ({}) as AxiosInstance, endPointImage: '/adm/v1/image', endPointRoi: '/adm/v1/roi' },
    },
  } as never)
  const { useDamConfigStore } = await import('@/domains/dam/config/store/damConfigStore')
  useDamConfigStore().damConfigExtSystem.set(EXT_SYSTEM, { image: { roiWidth: 16, roiHeight: 9 } } as never)
  const { useImageRoiStore } = await import('@/domains/dam/cropper/store/imageRoiStore')
  const roiStore = useImageRoiStore()
  roiStore.setImageFile(tallFile())
  roiStore.setRoi(roi())
  roiStore.hideLoader()

  const DamAssetImageRoiSelect = (await import('@/domains/dam/cropper/components/DamAssetImageRoiSelect.vue')).default
  const host = document.createElement('div')
  host.style.width = '640px'
  document.body.appendChild(host)
  const wrapper = mount(DamAssetImageRoiSelect, {
    attachTo: host,
    props: { extSystem: EXT_SYSTEM, readonly },
    global: { plugins: [pinia] },
  })
  view = { wrapper, host }
  return view
}

describe('the region editor of a picture far taller than wide', () => {
  it('opens on its picture bound by height, which imageadmin can draw, not on the 1920 px wide detail', async () => {
    const { wrapper, host } = await mountRoiSelect()
    const cropper = wrapper.findComponent({ name: 'ACropper' })

    // The cropper is ready once its picture has loaded. A picture that fails to load leaves it without a canvas.
    const deadline = Date.now() + 5000
    while (!cropper.emitted('ready')) {
      if (Date.now() > deadline) throw new Error(`the region editor never opened on ${cropper.props('src')}`)
      await wait(30)
    }

    expect(cropper.props('src')).toBe(BOUND_BY_HEIGHT)
    expect(host.querySelector('cropper-canvas')).not.toBeNull()
    expect(host.querySelector('cropper-selection')).not.toBeNull()
  })

  it('shows the same picture when it is read-only', async () => {
    const { wrapper } = await mountRoiSelect(true)

    expect(wrapper.findComponent({ name: 'VImg' }).props('src')).toBe(BOUND_BY_HEIGHT)
  })
})
