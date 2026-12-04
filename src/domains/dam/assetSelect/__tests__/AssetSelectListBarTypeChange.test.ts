import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import AssetSelectListBar from '@/domains/dam/assetSelect/components/AssetSelectListBar.vue'
import { useAssetListFilter } from '@/domains/dam/assetSelect/filter/AssetFilter'

// Only an image has dimensions: switching the picker to video or a podcast clears the image filters, which the form
// then hides, so they do not keep filtering out every video or audio.

describe('AssetSelectListBar and the image filters', () => {
  let wrapper: VueWrapper | undefined

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
  })

  const mountBar = async () => {
    wrapper = mount(AssetSelectListBar, {
      props: { showTypes: true },
      global: { plugins: [createPinia()], stubs: { ADatatableOrdering: true } },
    })
    await flushPromises()
    const { filterData } = useAssetListFilter()
    filterData.widthFrom = 1_920
    filterData.heightFrom = 1_080
    filterData.orientation = ['L']
    return filterData
  }

  it.each(['button-video-types', 'button-in-podcast-types'])('clears them on %s', async (dataCy) => {
    const filterData = await mountBar()

    await wrapper!.find(`[data-cy="${dataCy}"]`).trigger('click')
    await flushPromises()

    expect(filterData.widthFrom).toBeNull()
    expect(filterData.heightFrom).toBeNull()
    expect(filterData.orientation).toEqual([])
  })

  it('keeps them when the image type is chosen again', async () => {
    const filterData = await mountBar()

    await wrapper!.find('[data-cy="button-image-types"]').trigger('click')
    await flushPromises()

    expect(filterData.widthFrom).toBe(1_920)
    expect(filterData.orientation).toEqual(['L'])
  })
})
