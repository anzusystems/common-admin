import { type AssetFile, type AssetFileLink, assetFileIsImageFile } from '@/domains/dam/types/AssetFile'

// imageadmin draws only allow-listed sizes. Bound by height, the admin domain has w0-h200 and w0-h600.
const BOUND_BY_HEIGHT = 600
// Past four widths tall the 1920 px wide detail is too tall for imageadmin: 1920×192000 px for 20×2000 px.
const MAX_HEIGHT_IN_WIDTHS = 4
// The size in an imageadmin path, before the optional region and quality and the file name.
const LINK_SIZE = /\/w\d+-h\d+(?=[^/]*\/[^/]+$)/

/**
 * The detail link of a file, or for a picture over four widths tall the same picture 600 px high.
 * Regions are kept in fractions of the picture, so either maps the same way.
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
