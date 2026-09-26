import { type VariantProps } from 'class-variance-authority';
import { Moon, Sun } from 'lucide-react';

import { Button, buttonVariants } from '@shared/components/ui/button';
import { useTheme } from '@shared/hooks/use-theme';
import { cn } from '@shared/lib/utils';

type ThemeSwitcherProps = {
  className?: string;
};

export function ThemeSwitcher({
  className,
  variant = 'link',
  size = 'icon',
}: ThemeSwitcherProps & VariantProps<typeof buttonVariants>) {
  const { setTheme, theme } = useTheme();

  function handleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn('rounded-md', className)}
      onClick={handleTheme}
    >
      <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
      <span className="sr-only">Toggle theme</span>
    </Button>
  );
}
