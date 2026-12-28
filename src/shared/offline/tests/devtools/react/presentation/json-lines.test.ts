import { describe, expect, it } from 'vitest';

import { jsonLines } from '../../../../devtools/react/presentation/json-lines';

const MUTED = 'oq:text-muted';
const KEY = 'oq:text-mint';

describe('jsonLines', () => {
  it('colors keys and each kind of value', () => {
    const lines = jsonLines({ name: 'Ana', age: 3, active: true, note: null });

    expect(lines[0]).toEqual([{ text: '{', className: MUTED }]);
    expect(lines[1]).toEqual([
      { text: '  ', className: '' },
      { text: '"name"', className: KEY },
      { text: ': ', className: MUTED },
      { text: '"Ana"', className: 'oq:text-[#F5C2E7]' },
      { text: ',', className: MUTED },
    ]);
    expect(lines[2][3]).toEqual({ text: '3', className: 'oq:text-[#93C5FD]' });
    expect(lines[3][3]).toEqual({ text: 'true', className: 'oq:text-paused' });
    expect(lines[4][3]).toEqual({ text: 'null', className: 'oq:text-paused' });
    expect(lines[4][4]).toEqual({ text: '', className: MUTED });
    expect(lines[5]).toEqual([{ text: '}', className: MUTED }]);
  });

  it('shows undefined as plain text', () => {
    expect(jsonLines(undefined)).toEqual([
      [{ text: 'undefined', className: MUTED }],
    ]);
  });
});
