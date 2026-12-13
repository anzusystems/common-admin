import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import { type Component, defineComponent, h } from 'vue'
import { consumerProfiles, installConsumerProfile } from '@/domains/dam/__tests__/support/consumerProfiles'
import { type DamSocket, stubDamSocket } from '@/domains/dam/__tests__/support/damSocket'
import { createFakeDam, damAssetWithFile, type FakeDam } from '@/domains/dam/__tests__/support/fakeDam'
import { holdLongWaits, type LongWaits } from '@/domains/dam/__tests__/support/longWaits'
import { damText, signOutOfDam } from '@/domains/dam/__tests__/support/uploadUi'
import AssetDetailDialog from '@/domains/dam/assetDetail/components/AssetDetailDialog.vue'
import { useAssetDetailStore } from '@/domains/dam/assetDetail/store/assetDetailStore'
import { destroyDamNotifications, initDamNotifications } from '@/domains/dam/composables/damNotifications'
import { useDamNotificationsEventBus } from '@/domains/dam/composables/damNotificationsEventBus'
import { AssetFileProcessStatus } from '@/domains/dam/types/AssetFile'
import { UploadQueueItemStatus } from '@/domains/dam/types/UploadQueue'
import UploadQueueDialog from '@/domains/dam/uploadQueue/components/UploadQueueDialog.vue'
import UploadQueueDialogSingle from '@/domains/dam/uploadQueue/components/UploadQueueDialogSingle.vue'
import { useUploadQueueDialog } from '@/domains/dam/uploadQueue/composables/useUploadQueueDialog'
import { useUploadQueuesStore } from '@/domains/dam/uploadQueue/store/uploadQueuesStore'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the upload dialogs and the asset detail does what their close button does. While a file is sent, that button
// asks first, so Esc asks the same question, and Esc in the question keeps uploading as its cancel does.
// Once a file is up, Esc leaves an upload dialog open: only the close button drops what is still to save.
// The admins make every dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const QUEUE = 'dialog-escape'

let pinia: Pinia
let dam: FakeDam
let waits: LongWaits
let socket: DamSocket
let wrapper: VueWrapper | undefined

const dialogs: Array<{ name: string; dialog: Component }> = [
  { name: 'the queue dialog of several files', dialog: UploadQueueDialog },
  { name: 'the dialog of one file', dialog: UploadQueueDialogSingle },
]

