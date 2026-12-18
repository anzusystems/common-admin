import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { AxiosInstance } from 'axios'
import { defineUserSystemDescriptor } from '@/domains/anzuUser/composables/userSystemDescriptor'
import { useUserSystemProbe } from '@/domains/anzuUser/composables/userSystemProbe'
import { UserSystemPresence } from '@/domains/anzuUser/utils/userSystemState'
import { defaultApiErrorLogger, mapApiError, report, setApiErrorLogger } from '@/domains/api/utils/apiErrors'
import { AuthUnavailableError } from '@/shared/error/AuthUnavailableError'
import { SessionExpiredError } from '@/shared/error/SessionExpiredError'

const notFound = () =>
  Object.assign(new Error('failed'), {
    isAxiosError: true,
    config: { url: '/adm/v1/anzu-user/42' },
    response: { status: 404, data: {} },
  })

afterEach(() => {
  setApiErrorLogger(defaultApiErrorLogger)
  vi.restoreAllMocks()
})

describe('default api error logger and the user probe', () => {
  it('does not write an "Api error" for an absent account, which is the probe\'s answer', async () => {
    setActivePinia(createPinia())
    setApiErrorLogger(defaultApiErrorLogger)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const request = vi.fn().mockRejectedValue(notFound())
    const probe = useUserSystemProbe({
      descriptor: defineUserSystemDescriptor({
        system: 'weather',
        client: () => ({ request }) as unknown as AxiosInstance,
        entity: 'anzuUser',
        isEnabled: () => true,
        requiredMetadata: false,
        idInput: true,
        endpoints: {
          anzuUser: { get: '/adm/v1/anzu-user/:id', put: '/adm/v1/anzu-user/:id', post: '/adm/v1/anzu-user' },
          base: { get: '/adm/users/:id', put: '/adm/users/:id', patch: '/adm/users/:id', post: '/adm/users' },
          permissionGroup: '/adm/v1/permission-group',
          currentUser: '/adm/v1/anzu-user/current',
          list: '/adm/v1/anzu-user',
          probe: 'anzuUser',
        },
      }),
    })
    await probe.probe(42)

    expect(probe.axes.value.presence).toBe(UserSystemPresence.Absent)
    expect(consoleError.mock.calls.filter(([m]) => String(m).startsWith('Api error'))).toEqual([])
  })

  it('writes the url and the error as text, not the error object', () => {
    setApiErrorLogger(defaultApiErrorLogger)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const context = { system: 'dam', entity: 'assetLicence', url: 'https://dam.example/adm/v1/asset-licence/100000' }
    const failure = Object.assign(new Error('Request failed with status code 500'), {
      isAxiosError: true,
      config: { method: 'get', url: '/adm/v1/asset-licence/100000' },
      response: { status: 500, data: {} },
    })

    report(mapApiError(failure, context), context)

    expect(consoleError).toHaveBeenCalledOnce()
    const [prefix, text] = consoleError.mock.calls[0]!
    expect(prefix).toBe('Api error: https://dam.example/adm/v1/asset-licence/100000')
    expect(text).toBeTypeOf('string')
    expect(text).toMatch(/^AnzuApiAxiosError: API request failed\n/)
    expect(text).toContain('Caused by: Error: Request failed with status code 500')
    expect(text).toContain('request: GET /adm/v1/asset-licence/100000, status 500')
  })

  it('does not write an "Api error" for a request the refresh stopped because the session is gone', () => {
    setApiErrorLogger(defaultApiErrorLogger)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const context = { system: 'blog', entity: 'x', url: '/adm/v1/x' }

    report(mapApiError(new SessionExpiredError(), context), context)
    expect(consoleError.mock.calls.filter(([m]) => String(m).startsWith('Api error'))).toEqual([])

    report(mapApiError(new AuthUnavailableError(new Error('503')), context), context)
    expect(consoleError.mock.calls.filter(([m]) => String(m).startsWith('Api error'))).toHaveLength(1)
  })
})
