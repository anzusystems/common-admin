import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import AUnauthorizedView from '@/domains/ui/view/components/AUnauthorizedView.vue'

const stub = { template: '<div />' }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { name: '/login', path: '/login', component: stub },
    { name: '/', path: '/', component: stub },
  ],
})
const back = () =>
  mount(AUnauthorizedView, { global: { plugins: [router] } })
    .find('[data-cy="button-previous-page"]')
    .exists()

afterEach(() => window.history.replaceState(null, ''))

describe('Back on the unauthorized page', () => {
  it('is offered only when there is a page to go back to', () => {
    window.history.replaceState({ back: null }, '')
    expect(back()).toBe(false)

    window.history.replaceState({ back: '/posts' }, '')
    expect(back()).toBe(true)
  })
})
