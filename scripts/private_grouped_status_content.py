"""Private grouped notice DTO to fixed inert ContentNodes; no route authority."""
from hashlib import sha256
import json
from private_grouped_repeal import J,need

def grouped_status_content(rows,expected_raw,expected_sha256):
 need(type(expected_raw) is bytes and 0<len(expected_raw)<=256*1024
      and sha256(expected_raw).hexdigest()==expected_sha256,'independent expected bundle mismatch')
 expected=json.loads(expected_raw)
 need(J(expected)==expected_raw and type(rows) is list and type(expected) is list and
      1<=len(rows)==len(expected)<=64,'bounded private grouped content')
 def element(tag,attrs,children):return dict(tag=tag,attrs=attrs,children=children)
 def atoms(items):
  out=[]
  for a in items:
   if a['kind']=='text':out.append(dict(text=a['text']))
   elif a['kind']=='date':out.append(element('time',{'datetime':a['date']},[dict(text=a['text'])]))
   elif a['kind']=='inert-locator':out.append(element('span',{'data-source-locator':a['locator']},[dict(text=a['text'])]))
   else:raise ValueError('unsupported grouped content atom')
  return out
 out=[element('h1',{},[dict(text='Private grouped status witness')])];seen=set()
 for row,witness in zip(rows,expected,strict=True):
  need(type(row) is dict and set(row)=={'schema','model','label','chapterIdentifier','path','fragment',
      'candidateOnly','roleAuthority','routeAuthority','searchEligible','releaseEligible'} and
      row['schema']=='usct.private-grouped-status-notice-candidate/v1' and row['path'] is None and
      row['candidateOnly'] is True and all(row[k] is False for k in ('roleAuthority','routeAuthority','searchEligible','releaseEligible')),
      'not a private grouped candidate')
  model=row['model'];owner=model['owner']; fragment='notice-'+owner
  need(type(witness) is dict and set(witness)=={'model','label','chapterIdentifier'}
       and J(model)==J(witness['model']) and row['label']==witness['label']
       and row['chapterIdentifier']==witness['chapterIdentifier']
       and owner not in seen and row['fragment']==fragment
       and model['status'] in ('omitted','repealed') and model['searchEligible'] is False,
       'independent grouped model mismatch')
  seen.add(owner)
  heading=element('h2',{'id':'notice-heading-'+owner},[
   element('span',{'data-source-num':row['label']},atoms(model['number'])),
   element('span',{'data-source-heading':'true'},atoms(model['heading']))])
  notes=[element('div',{'id':n['id'],'data-editorial-note':'true','data-source-role':n['topic']},
     [element('p',{},atoms(n['runs']))]) for n in model['notes']]
  out.append(element('section',{'id':fragment,'data-publisher-id':owner,
     'data-source-identifier':model['identifier'],'data-status':model['status']},[
      heading,element('div',{'id':model['wrapper'],'data-editorial-notes':'true'},notes)]))
 need(len(J(out))<=256*1024,'private grouped content cap')
 return out
