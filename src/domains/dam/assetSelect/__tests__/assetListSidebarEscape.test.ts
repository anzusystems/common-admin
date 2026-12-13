import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import { h, shallowRef } from 'vue'
import { installConsumerProfile, ugcConfiguration } from '@/domains/dam/__tests__/support/consumerProfiles'
import { type DamSocket, stubDamSocket } from '@/domains/dam/__tests__/support/damSocket'
import { createFakeDam, type FakeDam } from '@/domains/dam/__tests__/support/fakeDam'
import { holdLongWaits, type LongWaits } from '@/domains/dam/__tests__/support/longWaits'
import { signOutOfDam, uiText } from '@/domains/dam/__tests__/support/uploadUi'
import AAssetListInner from '@/domains/dam/assetSelect/components/AAssetListInner.vue'
import { useSidebar } from '@/domains/dam/assetSelect/composables/assetSelectFilterSidebar'
import { useAssetSelectStore } from '@/domains/dam/assetSelect/store/assetSelectStore'
import { useDamNotificationsEventBus } from '@/domains/dam/composables/damNotificationsEventBus'
import { useDamConfigStore } from '@/domains/dam/config/store/damConfigStore'
import { ImageWidgetUploadConfigKey } from '@/domains/dam/imageWidget/utils/imageWidgetInkectionKeys'
import { DamAssetType } from '@/domains/dam/types/Asset'
import { useUploadQueuesStore } from '@/domains/dam/uploadQueue/store/uploadQueuesStore'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// In a narrow window the side panel of the asset list is a dialog. Esc closes it as its X does. The admins make every
// dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const profile = ugcConfiguration
const { endPoints, extSystem, licence } = profile
const QUEUE = 'asset-list-escape'
// Parts that ask the DAM or the image server, and have nothing to do with Esc.
const STAND_INS = [
  'AssetSelectListBar',
  'AssetSelectListTable',
  'AssetMetadata',
  'AssetDetailDialogFrame',
  'AssetImagePreview',
  'AssetImage',
  'AssetImageMetaIcons',
  'AssetQueueSelectedSidebar',
  'AFileDropzone',
  'AFormRemoteAutocompleteWithCached',
  'AFilterString',
  'AFilterBooleanSelect',
  'AFilterTimeInterval',
  'DamKeywordFilterRemoteAutocomplete',
  'DamAuthorFilterRemoteAutocomplete',
  'DamUserFilterRemoteAutocomplete',
]

let pinia: Pinia
let dam: FakeDam
let waits: LongWaits
let socket: DamSocket
let wrapper: VueWrapper | undefined

beforeEach(async () => {
  await page.viewport(414, 896)
  pinia = createPinia()
  setActivePinia(pinia)
  dam = createFakeDam(endPoints)
  installConsumerProfile(profile, dam.client)
  dam.reply((request) =>
    request.method === 'GET' && request.url.startsWith(`${endPoints.asset}/licence/${licence}/search?`)
      ? { status: 200, data: { data: [], totalCount: 0 } }
      : undefined
  )
  waits = holdLongWaits()
  socket = stubDamSocket()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  useSidebar().closeSidebarRight()
  useUploadQueuesStore(pinia).stopUpload(QUEUE)
  waits.restore()
  socket.restore()
  useDamNotificationsEventBus().reset()
  signOutOfDam()
  clearOverlays()
})

describe('Esc in the side panel of the asset list, in a narrow window', () => {
  it('closes it as its X does', async () => {
    const uploadConfig = () => ({
      licence,
      extSystem,
      licenceName: 'own',
      extSystemConfig: useDamConfigStore(pinia).damConfigExtSystem.get(extSystem)!,
    })
    wrapper = mount(AAssetListInner, {
      attachTo: document.body,
      props: {
        assetType: DamAssetType.Image,
        queueKey: QUEUE,
        selectConfigs: [uploadConfig()],
        skipCurrentUserCheck: true,
      },
      slots: { 'upload-activator': () => h('button') } as never,
      global: {
        plugins: [pinia],
        provide: { [ImageWidgetUploadConfigKey as symbol]: shallowRef(uploadConfig()) },
        stubs: Object.fromEntries(STAND_INS.map((name) => [name, true])),
      },
    })
    await vi.waitFor(() => expect(useAssetSelectStore(pinia).loader).toBe(false))
    await flushPromises()
    useSidebar().openSidebarRight()
    await waitForDialog('.v-card')
    expect(openDialogs()[0]!.textContent).toContain(uiText('common.assetSelect.meta.info.toggle'))

    await pressEscape()

    expect(useSidebar().sidebarRight.value).toBe(false)
    await expect.poll(() => openDialogs().length).toBe(0)
  })
})
