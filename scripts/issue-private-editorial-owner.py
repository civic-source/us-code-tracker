"""Issue one bounded private original owner bundle. No route, renderer, or release writer."""
import argparse
import base64
from collections import Counter
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import runpy
import sys
import zipfile

# Reuse the existing receipt/member transaction and exact Amendments projection, not another XML parser.
OLD=runpy.run_path(str(Path(__file__).with_name('issue-private-ordered-amendments.py')))
NS,capture,open_regular,bounded_descriptor_sha,amendment_projection,shape,need,sha,structural=[
    OLD[k] for k in ('NS','capture_source_selection','open_regular','bounded_descriptor_sha',
        'amendment_projection','shape','need','sha','structural')]
def wire(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).encode()
def atom(el):
    v=[]
    def text(t):
        if t:
            need(len(t)<=8192,'legal or credit source text cap')
            v.append({'kind':'text','text':t})
    text(el.text)
    for x in el:
        if x.tag==NS+'ref':
            href=x.get('href','')
            shape(x,'ref',{'href':href})
            need(not len(x) and x.text and re.fullmatch(r'/us/(?:pl|stat)(?:/[A-Za-z0-9-]+){2,12}',href),'inert source Credit role')
            v.append({'kind':'locator','locator':href,'text':x.text})
        else:
            iso=x.get('date','')
            shape(x,'date',{'date':iso})
            need(not len(x) and x.text and date.fromisoformat(iso).isoformat()==iso,'source Credit date')
            v.append({'kind':'date','iso':iso,'text':x.text})
        text(x.tail)
    return v

def projections(owner,r,e):
    ident=r['identifier']
    shape(owner,'section',{'id':r['owner'],'identifier':ident,'style':'-uslm-lc:I80'})
    num,h,*body,cc,notes=structural(owner)
    shape(num,'num',{'value':ident.rsplit('/s',1)[1]})
    shape(h,'heading',{})
    need(not len(num) and not len(h) and num.text and h.text and 1<=len(body)<=8,'bounded original legal H1 or forest')
    blocks=[]
    for n in body:
        inc=n.get('identifier','')
        uid=n.get('id','')
        shape(n,'subsection',{'id':uid,'identifier':inc,'style':'-uslm-lc:I11','class':'indent0'})
        marker,p=structural(n)
        v=marker.get('value','')
        shape(marker,'num',{'value':v})
        shape(p,'content',{})
        need(re.fullmatch(r'[A-Za-z0-9]{1,8}',v) and inc==ident+'/'+v and not len(marker)
            and marker.text=='('+v+')' and not len(p) and p.text,'unmodeled direct literal provision')
        blocks.append({'kind':'provision','id':uid,'identifier':inc,'anchor':'subsec-'+v,'marker':marker.text,'heading':None,
                      'children':[{'kind':'paragraph','runs':[{'kind':'text','text':p.text}]}]})
    creditId=cc.get('id','')
    shape(cc,'sourceCredit',{'id':creditId})
    need([x.tag for x in cc]==[NS+'ref',NS+'date',NS+'ref']*2,'unmodeled two-Publication Credit')
    credit=atom(cc)
    shape(notes,'notes',{'id':r['wrapper'],'type':'uscNote'})
    first,amend=structural(notes)
    nid=first.get('id','')
    shape(first,'note',{'id':nid,'style':'-uslm-lc:I74','role':'crossHeading','topic':'editorialNotes'})
    regular,=structural(first);shape(regular,'heading',{'class':'centered'})
    strong,=structural(regular);shape(strong,'b',{})
    need(strong.text=='Editorial Notes' and not len(strong),'exact original Editorial crossHeading')
    identity={'titleIdentifier':'/us/usc/t'+r['title'],'identifier':r['identifier'],'edition':r['edition']}
    child=amendment_projection(amend,(r['owner'],r['wrapper'],r['note']),identity,r['memberSha256'])
    need(sha(child)==r['artifactSha256'],'independent Amendments child changed')
    m=json.loads(child)
    credit_wire=wire({'owner':r['owner'],'identifier':ident,'memberSha256':r['memberSha256'],'creditId':creditId,'runs':credit})
    wrap=wire({**{k:m[k] for k in ('edition','memberSha256','owner','identifier','wrapper')},
       'notes':[{'id':nid,'topic':'editorialNotes','publisherRole':'crossHeading','heading':{'level':3,'text':strong.text,'strong':True}},m]})
    notes_proof=wire({'wrapperSha256':sha(wrap),'editorialHeadingId':nid,
       'child':{**{k:m[k] for k in ('edition','memberSha256','owner','identifier','wrapper','note')},'artifactSha256':sha(child)}})
    anc=[['title',e['title']['identifier'],e['title']['id']],['chapter',e['parent']['identifier'],e['parent']['id']]]
    body_wire=wire([{'owner':r['owner'],'identifier':ident,'ancestors':anc,'number':num.text,'heading':h.text,
       'creditId':creditId,'credit':credit,'blocks':blocks}])
    return {'body':body_wire,'credit':credit_wire,'notes':wrap,'notesProof':notes_proof}

