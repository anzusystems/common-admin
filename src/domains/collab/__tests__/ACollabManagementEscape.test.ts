import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import ACollabManagement from '@/domains/collab/components/ACollabManagement.vue'
import { useCollabCurrentUserId } from '@/domains/collab/composables/collabCurrentUserId'
import { useCollabRoom } from '@/domains/collab/composables/collabRoom'
import { useCollabStateInternal } from '@/domains/collab/composables/collabState'
import { CollabStatus } from '@/domains/collab/types/Collab'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// #88055: Esc did nothing in the collaboration dialogs, as `commonDefaults()` makes every dialog persistent.
useCommonVuetifyPlugins()

const ROOM = 'article.42'
const ME = 1

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  useCollabStateInternal().collabRoomInfoState.delete(ROOM)
  useCollabCurrentUserId().setCollabUserCurrentId(null)
  clearOverlays()
})

const occupiedRooms = () => {
  let rooms!: ReturnType<typeof useCollabRoom>['alertedOccupiedRooms']
  mount(
    defineComponent({ setup: () => ((rooms = useCollabRoom(ROOM).alertedOccupiedRooms), () => h('div')) })
  ).unmount()
  return rooms
}

const mountManagement = (isEdit: boolean) =>
  (wrapper = mount(ACollabManagement, {
    attachTo: document.body,
    props: { collabRoom: ROOM, cachedUsers: new Map(), isEdit },
    global: { stubs: { ACollabLockedByUser: true } },
  }))

describe('Esc in a collaboration dialog', () => {
  it('closes the moderator management as its close button does', async () => {
    useCollabCurrentUserId().setCollabUserCurrentId(ME)
    useCollabStateInternal().collabRoomInfoState.set(ROOM, {
      name: ROOM,
      moderator: ME,
      users: [ME, 2],
      status: CollabStatus.Active,
      options: {},
    })
    const management = mountManagement(true)
    await flushPromises()
    await management.find('button').trigger('click')
    await expect.poll(() => openDialogs().length).toBe(1)

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
  })

  it('closes the notice of an occupied record as its close button does', async () => {
    const rooms = occupiedRooms()
    mountManagement(false)
    rooms.value.add(ROOM)
    await waitForDialog('.v-card')

    await pressEscape()

    expect(rooms.value.has(ROOM)).toBe(false)
    await expect.poll(() => openDialogs().length).toBe(0)
  })
})
