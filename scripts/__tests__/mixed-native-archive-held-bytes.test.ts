import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const check = String.raw`import hashlib,io,json,runpy,sys,tarfile,tempfile
from pathlib import Path,PurePosixPath
mod=runpy.run_path(sys.argv[1])
verify=mod["_scan_bound_mixed_archive"]
wire=lambda x:json.dumps(x,separators=(",",":"),ensure_ascii=False).encode()
sha=lambda x:hashlib.sha256(x).hexdigest()
pin=lambda b:dict(bytes=len(b),sha256=sha(b))
page="statute/title-99/chapter-1/section-1/index.html"
search="index/en_123.pf_index"
html={page:b"<p>fixture</p>"}
assets={"pagefind-entry.json":b'{}',"wasm.en.pagefind":b"synthetic-not-wasm",
    "pagefind.en_ab.pf_meta":b"meta","fragment/en_1.pf_fragment":b"fragment",search:b"abc"}
def check_roster():
 rows=[dict(name=k,**pin(assets[k])) for k in sorted(assets)]
 head=wire(rows)
 return len(head).to_bytes(4,"big")+head+b"".join(assets[k] for k in sorted(assets))
def reject(work,why):
 try:work()
 except ValueError as e:
  if str(e)==why:return
  raise
 raise AssertionError("expected rejection: "+why)
def compose(p,leaves,kind=None):
 dirs={d.as_posix() for k in leaves for d in PurePosixPath(k).parents}
 with tarfile.open(p,"w",format=tarfile.GNU_FORMAT) as t:
  for d in sorted(dirs):
   i=tarfile.TarInfo(d);i.type=tarfile.DIRTYPE;t.addfile(i)
  for k,v in sorted(leaves.items()):
   i=tarfile.TarInfo(k)
   if k==kind:
    i.type=tarfile.SYMTYPE;i.linkname="redirected";t.addfile(i)
   else:
    i.size=len(v);t.addfile(i,io.BytesIO(v))
def generation_negative():
 physical=dict(capsuleSha256="fae904042a90c80149b05e223cd2ff2cee1a9be30b5d1c1443f74962fc9a1837",
  edition="pl-119-162not155",installationSha256="69b198f4e9d10f2abdbdc7bd8babc7c5937d368f87036b55d330dbfe7edbacfa",
  pages={p:pin(b) for p,b in html.items()},profile="private-ch2-current-positive-physical-readback/v1",
  routeSha256="c475d89488218304e0443a62390b7c3bc38d348e253a355ff7cbe19973845907")
 urls=[mod["BASE"]+owner for owner in mod["OWNERS"]]
 native=dict(evidenceScope="private-current-ch2-fresh-static-native-fixture-only",version="1.5.2",nativeUrls=urls,
  queries=dict(operative201=[urls[0]],operative207=[urls[6]],excludedCredit201=[],excludedTitle42=[]),
  assetManifest={k:pin(v) for k,v in assets.items()},loaded=sorted(assets),requests=len(assets),
  freshPageBytes=physical["pages"],physicalReceiptSha256=sha(wire(physical)),candidateOnly=True,releaseEligible=False)
 args=dict(physical_raw=wire(physical),native_raw=wire(native),physical_pin=sha(wire(physical)),native_pin=sha(wire(native)))
 current=dict(schema=mod["CH2_SCHEMA"],html=physical["pages"],assets=native["assetManifest"],
  nativeUrls=urls,physicalReceiptSha256=args["physical_pin"],nativeResultSha256=args["native_pin"])
 mod["bind_prior_reports"](current,**args)
 other={**native,"assetManifest":{**native["assetManifest"],search:pin(b"xyz")}}
 # Even coherent new native report and unchanged owner URLs cannot use the old detached pin.
 reject(lambda:mod["bind_prior_reports"](current,**{**args,"native_raw":wire(other)}),"unbound prior native result")
 # Even a separately valid native pin cannot be joined with old proof/old asset map.
 reject(lambda:mod["bind_prior_reports"]({**current,"nativeResultSha256":sha(wire(other))},
   **{**args,"native_raw":wire(other),"native_pin":sha(wire(other))}),"native report does not bind exact pages and assets")
def run():
 pages={k:pin(b) for k,b in html.items()}; af={k:pin(b) for k,b in assets.items()}
 leaves={**html,**{"pagefind/"+k:b for k,b in assets.items()}}
 with tempfile.TemporaryDirectory(prefix="mixed-held-archive-ci-") as tmp:
  f=Path(tmp)/"candidate.tar"
  def check():return verify(f,pages,af,capture_assets=True)
  compose(f,leaves)
  stream,meter,packet=check()
  assert packet==check_roster() and meter["regularFiles"]==6 and meter["statuteFiles"]==1
  assert verify(f,pages,af,capture_assets=False)[2] is None
  extra="statute/title-99/chapter-1/section-2/index.html"
  cases=[
    ({**leaves,"pagefind/"+search:b"xyz"},None,"mixed TAR leaf digest mismatch"),
    ({k:v for k,v in leaves.items() if k!="pagefind/"+search},None,"incomplete mixed TAR roster"),
    ({**leaves,"statute/title-99/chapter-1/section-1/extra.html":b"x"},None,"unexpected mixed TAR file or width"),
    ({**leaves,"statute/title-99/chapter-1/section-1/./index.html":html[page]},None,"unsafe archive path: 'statute/title-99/chapter-1/section-1/./index.html'"),
    (leaves,page,"unsupported Pages metering TAR header"),
  ]
  for data,kind,why in cases:
   compose(f,data,kind)
   reject(check,why)
 generation_negative()
 print("held scanner bound exact synthetic HTML and native bytes; seven negatives")
run()
`;

it('binds held archive native payload bytes to the separately checked generation, without indexing', () => {
  const scanner = fileURLToPath(new URL('./mixed_native_tar_verifier.py', import.meta.url));
  const r = spawnSync('python3', ['-I', '-B', '-c', check, scanner], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 8192,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' },
  });
  if (r.error) throw r.error;
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toBe('');
  expect(r.stdout).toBe('held scanner bound exact synthetic HTML and native bytes; seven negatives\n');
});
