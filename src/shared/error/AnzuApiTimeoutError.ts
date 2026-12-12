import { axiosErrorIsAbortedByBrowser } from '@/shared/error/AnzuApiCancelledError'
import { AnzuError } from '@/shared/error/AnzuError'
import axios from 'axios'

export const isAnzuApiTimeoutError = (error: any): error is AnzuApiTimeoutError => {
  return error instanceof AnzuApiTimeoutError
}

export const axiosErrorIsTimeout = (error: Error) => {
  return (
    axios.isAxiosError(error) &&
    // `ECONNABORTED` is also the code of a request the browser stopped.
    !axiosErrorIsAbortedByBrowser(error) &&
    (error.code === 'ECONNABORTED' ||
      error.message.includes('timeout') ||
      (error.cause instanceof Error && error.cause.message.includes('timeout')))
  )
}

/**
 * Custom error class for timeout error
 */
export class AnzuApiTimeoutError extends AnzuError {
  constructor(cause: Error | undefined = undefined) {
    super('API request timed out')
    this.name = 'AnzuApiTimeoutError'
    this.cause = cause
  }
}
