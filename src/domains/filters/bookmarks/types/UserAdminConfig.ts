import type { AnzuUserAndTimeTrackingAware } from '@/shared/types/AnzuUserAndTimeTrackingAware'
import type { SortableItemDataAware } from '@/shared/types/sortableUtils'
import type { IntegerId } from '@/shared/types/common'
import type { DatatableSortBy } from '@/domains/filters/datatable/utils/datatableColumns'
import type { LiveListingKey } from '@/domains/filters/datatable/composables/useLiveListing'

export interface UserAdminConfig<
  TData = UserAdminConfigDataFilterBookmark | UserAdminConfigDataPinnedWidgets | UserAdminConfigDataSeenRecords,
>
  extends AnzuUserAndTimeTrackingAware, SortableItemDataAware {
  id: IntegerId
  user: IntegerId
  configType: UserAdminConfigTypeType
  layoutType: UserAdminConfigLayoutTypeType
  systemResource: string
  customName: string
  defaultConfig: boolean
  data: TData
  position: number
  _resourceName: 'userAdminConfig'
  _system: string
}

export const UserAdminConfigType = {
  PinnedWidgets: 'pinnedWidgets',
  FilterBookmark: 'filterBookmark',
  SeenRecords: 'seenRecords',
} as const
export const UserAdminConfigTypeDefault = UserAdminConfigType.PinnedWidgets
export type UserAdminConfigTypeType = (typeof UserAdminConfigType)[keyof typeof UserAdminConfigType]

export const UserAdminConfigLayoutType = {
  Desktop: 'desktop',
  Mobile: 'mobile',
} as const
export const UserAdminConfigLayoutTypeDefault = UserAdminConfigLayoutType.Desktop
export type UserAdminConfigLayoutTypeType = (typeof UserAdminConfigLayoutType)[keyof typeof UserAdminConfigLayoutType]

export interface UserAdminConfigDataFilterBookmark {
  filter: string
  datatableHiddenColumns?: string[]
  sortBy?: DatatableSortBy
}

export type UserAdminConfigDataPinnedWidgets<TVariant extends string = string> = Array<{
  variant: TVariant
  position: number
}>

/** The records of one list the user has seen, kept by `useSeenRecords`. */
export interface UserAdminConfigDataSeenRecords {
  /** Everything up to this key counts as seen: the newest record of the first list the user saw. */
  upTo: LiveListingKey | null
  /** Records seen since, by key, with the time they were seen in ms. A stored `[]` is read as empty. */
  seen: Record<string, number>
}
