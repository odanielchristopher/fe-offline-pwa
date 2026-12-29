import { formatTime } from './format';

/** Result of comparing the stored records with the queue in memory. */
export function comparisonText(
  same: boolean,
  count: number,
  readAt: number,
): string {
  return same
    ? `${count} ${count === 1 ? 'registro lido' : 'registros lidos'} às ${formatTime(readAt)} · idênticos à fila em memória`
    : `A fila em memória mudou depois da leitura das ${formatTime(readAt)}. Leia de novo para comparar.`;
}

/** Lane cell of a stored record; global FIFO has no lanes. */
export function storedLane(
  lane: string | undefined,
  order: 'fifo' | 'lanes',
): string {
  return lane ?? (order === 'fifo' ? '—' : 'Faixa padrão');
}
