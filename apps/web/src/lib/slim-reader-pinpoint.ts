import { isAcceptedCurrentRelease } from './accepted-release-context';

export function shouldWarnMissingPinpoint(
  location: Pick<Location, 'hash' | 'search'>,
  accepted: string,
  ownsFragment: (id: string) => boolean,
): boolean {
  const requests = new URLSearchParams(location.search).getAll('release');
  if (requests.length > 1) return false;
  const requested = requests[0]?.trim();
  if (requested && !isAcceptedCurrentRelease(requested, accepted)) return false;
  let id: string;
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    return false;
  }
  return location.hash.startsWith('#') && /^subsec-[a-z0-9-]+$/i.test(id) && !ownsFragment(id);
}

export function enhanceCurrentPinpoint(): void {
  const body = document.getElementById('current-statute-body');
  if (!body) return;
  const accepted = document.querySelector<HTMLMetaElement>('meta[name="accepted-release"]')?.content ?? '';
  let notice: HTMLParagraphElement | undefined;
  const update = () => {
    const missing = shouldWarnMissingPinpoint(window.location, accepted, (id) => {
      const target = document.getElementById(id);
      return target !== null && body.contains(target);
    });
    if (!missing) {
      notice?.remove();
      notice = undefined;
      return;
    }
    if (notice) return;
    notice = document.createElement('p');
    notice.setAttribute('role', 'status');
    notice.dataset.pinpointGap = 'true';
    notice.dataset.currentEdition = '';
    notice.textContent = 'The requested subsection bookmark is unavailable in this reader. This does not mean the subsection is absent from the law. Check the official source linked on this page.';
    body.before(notice);
  };
  window.addEventListener('hashchange', update);
  update();
}
