import type { ReactNode } from 'react';

/** Centered title and text for a view with nothing to show. */
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="oq:px-6 oq:py-10 oq:text-center oq:text-muted">
      <p className="oq:mb-1 oq:font-semibold oq:text-text">{title}</p>
      <div>{children}</div>
    </div>
  );
}
