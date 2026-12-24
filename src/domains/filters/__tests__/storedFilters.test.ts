import { beforeEach, describe, expect, it } from 'vitest'
import { anzuUserFilterStorageKey } from '@/domains/anzuUser/filter/anzuUserFilter'
import { permissionGroupFilterStorageKey } from '@/domains/permission/group/filter/permissionGroupFilter'
import { claimStoredFilters } from '@/domains/filters/utils/storedFilters'

const KEY = 'tableFilter_forum_post'

beforeEach(() => localStorage.clear())

describe('filters saved in a shared browser', () => {
  it('are removed when another user signs in, and nothing else is', () => {
    claimStoredFilters(1)
    localStorage.setItem(KEY, 'id=7~')
    localStorage.setItem('table_forum_post', '{"hidden":[]}')
    claimStoredFilters(2)

    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem('table_forum_post')).not.toBeNull()
  })

  it.each([anzuUserFilterStorageKey('forum'), permissionGroupFilterStorageKey('forum')])('%s is removed too', (key) => {
    claimStoredFilters(1)
    localStorage.setItem(key, 'email=a~')
    claimStoredFilters(2)

    expect(localStorage.getItem(key)).toBeNull()
  })

  it('stay for the same user after a sign-out', () => {
    claimStoredFilters('1')
    localStorage.setItem(KEY, 'id=7~')
    claimStoredFilters(1)

    expect(localStorage.getItem(KEY)).toBe('id=7~')
  })

  it('stay when saved before their owner was kept', () => {
    localStorage.setItem(KEY, 'id=7~')
    claimStoredFilters(1)

    expect(localStorage.getItem(KEY)).toBe('id=7~')
  })
})
