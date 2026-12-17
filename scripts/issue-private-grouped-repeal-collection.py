"""Explicit private authenticated Title20 grouped collection. Nothing published."""
import argparse
import runpy
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as E
from xml.parsers import expat
from private_grouped_repeal import J, need
from private_grouped_repeal_stage import authority, commit_private, PROFILE_PIN

_common=runpy.run_path(str(Path(__file__).with_name('issue-private-grouped-repeal.py')))
H=_common['H']
read_json=_common['read_json']
PART=32768
PARTS=3
MANIFEST=4096
SCHEMA='usct.grouped-ordered-private-shard/v1'

def receipt(rows,index):
 return J(dict(schema=SCHEMA,edition='PL 119-154',title=20,part=index,releaseEligible=False,searchEligible=False,rows=rows))

def divide(rows):
 chunks=[];part=[]
 for row in rows:
  if len(receipt(part+[row],len(chunks)+1))>PART:
   need(bool(part),'one row exceeds receipt bound');chunks.append(part);part=[]
  part.append(row)
 if part:chunks.append(part)
 need(len(chunks)<=PARTS,'three receipt cumulative cap')
 return [receipt(rows,i) for i,rows in enumerate(chunks,1)]

def check_parts(parts,witnesses):
 wanted=list(witnesses);all_owners=[]
 need(1<=len(parts)<=PARTS and sum(map(len,parts))<=PART*PARTS,'transaction byte or shard count cap')
 for i,data in enumerate(parts,1):
  need(0<len(data)<=PART,'individual receipt cap')
  q=read_json(data); rows=q['rows']
  need(rows and data==receipt(rows,i),'exact canonical receipt roles')
  for row in rows:
   need(set(row)=={'c14nFromIndependentReview','sourceModelSha256','model'},'exact receipt row shape')
   model=row['model'];owner=model['owner']; w=witnesses.get(owner)
   need(w is not None and len(all_owners)<len(wanted) and owner==wanted[len(all_owners)],'same-count owner reassignment or order')
   need(row['c14nFromIndependentReview']==w['ownerC14N'] and row['sourceModelSha256']==w['modelSha256']
      and H(J(model))==w['modelSha256'] and model['status']=='repealed' and model['searchEligible'] is False,
      'independent source model or role mismatch')
   all_owners.append(owner)
 need(all_owners==wanted,'complete ordered owner closure')
 return all_owners

def save(dest,proof,witnesses,lineageSha):
 chunks=divide(proof['rows'])
 owners=check_parts(chunks,witnesses)
 stem=[f'receipt-{i:02d}.json' for i in range(1,len(chunks)+1)]
 manifest=J(dict(schema='usct.grouped-private-atomic-manifest/v1',edition='PL 119-154',title=20,
  releaseEligible=False,searchEligible=False,source={k:v for k,v in proof.items() if k!='rows'},reviewReportSha256=lineageSha,
  selectedOwnerOrder=owners, receipts=[dict(name=k,bytes=len(b),sha256=H(b)) for k,b in zip(stem,chunks,strict=True)]))
 need(len(manifest)<=MANIFEST,'manifest cap')
 commit_private(dest,dict(zip(stem,chunks,strict=True)),manifest)
 return manifest


def project(z,inventory_dir,a):
 s=a['member'];inv=a['inventory'];roster={x['owner']:x for x in a['owners']}
 need(a['schema']=='usct.grouped-title20-reviewed-projection/v1' and a['title']==20 and a['edition']=='PL 119-154' and
      s['name']=='usc20.xml' and inv['name']=='title-20.json' and len(roster)==18,'closed approved collection scope')
 input_row=dict(title=a['title'],member=s['name'],memberBytes=s['bytes'],
  memberSha256=s['sha256'],publisherInventorySha256=inv['sha256'])
 def qualify(owner,model,heading,notes):
  w=roster[owner];typed=J(model)
  need(len(typed)==w['bytes'] and H(typed)==w['modelSha256'] and model['identifier']==w['identifier'] and
       [v[1] for v in model['ancestry'] if v[0]=='chapter']==[w['chapter']] and heading==w['headingShape'] and
       notes==w['noteShapes'],'independently pinned ordered source model')
  return dict(c14nFromIndependentReview=w['ownerC14N'],sourceModelSha256=w['modelSha256'],model=model)
 rows,count=_common['collect_reviewed'](z,input_row,inventory_dir,tuple(roster),qualify)
 need(count==inv['count'],'complete independently approved full owner census')
 return dict(title=a['title'],member=s['name'],memberBytes=s['bytes'],memberSha256=s['sha256'],
             inventorySha256=inv['sha256'],ownerCensus=count,rows=rows),roster

def issue(args):
 a=authority(_common['sealed'](args.projection,16384,args.projection_sha256))
 digest=_common['bounded_descriptor_sha']
 lock=a['archive']
 need((lock['bytes'],lock['sha256'])==(_common['ZIP_BYTES'],_common['ZIP_SHA']),'only exact existing original ZIP')
 with _common['open_regular'](args.zip) as source:
  origin,first=digest(source,lock['bytes'],128*1024*1024)
  need(origin==lock['sha256'],'wrong existing pinned ZIP')
  source.seek(0)
  with zipfile.ZipFile(source) as z: proof,roster=project(z,args.inventory_directory,a)
  origin,last=digest(source,lock['bytes'],128*1024*1024)
  need(last==first and origin==lock['sha256'],'ZIP changed before commit')
 save(args.private_root,proof,roster,a['independentReviewReportSha256'])

def main(argv):
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--proof-only',required=True,action='store_true')
 p.add_argument('--projection-sha256',required=True)
 for f in ('zip','inventory_directory','projection','private_root'):p.add_argument(f,type=Path)
 a=p.parse_args(argv)
 need(a.projection_sha256==PROFILE_PIN,'expected independent private scope pin')
 issue(a)

if __name__=='__main__':
 try:main(sys.argv[1:])
 except (OSError,ValueError,KeyError,TypeError,zipfile.BadZipFile,expat.ExpatError,E.ParseError) as exc:sys.exit(str(exc))
