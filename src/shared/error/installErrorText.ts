import type { App } from 'vue'
import { errorText } from '@/shared/error/errorText'

const isObject = (value: unknown): value is object =>
  (typeof value === 'object' && value !== null) || typeof value === 'function'

const writeUncaught = (event: Event, prefix: string, value: unknown) => {
  if (event.defaultPrevented || !isObject(value)) return
  // Cancelled, the browser does not keep the exception.
  event.preventDefault()
  console.error(prefix + errorText(value))
}
const onError = (event: ErrorEvent) => writeUncaught(event, 'Uncaught ', event.error)
const onUnhandledRejection = (event: PromiseRejectionEvent) =>
  writeUncaught(event, 'Uncaught (in promise) ', event.reason)

/**
 * Writes errors from components, uncaught errors and unhandled rejections to the console as text, so they do not keep
 * their page in memory. Call it right after `Sentry.init`.
 */
export const installErrorText = (app: App): void => {
  const previous = app.config.errorHandler
  app.config.errorHandler = (error, instance, info) => {
    let unhandled = error
    if (previous) {
      // Sentry's handler rethrows when it wraps none.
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
