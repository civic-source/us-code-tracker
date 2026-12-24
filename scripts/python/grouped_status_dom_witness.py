"""Independent expected grouped notice model to strict parsed private HTML.
Only semantic fixture evidence; external source/edition/physical custody separate.
"""
from datetime import date
import json
import re
from neutral_notes_dom_witness import Parsed,node,add,need,exact,string,digest,direct_blocks,HTML_CAP,ID,HEX

TITLE='Private grouped status witness'
SCHEMA='usct.private-grouped-status-dom-receipt/v1'
class GroupedParsed(Parsed):
 TAGS=Parsed.TAGS|{'h1','h2'}

def expected_document(expected_raw,expected_sha256):
 need(type(expected_raw) is bytes and 0<len(expected_raw)<=HTML_CAP and
      type(expected_sha256) is str and HEX.fullmatch(expected_sha256) and digest(expected_raw)==expected_sha256)
 rows=json.loads(expected_raw)
 need(json.dumps(rows,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()==expected_raw and
      type(rows) is list and 1<=len(rows)<=64)
 def atoms(items):
  need(type(items) is list and 1<=len(items)<=256)
  children=[]
  for a in items:
   need(type(a) is dict and a.get('kind') in ('text','date','inert-locator'))
   kind=a['kind']
   if kind=='text':
    exact(a,{'kind','text'});add(children,string(a['text']))
   elif kind=='date':
    exact(a,{'kind','date','text'});iso=string(a['date'],10,True)
    need(re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',iso) and date.fromisoformat(iso).isoformat()==iso)
    add(children,node('time',{'datetime':iso},[string(a['text'],nonblank=True)]))
   else:
    exact(a,{'kind','locator','text'});loc=string(a['locator'],192,True)
    need(re.fullmatch(r'/us/(?:pl|stat|usc|act)/[A-Za-z0-9/.-]+',loc))
    add(children,node('span',{'data-source-locator':loc},[string(a['text'],nonblank=True)]))
  return children
 contents=[node('h1',children=[TITLE])];ids=set();identifiers=set();ancestors={}
 def claim(i):
  need(type(i) is str and ID.fullmatch(i) and i not in ids and i not in ancestors)
  ids.add(i);return i
 for r in rows:
  exact(r,{'model','label','chapterIdentifier'});m=r['model']
  exact(m,{'owner','identifier','status','disposition','members','ancestry','number','heading','wrapper','notes','searchEligible'})
  identifier=string(m['identifier'],1024,True);label=string(r['label'],512,True)
  chapter=string(r['chapterIdentifier'],512,True)
  match=re.fullmatch(r'(/us/usc/t[1-9][0-9]*)(?:/[A-Za-z0-9-]+)*/ch[A-Za-z0-9-]+',chapter)
  need(match is not None and m['status'] in ('omitted','repealed') and m['searchEligible'] is False and identifier not in identifiers)
  title=match[1];prefix=title+'/s';members=m['members']
  need(type(members) is list and 2<=len(members)<=64 and
       all(type(x) is str and re.fullmatch(r'[0-9][A-Za-z0-9]*(?:[-–][A-Za-z0-9]+)*',x) for x in members)
       and len(set(members))==len(members))
  if m['disposition']=='range':
   need(len(members)==2 and identifier==prefix+'...'.join(members)
        and label in (' to '.join(members),' through '.join(members)))
  elif m['disposition']=='list':
   need(identifier==' '.join(prefix+x for x in members) and label==', '.join(members))
  else:need(False)
  ancestry=m['ancestry'];local_ancestors=set()
  need(type(ancestry) is list and 2<=len(ancestry)<=8)
  for a in ancestry:
   need(type(a) is list and len(a)==3 and all(type(x) is str for x in a) and ID.fullmatch(a[2])
        and a[0] in ('title','subtitle','chapter','subchapter','part','subpart','division','subdivision','level')
        and a[2] not in local_ancestors and a[2] not in ids)
   local_ancestors.add(a[2]);meta=tuple(a[:2])
   need(a[2] not in ancestors or ancestors[a[2]]==meta);ancestors[a[2]]=meta
  need(ancestry[0][:2]==['title',title] and [a[1] for a in ancestry if a[0]=='chapter']==[chapter])
  owner=claim(m['owner'])
  identifiers.add(identifier)
  number=atoms(m['number']);heading=atoms(m['heading'])
  need(type(m['notes']) is list and 1<=len(m['notes'])<=16)
  wrapper=claim(m['wrapper']);notes=[]
  for n in m['notes']:
   exact(n,{'id','topic','runs'});nid=claim(n['id']);need(n['topic']=='removalDescription')
   notes.append(node('div',{'id':nid,'data-editorial-note':'true','data-source-role':'removalDescription'},
     [node('p',children=atoms(n['runs']))]))
  contents.append(node('section',{'id':'notice-'+owner,'data-publisher-id':owner,
     'data-source-identifier':identifier,'data-status':m['status']},[
      node('h2',{'id':'notice-heading-'+owner},[
       node('span',{'data-source-num':label},number),node('span',{'data-source-heading':'true'},heading)]),
      node('div',{'id':wrapper,'data-editorial-notes':'true'},notes)]))
 return rows,node('main',{'id':'private-grouped-status-root','data-pagefind-ignore':'all'},contents)

def verify_grouped_status_dom(expected_raw,expected_sha256,html_raw):
 rows,expected=expected_document(expected_raw,expected_sha256)
 need(type(html_raw) is bytes and 0<len(html_raw)<=HTML_CAP)
 p=GroupedParsed();p.feed(html_raw.decode('utf-8','strict'));p.close()
 need(p.seen_doctype and not p.stack and len(p.roots)==1)
 html=p.roots[0];need(html[:2]==['html',{'lang':'en'}])
 parts=direct_blocks(html[2]);need(len(parts)==2 and parts[0][:2]==['head',{}] and parts[1][:2]==['body',{}])
 need(direct_blocks(parts[0][2])==[
  node('meta',{'charset':'utf-8'}),node('meta',{'name':'robots','content':'noindex,nofollow'}),node('title',children=[TITLE])])
 need(direct_blocks(parts[1][2])==[expected])
 return dict(schema=SCHEMA,expectedBundleSha256=expected_sha256,ownerCount=len(rows),htmlSha256=digest(html_raw),
  htmlBytes=len(html_raw),groupedNoticeDOMVerified=True,censusAuthority=False,roleAuthority=False,routeAuthority=False,
  searchAuthority=False,releaseAuthority=False)
