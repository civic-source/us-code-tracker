"""Opt-in issuer for one reviewed PL 119-154 two-owner grouped receipt."""
import argparse
import json
import runpy
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as E
from xml.parsers import expat
from private_grouped_repeal import U, J, need, group, CheckedXml, MAX_BYTES

# Fixed sibling module only, never a caller-supplied program. Reuses the exact #488 source input policy.
_common=runpy.run_path(str(Path(__file__).with_name('issue-private-ordered-amendments.py')))
open_regular=_common['open_regular']
bounded_descriptor_sha=_common['bounded_descriptor_sha']
H=_common['sha']
ZIP_BYTES=108735664
ZIP_SHA='c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e'
EXPECTED='6c5554c41aa2bfbec742430384fba1b1e811eaad9a6a215bfc3739872edbde17'
TITLE_LIMIT=MAX_BYTES
def read_json(raw):
 def unique(pairs):
  obj=dict(pairs)
  need(len(obj)==len(pairs),'duplicate receipt or inventory field')
  return obj
 return json.loads(raw,object_pairs_hook=unique)

def sealed(path,cap,pin):
 with open_regular(path) as f:b=f.read(cap+1)
 need(len(b)<=cap and H(b)==pin,'untrusted bounded receipt or inventory')
 return b

class Owned:
 def __init__(self,e,parents):self.e=e;self.parents=parents
 def __iter__(self):return iter(self.e)
 def __getattr__(self,k):return getattr(self.e,k)
 def iterancestors(self):return reversed(self.parents)

def collect_reviewed(z,x,inventory_dir,owners,qualify):
 # Fixed CLI callers supply their independently checked owner roster and expectation.
 title=x['title'];member=x['member']
 need(type(owners) is tuple and 1<=len(owners)<=18 and len(set(owners))==len(owners),'closed selected owner count')
 need(title in (20,22) and member==f'usc{title}.xml' and 0<x['memberBytes']<TITLE_LIMIT,'closed owner member')
 inv=sealed(inventory_dir/f'title-{title}.json',1024*1024,x['publisherInventorySha256'])
 parsed=read_json(inv);rows=parsed['records']
 need(parsed['schema']=='usct.publisher-owner-inventory/v1' and parsed['title']==str(title) and
      parsed['release']=='PL 119-154' and parsed['sourceSha256']==x['memberSha256'],'wrong independent inventory authority')
 need(type(rows) is list and 0<len(rows)<=10_000,'inventory count cap')
 selected={r['publisherId']:r for r in rows if r['publisherId'] in owners}
 need(set(selected)==set(owners),'selected owner inventory scope')
 info,=[a for a in z.infolist() if a.filename==member]
 need(len(z.infolist())<=128 and info.orig_filename==member and info.file_size==x['memberBytes'] and not(info.flag_bits&1),'canonical member bounds')
 packets={};parents=[];root_idx=None;active=None;seen=[];cap=0; roster={r['publisherId'] for r in rows};need(len(roster)==len(rows),'ordered unique inventory')
 with z.open(info) as f:
  stream=CheckedXml(f,title,x['memberBytes'],x['memberSha256'])
  for event,e in E.iterparse(stream,events=('start','end')):
   if event=='start':
    if e.tag==U+'section' and e.get('id') in roster:seen.append(e.get('id'))
    if e.tag==U+'section' and e.get('id') in selected:
     active=e.get('id')
     need(root_idx is None and active not in packets,'duplicate owned section')
     root_idx=len(parents)
    parents.append(e)
    continue
   need(parents.pop() is e,'parser stack')
   if root_idx is not None and len(parents)==root_idx:
    model,heading,notes=group(Owned(e,parents),selected[active],title)
    packet=qualify(active,model,heading,notes)
    cap+=len(J(packet))
    need(cap<=3*32768,'private collection staged byte cap')
    packets[active]=packet
    root_idx=None;active=None
   if root_idx is None and parents:
    parents[-1].remove(e);e.clear()
  need(stream.closed and tuple(packets)==owners,'authenticated full member EOF/owner')
 need(seen==[r['publisherId'] for r in rows],'exact full source/inventory owner order')
 return list(packets.values()), len(rows)

def one(z,x,inventory_dir):
 def qualify(_owner,model,heading,notes):
  need((J(model),H(J(model)),heading,notes)==(J(x['model']),x['modelSha256'],x['headingShape'],x['noteShapes']),
       'independently pinned ordered role/ancestry/atom model')
  return {**x,'model':model,'headingShape':heading,'noteShapes':notes}
 packets,_=collect_reviewed(z,x,inventory_dir,(x['model']['owner'],),qualify)
 return packets[0]

def verify(z,inventory_dir,prior):
 old=read_json(prior)
 need(old['schema']=='usct.grouped-removal-dry/v1' and old['candidateOnly'] is True and old['releaseEligible'] is False and old['searchEligible'] is False and [o['title'] for o in old['owners']]==[20,22],'immutable nonoperative review receipt')
 raw=J({**old,'owners':[one(z,x,inventory_dir) for x in old['owners']]})
 need(raw==prior,'not byte-identical independent review receipt')
 return raw


def main(argv):
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--proof-only',required=True,action='store_true')
 p.add_argument('--receipt-sha256',required=True)
 p.add_argument('zip',type=Path)
 p.add_argument('inventory_directory',type=Path)
 p.add_argument('receipt',type=Path)
 a=p.parse_args(argv)
 need(a.receipt_sha256==EXPECTED,'not the independently reviewed two-owner receipt')
 prior=sealed(a.receipt,32768,a.receipt_sha256)
 with open_regular(a.zip) as src:
  origin,first=bounded_descriptor_sha(src,ZIP_BYTES,_common['ZIP_CAP'])
  need(origin==ZIP_SHA,'wrong original ZIP bytes')
  src.seek(0)
  with zipfile.ZipFile(src) as z: raw=verify(z,a.inventory_directory,prior)
  origin,last=bounded_descriptor_sha(src,ZIP_BYTES,_common['ZIP_CAP'])
  need(first==last and origin==ZIP_SHA,'original ZIP changed before receipt')
  # ownerC14N is carried prior independent review metadata, not computed by this issuer.
 sys.stdout.buffer.write(raw)
if __name__=='__main__':
 try:main(sys.argv[1:])
 except (OSError,ValueError,KeyError,TypeError,zipfile.BadZipFile,expat.ExpatError,E.ParseError) as exc:sys.exit(str(exc))
