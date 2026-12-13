import { type AssetFile, type AssetFileLink, assetFileIsImageFile } from '@/domains/dam/types/AssetFile'

// imageadmin draws only the sizes the DAM allows. Bound by height, its admin domain has w0-h200 and w0-h600.
const BOUND_BY_HEIGHT = 600
// Up to four widths tall, the detail keeps photos, scans and phone screenshots as they were. Past that it grows
// without limit: for a 20×2000 px picture it is 1920×192000 px, which imageadmin cannot draw (#88055).
const MAX_HEIGHT_IN_WIDTHS = 4
// The size in the path of an imageadmin link, followed by its optional region and quality, then the file name.
const LINK_SIZE = /\/w\d+-h\d+(?=[^/]*\/[^/]+$)/

/**
 * The detail link of a file: the picture of it that the asset detail, the upload queue and the region editor show.
 * The link the DAM gives, unless that picture would be more than four times as tall as wide. Then the same whole
 * picture 600 px high. The region editor keeps its region in fractions of the picture, so either maps the same way.
 */
export function imageDetailLink(file: AssetFile | null | undefined): AssetFileLink | undefined {
  const link = file?.links?.image_detail
  if (!link || !assetFileIsImageFile(file)) return link
  const width = file.imageAttributes?.width ?? 0
  const height = file.imageAttributes?.height ?? 0
  const boundByWidth = link.requestedWidth > 0 && link.requestedHeight === 0
  if (!boundByWidth || width <= 0 || height <= width * MAX_HEIGHT_IN_WIDTHS || !LINK_SIZE.test(link.url)) return link

  return {
    ...link,
    url: link.url.replace(LINK_SIZE, `/w0-h${BOUND_BY_HEIGHT}`),
    requestedWidth: 0,
    requestedHeight: BOUND_BY_HEIGHT,
  }
}
