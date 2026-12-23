import { describe, expect, it } from 'vitest';

import { SerialOperations } from '../../shared/serial-operations';

describe('SerialOperations', () => {
  it('runs operations in call order, one at a time', async () => {
    const operations = new SerialOperations();
    const log: string[] = [];
    let release!: () => void;
    const first = operations.run(async () => {
      log.push('first:start');
      await new Promise<void>((resolve) => (release = resolve));
      log.push('first:end');
      return 1;
    });
    const second = operations.run(async () => {
      log.push('second');
      return 2;
    });

    await Promise.resolve();
    expect(log).toEqual(['first:start']);
    release();
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(log).toEqual(['first:start', 'first:end', 'second']);
  });

  it('keeps going after a failure, which only its caller sees', async () => {
    const operations = new SerialOperations();
    const failed = operations.run(async () => {
      throw new Error('broken');
    });
    const next = operations.run(async () => 'next');

    await expect(failed).rejects.toThrow('broken');
    await expect(next).resolves.toBe('next');
  });
});
