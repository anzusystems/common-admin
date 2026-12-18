import { describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { AxiosError, AxiosHeaders, type AxiosInstance } from 'axios'
import { useDamConfigState } from '@/domains/dam/config/composables/damConfigState'
import { useDamConfigStore } from '@/domains/dam/config/store/damConfigStore'

vi.mock('@/domains/dam/config/api/damConfigApi', () => ({
  fetchPubConfiguration: vi.fn(async () => ({ userAuthType: 'json_credentials' })),
  fetchConfiguration: vi.fn(async () => ({
    settings: {},
    colorSet: {},
    assetExternalProviders: {},
    distributionServices: {},
  })),
  fetchExtSystemConfiguration: vi.fn(),
}))

describe('useDamConfigState flags', () => {
  it('loading the private config leaves the public one loaded', async () => {
    setActivePinia(createPinia())
    const store = useDamConfigStore()
    const { loadDamPubConfig, loadDamPrvConfig } = useDamConfigState(() => ({}) as AxiosInstance)

    await loadDamPubConfig()
    expect(store.initialized.damPubConfig).toBe(true)

    await loadDamPrvConfig()
    expect(store.initialized.damPrvConfig).toBe(true)
    expect(store.initialized.damPubConfig).toBe(true)
  })
})

describe('a licence that fails to load', () => {
  it('is logged as text, not as the error object', async () => {
    setActivePinia(createPinia())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const config = { method: 'get', url: '/adm/v1/asset-licence/100000', headers: new AxiosHeaders() }
    const response = { status: 401, statusText: '', headers: {}, config, data: {} }
    const request = vi
      .fn()
      .mockRejectedValue(
        new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, undefined, response as never)
      )
    const { getOrLoadDamConfigExtSystemByLicence, getExtSystemByLicence } = useDamConfigState(
      () => ({ request }) as unknown as AxiosInstance
    )

    expect(await getOrLoadDamConfigExtSystemByLicence(100000)).toBeUndefined()
    expect(await getExtSystemByLicence(100000)).toBeNull()

    const logged = [
      'Error fetching asset licence for 100000:',
      expect.stringMatching(
        /^AnzuApiAxiosError: API request failed\n[\s\S]*request: GET \/adm\/v1\/asset-licence\/100000, status 401/
      ),
    ]
    expect(consoleError.mock.calls).toEqual([logged, logged])
  })
})
