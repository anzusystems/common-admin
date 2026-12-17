import axios from 'axios'

const MAX_CHAIN = 5
const MAX_VALUE_LENGTH = 1000

// Also an error of another realm (an iframe), which `instanceof` misses.
const isError = (value: unknown): value is Error =>
  value instanceof Error || Object.prototype.toString.call(value) === '[object Error]'

const valueText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null) {
    try {
      const json: string | undefined = JSON.stringify(value)
      if (json === undefined) return String(value)
      // Copied: a slice keeps the whole JSON alive.
      return json.length > MAX_VALUE_LENGTH ? [...json.slice(0, MAX_VALUE_LENGTH), '…'].join('') : json
    } catch {
      // A cycle or a getter that throws: the plain conversion below.
    }
  }
  return String(value)
}

const errorEntry = (error: Error): string => {
  const head = String(error)
  const stack = typeof error.stack === 'string' ? error.stack : ''
  // Firefox and Safari leave the name and message out of the stack.
  let text = stack.startsWith(head) ? stack : [head, stack].filter(Boolean).join('\n')
  if (axios.isAxiosError(error)) {
    const request = [String(error.config?.method ?? '').toUpperCase(), error.config?.url].filter(Boolean).join(' ')
    const status = error.response ? `status ${error.response.status}` : 'no response'
    text += `\n    request: ${request || 'unknown'}, ${status}`
  }
  return text
}

const entryText = (value: unknown): string => {
  try {
    return isError(value) ? errorEntry(value) : valueText(value)
  } catch {
    try {
      return Object.prototype.toString.call(value)
    } catch {
      return 'unreadable value'
    }
  }
}

/**
 * An error as text for `console.*`: the stack, the request of an axios error, and the `cause` chain.
 * The console keeps its arguments for the life of the tab, also with DevTools closed, and so does Sentry's console
 * breadcrumb. An error object kept there holds its request, its signal and the closures of its stack, and through
 * them the page it failed on, long after the user left it. A string holds nothing.
 */
export const errorText = (error: unknown): string => {
  const entries: string[] = []
  const seen = new Set<unknown>()
  let current: unknown = error
  do {
    seen.add(current)
    entries.push(entryText(current))
    try {
      current = isError(current) ? current.cause : undefined
    } catch {
      current = undefined
    }
  } while (current !== undefined && current !== null && !seen.has(current) && entries.length < MAX_CHAIN)
  return entries.join('\nCaused by: ')
}
