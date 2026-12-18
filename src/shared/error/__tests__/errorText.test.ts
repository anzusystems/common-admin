import { describe, expect, it } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
import { AnzuApiAxiosError } from '@/shared/error/AnzuApiAxiosError'
import { errorText } from '@/shared/error/errorText'

const failedRequest = (status?: number) => {
  const config = { method: 'get', url: '/adm/v1/asset-licence/100000', headers: new AxiosHeaders() }
  const response = status ? { status, statusText: '', headers: {}, config, data: {} } : undefined
  return new AxiosError(
    status ? `Request failed with status code ${status}` : 'Network Error',
    status ? 'ERR_BAD_REQUEST' : 'ERR_NETWORK',
    config,
    undefined,
    response as never
  )
}

describe('errorText', () => {
  it('is the stack of an error, which starts with its name and message', () => {
    const text = errorText(new Error('boom'))

    expect(text).toMatch(/^Error: boom\n\s+at /)
  })

  it('names a class that sets its name after `super`', () => {
    expect(errorText(new AnzuApiAxiosError(failedRequest(401)))).toMatch(/^AnzuApiAxiosError: API request failed\n/)
  })

  it('follows the cause chain and tells the request and status of an axios error', () => {
    const text = errorText(new AnzuApiAxiosError(failedRequest(401)))
    const [mapped, cause] = text.split('\nCaused by: ')

    expect(mapped).not.toContain('request:')
    expect(cause).toMatch(/^AxiosError: Request failed with status code 401\n/)
    expect(cause).toContain('request: GET /adm/v1/asset-licence/100000, status 401')
  })

  it('says so when nothing answered', () => {
    expect(errorText(failedRequest())).toContain('request: GET /adm/v1/asset-licence/100000, no response')
  })

  it('puts the name and message before a stack without them, as Firefox and Safari write it', () => {
    const error = new TypeError('x is undefined')
    error.stack = 'load@https://admin.example/assets/index.js:1:2\n'

    expect(errorText(error)).toBe('TypeError: x is undefined\nload@https://admin.example/assets/index.js:1:2\n')
  })

  it('ends a cause chain that loops', () => {
    const first = new Error('first')
    const second = new Error('second', { cause: first })
    first.cause = second

    expect(
      errorText(first)
        .split('\nCaused by: ')
        .map((entry) => entry.split('\n')[0])
    ).toEqual(['Error: first', 'Error: second'])
  })

  it('keeps what it could read when a link of the chain cannot be read', () => {
    const unreadableCause = new Error('outer')
    Object.defineProperty(unreadableCause, 'cause', {
      get() {
        throw new Error('no cause')
      },
    })
    const unreadableStack = new Error('inner')
    Object.defineProperty(unreadableStack, 'stack', {
      get() {
        throw new Error('no stack')
      },
    })

    expect(errorText(unreadableCause)).toMatch(/^Error: outer\n[^]*[^\n]$/)
    expect(errorText(unreadableCause)).not.toContain('Caused by')
    expect(errorText(new Error('outer', { cause: unreadableStack }))).toMatch(/\nCaused by: \[object Error\]$/)
  })

  it('reads an error of another realm as an error', () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const ForeignError = (frame.contentWindow as unknown as { Error: ErrorConstructor }).Error

    expect(errorText(new ForeignError('from the frame'))).toMatch(/^Error: from the frame\n/)
    frame.remove()
  })

  it('writes a cause that is no error as a value', () => {
    expect(errorText(new Error('failed', { cause: { status: 'refused' } }))).toMatch(
      /\nCaused by: {"status":"refused"}$/
    )
  })

  it('writes other values as text, an object as JSON cut to a readable length', () => {
    expect(errorText('Incorrect URL/ID provided')).toBe('Incorrect URL/ID provided')
    expect(errorText(false)).toBe('false')
    expect(errorText(undefined)).toBe('undefined')
    expect(errorText(null)).toBe('null')
    expect(errorText({ status: 500 })).toBe('{"status":500}')
    expect(errorText({ data: 'x'.repeat(5000) })).toHaveLength(1001)
  })

  it('falls back to the type of a value it cannot convert', () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    const unreadable = new Error('hidden')
    Object.defineProperty(unreadable, 'stack', {
      get() {
        throw new Error('no stack')
      },
    })

    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()

    expect(errorText(loop)).toBe('[object Object]')
    expect(errorText(Object.create(null))).toBe('{}')
    expect(errorText(unreadable)).toBe('[object Error]')
    expect(errorText(proxy)).toBe('unreadable value')
    expect(errorText(new Error('outer', { cause: proxy }))).toMatch(/^Error: outer\n[^]*\nCaused by: unreadable value$/)
  })
})
