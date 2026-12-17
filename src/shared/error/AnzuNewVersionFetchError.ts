import { AnzuError } from '@/shared/error/AnzuError'
export const isAnzuNewVersionFetchError = (error: unknown): error is AnzuNewVersionFetchError => {
  return error instanceof AnzuNewVersionFetchError
}

export class AnzuNewVersionFetchError extends AnzuError {
  private originalError: Error | null

  constructor(message = '', originalError: Error | null = null) {
    super(message, originalError ?? undefined)
    this.name = 'AnzuNewVersionFetchError'
    this.message = message
    this.originalError = originalError
  }
}
