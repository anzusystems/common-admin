import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import ACachedChip from '@/domains/cached/components/ACachedChip.vue'
import ACachedUserChip from '@/domains/cached/components/ACachedUserChip.vue'
import { useAuthStore } from '@/domains/auth/store/authStore'
import { Grant } from '@/domains/auth/valueObject/Grant'
import type { AnzuUser } from '@/shared/types/AnzuUser'

const stub = { template: '<div />' }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { name: 'home', path: '/', component: stub },
    { name: 'user', path: '/user/:id', component: stub, meta: { requiredPermissions: ['forum_anzuUser_ui'] } },
  ],
})
const cached = {
  id: 7,
  _loaded: true,
  email: 'a@example.com',
  person: { fullName: 'Anna' },
  avatar: { color: '#000000', text: 'A' },
}

const chip = (grant: number, component: 'user' | 'record' = 'user') => {
  const user = { id: 1, roles: ['ROLE_ADMIN'], resolvedPermissions: { forum_anzuUser_ui: grant } }
  useAuthStore().currentUsers.value.set('forum', user as unknown as AnzuUser)
  useAuthStore().currentUsersLoaded.value.set('forum', true)
  if (component === 'record') {
    return mount(ACachedChip, {
      props: { id: 7, route: 'user', displayTextPath: 'email', getCachedFn: () => cached as never },
      global: { plugins: [router] },
    }).find('.v-chip')
  }
  return mount(ACachedUserChip, {
    props: { id: 7, routeName: 'user', getCachedFn: () => cached as never },
    global: { plugins: [router] },
  }).find('.v-chip')
}

afterEach(() => useAuthStore().reset())

describe('ACachedUserChip', () => {
  it('links to the user only when their page may be opened', () => {
    expect(chip(Grant.Allow).classes()).toContain('v-chip--link')

    const refused = chip(Grant.Deny)
    expect(refused.classes()).not.toContain('v-chip--link')
    expect(refused.find('.v-icon').exists()).toBe(false)
  })
})

describe('ACachedChip', () => {
  it('links to the record only when its page may be opened', () => {
    expect(chip(Grant.Allow, 'record').classes()).toContain('v-chip--link')
    expect(chip(Grant.Deny, 'record').classes()).not.toContain('v-chip--link')
  })
})
