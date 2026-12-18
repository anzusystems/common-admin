import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import * as Sentry from '@sentry/vue'
import type { ErrorEvent } from '@sentry/vue'
import { createApp, defineComponent, h, onMounted } from 'vue'
import { installErrorText } from '@/shared/error/installErrorText'

const throwing = (message: string) =>
  defineComponent({
    setup() {
      onMounted(() => {
        throw new Error(message)
      })
      return () => h('div')
    },
  })

const afterSentry = createApp(throwing('after'))
const beforeSentry = createApp(throwing('before'))
const events: ErrorEvent[] = []
const reported = (message: string) =>
  events
    .map(({ exception }) => exception?.values?.[0])
    .filter((exception) => exception?.value === message)
    .map((exception) => exception?.mechanism)

beforeAll(() => {
  installErrorText(beforeSentry)
  Sentry.init({
    dsn: 'https://public@o0.ingest.sentry.io/0',
    defaultIntegrations: false,
    integrations: [Sentry.vueIntegration({ app: [afterSentry, beforeSentry] }), Sentry.globalHandlersIntegration()],
    sendClientReports: false,
    beforeSend: (event) => {
      events.push(event)
      return null
    },
  })
  installErrorText(afterSentry)
})
afterEach(() => {
  vi.restoreAllMocks()
})
afterAll(async () => {
  afterSentry.unmount()
  beforeSentry.unmount()
  await Sentry.close()
})

describe('installErrorText with Sentry', () => {
  it.each([
    { message: 'after', app: afterSentry, handled: false },
    { message: 'before', app: beforeSentry, handled: true },
  ])(
    'installed $message Sentry.init, Sentry reports the Vue error as handled: $handled, and the console gets text',
    async ({ message, app, handled }) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warn = vi.spyOn(console, 'warn')

      expect(() => app.mount(document.createElement('div'))).not.toThrow()

      await vi.waitFor(() => expect(reported(message)).toHaveLength(1))
      expect(reported(message)[0]).toMatchObject({ handled, type: 'auto.function.vue.error_handler' })
      expect(error.mock.calls).toEqual([
        ['Vue error (mounted hook):', expect.stringMatching(new RegExp(`^Error: ${message}\\n`))],
      ])
      expect(warn).not.toHaveBeenCalled()
    }
  )

  it('leaves Sentry and window.onerror the uncaught error and the rejection it cancels', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onerror = vi.fn()
    const onunhandledrejection = vi.fn()
    window.onerror = onerror
    window.onunhandledrejection = onunhandledrejection
    const prevented: boolean[] = []
    const observe = (event: Event) => prevented.push(event.defaultPrevented)
    window.addEventListener('error', observe)
    window.addEventListener('unhandledrejection', observe)

    setTimeout(() => {
      throw new Error('thrown')
    })
    void Promise.reject(new Error('rejected'))

    await vi.waitFor(() => expect([...reported('thrown'), ...reported('rejected')]).toHaveLength(2))
    window.onerror = null
    window.onunhandledrejection = null
    window.removeEventListener('error', observe)
    window.removeEventListener('unhandledrejection', observe)

    expect(prevented).toEqual([true, true])
    expect(reported('thrown')).toEqual([expect.objectContaining({ handled: false })])
    expect(reported('rejected')).toEqual([expect.objectContaining({ handled: false })])
    expect(onerror).toHaveBeenCalledWith(
      'Uncaught Error: thrown',
      expect.any(String),
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ message: 'thrown' })
    )
    expect(onunhandledrejection).toHaveBeenCalledWith(
      expect.objectContaining({ reason: expect.objectContaining({ message: 'rejected' }) })
    )
  })
})
