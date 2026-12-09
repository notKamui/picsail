import { CancelledError } from '@tanstack/react-query'

export async function preloadQuery(promise: Promise<unknown>, errorMessage: string) {
  try {
    await promise
  } catch (error) {
    if (!(error instanceof CancelledError)) console.error(errorMessage, error)
  }
}
