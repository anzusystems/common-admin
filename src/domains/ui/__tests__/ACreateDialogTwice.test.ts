import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ACreateDialog from '@/domains/ui/components/ACreateDialog.vue'
import { useCommonVuetifyPlugins } from '@/test/support/commonVuetify'
import { clearOverlays, waitForDialog } from '@/test/support/dialogEscape'

useCommonVuetifyPlugins()

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  clearOverlays()
})

const openWithSlowServer = async () => {
  const callCreate = vi.fn(() => new Promise<never>(() => undefined))
  const dialog = (wrapper = mount(ACreateDialog, { attachTo: document.body, props: { callCreate } }))
  await dialog.find('[data-cy="button-create"]').trigger('click')
  await waitForDialog('[data-cy="create-panel"]')
  await new Promise((resolve) => setTimeout(resolve, 400))
  return { callCreate, confirm: document.querySelector<HTMLElement>('[data-cy="button-confirm"]')! }
}

describe('the confirm button of the create dialog while the request runs', () => {
  it('sends one request for Enter pressed twice', async () => {
    const { callCreate, confirm } = await openWithSlowServer()
    confirm.focus()
    await userEvent.keyboard('{Enter}')
    await flushPromises()
    expect(confirm.classList.contains('v-btn--loading')).toBe(true)
    await userEvent.keyboard('{Enter}')
    await flushPromises()
    expect(callCreate).toHaveBeenCalledTimes(1)
  })

  it('sends one request for a double click', async () => {
    const { callCreate, confirm } = await openWithSlowServer()
    await userEvent.dblClick(confirm)
    await flushPromises()
    expect(callCreate).toHaveBeenCalledTimes(1)
  })
})