describe.each(consumerProfiles)('under the $name', (profile) => {
  const { endPoints, extSystem, licence } = profile

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    dam = createFakeDam(endPoints)
    installConsumerProfile(profile, dam.client)
    waits = holdLongWaits()
    socket = stubDamSocket()
    if (profile.notifications) {
      initDamNotifications().openConnection()
      socket.accept()
    }
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    useUploadQueuesStore(pinia).stopUpload(QUEUE)
    useUploadQueueDialog().uploadQueueDialog.value = null
    useAssetDetailStore(pinia).close()
    destroyDamNotifications()
    waits.restore()
    socket.restore()
    useDamNotificationsEventBus().reset()
    signOutOfDam()
    clearOverlays()
  })

  const queue = () => useUploadQueuesStore(pinia)
  const stopQuestion = () => document.body.querySelector<HTMLElement>('[data-cy="delete-panel"]')
  const statuses = () =>
    queue()
      .getQueueItems(QUEUE)
      .map((item) => item.status)

  const pick = async (dialog: Component, names: string[]) => {
    useUploadQueueDialog().uploadQueueDialog.value = QUEUE
    await queue().addByFiles(
      QUEUE,
      extSystem,
      licence,
      names.map((name) => new File([new Uint8Array(3000)], name, { type: 'image/jpeg' })),
      'default'
    )
    const Host = defineComponent({
      setup: () => () =>
        useUploadQueueDialog().uploadQueueDialog.value === QUEUE
          ? h(dialog, {
              queueKey: QUEUE,
              licenceId: licence,
              fileInputKey: 0,
              extSystem,
              accept: undefined,
              maxSizes: undefined,
            })
          : null,
    })
    wrapper = mount(Host, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
        // Parts that ask the DAM for names or regions, or add files, and have nothing to do with Esc.
        stubs: {
          AFormRemoteAutocompleteWithCached: true,
          AssetQueueSelectedSidebar: true,
          AFileInput: true,
          AFileDropzone: true,
          DamAssetImageRoiSelectLazy: true,
          AssetDetailSidebarROI: true,
          AssetImage: true,
        },
      },
    })
    await flushPromises()
  }

  describe.each(dialogs)('Esc in $name', ({ dialog }) => {
    const pickOne = () => pick(dialog, ['photo.jpg'])

    it('while the file is sent: asks as the close button does, and Esc in the question keeps uploading', async () => {
      const chunk = dam.hold('POST', dam.routes.chunk)
      await pickOne()
      await vi.waitFor(() => expect(chunk.waiting).toHaveLength(1))
      await waitForDialog('[data-cy="button-close"]')

      await pressEscape()

      await vi.waitFor(() => expect(stopQuestion()).not.toBeNull())
      expect(stopQuestion()!.textContent).toContain(damText('upload.stopConfirmQuestion'))
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBe(QUEUE)

      await pressEscape()

      await expect.poll(() => openDialogs().length).toBe(1)
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBe(QUEUE)
      expect(
        queue()
          .getQueueItems(QUEUE)
          .map((item) => item.status)
      ).toEqual([UploadQueueItemStatus.Uploading])
      chunk.release()
    })

    // The close button drops the queue: its metadata, its "save and apply", the files the widget would get (#88055).
    // A deliberate click may, a stray Esc that closed a menu just before must not.
    it('once the file is up: does nothing, so that what can still be saved and handed over stays', async () => {
      await pickOne()
      await vi.waitFor(() => expect(statuses()).toEqual([UploadQueueItemStatus.Processing]))
      dam.fileBecomes('asset-1', AssetFileProcessStatus.Processed)
      await waits.elapse()
      await vi.waitFor(() => expect(statuses()).toEqual([UploadQueueItemStatus.Uploaded]))
      await waitForDialog('[data-cy="button-close"]')

      await pressEscape()

      expect(stopQuestion()).toBeNull()
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBe(QUEUE)
      expect(statuses()).toEqual([UploadQueueItemStatus.Uploaded])
      expect(openDialogs()).toHaveLength(1)
    })

    it('once nothing is sent: closes it as the close button does, without a question', async () => {
      dam.reply((request) =>
        request.method === 'POST' && dam.routes.start.test(request.url) ? { status: 400, data: {} } : undefined
      )
      await pickOne()
      await vi.waitFor(() =>
        expect(
          queue()
            .getQueueItems(QUEUE)
            .map((item) => item.status)
        ).toEqual([UploadQueueItemStatus.Failed])
      )
      await waitForDialog('[data-cy="button-close"]')

      await pressEscape()

      expect(stopQuestion()).toBeNull()
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBeNull()
      await expect.poll(() => openDialogs().length).toBe(0)
    })
  })

  describe('Esc in the queue dialog of several files that are not all alike', () => {
    const { Failed, Processing, Uploaded, Uploading } = UploadQueueItemStatus
    const sorted = () => [...statuses()].sort()

    it('with one file up and one failed, nothing being sent: does nothing', async () => {
      await pick(UploadQueueDialog, ['a.jpg', 'b.jpg'])
      await vi.waitFor(() => expect(statuses()).toEqual([Processing, Processing]))
      dam.fileBecomes('asset-1', AssetFileProcessStatus.Processed)
      dam.fileBecomes('asset-2', AssetFileProcessStatus.Failed)
      await waits.elapse()
      await vi.waitFor(() => expect(sorted()).toEqual([Failed, Uploaded]))
      await waitForDialog('[data-cy="button-close"]')

      await pressEscape()

      expect(stopQuestion()).toBeNull()
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBe(QUEUE)
      expect(sorted()).toEqual([Failed, Uploaded])
    })

    it('with one file up and one still sent: asks as the close button does', async () => {
      const chunk = dam.hold('POST', dam.routes.chunk)
      await pick(UploadQueueDialog, ['a.jpg', 'b.jpg'])
      await vi.waitFor(() => expect(chunk.waiting).toHaveLength(2))
      chunk.waiting[0]!.release()
      await vi.waitFor(() => expect(sorted()).toEqual([Processing, Uploading]))
      dam.fileBecomes('asset-1', AssetFileProcessStatus.Processed)
      dam.fileBecomes('asset-2', AssetFileProcessStatus.Processed)
      await waits.elapse()
      await vi.waitFor(() => expect(sorted()).toEqual([Uploaded, Uploading]))
      await waitForDialog('[data-cy="button-close"]')

      await pressEscape()

      await vi.waitFor(() => expect(stopQuestion()).not.toBeNull())
      expect(useUploadQueueDialog().uploadQueueDialog.value).toBe(QUEUE)
      chunk.release()
    })
  })

  describe('Esc in the asset detail', () => {
    it.each([
      ['showing its asset', false],
      ['while it loads', true],
    ])('closes it as its close button does, %s', async (_when, loading) => {
      const detail = useAssetDetailStore(pinia)
      const closed: unknown[] = []
      detail.dialog = QUEUE
      if (loading) detail.loading = true
      else detail.setAsset(damAssetWithFile('asset-1', 'file-1', AssetFileProcessStatus.Processed, { licence }))
      const Host = defineComponent({
        setup: () => () =>
          detail.dialog === QUEUE
            ? h(AssetDetailDialog, { queueKey: QUEUE, extSystem, onClose: (shown: unknown) => closed.push(shown) })
            : null,
      })
      wrapper = mount(Host, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs: {
            AssetImage: true,
            DamAssetImageRoiSelectLazy: true,
            AssetDetailSidebarROI: true,
            AFormRemoteAutocompleteWithCached: true,
          },
        },
      })
      await flushPromises()
      await expect.poll(() => openDialogs().length).toBe(1)

      await pressEscape()

      await vi.waitFor(() => expect(closed).toHaveLength(1))
      expect(detail.dialog).toBeNull()
      await expect.poll(() => openDialogs().length).toBe(0)
    })
  })
})
