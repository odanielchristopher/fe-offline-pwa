import type React from 'react';

import { cn } from '@shared/lib/utils';

export function AppContainer({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn('flex-1 p-2', className)}>{children}</div>;
}
