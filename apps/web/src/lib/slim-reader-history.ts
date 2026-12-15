import { isAcceptedCurrentRelease } from './accepted-release-context';

export function enhanceRequestedEdition(): void {
  const root = document.documentElement;
  const request = new URLSearchParams(window.location.search).get('release')?.trim();
  if (!request) return;

  const slot = document.querySelector<HTMLElement>('[data-historical-slot]');
  if (!slot) return;
  const { uscTitle, uscSection, currentRelease, acceptedDataTag } = slot.dataset;
  if (acceptedDataTag && isAcceptedCurrentRelease(request, acceptedDataTag)) {
    delete root.dataset.historicalRequest;
    return;
  }

  const pending = slot.querySelector<HTMLElement>('[data-history-pending]');
  void (async () => {
    try {
      if (!uscTitle || !uscSection || !currentRelease || !acceptedDataTag) throw new Error('Incomplete edition metadata');
      const [{ mount }, { default: HistoricalReleaseViewer }] = await Promise.all([
        import('svelte'),
        import('../components/HistoricalReleaseViewer.svelte'),
      ]);
      mount(HistoricalReleaseViewer, {
        target: slot,
        props: { uscTitle, uscSection, currentRelease, acceptedDataTag },
      });
      pending?.remove();
    } catch (error) {
      console.error('Historical reader did not start', error);
      if (pending) pending.textContent = 'The requested edition could not load. Current text is not shown as a substitute. Open the official editions below.';
    }
  })();
}
