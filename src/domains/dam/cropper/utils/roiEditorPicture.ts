import type { AssetFileImage } from '@/domains/dam/types/AssetFile'

// imageadmin draws only the sizes the DAM allows. Bound by height, its admin domain has w0-h200 and w0-h600.
const BOUND_BY_HEIGHT = 'w0-h600'
// Up to four widths tall, the detail keeps photos, scans and phone screenshots as they were. Past that it grows
// without limit: for a 20×2000 px picture it is 1920×192000 px, which imageadmin cannot draw (#88055).
const MAX_HEIGHT_IN_WIDTHS = 4
// The size in the path of an imageadmin link, followed by its optional region and quality, then the file name.
const LINK_SIZE = /\/w\d+-h\d+(?=[^/]*\/[^/]+$)/

/**
 * The picture the region editor shows: the detail of the file, unless that would be more than four times as tall as
 * wide. Then the same picture 600 px high. Both show the whole image, and the region is kept in fractions of it,
 * so it maps onto the original the same way.
 */
export function roiEditorPictureUrl(file: AssetFileImage): string {
  const detail = file.links?.image_detail
  if (!detail) return ''
  const { width, height } = file.imageAttributes
  const boundByWidth = detail.requestedWidth > 0 && detail.requestedHeight === 0
  const tooTall = boundByWidth && width > 0 && height > width * MAX_HEIGHT_IN_WIDTHS
  const url = tooTall ? detail.url.replace(LINK_SIZE, `/${BOUND_BY_HEIGHT}`) : detail.url

  return url + '?manipulated=' + file.manipulatedAt
}
