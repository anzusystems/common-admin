import type { DocId, DocIdNullable, IntegerId } from '@/shared/types/common'
import type {
  AssetExternalProviderIdNullable,
  AssetExternalProviderMetadata,
  DamAssetStatusType,
  DamAssetTypeType,
} from '@/domains/dam/types/Asset'
import type { AssetFileFailReasonType, AssetFileLink } from '@/domains/dam/types/AssetFile'
import type { ImageAware } from '@/domains/dam/types/ImageAware'

export type UploadQueueKey = string

export interface UploadQueue {
  items: UploadQueueItem[]
  totalCount: number
  processedCount: number
  fileInputKey: number // used to reset html input file element

  suggestions: {
    newKeywordNames: Set<string>
    newAuthorNames: Set<string>
  }
}

export const UploadQueueItemType = {
  File: 'file',
  Asset: 'asset',
  ExternalProviderAsset: 'externalProviderAsset',
  SlotFile: 'slotFile',
} as const
export type UploadQueueItemTypeType = (typeof UploadQueueItemType)[keyof typeof UploadQueueItemType]

export const UploadQueueItemStatus = {
  Loading: 'loading', // loading additional api data
  Waiting: 'waiting', // waiting to be uploaded
  Uploading: 'uploading', // uploading right now
  Processing: 'processing', // all data sent by FE, server processing, waiting for notification, todo
  Failed: 'failed', // any error
  Uploaded: 'uploaded', // uploaded/ready after loading
  Stop: 'stop', // after hitting stop upload
} as const
export type UploadQueueItemStatusType = (typeof UploadQueueItemStatus)[keyof typeof UploadQueueItemStatus]

/** The request that finishes the upload of the item is on its way. */
export const uploadFinishInFlight = (item: UploadQueueItem) =>
  item.status === UploadQueueItemStatus.Uploading && item.finishSent === true

export interface UploadQueueItem {
  key: string
  file: File | null
  status: UploadQueueItemStatusType
  assetStatus: DamAssetStatusType
  isDuplicate: boolean
  type: UploadQueueItemTypeType
  assetType: DamAssetTypeType
  displayTitle: string
  assetId: DocIdNullable
  duplicateAssetId: DocIdNullable
  /**
   * The asset the row pointed to when the server found its file a duplicate.
   * That is the asset its upload made, or for a slot or mass-edit row the asset it edits.
   * Once the row has become the original (library), `assetId`
   * names the original. Null while the row is not a duplicate.
   */
  uploadedAssetId?: DocIdNullable
  fileId: DocIdNullable
  externalProviderAssetId: AssetExternalProviderIdNullable
  externalProviderName: string | null
  externalProviderMetadata: AssetExternalProviderMetadata
  /** Aborts the chunk request in flight (Stop). A new one is created per chunk. */
  latestChunkAbortController: AbortController | null
  chunkSize: number
  currentChunkIndex: number
  chunkTotalCount: number
  /**
   * The request that finishes the upload has been sent. The DAM then finishes the file whatever the queue does,
   * while the status stays `uploading` until that request answers.
   */
  finishSent?: boolean
  licenceId: IntegerId
  imagePreview?: AssetFileLink
  canEditMetadata: boolean
  keywords: DocId[]
  authors: DocId[]
  sources: DocId[]
  customData: any
  authorConflicts: DocId[]
  progress: {
    remainingTime: null | number
    progressPercent: null | number
    speed: null | number
  }
  error: {
    hasError: boolean
    message: string
    assetFileFailReason: AssetFileFailReasonType
  }
  /** @deprecated The queue polls for its rows itself; nothing sets or reads this. */
  notificationFallbackTimer: ReturnType<typeof setTimeout> | undefined
  /** @deprecated The queue polls for its rows itself; nothing reads this. */
  notificationFallbackTry: number
  slotName: string | null
  image: undefined | ImageAware // todo check
  mainFileSingleUse: boolean | null
  mainFileInternal: boolean | null
}

export interface DamUploadStartResponse {
  id: DocId
  asset: DocId
}
