interface AuthorityOwner {
  data: { usc_title: string | number; usc_section: string };
}

const citationKey = ({ data }: AuthorityOwner): string =>
  `title-${data.usc_title}/section-${data.usc_section}`.toLowerCase();

/** A citation-only sidecar can be used only when the accepted corpus gives it one owner. */
export function indexAuthorityOwners(entries: Iterable<AuthorityOwner>): ReadonlyMap<string, AuthorityOwner | null> {
  const owners = new Map<string, AuthorityOwner | null>();
  for (const entry of entries) {
    const key = citationKey(entry);
    owners.set(key, owners.has(key) ? null : entry);
  }
  return owners;
}

export function ownedAuthorityKey(owners: ReadonlyMap<string, AuthorityOwner | null>, entry: AuthorityOwner): string | null {
  const key = citationKey(entry);
  return owners.get(key) === entry ? key : null;
}
