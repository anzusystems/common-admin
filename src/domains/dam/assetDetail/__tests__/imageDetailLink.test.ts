import { describe, expect, it } from 'vitest'
import { imageDetailLink } from '@/domains/dam/assetDetail/utils/imageDetailLink'

// Which picture of a file the asset detail, the upload queue and the region editor ask imageadmin for (#88055).
// The links have the form the DAM gives them: the admin domain of the file, its size, region 0, and the id of the file.

const DETAIL = 'https://imageadmin.test/image/w1920-h0-c0/0193c6f0-0000-7000-8000-000000000001.jpg'
const BOUND_BY_HEIGHT = 'https://imageadmin.test/image/w0-h600-c0/0193c6f0-0000-7000-8000-000000000001.jpg'

const detail = (parts: Record<string, unknown> = {}) => ({
  url: DETAIL,
  requestedWidth: 1920,
  requestedHeight: 0,
  title: 'detail',
  type: 'image',
  ...parts,
})

const file = (width: number, height: number, link: Record<string, unknown> | null = detail()) =>
  ({
    _resourceName: 'imageFile',
    imageAttributes: { width, height },
    links: link ? { image_detail: link } : {},
  }) as never

describe('the detail link of a file', () => {
  it.each([
    ['a landscape photo', 1600, 900],
    ['a square', 2000, 2000],
    ['a portrait photo', 3000, 4000],
    ['a phone screenshot', 1080, 2340],
    ['a picture four times as tall as wide', 1000, 4000],
    ['a picture far wider than tall', 2000, 20],
    ['a picture smaller than the detail', 20, 30],
  ])('is the one the DAM gives, as before, for %s', (_what, width, height) => {
    const given = file(width, height) as { links: { image_detail: unknown } }

    expect(imageDetailLink(given as never)).toBe(given.links.image_detail)
  })

  it.each([
    ['the picture of the report, 20×2000 px', 20, 2000],
    ['a picture just over four times as tall as wide', 1000, 4001],
    ['a long screenshot', 1080, 9000],
  ])('is the same picture 600 px high for %s, whose detail would be taller than four of its widths', (_what, w, h) => {
    expect(imageDetailLink(file(w, h))).toEqual(
      detail({ url: BOUND_BY_HEIGHT, requestedWidth: 0, requestedHeight: 600 })
    )
  })

  it('keeps the rest of the link as it is: domain, path, region and quality', () => {
    const url = 'https://imageadmin.other/dam/image/w1920-h0-c0-q90/abc.jpg'

    expect(imageDetailLink(file(20, 2000, detail({ url })))?.url).toBe(
      'https://imageadmin.other/dam/image/w0-h600-c0-q90/abc.jpg'
    )
  })

  it.each([
    ['a detail bound by both sides', { requestedHeight: 1080 }],
    ['a detail bound by its height', { requestedWidth: 0, requestedHeight: 600 }],
    ['a detail without its requested size', { requestedWidth: undefined, requestedHeight: undefined }],
    ['a link of another form', { url: 'https://cdn.test/detail.jpg' }],
  ])('is the one the DAM gives of a tall file for %s', (_what, parts) => {
    const link = detail(parts)

    expect(imageDetailLink(file(20, 2000, link))).toBe(link)
  })

  it('is the one the DAM gives of a file whose size is not known', () => {
    const link = detail()

    expect(imageDetailLink(file(0, 0, link))).toBe(link)
    expect(imageDetailLink({ _resourceName: 'imageFile', links: { image_detail: link } } as never)).toBe(link)
  })

  it('is the one the DAM gives of a file that is not an image', () => {
    const link = detail()

    expect(imageDetailLink({ _resourceName: 'videoFile', links: { image_detail: link } } as never)).toBe(link)
  })

  it('is none for a file without its detail, or no file', () => {
    expect(imageDetailLink(file(20, 2000, null))).toBeUndefined()
    expect(imageDetailLink(null)).toBeUndefined()
  })
})
