"""Private ordered-amendment issuance from a full authenticated OLRC member. Stdlib only."""
import argparse, base64, collections, datetime, hashlib, json, os, re, stat, sys, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.parsers import expat

NS='{http://xml.house.gov/schemas/uslm/1.0}'
SCOPES={NS+x for x in ('chapter','division','level','part','subchapter','subdivision','subpart','subtitle')}
SKIP={NS+x for x in ('note','notes','heading','subheading','sourceCredit','toc','num')}
CAP=16*1024*1024
ZIP_CAP=128*1024*1024
def need(ok, msg):
    if not ok: raise ValueError(msg)
def sha(raw): return hashlib.sha256(raw).hexdigest()
def shape(el, tag, attrs):
    need(el.tag == NS+tag and dict(el.attrib)==attrs, 'unsupported source ' + tag)
def structural(el):
    need(not (el.text or '').strip() and all(not (n.tail or '').strip() for n in el), 'direct mixed structural text')
    return list(el)
def project(note, nid):
    # Strict alternate profile, not an expansion of the #473 root parser or its one-paragraph contract.
    shape(note, 'note', {'style':'-uslm-lc:I74','topic':'amendments','id':nid})
    h, *blocks = structural(note)
    shape(h, 'heading', {'class':'centered smallCaps'})
    need(not len(h) and bool(h.text) and 1 <= len(blocks) <= 256, 'heading or block cap')
    out=[]
    for p in blocks:
        shape(p,'p',{'class':'indent0','style':'-uslm-lc:I21'})
        runs=[]
        if p.text: runs.append(('text',p.text))
        for atom in p:
            need(not len(atom) and bool(atom.text),'nonliteral inline source atom')
            if atom.tag == NS+'ref':
                href=atom.get('href','')
                shape(atom,'ref',{'href':href})
                need(re.fullmatch(r'/us/(?:usc|pl)(?:/[a-zA-Z0-9–-]+){2,12}',href) and len(href)<=128,'outside inert locator profile')
                runs.append(('locator',href,atom.text))
            elif atom.tag == NS+'date':
                iso=atom.get('date','')
                shape(atom,'date',{'date':iso})
                need(datetime.date.fromisoformat(iso).isoformat()==iso,'noncanonical date')
                runs.append(('date',iso,atom.text))
            else:
                shape(atom,'i',{})
                runs.append(('em',atom.text))
            if atom.tail: runs.append(('text',atom.tail))
        need(runs and len(runs)<=32,'empty paragraph or oversized runs')
        out.append(runs)
    return h.text,out

