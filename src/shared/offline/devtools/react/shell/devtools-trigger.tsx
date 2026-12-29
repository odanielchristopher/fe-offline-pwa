import type { CSSProperties, Ref } from 'react';

import { Logo } from '../icons';

import type { DevToolsPosition } from './offline-devtools';

type Props = {
  ref: Ref<HTMLButtonElement>;
  position: DevToolsPosition;
  offset: number;
  count: number;
  failures: number;
  paused: boolean;
  onOpen: () => void;
};

/** Floating button with the queue size and the most urgent badge. */
export function DevToolsTrigger({
  ref,
  position,
  offset,
  count,
  failures,
  paused,
  onOpen,
}: Props) {
  const [vertical, horizontal] = position.split('-') as [
    'top' | 'bottom',
    'left' | 'right',
  ];
  const place: CSSProperties = { [vertical]: offset, [horizontal]: offset };

  return (
    <button
      ref={ref}
      type="button"
      style={place}
      aria-label={`Offline Query DevTools: ${count} ${count === 1 ? 'comando' : 'comandos'} na fila${failures ? `, ${failures} com falha` : ''}${paused ? ', envios pausados' : ''}`}
      onClick={onOpen}
      className="oq:fixed oq:z-[2147483000] oq:flex oq:h-11 oq:items-center oq:gap-2.5 oq:rounded-full oq:border oq:border-line oq:bg-bg oq:pr-3.5 oq:pl-2 oq:text-text oq:shadow-[0_8px_24px_rgb(15_18_24/0.25)] oq:max-[479px]:pr-3"
    >
      <Logo />
      <span className="oq:text-[13px] oq:font-semibold">{count}</span>
      {failures > 0 ? (
        <span className="oq:flex oq:items-center oq:gap-1.5 oq:text-xs oq:text-failed oq:max-[479px]:hidden">
          <span className="oq:size-2 oq:rounded-full oq:bg-failed" />
          {failures} {failures === 1 ? 'falha' : 'falhas'}
        </span>
      ) : paused ? (
        <span className="oq:flex oq:items-center oq:gap-1.5 oq:text-xs oq:text-paused oq:max-[479px]:hidden">
          <span className="oq:size-2 oq:rounded-full oq:bg-paused" />
          pausado
        </span>
      ) : null}
    </button>
  );
}
