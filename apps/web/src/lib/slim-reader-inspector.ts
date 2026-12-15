import type { ImplementingRegulation, SourceRefreshMeta } from '@civic-source/types';
import type { CaseAnnotation } from './types';
import { isAcceptedCurrentRelease } from './accepted-release-context';

interface InspectorAuthority {
  annotations?: CaseAnnotation[];
  regulations?: ImplementingRegulation[];
  annotationRefreshStatus?: SourceRefreshMeta;
  regulationRefreshStatus?: SourceRefreshMeta;
}

export function enhanceReaderInspector(): void {
  const requested = new URLSearchParams(window.location.search).get('release')?.trim();
  const accepted = document.querySelector<HTMLMetaElement>('meta[name="accepted-release"]')?.content;
  if (requested && (!accepted || !isAcceptedCurrentRelease(requested, accepted))) return;

  const details = document.querySelector<HTMLDetailsElement>('details[data-reader-inspector]');
  const slot = details?.querySelector<HTMLElement>('[data-inspector-panel]');
  const status = details?.querySelector<HTMLElement>('[data-inspector-status]');
  if (!details || !slot || !status) return;

  let started = false;
  const show = async () => {
    if (started) return;
    started = true;
    try {
      const { uscTitle, uscSection, authority, relationshipTag } = details.dataset;
      if (!uscTitle || !uscSection) throw new Error('Missing Inspector route coordinates');
      const [{ mount }, { default: Inspector }] = await Promise.all([
        import('svelte'),
        import('../components/StatuteInspector.svelte'),
      ]);
      const props: InspectorAuthority = authority ? JSON.parse(authority) as InspectorAuthority : {};
      mount(Inspector, {
        target: slot,
        props: {
          annotations: props.annotations,
          regulations: props.regulations,
          annotationRefreshStatus: props.annotationRefreshStatus,
          regulationRefreshStatus: props.regulationRefreshStatus,
          uscTitle, uscSection, sectionId: uscSection, embedded: true, relationshipTag,
        },
      });
      status.remove();
    } catch (error) {
      console.error('Could not start the Authority Inspector', error);
      status.textContent = 'Inspector unavailable. Use the official sources and references on this page.';
    }
  };

  const openFromFragment = () => {
    if (window.location.hash === '#statute-inspector') {
      details.open = true;
      void show();
    }
  };
  details.addEventListener('toggle', () => { if (details.open) void show(); });
  window.addEventListener('hashchange', openFromFragment);
  openFromFragment();
}
