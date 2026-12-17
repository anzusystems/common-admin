import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as Sentry from '@sentry/vue'
import type { ErrorEvent } from '@sentry/vue'
import { useSentry } from '@/domains/system/composables/sentry'

// Sentry's console breadcrumb keeps the arguments of the last hundred console calls, as the console itself does:
// an error object there would keep the page it failed on (#86413).
const events: ErrorEvent[] = []
beforeAll(() => {
  Sentry.init({
    dsn: 'https://public@o0.ingest.sentry.io/0',
    defaultIntegrations: false,
    integrations: [Sentry.consoleIntegration()],
    sendClientReports: false,
    beforeSend: (event) => {
      events.push(event)
      return null
    },
  })
})
afterAll(async () => {
  await Sentry.close()
})

describe('useSentry().logError', () => {
  it('writes the error to the console and its breadcrumb as text, and reports the error itself', async () => {
    const consoleError = vi.spyOn(console, 'error')
    const error = new Error('boom')

    useSentry('test').logError(error)

    expect(consoleError).toHaveBeenCalledWith('[test]', expect.stringMatching(/^Error: boom\n/))
    const breadcrumb = Sentry.getIsolationScope()
      .getScopeData()
      .breadcrumbs.findLast((crumb) => crumb.category === 'console')
    expect(breadcrumb?.data?.arguments).toEqual(['[test]', expect.stringMatching(/^Error: boom\n/)])

    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]!.exception?.values?.[0]?.value).toBe('boom')
    expect(events[0]!.tags).toMatchObject({ component: 'test' })
  })
})
