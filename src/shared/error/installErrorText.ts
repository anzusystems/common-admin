import type { App } from 'vue'
import { errorText } from '@/shared/error/errorText'

const isObject = (value: unknown): value is object =>
  (typeof value === 'object' && value !== null) || typeof value === 'function'

const writeUncaught = (event: Event, prefix: string, value: unknown) => {
  if (event.defaultPrevented || !isObject(value)) return
  // The browser neither writes a cancelled one to the console nor keeps its exception.
  event.preventDefault()
  console.error(prefix + errorText(value))
}
const onError = (event: ErrorEvent) => writeUncaught(event, 'Uncaught ', event.error)
const onUnhandledRejection = (event: PromiseRejectionEvent) =>
  writeUncaught(event, 'Uncaught (in promise) ', event.reason)

/**
 * Writes errors from the app's components, uncaught errors and unhandled rejections to the console as text
 * (`errorText`): the browser keeps console objects for the life of the tab, and an error keeps the page it failed on.
 * Call it once, right after `Sentry.init`: it wraps the error handler Sentry set on the app, which still reports these
 * errors as unhandled. Calling it again changes nothing.
 */
export const installErrorText = (app: App): void => {
  const previous = app.config.errorHandler
  app.config.errorHandler = (error, instance, info) => {
    let unhandled = error
    if (previous) {
      // Vue logs only what a handler throws, and Sentry's throws the error again when it wraps no handler.
      try {
        previous(error, instance, info)
        return
      } catch (thrown) {
        unhandled = thrown
      }
    }
    console.error(`Vue error (${info}):`, errorText(unhandled))
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onUnhandledRejection)
}
