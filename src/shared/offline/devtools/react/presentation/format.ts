import type { CommandSubject } from '../../../commands/command';
import type { EngineInspection } from '../../../engine/inspection';
import type { StorageDurability } from '../../../storage/offline-storage';

export const DURABILITY: Record<StorageDurability, string> = {
  memory: 'memória',
  session: 'sessão',
  persistent: 'persistente',
};

const time = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

export const formatTime = (at: number) => time.format(at);
export const formatDateTime = (at: number) => dateTime.format(at);

/** "agora", "há 4 min", "há 2 h", "há 3 d". */
export function age(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'agora';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `há ${hours} h` : `há ${Math.round(hours / 24)} d`;
}

/** "em 12 s", "em 3 min" or "agora". */
export function until(at: number, now: number): string {
  const seconds = Math.ceil((at - now) / 1000);
  if (seconds <= 0) return 'agora';
  return seconds < 90 ? `em ${seconds} s` : `em ${Math.ceil(seconds / 60)} min`;
}

export function laneLabel(
  lane: string | null,
  order: EngineInspection['order'],
) {
  if (order === 'fifo') return 'Fila global';
  return lane ?? 'Faixa padrão';
}

/** A record, as shown everywhere in the panel: `site · tmp-1`. */
export const recordLabel = ({ entity, id }: CommandSubject) =>
  `${entity} · ${id}`;
