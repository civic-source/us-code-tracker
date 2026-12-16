# Private appendix candidate target registry (PL 119-154)

This roster describes the exact local appendix-only Astro rehearsal, not current-law release eligibility, acceptance, publication or proof of body fidelity. It records 698 independent OLRC owner identities, including 20 grouped fragments across two pages, 678 standalone owner pages, the separate Title 50A notice without an owner, and the appendix index: 682 physical HTML pages. It contains no source text, app routes, archive bytes, deployment receipt or release pointer.

```sh
python3 scripts/python/appendix_candidate_registry.py \
  --archive /path/to/pinned/olrc-publisher-all.zip \
  --registry scripts/appendix-rehearsal/pl-119-154.json \
  --registry-sha256 0709f9cbf5fc2fb34cae4b43928b64f33dfe8f9628117f53fb40f840b3fcd868
```

The command reuses the checked independent OLRC member inventory and rejects malformed routes and missing, extra or duplicated identities; it does not inspect a build. Pin the registry digest from independent reviewed bytes, never from the candidate being checked: a valid-looking same-title URL swap can only be detected using the reviewed target roster or a later independent owner-to-DOM check. The source inventory pins the complete archive SHA-256 `c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e`. The matching private appendix TAR (not repository content) was `200d905f886bb53b5a14f0d82f986a079ee3b41923fdb3fa529e0ffb17242837`; app and general site deployment remain out of scope. For a future edition recompute source inventory and independently check emitted targets before committing a new pin. Do not edit the old roster or route/role data to make a candidate pass.

The existing owner reconciler continues to handle producer body/held/notices verification. This registry does not replace its exact member, role, status, locator and body digest checks.
