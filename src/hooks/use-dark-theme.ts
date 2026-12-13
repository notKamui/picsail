import { useSyncExternalStore } from 'react'
import { isDarkTheme, subscribeToTheme } from '@/lib/theme'

const getServerSnapshot = () => false

export function useDarkTheme() {
  return useSyncExternalStore(subscribeToTheme, isDarkTheme, getServerSnapshot)
}
