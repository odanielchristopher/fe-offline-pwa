import { describe, expect, it } from 'vitest';

import type { Command } from '@shared/offline';

import { projectSites } from './site-projection';

const site = (id: string) => ({ id, name: `Local ${id}`, address: 'Rua A' });

function creation(id: string, status: Command['status'] = 'pending'): Command {
  return {
    id: `c-${id}`,
    type: 'sites.create',
    payload: site(id),
    status,
    attempts: 0,
    createdAt: 1,
    sequence: 1,
  };
}

describe('projectSites', () => {
  it('lists the pending sites after those of the server', () => {
    const other = { ...creation('x'), type: 'inspections.create' };
    expect(
      projectSites(
        [site('1')],
        [other, creation('tmp-1'), creation('tmp-2', 'failed')],
      ),
    ).toEqual([
      site('1'),
      { ...site('tmp-1'), sync: 'pending' },
      { ...site('tmp-2'), sync: 'failed' },
    ]);
  });

  it('tells sites never downloaded from an empty list', () => {
    expect(projectSites(undefined, [])).toBeUndefined();
    expect(projectSites([], [])).toEqual([]);
    expect(projectSites(undefined, [creation('tmp-1')])).toHaveLength(1);
  });
});
