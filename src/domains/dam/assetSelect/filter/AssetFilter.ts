import { createFilter, createFilterStore, type MakeFilterOption } from '@/domains/filters/composables/filterFactory'
import { ENTITY } from '@/domains/dam/api/damAssetApi'
import { SYSTEM_CORE_DAM } from '@/domains/dam/api/damConstants'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

// The web asks DAM for 1200×800 (wide article, social share) and 1920×1080 (hero), and DAM enlarges a smaller
// original. 2400 sits in the sparse band between the exports (1920–2048) and the camera originals (3000 and more), so
// it picks the originals that still allow a crop at 1920 (#87835).
const minDimensionOptions = (steps: number[]): ValueObjectOption<number>[] =>
  steps.map((px) => ({ value: px, title: `${px} px` }))
export const ImageMinWidthOptions = minDimensionOptions([1_200, 1_920, 2_400])
export const ImageMinHeightOptions = minDimensionOptions([800, 1_080])

export const filterFieldsList = [
  {
    name: 'text' as const,
    default: null,
    type: 'string',
    variant: 'search',
    titleT: 'common.assetSelect.filter.text',
  },
  { name: 'type' as const, default: [] },
  { name: 'status' as const, default: ['with_file'], render: { selectedAtDefault: false } },
  { name: 'keywordIds' as const, default: [], titleT: 'common.assetSelect.filter.keywordIds' },
  {
    name: 'assetAndMainFileIds' as const,
    default: null,
    type: 'string',
    titleT: 'common.assetSelect.filter.assetAndMainFileIds',
  },
  { name: 'authorIds' as const, default: [], titleT: 'common.assetSelect.filter.authorIds' },
  { name: 'sourceIds' as const, default: [], titleT: 'common.assetSelect.filter.sourceIds' },
  { name: 'createdByIds' as const, default: [], titleT: 'common.assetSelect.filter.createdByIds' },
  { name: 'mostDominantColor' as const, default: [] },
  { name: 'closestMostDominantColor' as const, default: [] },
  { name: 'codecName' as const, default: [] },
  { name: 'orientation' as const, default: [], titleT: 'common.assetSelect.filter.orientation' },
  { name: 'described' as const, default: null, titleT: 'common.assetSelect.filter.described' },
  {
    name: 'visible' as const,
    default: true,
    titleT: 'common.assetSelect.filter.visible',
    render: { selectedAtDefault: false },
  },
  {
    name: 'generatedBySystem' as const,
    default: false,
    titleT: 'common.assetSelect.filter.generatedBySystem',
    render: { selectedAtDefault: false },
  },
  { name: 'inPodcast' as const, default: null },
  { name: 'podcastIds' as const, default: [], titleT: 'common.assetSelect.filter.podcastIds' },
  { name: 'fromRss' as const, default: null },
  { name: 'slotNames' as const, default: [] },
  {
    name: 'distributedInServices' as const,
    default: [],
    titleT: 'common.assetSelect.filter.distributedInServices',
  },
  { name: 'licences' as const, default: [] },
  { name: 'shortestDimensionFrom' as const, default: null, type: 'integer' },
  { name: 'shortestDimensionUntil' as const, default: null, type: 'integer' },
  { name: 'pixelSizeFrom' as const, default: null, type: 'integer' },
  { name: 'pixelSizeUntil' as const, default: null, type: 'integer' },
  { name: 'widthFrom' as const, default: null, type: 'integer', titleT: 'common.assetSelect.filter.widthFrom' },
  { name: 'widthUntil' as const, default: null, type: 'integer' },
  { name: 'heightFrom' as const, default: null, type: 'integer', titleT: 'common.assetSelect.filter.heightFrom' },
  { name: 'heightUntil' as const, default: null, type: 'integer' },
  { name: 'ratioWidthFrom' as const, default: null, type: 'integer' },
  { name: 'ratioWidthUntil' as const, default: null, type: 'integer' },
  { name: 'ratioHeightFrom' as const, default: null, type: 'integer' },
  { name: 'ratioHeightUntil' as const, default: null, type: 'integer' },
  { name: 'rotationFrom' as const, default: null, type: 'integer' },
  { name: 'rotationUntil' as const, default: null, type: 'integer' },
  { name: 'durationFrom' as const, default: null, type: 'integer' },
  { name: 'durationUntil' as const, default: null, type: 'integer' },
  { name: 'bitrateFrom' as const, default: null, type: 'integer' },
  { name: 'bitrateUntil' as const, default: null, type: 'integer' },
  { name: 'slotsCountFrom' as const, default: null, type: 'integer' },
  { name: 'slotsCountUntil' as const, default: null, type: 'integer' },
  {
    name: 'createdAtFrom' as const,
    default: null,
    type: 'timeInterval',
    related: 'createdAtUntil',
    titleT: 'common.assetSelect.filter.createdAtFrom',
  },
  {
    name: 'createdAtUntil' as const,
    default: null,
    type: 'timeInterval',
    exclude: true,
    render: { skip: true },
  },
  // The picker lists single use photos too; whether one may be picked is decided per tile (`disabledReasons`).
  { name: 'mainFileSingleUse' as const, default: null },
] satisfies readonly MakeFilterOption[]

const listFiltersStore = createFilterStore(filterFieldsList)

export function useAssetListFilter() {
  const { filterConfig, filterData } = createFilter(filterFieldsList, listFiltersStore, {
    elastic: true,
    system: SYSTEM_CORE_DAM,
    subject: ENTITY,
  })

  return {
    filterConfig,
    filterData,
  }
}
