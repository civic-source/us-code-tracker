import { describe, expect, it } from 'vitest';
import { createSearchRun } from '../lib/search-run';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('search result ownership', () => {
  it.each(['success', 'failure'] as const)('ignores late %s across query and edition changes', async outcome => {
    let selection = 'current:A';
    let result = '';
    let warning = '';
    let loading = true;
    const previous = createSearchRun(() => selection === 'current:A');
    const pending = deferred<string>();
    const settled = pending.promise
      .then(value => previous.publish(() => { result = value; }))
      .catch(() => previous.publish(() => { warning = 'old error'; result = ''; }))
      .finally(() => previous.publish(() => { loading = false; }));

    selection = 'retained:B';
    previous.dispose();
    const next = createSearchRun(() => selection === 'retained:B');
    next.publish(() => { result = 'B'; warning = 'retained warning'; });

    if (outcome === 'success') pending.resolve('A');
    else pending.reject(new Error('stale request'));
    await settled;
    expect({ result, warning, loading }).toEqual({ result: 'B', warning: 'retained warning', loading: true });
    next.publish(() => { loading = false; });
    expect(loading).toBe(false);
  });

  it('rejects cleared selection synchronously, before effect cleanup', () => {
    let query = 'A';
    const previous = createSearchRun(() => query === 'A');
    query = '';
    expect(previous.isCurrent()).toBe(false);
    previous.publish(() => { throw new Error('stale publication'); });
  });

  it('does not revive a disposed run when the same selection returns', () => {
    const previous = createSearchRun(() => true);
    previous.dispose();
    expect(previous.isCurrent()).toBe(false);
    previous.publish(() => { throw new Error('stale publication'); });
  });
});
