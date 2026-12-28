import { describe, expect, it } from 'vitest';

import {
  age,
  laneLabel,
  until,
} from '../../../../devtools/react/presentation/format';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('age', () => {
  it.each([
    [44 * SECOND, 'agora'],
    [45 * SECOND, 'há 1 min'],
    [59 * MINUTE, 'há 59 min'],
    [60 * MINUTE, 'há 1 h'],
    [47 * HOUR, 'há 47 h'],
    [48 * HOUR, 'há 2 d'],
  ])('describes %i ms ago as "%s"', (elapsed, text) => {
    expect(age(0, elapsed)).toBe(text);
  });

  it('treats a time in the future as now', () => {
    expect(age(5 * MINUTE, 0)).toBe('agora');
  });
});

describe('until', () => {
  it.each([
    [0, 'agora'],
    [-SECOND, 'agora'],
    [1, 'em 1 s'],
    [89 * SECOND, 'em 89 s'],
    [90 * SECOND, 'em 2 min'],
  ])('describes %i ms ahead as "%s"', (ahead, text) => {
    expect(until(ahead, 0)).toBe(text);
  });
});

describe('laneLabel', () => {
  it('names the single global lane in FIFO order', () => {
    expect(laneLabel(null, 'fifo')).toBe('Fila global');
  });

  it('names the default lane and keeps the others as declared', () => {
    expect(laneLabel(null, 'lanes')).toBe('Faixa padrão');
    expect(laneLabel('users:1', 'lanes')).toBe('users:1');
  });
});
