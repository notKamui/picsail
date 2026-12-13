import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDarkTheme } from '@/hooks/use-dark-theme'
import { isDarkTheme, setDarkTheme } from '@/lib/theme'

export function ThemeToggle() {
  const dark = useDarkTheme()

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
