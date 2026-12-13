import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { AxiosInstance } from 'axios'
import AUserBulkActionDialog from '@/domains/anzuUser/components/AUserBulkActionDialog.vue'
import AUserCopyPermissionsDialog from '@/domains/anzuUser/components/AUserCopyPermissionsDialog.vue'
import AUserCreateInSystemButton from '@/domains/anzuUser/components/AUserCreateInSystemButton.vue'
import AUserMetadataRepairDialog from '@/domains/anzuUser/components/AUserMetadataRepairDialog.vue'
import AUserSystemOverview from '@/domains/anzuUser/components/AUserSystemOverview.vue'
import {
  type AnyUserSystemDescriptor,
  defineUserSystemDescriptor,
} from '@/domains/anzuUser/composables/userSystemDescriptor'
import { BulkAction } from '@/domains/anzuUser/store/userCrossSystemStore'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, openDialogs, pressEscape, waitForDialog } from '@/test/support/dialogEscape'

// Esc in the dialogs of the user administration does what their cancel does: closes them, and nothing is written.
// The admins make every dialog persistent (`commonDefaults()`), so Vuetify closes none on Esc. Built here the same way.
useCommonVuetifyPlugins()

const notFound = () =>
  Object.assign(new Error('failed'), {
    isAxiosError: true,
    config: { url: '/adm/v1/anzu-user/42' },
    response: { status: 404, data: {} },
  })

const backend = () => ({
  get: vi.fn().mockResolvedValue({ status: 200, data: { data: [], totalCount: 0 } }),
  request: vi.fn().mockRejectedValue(notFound()),
})

const descriptorsOf = (systems: string[], answers = backend()): AnyUserSystemDescriptor[] =>
  systems.map((system) =>
    defineUserSystemDescriptor({
      system,
      label: system,
      client: () => answers as unknown as AxiosInstance,
      entity: 'anzuUser',
      isEnabled: () => true,
      requiredMetadata: false,
      idInput: true,
      endpoints: {
        anzuUser: { get: '/adm/v1/anzu-user/:id', put: '/adm/v1/anzu-user/:id', post: '/adm/v1/anzu-user' },
        base: null,
        permissionGroup: '/adm/v1/permission-group',
        currentUser: '/adm/v1/anzu-user/current',
        list: '/adm/v1/anzu-user',
        probe: 'anzuUser',
      },
    })
  )

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', component: { template: '<div />' } }],
})

let pinia: Pinia
let wrapper: VueWrapper | undefined

beforeEach(async () => {
  pinia = createPinia()
  setActivePinia(pinia)
  await router.push('/')
  await router.isReady()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  clearOverlays()
})

describe('Esc in a dialog of the user administration', () => {
  it.each([
    ['the bulk action dialog', AUserBulkActionDialog, { action: BulkAction.Enable }],
    ['the dialog that repairs the metadata', AUserMetadataRepairDialog, {}],
  ])('closes %s as its cancel does', async (_name, dialog, ownProps) => {
    wrapper = mount(dialog as typeof AUserBulkActionDialog, {
      attachTo: document.body,
      props: { ...ownProps, descriptors: descriptorsOf(['cms', 'blog']), open: true } as never,
      global: { plugins: [pinia] },
    })
    await flushPromises()
    await expect.poll(() => openDialogs().length).toBe(1)

    await pressEscape()

    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('closes the dialog that copies the permissions of another user as its cancel does, and copies nothing', async () => {
    const permissions = ref({ roles: ['ROLE_OLD'], permissionGroups: [1], permissions: {} })
    const fetchSourceUser = vi.fn()
    const Host = defineComponent({
      setup: () => () =>
        h(
          AUserCopyPermissionsDialog,
          {
            user: permissions.value,
            'onUpdate:user': (value: typeof permissions.value) => (permissions.value = value),
            fetchSourceUser,
          },
          { sourcePicker: () => h('span', { class: 'pick' }) }
        ),
    })
    wrapper = mount(Host, { attachTo: document.body, global: { plugins: [pinia] } })
    await wrapper.find('[data-cy="user-copy-permissions"]').trigger('click')
    await waitForDialog('.pick')

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
    expect(fetchSourceUser).not.toHaveBeenCalled()
    expect(permissions).toHaveProperty('value.roles', ['ROLE_OLD'])
  })

  it('closes the dialog that creates the user in a system as its cancel does, and creates nothing', async () => {
    wrapper = mount(AUserCreateInSystemButton, {
      attachTo: document.body,
      props: { systemLabel: 'Blog', userId: 42 },
      global: { plugins: [pinia] },
    })
    await wrapper.find('[data-cy="user-system-create"]').trigger('click')
    await expect.poll(() => openDialogs().length).toBe(1)

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('closes the dialog that creates a user nobody has yet as its cancel does, and creates nothing', async () => {
    const answers = backend()
    wrapper = mount(AUserSystemOverview, {
      attachTo: document.body,
      props: { descriptors: descriptorsOf(['weather', 'blog'], answers) },
      global: { plugins: [router, pinia] },
    })
    await flushPromises()
    await (wrapper.vm as unknown as { search: (value: string) => Promise<void> }).search('nobody@sme.sk')
    await flushPromises()
    await wrapper.find('[data-cy="cross-system-create-anywhere"]').trigger('click')
    await expect.poll(() => openDialogs().length).toBe(1)
    const asked = answers.request.mock.calls.length

    await pressEscape()

    await expect.poll(() => openDialogs().length).toBe(0)
    expect(answers.request.mock.calls.length).toBe(asked)
  })
})
