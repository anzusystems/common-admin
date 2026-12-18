import { afterEach, describe, expect, it, vi } from 'vitest'
import { type App, createApp, defineComponent, h, onMounted } from 'vue'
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

const unmounts: (() => void)[] = []
const mount = (app: App) => {
  const root = document.createElement('div')
  document.body.append(root)
  app.mount(root)
  unmounts.push(() => {
    app.unmount()
    root.remove()
  })
}
afterEach(() => {
  unmounts.splice(0).forEach((unmount) => unmount())
  vi.restoreAllMocks()
})

const consoleError = () => vi.spyOn(console, 'error').mockImplementation(() => {})
const uncaughtLines = (spy: ReturnType<typeof consoleError>) =>
  spy.mock.calls.flat().filter((value) => typeof value === 'string' && value.startsWith('Uncaught'))

const nextEvent = <T extends Event>(type: string) =>
  new Promise<T>((resolve) => {
    const listener = (event: Event) => {
      window.removeEventListener(type, listener)
      resolve(event as T)
    }
    window.addEventListener(type, listener)
  })

describe('installErrorText', () => {
  it('writes an error Vue has no handler for as text, without the component', () => {
    const error = consoleError()
    const warn = vi.spyOn(console, 'warn')
    const app = createApp(throwing('boom'))
    installErrorText(app)

    mount(app)

    expect(error.mock.calls).toEqual([['Vue error (mounted hook):', expect.stringMatching(/^Error: boom\n/)]])
    expect(warn).not.toHaveBeenCalled()
  })

  it('leaves an error to the handler the app had, and writes what that handler throws', () => {
    const error = consoleError()
    const handled = createApp(throwing('handled'))
    const own = vi.fn()
    handled.config.errorHandler = own
    installErrorText(handled)
    const rethrown = createApp(throwing('rethrown'))
    rethrown.config.errorHandler = (failure) => {
      throw failure
    }
    installErrorText(rethrown)

    mount(handled)
    mount(rethrown)

    expect(own).toHaveBeenCalledWith(expect.objectContaining({ message: 'handled' }), expect.anything(), 'mounted hook')
    expect(error.mock.calls).toEqual([['Vue error (mounted hook):', expect.stringMatching(/^Error: rethrown\n/)]])
  })

  it('does nothing when called again', () => {
    const error = consoleError()
    const app = createApp(throwing('boom'))
    installErrorText(app)
    installErrorText(app)
    installErrorText(createApp({}))

    mount(app)
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('thrown'), cancelable: true }))

    expect(error.mock.calls.filter(([first]) => first === 'Vue error (mounted hook):')).toHaveLength(1)
    expect(uncaughtLines(error)).toHaveLength(1)
  })

  it('writes an uncaught error as text instead of the browser', async () => {
    const error = consoleError()
    installErrorText(createApp({}))
    const event = nextEvent<ErrorEvent>('error')

    setTimeout(() => {
      throw new Error('thrown')
    })

    expect((await event).defaultPrevented).toBe(true)
    expect(uncaughtLines(error)).toEqual([expect.stringMatching(/^Uncaught Error: thrown\n/)])
  })

  it('writes an unhandled rejection as text instead of the browser', async () => {
    const error = consoleError()
    installErrorText(createApp({}))
    const event = nextEvent<PromiseRejectionEvent>('unhandledrejection')

    void Promise.reject(new Error('rejected'))

    expect((await event).defaultPrevented).toBe(true)
    expect(uncaughtLines(error)).toEqual([expect.stringMatching(/^Uncaught \(in promise\) Error: rejected\n/)])
  })

  it('leaves to the browser a value that is no object and an event an earlier listener cancelled', () => {
    const error = consoleError()
    installErrorText(createApp({}))
    const text = new ErrorEvent('error', { error: 'text', cancelable: true })
    const status = new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.resolve(),
      reason: 404,
      cancelable: true,
    })
    const cancelled = new ErrorEvent('error', { error: new Error('handled'), cancelable: true })
    cancelled.preventDefault()

    window.dispatchEvent(text)
    window.dispatchEvent(status)
    window.dispatchEvent(cancelled)

    expect(text.defaultPrevented).toBe(false)
    expect(status.defaultPrevented).toBe(false)
    expect(uncaughtLines(error)).toEqual([])
  })
})
