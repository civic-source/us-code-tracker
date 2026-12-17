"""Closed source projection for nonoperative grouped repeal notices."""
import datetime
import hashlib
import json
import re
from xml.parsers import expat
NS='http://xml.house.gov/schemas/uslm/1.0'
U='{'+NS+'}'
def need(ok,msg):
    if not ok: raise ValueError(msg)
def J(o):
    return json.dumps(o,ensure_ascii=False,separators=(',',':')).encode()
def uuid(x):
    return isinstance(x,str) and re.fullmatch(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',x)
VARIANTS={('ref','ref'):'ref-ref',('ref','date','ref'):'ref-date-ref'}
ADDED=('ref','ref','date','ref')
ADDED_ROLE='origin-ref-as-added-amendment-ref-date-stat-ref'
SEE=('ref','date','ref','ref')
SEE_ROLE='public-law-ref-date-stat-ref-see-usc-ref'
AUTHOR_TITLE_SUFFIX={'5':', Government Organization and Employees.','31':', Money and Finance.','51':', National and Commercial Space Programs.'}

def kids(n):
 need(all(x.tag.startswith(U) for x in n),'foreign namespace child')
 return tuple(x.tag[len(U):] for x in n)
def flat(n,lane):
 need(kids(n)==lane,'ordered text/child roles')
 atoms=[]
 def txt(s):
  if s:atoms.append({'kind':'text','text':s})
 txt(n.text)
 for c in n:
  need(not len(c) and bool(c.text),'closed authored inline atom')
  if c.tag==U+'ref':
   href=c.get('href','')
   need(set(c.attrib)=={'href'} and re.fullmatch(r'/us/(pl|stat|usc|act)/[A-Za-z0-9/.-]+',href),'inert source locator')
   atoms.append(dict(kind='inert-locator',locator=href,text=c.text))
  elif c.tag==U+'date':
   val=c.get('date','')
   need(set(c.attrib)=={'date'} and datetime.date.fromisoformat(val).isoformat()==val,'authored date')
   atoms.append(dict(kind='date',date=val,text=c.text))
  else:raise ValueError('unrecognized source atom')
  txt(c.tail)
 return atoms

def enum(seq,lane):
 need(seq in VARIANTS,'unsupported '+lane+' atom sequence: '+','.join(str(x) for x in seq));return VARIANTS[seq]
def group(e,r,title):
 source=e.get('identifier'); k=e.get('id')
 need(r['publisherId']==k and r['identifier']==source and e.get('status')==r['sourceStatus']=='repealed'
      and r['path'] is None and r['disposition'] in {'range','list'},'explicit nonoperative owner identity')
 need(kids(e)==('num','heading','notes'),'only direct source number/heading/removal Notes')
 num,head,n=e; prefix=f'/us/usc/t{title}/s'
 if r['disposition']=='list':
  urls=source.split();need(len(urls)>=2 and all(x.startswith(prefix) for x in urls),'literal ordered source list')
  members=[x[len(prefix):] for x in urls]
 else:
  need(source.startswith(prefix) and source.count('...')==1,'literal source range endpoints')
  members=source[len(prefix):].split('...')
 need(members==r['members'] and num.get('value')==r['label'],'no inferred/normalized section group')
 an=[]
 for parent in reversed(list(e.iterancestors())):
  if parent.tag in {U+'uscDoc',U+'main'}:continue
  need(parent.tag.startswith(U) and uuid(parent.get('id')) and parent.get('identifier'),'full source ancestry')
  an.append([parent.tag[len(U):],parent.get('identifier'),parent.get('id')])
 need(an[0][0:2]==['title',f'/us/usc/t{title}'] and [z[1] for z in an if z[0]=='chapter']==[r['chapterIdentifier']],
      'exact title, chapter and ordered intervening sources')
 ids=[k,n.get('id'),*[x.get('id') for x in n]]
 need(1<=len(n)<=16 and kids(n)==('note',)*len(n) and set(n.attrib)=={'id','type'} and n.get('type')=='uscNote'
  and all(uuid(x) for x in ids) and len(set(ids))==len(ids) and not(n.text or '').strip() and not(n.tail or '').strip(),
  'bounded original wrapper and distinct owner/Note identities')
 hseq=kids(head);hv=enum(hseq,'heading'); nv=[];notes=[]
 for x in n:
  need(x.get('topic')=='removalDescription' and set(x.attrib)<={'id','topic','style'} and kids(x)==('p',)
   and not(x.text or '').strip() and not(x.tail or '').strip(),'exact direct editorial removal Note role')
  p=x[0]
  need(set(p.attrib)<={'style','class'} and not(p.tail or '').strip(),'unsupported Note paragraph metadata')
  v=kids(p)
  if v==ADDED:
   p0,p1,date,st=p
   need((p0.get('href','').startswith(('/us/pl/','/us/act/')) and p1.get('href','').startswith('/us/pl/')
         and st.get('href','').startswith('/us/stat/') and p0.tail==', as added ' and p1.tail==date.tail==', '),
         'hold ref/ref/date/ref not exact as-added publication history')
   nv.append(ADDED_ROLE)
  elif v==SEE:
   law,when,stat,see=p
   target=re.fullmatch(r'/us/usc/t([1-9][0-9]*)/s[0-9A-Za-z-]+(?:/[0-9A-Za-z-]+)*',see.get('href',''))
   need(law.get('href','').startswith('/us/pl/') and stat.get('href','').startswith('/us/stat/')
         and target is not None and law.tail==when.tail==', ' and (stat.tail or '').startswith(', ')
         and (stat.tail or '').endswith('. See ')
         and (see.tail=='.' or see.tail==AUTHOR_TITLE_SUFFIX.get(target.group(1),False)),
         'hold ref/date/ref/ref not exact authored See locator connective')
   nv.append(SEE_ROLE)
  else:nv.append(enum(v,'removal Note'))
  notes.append(dict(id=x.get('id'),topic='removalDescription',runs=flat(p,v)))
 model=dict(owner=k,identifier=source,status='repealed',disposition=r['disposition'],members=members,ancestry=an,
   number=flat(num,()),heading=flat(head,hseq),wrapper=n.get('id'),notes=notes,searchEligible=False)
 need(len(J(model))<=16384,'16 KiB bounded one private typed owner model (no compiler cap change)')
 return model,hv,nv

BLOCK=65536
MAX_BYTES=32*1024*1024
MAX_DEPTH=64
MAX_ELEMENTS=1_000_000
MAX_ATTRIBUTES=32
MAX_ATTRIBUTE_CHARS=32768
require=need
class SourceGuard:
    def __init__(self,title):
        self.title=title
        self.depth=self.max_depth=self.elements=self.max_attributes=self.max_attribute_chars=self.pis=0
        self.p=expat.ParserCreate(namespace_separator=' ')
        self.p.StartElementHandler=self.start
        self.p.EndElementHandler=self.end
        self.p.ProcessingInstructionHandler=self.pi
        self.p.StartDoctypeDeclHandler=self.declaration
        self.p.EntityDeclHandler=self.declaration
        self.p.ExternalEntityRefHandler=self.declaration
        self.p.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    def declaration(self,*_): raise ValueError('DTD or custom entity prohibited')
    def pi(self,target,data):
        require(self.elements==0 and self.pis==0 and
                target=='xml-stylesheet' and data=='type="text/css" href="usctitle.css"',
                'unexpected markup processing instruction')
        self.pis+=1
    def start(self,tag,attrs):
        self.depth+=1
        self.elements+=1
        self.max_depth=max(self.max_depth,self.depth)
        self.max_attributes=max(self.max_attributes,len(attrs))
        self.max_attribute_chars=max(self.max_attribute_chars,sum(len(k)+len(v) for k,v in attrs.items()))
        require(self.depth<=MAX_DEPTH,'XML depth limit')
        require(self.elements<=MAX_ELEMENTS,'XML element limit')
        require(len(attrs)<=MAX_ATTRIBUTES and self.max_attribute_chars<=MAX_ATTRIBUTE_CHARS,'XML attribute limit')
        if self.elements==1:
            require(tag==NS+' uscDoc' and attrs.get('identifier')==f'/us/usc/t{self.title}',
                    'unexpected OLRC title envelope')
    def end(self,_):
        self.depth-=1
    def feed(self,data,final=False):
        self.p.Parse(data,final)
        if final: require(self.depth==0 and self.elements>0,'incomplete OLRC root')
class CheckedXml:
    def __init__(self,stream,title,count,sha):
        self.stream=stream
        self.digest=hashlib.sha256()
        self.count=count
        self.want=sha
        self.length=0
        self.guard=SourceGuard(title)
        self.closed=False
    def read(self,size=BLOCK):
        require(isinstance(size,int) and size>0,'bounded XML reader size required')
        if self.closed: return b''
        data=self.stream.read(min(size,BLOCK,self.count-self.length+1))
        self.length+=len(data)
        require(self.length<=self.count,'official member exceeds exact byte bound')
        if data:
            self.digest.update(data)
            self.guard.feed(data)
        else:
            self.guard.feed(b'',True)
            require(self.length==self.count and self.digest.hexdigest()==self.want,
                    'exact original full member SHA after single source stream')
            self.closed=True
        return data
