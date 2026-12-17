import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { AxiosError, AxiosHeaders } from 'axios'
import { setApiErrorMessageResolver, useAlerts } from '@/domains/system/composables/alerts'
import { defineRecordSave } from '@/domains/system/composables/recordActions'
import { pushAlert } from '@/domains/system/composables/alertsQueue'
import { commonT } from '@/plugins/i18n'
import { AnzuApiAxiosError } from '@/shared/error/AnzuApiAxiosError'
import { AnzuApiCancelledError } from '@/shared/error/AnzuApiCancelledError'
import { AnzuApiForbiddenError } from '@/shared/error/AnzuApiForbiddenError'
import { AnzuApiValidationError } from '@/shared/error/AnzuApiValidationError'
import { AnzuFatalError } from '@/shared/error/AnzuFatalError'
import { AuthUnavailableError } from '@/shared/error/AuthUnavailableError'
import { SessionExpiredError } from '@/shared/error/SessionExpiredError'

// A refusal the admin's backend names in a body of its own was shown as the system error, also on the library's screens.

vi.mock('@/domains/system/composables/alertsQueue', () => ({ pushAlert: vi.fn() }))

const READ_ONLY_TEXT = 'The application is read-only for a while.'

const axiosError = (status: number, data: Record<string, unknown>) =>
  new AxiosError('Request failed with status code ' + status, 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  })

const readOnlyRefusal = () => new AnzuApiAxiosError(axiosError(503, { error: 'app_read_only_mode' }))

const validationError = () =>
  new AnzuApiValidationError(
    axiosError(422, { error: 'validation_failed', fields: { title: ['error_field_empty'] } }),
    'blog',
    'article'
  )

const readOnlyResolver = (error: unknown) =>
  error instanceof AnzuApiAxiosError && error.cause.response?.data?.error === 'app_read_only_mode'
    ? READ_ONLY_TEXT
    : undefined

const alertTexts = () => vi.mocked(pushAlert).mock.calls.map((call) => call[1])

beforeEach(() => {
  vi.mocked(pushAlert).mockClear()
})
afterEach(() => {
  setApiErrorMessageResolver(null)
  vi.restoreAllMocks()
})

describe('showErrorsDefault with an api error message resolver', () => {
  it("shows the resolver's text instead of the system error, until closed", () => {
    const resolver = vi.fn(readOnlyResolver)
    setApiErrorMessageResolver(resolver)
    const error = readOnlyRefusal()

    expect(useAlerts().showErrorsDefault(error)).toBe(true)
    expect(resolver).toHaveBeenCalledWith(error)
    expect(vi.mocked(pushAlert).mock.calls).toEqual([['error', READ_ONLY_TEXT, -1000]])
  })

  it('is asked before the forbidden error, the first of the default ones', () => {
    setApiErrorMessageResolver((error) => (error instanceof AnzuApiForbiddenError ? READ_ONLY_TEXT : undefined))

    const forbidden = new AnzuApiForbiddenError(axiosError(403, { error: 'blog_locked' }))

    expect(useAlerts().showErrorsDefault(forbidden)).toBe(true)
    expect(alertTexts()).toEqual([READ_ONLY_TEXT])
  })

  it('keeps the duration the caller asked for', () => {
    setApiErrorMessageResolver(readOnlyResolver)

    useAlerts().showErrorsDefault(readOnlyRefusal(), 5)
    expect(vi.mocked(pushAlert).mock.calls).toEqual([['error', READ_ONLY_TEXT, 5000]])
  })

  it('leaves an error it has no text for to the default handling: a validation error still lists its fields', () => {
    const { showErrorsDefault } = useAlerts()
    expect(showErrorsDefault(validationError())).toBe(true)
    const withoutResolver = vi.mocked(pushAlert).mock.calls.slice()
    expect(withoutResolver[0]![1]).toContain(commonT('common.alert.fixApiValidationErrors'))
    expect(withoutResolver[0]![1]).toContain('title: ')
    vi.mocked(pushAlert).mockClear()

    const resolver = vi.fn(readOnlyResolver)
    setApiErrorMessageResolver(resolver)
    expect(showErrorsDefault(validationError())).toBe(true)
    expect(resolver).toHaveBeenCalledOnce()
    expect(vi.mocked(pushAlert).mock.calls).toEqual(withoutResolver)
  })

  it('takes an empty text for no text', () => {
    setApiErrorMessageResolver(() => '')

    expect(useAlerts().showErrorsDefault(readOnlyRefusal())).toBe(true)
    expect(alertTexts()).toEqual([commonT('common.alert.unknownError')])
  })

  it('names an error that is no api error, which the default handling leaves unshown', () => {
    const { showErrorsDefault } = useAlerts()
    expect(showErrorsDefault(new TypeError('x is undefined'))).toBe(false)
    expect(pushAlert).not.toHaveBeenCalled()

    setApiErrorMessageResolver((error) => (error instanceof TypeError ? 'Something went wrong.' : undefined))
    expect(showErrorsDefault(new TypeError('x is undefined'))).toBe(true)
    expect(alertTexts()).toEqual(['Something went wrong.'])
  })

  it('is not asked for a cancelled request', () => {
    const resolver = vi.fn(() => READ_ONLY_TEXT)
    setApiErrorMessageResolver(resolver)

    expect(useAlerts().showErrorsDefault(new AnzuApiCancelledError(new Error('canceled')))).toBe(true)
    expect(resolver).not.toHaveBeenCalled()
    expect(pushAlert).not.toHaveBeenCalled()
  })

  it('is not asked for a request the end of the session stopped', () => {
    const resolver = vi.fn(() => READ_ONLY_TEXT)
    setApiErrorMessageResolver(resolver)

    expect(useAlerts().showErrorsDefault(new AnzuFatalError(new SessionExpiredError()))).toBe(true)
    expect(resolver).not.toHaveBeenCalled()
    expect(pushAlert).not.toHaveBeenCalled()
  })

  it('is not asked for a request an unavailable sign-in server stopped', () => {
    const resolver = vi.fn(() => READ_ONLY_TEXT)
    setApiErrorMessageResolver(resolver)

    expect(useAlerts().showErrorsDefault(new AnzuFatalError(new AuthUnavailableError(new Error('503'))))).toBe(true)
    expect(resolver).not.toHaveBeenCalled()
    expect(alertTexts()).toEqual([commonT('common.alert.authUnavailable')])
  })

  it('is removed by null', () => {
    const resolver = vi.fn(readOnlyResolver)
    setApiErrorMessageResolver(resolver)
    setApiErrorMessageResolver(null)

    expect(useAlerts().showErrorsDefault(readOnlyRefusal())).toBe(true)
    expect(resolver).not.toHaveBeenCalled()
    expect(alertTexts()).toEqual([commonT('common.alert.unknownError')])
  })

  it('that throws does not cost the user the alert: the default one shows and the failure is logged', () => {
    const failure = new Error('resolver bug')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    setApiErrorMessageResolver(() => {
      throw failure
    })

    expect(useAlerts().showErrorsDefault(readOnlyRefusal())).toBe(true)
    expect(alertTexts()).toEqual([commonT('common.alert.unknownError')])
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/^Error: resolver bug\n/))
  })

  it("serves the library's own callers too, also those set up before it was registered", async () => {
    const save = defineRecordSave(ref(false), ref({ $touch: () => {}, $invalid: false }), async () => {
      throw readOnlyRefusal()
    })
    setApiErrorMessageResolver(readOnlyResolver)

    await save()
    expect(alertTexts()).toEqual([READ_ONLY_TEXT])
  })
})