def read(path,limit):
    with open_regular(path) as f:
        raw=f.read(limit+1)
        need(0<len(raw)<=limit,'evidence input budget')
        return raw

def main():
    p=argparse.ArgumentParser()
    for name in ('zip','inventory','receipt','envelope'):
        p.add_argument(name,type=Path)
    p.add_argument('--receipt-sha256',required=True)
    p.add_argument('--envelope-sha256',required=True)
    args=p.parse_args()
    r, title, ancestry, pairs=OLD['admit_receipt'](read(args.receipt,8192),args.receipt_sha256)
    env=read(args.envelope,16384)
    need(re.fullmatch('[0-9a-f]{64}',args.envelope_sha256) and sha(env)==args.envelope_sha256,'independently pinned owner envelope')
    e=json.loads(env,object_pairs_hook=pairs)
    need(e['schema']=='usct.private-owner-two-credit-editorial-amendments/v1' and e['edition']=='pl-'+r['edition'][3:]
       and all(e[k]==r[k] for k in ('owner','identifier','memberSha256'))
       and ancestry==((NS+'chapter',e['parent']['identifier']),) and e['title']['identifier']==title,'matching owner, member, edition and chapter')
    raw=read(args.inventory,1024*1024)
    need(sha(raw)==r['inventorySha256'],'independent source roster')
    book=json.loads(raw,object_pairs_hook=pairs)
    need(book['schema']=='usct.publisher-owner-inventory/v1' and book['title']==r['title']
        and book['sourceSha256']==r['memberSha256'] and book['release']==r['edition'],'inventory metadata')
    expected={x['publisherId']:x for x in book['records']}
    need(len(expected)==len(book['records'])==r['inventoryCount'],'closed source owner denominator')
    scope=[(NS+role,e[key]['identifier'],e[key]['id']) for role,key in (('title','title'),('chapter','parent'))]
    with open_regular(args.zip) as z:
        origin,first=bounded_descriptor_sha(z,r['zipBytes'],OLD['ZIP_CAP'])
        need(origin==r['zipSha256'],'origin archive')
        z.seek(0)
        with zipfile.ZipFile(z) as pkg:
            info,=[x for x in pkg.infolist() if x.filename=='usc'+r['title'].zfill(2)+'.xml']
            need(info.file_size==r['memberBytes'],'exact original member size')
            with pkg.open(info) as f:
                owner,_=capture(f,expected,(r['memberBytes'],r['memberSha256']),
                    (r['owner'],r['wrapper'],r['note']),{'titleIdentifier':title,'identifier':r['identifier'],'edition':r['edition']},
                    ancestry, scope)
        terminal,last=bounded_descriptor_sha(z,r['zipBytes'],OLD['ZIP_CAP'])
        need(terminal==origin and last==first,'late origin changed')
    packets=projections(owner,r,e)
    need(all(sha(raw)==e[k+'Sha256'] for k,raw in packets.items()),'original source role pins disagree; refuse whole owner')
    for owner_id in (e['owner'],e['title']['id'],e['parent']['id']):
        need(re.fullmatch(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',owner_id),'publisher identity')
    sys.stdout.buffer.write(wire({k:base64.b64encode(raw).decode() for k,raw in {'envelope':env,**packets}.items()}))

if __name__=='__main__':
    try:main()
    except (OSError,ValueError,KeyError,TypeError,zipfile.BadZipFile,OLD['expat'].ExpatError) as e:sys.exit(str(e))
