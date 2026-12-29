import { describe, expect, it } from 'vitest';

import { formatTime } from '../../../../devtools/react/presentation/format';
import {
  comparisonText,
  storedLane,
} from '../../../../devtools/react/presentation/storage-text';

describe('comparisonText', () => {
  const at = formatTime(0);

  it('counts the records read when they match the queue', () => {
    expect(comparisonText(true, 1, 0)).toBe(
      `1 registro lido às ${at} · idênticos à fila em memória`,
    );
    expect(comparisonText(true, 3, 0)).toMatch(/^3 registros lidos/);
  });

  it('asks for a new read when the queue changed', () => {
    expect(comparisonText(false, 3, 0)).toBe(
      `A fila em memória mudou depois da leitura das ${at}. Leia de novo para comparar.`,
    );
  });
});

describe('storedLane', () => {
  it('shows the lane, the default lane or nothing in global FIFO', () => {
    expect(storedLane('user:7', 'lanes')).toBe('user:7');
    expect(storedLane(undefined, 'lanes')).toBe('Faixa padrão');
    expect(storedLane(undefined, 'fifo')).toBe('—');
  });
});
