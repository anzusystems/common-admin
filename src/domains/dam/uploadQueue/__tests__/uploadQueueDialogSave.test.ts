import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { UploadQueueItemStatus } from '@/domains/dam/types/UploadQueue'
import UploadQueueDialog from '@/domains/dam/uploadQueue/components/UploadQueueDialog.vue'

const queue = vi.hoisted(() => ({ items: [] as unknown[] }))
vi.mock('@/domains/dam/uploadQueue/store/uploadQueuesStore', () => ({
  useUploadQueuesStore: () => ({
    getQueueItems: () => queue.items,
    getQueueTotalCount: () => queue.items.length,
    getQueueProcessedCount: () => queue.items.length,
    refreshAsset: async () => 'error',
    isGivenUpMissing: () => false,
  }),
}))
vi.mock('@/domains/dam/composables/commonAdminCoreDamOptions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCommonAdminCoreDamOptions: () => ({ damClient: () => ({}), endPointAsset: '/asset' }),
}))
vi.mock('@/domains/dam/api/damAssetApi', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  bulkUpdateAssetsMetadata: async () => [],
}))

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
})

const mountDialog = async (items: unknown[]) => {
  queue.items = items
  wrapper = mount(UploadQueueDialog, {
    attachTo: document.body,
    props: { queueKey: 'queue', licenceId: 1, fileInputKey: 0, extSystem: 1, accept: undefined, maxSizes: undefined },
    global: {
      stubs: { UploadQueueEditable: true, UploadQueueButtonStop: true, AFileInput: true, AFileDropzone: true },
    },
  })
  await flushPromises()
  // The dialog renders into the body.
  const buttons = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.v-toolbar button'))
  const saveAndApply = buttons.find((button) => /apply/i.test(button.textContent ?? ''))
  const save = buttons.find((button) => button.querySelector('.mdi-content-save'))
  expect(saveAndApply && save).toBeTruthy()

  return { wrapper, saveAndApply: saveAndApply!, save: save! }
}

// Each item has its asset and file ids, because an upload gets them when it starts.
const item = (name: string, status: string, canEditMetadata: boolean) => ({
  assetId: `asset-${name}`,
  fileId: `file-${name}`,
  status,
  canEditMetadata,
})
const failed = item('failed', UploadQueueItemStatus.Failed, false)
const waitingForMetadata = item('waiting', UploadQueueItemStatus.Uploaded, false)
const editable = item('editable', UploadQueueItemStatus.Uploaded, true)

describe('the upload dialog', () => {
  // Regression: "Save" sent nothing and said "saved".
  it('cannot be saved while no item of the queue would be sent', async () => {
    const { save, saveAndApply } = await mountDialog([failed, waitingForMetadata])
    expect([saveAndApply.disabled, save.disabled]).toEqual([false, true])
  })

  it('can be saved once one item would be sent, whatever the others', async () => {
    const { save, saveAndApply } = await mountDialog([failed, editable])
    expect([saveAndApply.disabled, save.disabled]).toEqual([false, false])
  })

  it('cannot be applied while no item of the queue is settled as uploaded', async () => {
    const { save, saveAndApply } = await mountDialog([failed])
    expect([saveAndApply.disabled, save.disabled]).toEqual([true, true])
  })

  // A failed row is no longer validated, so nothing else stops it on the way to the widget.
  it('applies the uploaded items and leaves a failed one out', async () => {
    const { wrapper, saveAndApply } = await mountDialog([failed, waitingForMetadata, editable])
    saveAndApply.click()
    await flushPromises()

    const applied = wrapper.emitted('apply')?.[0]?.[0] as { assetId: string }[]
    expect(applied.map((image) => image.assetId)).toEqual(['asset-waiting', 'asset-editable'])
  })
})

// Regression #87744 1.8: a queue whose only file the DAM refused said a green "upload finished".
describe('the title of the finished upload dialog', () => {
  const titleClasses = async (items: unknown[]) => {
    await mountDialog(items)
    return document.body.querySelector('.v-toolbar .text-label-large')?.className ?? ''
  }

  it('is in the error colour when every file failed', async () => {
    const classes = await titleClasses([failed])
    expect(classes).toContain('text-error')
    expect(classes).not.toContain('text-green')
  })

  it('is in the warning colour when some files failed', async () => {
    expect(await titleClasses([failed, editable])).toContain('text-deep-orange-darken-4')
  })

  it('is green when no file failed', async () => {
    expect(await titleClasses([waitingForMetadata, editable])).toContain('text-green-darken-3')
  })
})