def capture_source_selection(reader, expected, limits, ids, identity, ancestry, owner_scope=None):
    # No callbacks or bytes escape before parser, member pin and full roster close.
    expected_bytes, member_hash=limits
    owner_id, wrapper_id, note_id=ids[:3]
    capture_id=owner_id if owner_scope is not None else note_id
    cap_text=0
    d=hashlib.sha256()
    parser=expat.ParserCreate(namespace_separator='}')
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    stack=[]
    owned={}
    taken=collections.Counter()
    all_ids=collections.Counter() if owner_scope is not None else None
    publication=[]
    builder=None
    note=None
    note_depth=0
    note_events=0
    events=0
    total=0
    root_count=0
    edition_path=[NS+'uscDoc', NS+'meta', NS+'docPublicationName']
    title_path=[NS+'uscDoc', NS+'main', NS+'title']
    title_count=0
    epoch_count=0
    def forbidden(*_args): raise ValueError('unsupported XML declaration')
    def pi(target, data):
        need(not stack and root_count==0 and target=='xml-stylesheet' and data=='type="text/css" href="usctitle.css"', 'unsupported processing instruction')
    def qualified(tag): return '{'+tag if '}' in tag else tag
    def start(raw, attrs):
        nonlocal events, builder, note_depth, title_count, root_count, epoch_count, note_events
        events+=1
        need(events<=1_000_000 and len(stack)<64, 'source event or depth cap')
        tag=qualified(raw)
        attrs={qualified(k):v for k,v in attrs.items()}
        node={'tag':tag,'attrs':attrs}
        stack.append(node)
        path=[p['tag'] for p in stack]
        if len(stack)==1:
            root_count+=1
            need(tag==NS+'uscDoc' and attrs.get('identifier')==identity['titleIdentifier'],'wrong source root')
        if path==title_path:
            title_count+=1
            need(attrs.get('identifier')==identity['titleIdentifier'],'wrong source title')
        if path==edition_path: epoch_count+=1
        publisher=attrs.get('id')
        for aid,value in attrs.items():
            if all_ids is not None and aid.rsplit('}',1)[-1]=='id':
                all_ids[value]+=1
                need(len(all_ids)<=32768,'selected source publisher ID census cap')
            if aid.rsplit('}',1)[-1]=='id' and value in ids:
                taken[value]+=1
                need(taken[value]==1,'duplicate source owner or Notes ID')
        if path[:3]==title_path and tag.rsplit('}',1)[-1]=='section':
            parents=path[3:-1]
            if tag==NS+'section' and all(p in SCOPES for p in parents):
                chapter=next((p['attrs'].get('identifier') for p in reversed(stack[3:-1]) if p['tag']==NS+'chapter'),None)
                need(publisher in expected and publisher not in owned,'unexpected or duplicate inventory owner')
                w=expected[publisher]
                node['owner']=publisher
                node['nums']=[]
                need((attrs.get('identifier'),chapter,attrs.get('status'))==
                    (w['identifier'],w['chapterIdentifier'],w['sourceStatus']),'inventory identity, chapter or status mismatch')
            else:
                need(any(p in SKIP or p==NS+'section' for p in parents),'unsupported section-bearing ancestor')
        if tag==NS+'num' and len(stack)>1 and 'owner' in stack[-2]:
            stack[-2]['nums'].append(attrs.get('value'))
        if publisher==note_id:
            need(tag==NS+'note' and (builder is None if owner_scope is None else builder is not None) and path[-3:]==[NS+'section',NS+'notes',NS+'note']
                and tuple((p['tag'],p['attrs'].get('identifier')) for p in stack[3:-3])==ancestry
                and stack[-3].get('owner')==owner_id and stack[-3]['attrs'].get('identifier')==identity['identifier']
                and stack[-3]['attrs'].get('status') in (None,'active')
                and stack[-2]['attrs']=={'id':wrapper_id,'type':'uscNote'},'note source ownership')
        if owner_scope is not None and publisher==owner_id:
            need(node.get('owner')==owner_id and attrs.get('identifier')==identity['identifier'] and attrs.get('status') is None
                and tuple((p['tag'],p['attrs'].get('identifier')) for p in stack[3:-1])==ancestry
                and [(p['tag'],p['attrs'].get('identifier'),p['attrs'].get('id')) for p in stack[2:-1]]==owner_scope,
                'whole source owner ancestry')
        if publisher==capture_id:
            need(builder is None,'duplicate pending selected subtree')
            builder=ET.TreeBuilder()
            note_depth=len(stack)
        if builder is not None:
            note_events+=1
            need(note_events<=4096 and len(stack)-note_depth<=(3 if owner_scope is None else 8),'selected note source cap')
            builder.start(tag,attrs)
    def data(t):
        nonlocal cap_text
        if [p['tag'] for p in stack]==edition_path:
            publication.append(t)
            need(sum(map(len,publication))<=64,'publication metadata cap')
        if builder is not None:
            if owner_scope is not None:
                cap_text+=len(t.encode())
                need(cap_text<=32*1024,'selected source owner text cap')
            builder.data(t)
    def end(raw):
        nonlocal builder,note
        current=stack[-1]
        if 'owner' in current:
            uid=current['owner']
            need(current['nums']==[expected[uid]['label']],'owner label mismatch')
            owned[uid]=True
        if builder is not None:
            builder.end(qualified(raw))
            if len(stack)==note_depth:
                note=builder.close()
                builder=None
        stack.pop()
    parser.StartElementHandler=start
    parser.EndElementHandler=end
    parser.CharacterDataHandler=data
    parser.StartDoctypeDeclHandler=forbidden
    parser.EntityDeclHandler=forbidden
    parser.ExternalEntityRefHandler=forbidden
    parser.ProcessingInstructionHandler=pi
    while True:
        chunk=reader.read(65536)
        if not chunk: break
        total+=len(chunk)
        need(total<=expected_bytes<=CAP,'source size cap')
        d.update(chunk)
        parser.Parse(chunk,False)
    parser.Parse(b'',True)
    need(total==expected_bytes and d.hexdigest()==member_hash,'late original source mismatch')
    need(root_count==title_count==epoch_count==1 and ''.join(publication)=='Online@'+identity['edition'][3:],
         'edition or root mismatch')
    need(owned.keys()==expected.keys(),'incomplete authenticated owner census')
    need(note is not None and all(taken[i]==1 for i in ids),'missing exact Note identity')
    if all_ids is not None:
        claimed=[v for node in note.iter() for k,v in node.attrib.items() if k.rsplit('}',1)[-1]=='id']
        claimed += [row[2] for row in owner_scope]
        need(len(claimed)==len(set(claimed)) and all(all_ids[v]==1 for v in claimed),'selected source ID collision')
    return note,events

