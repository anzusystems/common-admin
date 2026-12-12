import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import type { AxiosInstance } from 'axios'
import { useApiRequest } from '@/domains/api/composables/useApiRequest'
import { defaultApiErrorLogger, setApiErrorLogger } from '@/domains/api/utils/apiErrors'
import { AnzuApiCancelledError } from '@/shared/error/AnzuApiCancelledError'
import { AnzuApiTimeoutError, axiosErrorIsTimeout } from '@/shared/error/AnzuApiTimeoutError'

// #88055 B-8: a request Firefox aborts on reload (`ECONNABORTED`, "Request aborted") reached Sentry as a timeout.

const config = { url: '/test', timeout: 30_000 } as never
const abortedByBrowser = () => new axios.AxiosError('Request aborted', axios.AxiosError.ECONNABORTED, config)
const timedOut = () => new axios.AxiosError('timeout of 30000ms exceeded', axios.AxiosError.ECONNABORTED, config)
const timedOutClarified = () => new axios.AxiosError('timeout of 30000ms exceeded', axios.AxiosError.ETIMEDOUT, config)

const buildApi = (error: Error) =>
  useApiRequest<Record<string, unknown>>({
    client: () => ({ request: vi.fn().mockRejectedValue(error) }) as unknown as AxiosInstance,
    method: 'get',
    system: 'test',
    entity: 'test',
    urlTemplate: '/test',
  })

describe('a request the browser aborted', () => {
  const logged = vi.fn()

  beforeEach(() => {
    logged.mockReset()
    setApiErrorLogger(logged)
  })

  afterEach(() => {
    setApiErrorLogger(defaultApiErrorLogger)
  })

  it('is not a timeout', () => {
    expect(axiosErrorIsTimeout(abortedByBrowser())).toBe(false)
  })

  it('arrives as a stopped request, which nothing reports', async () => {
    const rejected = buildApi(abortedByBrowser()).execute()

    await expect(rejected).rejects.toBeInstanceOf(AnzuApiCancelledError)
    await expect(rejected).rejects.not.toBeInstanceOf(AnzuApiTimeoutError)
    expect(logged).not.toHaveBeenCalled()
  })

  it.each([
    ['ECONNABORTED', timedOut],
    ['ETIMEDOUT', timedOutClarified],
  ])('leaves a real timeout (%s) a timeout', async (_, error) => {
    expect(axiosErrorIsTimeout(error())).toBe(true)
    await expect(buildApi(error()).execute()).rejects.toBeInstanceOf(AnzuApiTimeoutError)
  })
})
