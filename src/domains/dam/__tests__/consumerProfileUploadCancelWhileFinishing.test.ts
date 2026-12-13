import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import { type Component } from 'vue'
import { consumerProfiles, installConsumerProfile } from '@/domains/dam/__tests__/support/consumerProfiles'
import { type DamSocket, stubDamSocket } from '@/domains/dam/__tests__/support/damSocket'
import { createFakeDam, type FakeDam } from '@/domains/dam/__tests__/support/fakeDam'
import { holdLongWaits, type LongWaits } from '@/domains/dam/__tests__/support/longWaits'
import { damText, uiText } from '@/domains/dam/__tests__/support/uploadUi'
import { destroyDamNotifications, initDamNotifications } from '@/domains/dam/composables/damNotifications'
import { useDamNotificationsEventBus } from '@/domains/dam/composables/damNotificationsEventBus'
import { UploadQueueItemStatus } from '@/domains/dam/types/UploadQueue'
import UploadQueueDialog from '@/domains/dam/uploadQueue/components/UploadQueueDialog.vue'
import UploadQueueDialogSingle from '@/domains/dam/uploadQueue/components/UploadQueueDialogSingle.vue'
import { useUploadQueueDialog } from '@/domains/dam/uploadQueue/composables/useUploadQueueDialog'
import { useUploadQueuesStore } from '@/domains/dam/uploadQueue/store/uploadQueuesStore'

// A cancel of a file whose last request, the PATCH that finishes it, is on its way (#88055).
// The DAM finishes such a file whatever the client does next, so neither dialog may offer to undo it:
// the file is shown as processed, its row offers no cancel, and the stop question says the DAM finishes it.
// Real dialogs, rows, pictures and queue under each application. The DAM is a recording client that holds the request
// the case is about. Only long waits are taken out of real time.

const QUEUE = 'cancel-while-finishing'

let pinia: Pinia
let dam: FakeDam
let waits: LongWaits
let socket: DamSocket
let wrapper: VueWrapper | undefined

const dialogs: Array<{ name: string; dialog: Component; perRowCancel: boolean }> = [
  { name: 'the queue dialog of several files', dialog: UploadQueueDialog, perRowCancel: true },
  { name: 'the dialog of one file', dialog: UploadQueueDialogSingle, perRowCancel: false },
]

describe.each(consumerProfiles)('a file being uploaded under the $name', (profile) => {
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
    useUploadQueueDialog().uploadQueueDialog.value = QUEUE
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    useUploadQueuesStore(pinia).stopUpload(QUEUE)
    useUploadQueueDialog().uploadQueueDialog.value = null
    destroyDamNotifications()
    waits.restore()
    socket.restore()
    useDamNotificationsEventBus().reset()
  })

  const queue = () => useUploadQueuesStore(pinia)
  const item = () => queue().getQueueItems(QUEUE)[0]!
  const pickOne = async (dialog: Component) => {
    await queue().addByFiles(
      QUEUE,
      extSystem,
      licence,
      [new File([new Uint8Array(3000)], 'photo.jpg', { type: 'image/jpeg' })],
      'default'
    )
    wrapper = mount(dialog, {
      attachTo: document.body,
      props: {
        queueKey: QUEUE,
        licenceId: licence,
        fileInputKey: 0,
        extSystem,
        accept: undefined,
        maxSizes: undefined,
      },
      global: {
        plugins: [pinia],
        // The picture stays real: while a file is sent it has no source, so it asks nothing of the image server.
        // Stubbed: the inputs that ask the DAM for names, the mass operations, the ways to add files,
        // and the region editor with its sidebar, which ask the DAM for regions.
        stubs: {
          AFormRemoteAutocompleteWithCached: true,
          AssetQueueSelectedSidebar: true,
          AFileInput: true,
          AFileDropzone: true,
          DamAssetImageRoiSelectLazy: true,
          AssetDetailSidebarROI: true,
        },
      },
    })
    await flushPromises()
  }
  const picture = () => document.body.querySelector<HTMLElement>('.asset-image')!
  const cancelOfRow = () =>
    document.body.querySelector(`.dam-upload-queue__item button[aria-label="${uiText('common.button.cancel')}"]`)
  const stopQuestion = () => document.body.querySelector<HTMLElement>('[data-cy="delete-panel"]')
  const askToStop = async () => {
    document.body.querySelector<HTMLButtonElement>('.v-toolbar [data-cy="button-close"]')!.click()
    await vi.waitFor(() => expect(stopQuestion()).not.toBeNull())
  }

  describe.each(dialogs)('in $name', ({ dialog, perRowCancel }) => {
    it('is shown as processed once its finish request is sent, and is no longer offered for a cancel', async () => {
      const finish = dam.hold('PATCH', dam.routes.finish)
      await pickOne(dialog)
      await vi.waitFor(() => expect(finish.waiting).toHaveLength(1))
      await flushPromises()

      expect(item().status).toBe(UploadQueueItemStatus.Processing)
      expect(picture().textContent).toContain(damText('upload.processing'))
      expect(picture().textContent).not.toContain(damText('upload.uploading'))
      expect(cancelOfRow()).toBeNull()

      await askToStop()
      expect(stopQuestion()!.textContent).toContain(damText('upload.stopConfirmQuestion'))
      expect(stopQuestion()!.textContent).toContain(damText('upload.stopConfirmProcessing'))

      finish.release()
      await flushPromises()
      expect(item().status).toBe(UploadQueueItemStatus.Processing)
    })

    it('can still be cancelled while its chunk is sent, as before, and is then never finished', async () => {
      const chunk = dam.hold('POST', dam.routes.chunk)
      await pickOne(dialog)
      await vi.waitFor(() => expect(chunk.waiting).toHaveLength(1))
      await flushPromises()

      expect(item().status).toBe(UploadQueueItemStatus.Uploading)
      expect(picture().textContent).toContain(damText('upload.uploading'))
      expect(cancelOfRow() !== null).toBe(perRowCancel)

      await askToStop()
      expect(stopQuestion()!.textContent).toContain(damText('upload.stopConfirmQuestion'))
      expect(stopQuestion()!.textContent).not.toContain(damText('upload.stopConfirmProcessing'))
      stopQuestion()!.querySelector<HTMLButtonElement>('[data-cy="button-confirm"]')!.click()
      await flushPromises()

      expect(queue().getQueueItems(QUEUE)).toEqual([])
      expect(chunk.waiting).toEqual([])
      chunk.release()
      await flushPromises()
      expect(dam.sentTo('PATCH', dam.routes.finish)).toEqual([])
    })
  })
})
