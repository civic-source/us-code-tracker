/** Once superseded, a search run must not publish results or mutate its shard cache. */
export function createSearchRun(matchesSelection: () => boolean) {
  let disposed = false;
  const isCurrent = () => !disposed && matchesSelection();
  return {
    isCurrent,
    dispose: () => { disposed = true; },
    publish: (update: () => void) => {
      if (isCurrent()) update();
    },
  };
}
