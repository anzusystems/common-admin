import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useRouteAllowed } from '@/domains/auth/composables/routeAllowed'
import { useAuthStore } from '@/domains/auth/store/authStore'
import { Grant } from '@/domains/auth/valueObject/Grant'
import type { AnzuUser } from '@/shared/types/AnzuUser'

const stub = { template: '<div />' }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { name: 'open', path: '/open', component: stub },
    { name: 'topic', path: '/topic/:id', component: stub, meta: { requiredPermissions: ['forum_topic_read'] } },
    { name: 'prompt', path: '/prompt/:id', component: stub, meta: { requiredPermissions: ['forum_prompt_read'] } },
  ],
})

const allowed = (plugins = [router]) => {
  let check!: ReturnType<typeof useRouteAllowed>
  mount(
    defineComponent({
      setup() {
        check = useRouteAllowed()
        return () => null
      },
    }),
    { global: { plugins } }
  )
  return check
}

const signIn = () => {
  const user = { id: 1, roles: ['ROLE_ADMIN'], resolvedPermissions: { forum_topic_read: Grant.Allow } }
  useAuthStore().currentUsers.value.set('forum', user as unknown as AnzuUser)
  useAuthStore().currentUsersLoaded.value.set('forum', true)
}

afterEach(() => useAuthStore().reset())

describe('whether a link may lead to a page', () => {
  it('follows the permissions of the page', () => {
    signIn()
    const check = allowed()

    expect(check('topic', { id: 1 })).toBe(true)
    expect(check('prompt', { id: 1 })).toBe(false)
  })

  it('leaves the decision to the guard when nothing is known', () => {
    expect(allowed()('prompt', { id: 1 })).toBe(true)

    signIn()
    const check = allowed()
    expect(check('open')).toBe(true)
    expect(check('unknown')).toBe(true)
    expect(allowed([])('prompt', { id: 1 })).toBe(true)
  })
})
