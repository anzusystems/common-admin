import { describe, expect, it } from 'vitest'
import { isLogId } from '@/domains/log/composables/logActions'

// A part of an id reached the API, which answered 500 (#88245 R-20).
describe('isLogId', () => {
  it('takes a whole id only', () => {
    expect(isLogId('65a1b2c3d4e5f60718293a4b')).toBe(true)
    expect(isLogId('65a1b2')).toBe(false)
    expect(isLogId('65a1b2c3d4e5f60718293a4z')).toBe(false)
    expect(isLogId(12)).toBe(false)
  })
})
