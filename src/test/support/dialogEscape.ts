import { flushPromises } from '@vue/test-utils'
import { expect } from 'vitest'
import { userEvent } from 'vitest/browser'

/** The dialogs open on the page. */
export const openDialogs = () => document.querySelectorAll('.v-overlay--active.v-dialog')

/** Waits until a dialog is open whose content matches `selector`. */
export const waitForDialog = async (selector: string) => {
  await expect.poll(() => document.querySelector(`.v-overlay--active.v-dialog ${selector}`)).not.toBeNull()
}

/** Esc as the user presses it, on whatever has the focus. */
export const pressEscape = async () => {
  await userEvent.keyboard('{Escape}')
  await flushPromises()
}

/** Empties the overlay container, where a dialog left open by a failed test would stay. */
export const clearOverlays = () => {
  document.querySelectorAll('.v-overlay-container').forEach((node) => (node.innerHTML = ''))
}