def source_model(reader, expected, limits, ids, identity, ancestry):
    note,events=capture_source_selection(reader,expected,limits,ids,identity,ancestry)
    return amendment_projection(note,ids,identity,limits[1]),events

def amendment_projection(note,ids,identity,member_hash):
    owner_id,wrapper_id,note_id=ids
    heading,paragraphs=project(note,note_id)
    def atom(r):
        if r[0] in ('text','em'): return {'kind':r[0],'text':r[1]}
        return {'kind':r[0], ('iso' if r[0]=='date' else 'locator'):r[1], 'text':r[2]}
    out={'edition':identity['edition'],'memberSha256':member_hash,'owner':owner_id,'identifier':identity['identifier'],
         'wrapper':wrapper_id,'note':note_id,'topic':'amendments','heading':heading,
         'paragraphs':[[atom(r) for r in p] for p in paragraphs]}
    wire=json.dumps(out,ensure_ascii=False,separators=(',',':')).encode()
    need(len(wire)<=192*1024,'artifact size')
    return wire

def open_regular(path):
    handle=os.open(path,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW)
    source=os.fdopen(handle,'rb',buffering=0)
    if not stat.S_ISREG(os.fstat(handle).st_mode):
        source.close()
        raise ValueError('input not regular')
    return source

def bounded_descriptor_sha(source, expected_size, limit):
    # Constrain each read independently, then compare the original descriptor at EOF.
    st=os.fstat(source.fileno())
    getkey=lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
    need(stat.S_ISREG(st.st_mode) and 0<expected_size<=limit and st.st_size==expected_size,'descriptor size or cap')
    d=hashlib.sha256()
    source.seek(0)
    left=expected_size
    while left:
        payload=source.read(min(65536,left))
        need(bool(payload) and len(payload)<=left,'descriptor truncated during digest')
        d.update(payload)
        left-=len(payload)
    # Unbuffered FileIO ensures this probe observes bytes past the admitted cap.
    need(not source.read(1) and getkey(os.fstat(source.fileno()))==getkey(st),'descriptor changed during digest')
    return d.hexdigest(),getkey(st)

