import { describe, expect, it } from 'vitest'
import { roiEditorPictureUrl } from '@/domains/dam/cropper/utils/roiEditorPicture'

// Which picture the region editor asks imageadmin for (#88055). The links have the form the DAM gives them:
// the admin domain of the file, its size, region 0, and the id of the file.

const MANIPULATED = '2026-01-01T00:00:00.000Z'
const DETAIL = 'https://imageadmin.test/image/w1920-h0-c0/0193c6f0-0000-7000-8000-000000000001.jpg'

const file = (width: number, height: number, detail: Record<string, unknown> | null = {}) =>
  ({
    manipulatedAt: MANIPULATED,
    imageAttributes: { width, height },
    links: detail
      ? { image_detail: { url: DETAIL, requestedWidth: 1920, requestedHeight: 0, title: '', type: 'image', ...detail } }
      : {},
  }) as never

describe('the picture of the region editor', () => {
  it.each([
    ['a landscape photo', 1600, 900],
    ['a square', 2000, 2000],
    ['a portrait photo', 3000, 4000],
    ['a phone screenshot', 1080, 2340],
    ['a picture four times as tall as wide', 1000, 4000],
    ['a picture far wider than tall', 2000, 20],
    ['a picture smaller than the detail', 20, 30],
  ])('is the detail of the file, as before, for %s', (_what, width, height) => {
    expect(roiEditorPictureUrl(file(width, height))).toBe(`${DETAIL}?manipulated=${MANIPULATED}`)
  })

  it.each([
    ['the picture of the report, 20×2000 px', 20, 2000],
    ['a picture just over four times as tall as wide', 1000, 4001],
    ['a long screenshot', 1080, 9000],
  ])('is the same picture 600 px high for %s, whose detail would be taller than four of its widths', (_what, w, h) => {
    expect(roiEditorPictureUrl(file(w, h))).toBe(
      `https://imageadmin.test/image/w0-h600-c0/0193c6f0-0000-7000-8000-000000000001.jpg?manipulated=${MANIPULATED}`
    )
  })

  it('keeps the rest of the link as it is: domain, path, region and quality', () => {
    const url = 'https://imageadmin.other/dam/image/w1920-h0-c0-q90/abc.jpg'

    expect(roiEditorPictureUrl(file(20, 2000, { url }))).toBe(
      `https://imageadmin.other/dam/image/w0-h600-c0-q90/abc.jpg?manipulated=${MANIPULATED}`
    )
  })

  it.each([
    ['a detail bound by both sides', { requestedHeight: 1080 }],
    ['a detail bound by its height', { requestedWidth: 0, requestedHeight: 600 }],
    ['a detail without its requested size', { requestedWidth: undefined, requestedHeight: undefined }],
    ['a link of another form', { url: 'https://cdn.test/detail.jpg' }],
  ])('is the detail of a tall file for %s', (_what, detail) => {
    const given = file(20, 2000, detail) as { links: { image_detail: { url: string } } }

    expect(roiEditorPictureUrl(given as never)).toBe(`${given.links.image_detail.url}?manipulated=${MANIPULATED}`)
  })

  it('is the detail of a file whose size is not known', () => {
    expect(roiEditorPictureUrl(file(0, 0))).toBe(`${DETAIL}?manipulated=${MANIPULATED}`)
  })

  it('is no picture for a file without its detail', () => {
    expect(roiEditorPictureUrl(file(20, 2000, null))).toBe('')
  })
})
