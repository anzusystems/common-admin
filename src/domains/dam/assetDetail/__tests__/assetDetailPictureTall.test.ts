import { describe, expect, it } from 'vitest'
import { damAsset } from '@/domains/dam/__tests__/support/fakeDam'
import { assetDetailViewOfAsset } from '@/domains/dam/assetDetail/composables/assetDetailView'

// The picture the asset detail shows of a picture far taller than wide (#88055). The detail of the main file is its
// rendition 1920 px wide: for a 20×2000 px picture 1920×192000 px, which imageadmin cannot draw.

const detailOf = (width: number, height: number) =>
  ({
    id: 'file-1',
    _resourceName: 'imageFile',
    imageAttributes: { width, height, mostDominantColor: '#123456' },
    links: {
      image_detail: {
        url: 'https://imageadmin.test/image/w1920-h0-c0/file-1.jpg',
        requestedWidth: 1920,
        requestedHeight: 0,
        title: 'detail',
        type: 'image',
      },
    },
  }) as never

describe('the picture of the asset detail', () => {
  it('is the detail of its main file, as before, for an ordinary picture', () => {
    const view = assetDetailViewOfAsset(damAsset('asset-1', { mainFile: detailOf(1600, 900) }), false)

    expect(view?.image.src).toBe('https://imageadmin.test/image/w1920-h0-c0/file-1.jpg')
    expect(view?.image.backgroundColor).toBe('#123456')
  })

  it('is the same picture 600 px high for a picture far taller than wide', () => {
    const view = assetDetailViewOfAsset(damAsset('asset-1', { mainFile: detailOf(20, 2000) }), false)

    expect(view?.image.src).toBe('https://imageadmin.test/image/w0-h600-c0/file-1.jpg')
    expect(view?.image.backgroundColor).toBe('#123456')
  })
})