def admit_receipt(raw,pin):
    need(len(raw)<=8192 and re.fullmatch(r'[0-9a-f]{64}',pin) and sha(raw)==pin,'untrusted receipt')
    def object_pairs(items):
        out=dict(items)
        need(len(out)==len(items),'duplicate receipt/inventory key')
        return out
    r=json.loads(raw,object_pairs_hook=object_pairs)
    keys='schema title edition zipSha256 zipBytes memberSha256 memberBytes inventorySha256 inventoryCount owner identifier wrapper note ancestry artifactSha256'.split()
    need(type(r) is dict and set(r)==set(keys) and r['schema']=='usct.private-ordered-amendment-source/v1','receipt fields')
    for k in ('zipSha256','memberSha256','inventorySha256','artifactSha256'):
        need(type(r[k]) is str and re.fullmatch('[0-9a-f]{64}',r[k]),'receipt digest syntax')
    need(type(r['title']) is str and bool(re.fullmatch(r'[1-9][0-9]?',r['title']))
         and type(r['edition']) is str and re.fullmatch(r'PL [1-9][0-9]{0,3}-[1-9][0-9]{0,4}',r['edition']),'title or edition')
    for k,cap in [('zipBytes',ZIP_CAP),('memberBytes',CAP),('inventoryCount',10_000)]:
        need(type(r[k]) is int and 0<r[k]<=cap,'receipt size/count cap')
    for k in ('owner','wrapper','note'):
        need(type(r[k]) is str and re.fullmatch(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',r[k]),'receipt publisher ID')
    need(len({r[k] for k in ('owner','wrapper','note')})==3,'duplicate receipt ID')
    prefix='/us/usc/t'+r['title']
    need(type(r['identifier']) is str and re.fullmatch(re.escape(prefix)+r'/s[0-9][0-9a-z]{0,20}',r['identifier']),
        'receipt owner coordinate')
    nest=r['ancestry']
    need(type(nest) is list and 1<=len(nest)<=8 and type(nest[0]) is list and nest[0][:1]==['chapter'],'receipt ancestry')
    ancestry=[]
    prev=prefix
    for item in nest:
        need(type(item) is list and len(item)==2 and type(item[0]) is str and NS+item[0] in SCOPES and
             type(item[1]) is str and re.fullmatch(re.escape(prev)+r'/[a-zA-Z0-9-]{1,24}',item[1]),'receipt ancestry step')
        ancestry.append((NS+item[0],item[1]))
        prev=item[1]
    return r,prefix,tuple(ancestry),object_pairs

def main():
    cmd=argparse.ArgumentParser()
    cmd.add_argument('zip',type=Path)
    cmd.add_argument('inventory',type=Path)
    cmd.add_argument('receipt',type=Path)
    cmd.add_argument('--receipt-sha256',required=True)
    fmt=cmd.add_mutually_exclusive_group()
    fmt.add_argument('--report',action='store_true')
    fmt.add_argument('--consumer-envelope',action='store_true')
    args=cmd.parse_args()
    with open_regular(args.receipt) as source:
        r,prefix,ancestry,object_pairs=admit_receipt(source.read(8193),args.receipt_sha256)
    with open_regular(args.inventory) as inv:
        pin=inv.read(1024*1024+1)
    need(len(pin)<=1024*1024 and sha(pin)==r['inventorySha256'],'untrusted inventory')
    book=json.loads(pin,object_pairs_hook=object_pairs)
    need(book['schema']=='usct.publisher-owner-inventory/v1' and book['title']==r['title']
         and book['release']==r['edition'] and book['sourceSha256']==r['memberSha256'],'wrong inventory authority')
    expected={row['publisherId']:row for row in book['records']}
    need(len(expected)==len(book['records'])==r['inventoryCount'],'unexpected census')
    filename='usc'+r['title'].zfill(2)+'.xml'
    with open_regular(args.zip) as z:
        origin,first=bounded_descriptor_sha(z,r['zipBytes'],ZIP_CAP)
        need(origin==r['zipSha256'],'wrong pinned ZIP provenance')
        z.seek(0)
        with zipfile.ZipFile(z) as pkg:
            info,=[i for i in pkg.infolist() if i.filename==filename]
            need(info.file_size==r['memberBytes'],'wrong member dimensions')
            with pkg.open(info) as member:
                out,events=source_model(member,expected,(r['memberBytes'],r['memberSha256']),
                    (r['owner'],r['wrapper'],r['note']),{'titleIdentifier':prefix,'identifier':r['identifier'],'edition':r['edition']},ancestry)
        origin,last=bounded_descriptor_sha(z,r['zipBytes'],ZIP_CAP)
        need(last==first and origin==r['zipSha256'],'origin changed before commit')
    need(sha(out)==r['artifactSha256'],'independent source-issued artifact differs')
    if args.report: print(json.dumps({'edition':book['release'],'digest':sha(out),'bytes':len(out),'memberBytes':r['memberBytes'],
        'xmlStartEvents':events,'census':len(expected),'origin':origin,'releaseEligible':False},sort_keys=True))
    elif args.consumer_envelope:
        proof={k:r[k] for k in ('edition','memberSha256','owner','identifier','wrapper','note','artifactSha256')}
        print(json.dumps({'proof':proof,'artifact':base64.b64encode(out).decode('ascii')},separators=(',',':')))
    else: sys.stdout.buffer.write(out)
if __name__=='__main__':
    try: main()
    except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile, expat.ExpatError) as e: sys.exit(str(e))
