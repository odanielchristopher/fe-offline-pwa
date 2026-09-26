import type React from 'react';

import { cn } from '@shared/lib/utils';

function Badge({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex items-center rounded-full border border-primary/15 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary',
        className,
      )}
      {...props}
    />
  );
}

export { Badge };
