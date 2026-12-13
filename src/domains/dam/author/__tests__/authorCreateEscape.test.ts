import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import { cmsConfiguration, installConsumerProfile } from '@/domains/dam/__tests__/support/consumerProfiles'
import { createFakeDam } from '@/domains/dam/__tests__/support/fakeDam'
import { signInToDam, signOutOfDam } from '@/domains/dam/__tests__/support/uploadUi'
import AuthorCreateButton from '@/domains/dam/author/components/AuthorCreateButton.vue'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the dialog that creates an author does what its cancel does: closes it, and nothing is created.
// The admins make every dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const { endPoints, extSystem } = cmsConfiguration

let pinia: Pinia
let wrapper: VueWrapper | undefined

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  signOutOfDam()
  clearOverlays()
})

describe('Esc in the dialog that creates an author', () => {
  it('closes it as its cancel does', async () => {
    const fake = createFakeDam(endPoints)
    installConsumerProfile(cmsConfiguration, fake.client)
    signInToDam(extSystem, ['dam_author_create'])
    wrapper = mount(AuthorCreateButton, {
      attachTo: document.body,
      props: { extSystem, initialValue: 'New Author' },
      global: { plugins: [pinia] },
    })
    await flushPromises()
    await wrapper.find('button').trigger('click')
    await waitForDialog('[data-cy="create-panel"]')

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
    expect(fake.requests.filter((request) => request.method === 'POST')).toEqual([])
  })
})
