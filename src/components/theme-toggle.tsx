import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { isDarkTheme, setDarkTheme, subscribeToTheme } from '@/lib/theme'

const getServerSnapshot = () => false

export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeToTheme, isDarkTheme, getServerSnapshot)

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      aria-label="Toggle dark mode"
      aria-pressed={dark}
      title="Toggle dark mode"
      onClick={() => setDarkTheme(!isDarkTheme())}
    >
      <Moon className="size-5 dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-5 dark:block" aria-hidden="true" />
    </Button>
  )
}
