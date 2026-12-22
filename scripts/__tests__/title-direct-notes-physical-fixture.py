"""Synthetic title/direct-Notes graph readback fixture. No source XML or archive."""
from copy import deepcopy
import json
from pathlib import Path
import re
import runpy
import sys

BASE='/us-code-tracker/'
ED='pl-120-2'
MEMBER='a'*64
ROOT='browse/title-3/'
CHAPTERS=('browse/title-3/chapter-2/','browse/title-3/chapter-5/')
STATUTES=('statute/title-3/chapter-2/section-7/','statute/title-3/chapter-5/section-21/')
ROLES={ROOT:'browse-title',CHAPTERS[0]:'browse-chapter',CHAPTERS[1]:'browse-chapter',
       STATUTES[0]:'statute',STATUTES[1]:'statute'}
EDGES=[
    [ROOT,CHAPTERS[0],'Chapter 2'],[ROOT,CHAPTERS[1],'Chapter 5'],
    [CHAPTERS[0],ROOT,'Title 3'],[CHAPTERS[0],STATUTES[0],'Fixture Seven'],
    [CHAPTERS[1],ROOT,'Title 3'],[CHAPTERS[1],STATUTES[1],'Fixture Twenty-One'],
    [STATUTES[0],CHAPTERS[0],'Chapter 2'],[STATUTES[1],CHAPTERS[1],'Chapter 5'],
]


def pub(i):
    return f'id{i:08x}-0000-0000-0000-000000000000'


def text(value):
    return dict(kind='text',text=value)


def ref(href,value):
    return dict(kind='ref',href=href,text=value)


# Independently authored typed input oracle, not inferred from markup or child scopes.
COMPOUND=dict(id=pub(102),notes=[
    dict(id=pub(103),topic='editorialNotes',role='crossHeading',heading='Editorial Notes'),
    dict(id=pub(104),topic='amendments',role=None,heading='Amendments',paragraphs=[[text('Synthetic amendment.')]]),
    dict(id=pub(105),topic='miscellaneous',role=None,heading='Crosswalk',paragraphs=[[text('Synthetic crosswalk.')]],
         table=dict(id=pub(106),headers=['Claim','Sources','Disposition'],rows=[
             [[text('One')],[ref('/us/pl/120/2','Synthetic Act'),text(' and '),ref('/us/stat/140/1','140 Stat. 1')],
              [text('No disposition')]]])),
    dict(id=pub(107),topic='statutoryNotes',role='crossHeading',heading='Statutory Notes and Related Subsidiaries'),
    dict(id=pub(108),topic='codification',role=None,heading='Codification',paragraphs=[[text('Synthetic codification.')]]),
    dict(id=pub(109),topic='repeals',role=None,heading='Repeals',paragraphs=[[text('Synthetic repeals.')]]),
])
DIRECT=[
    dict(id=pub(100),topic='enacting',sourceSlot=2,paragraph=[text('Enacted by '),
         ref('/us/act/2025-01-02/ch1/s1','Synthetic Act'),text(', '),ref('/us/stat/139/1','139 Stat. 1')]),
    dict(id=pub(101),topic='miscellaneous',sourceSlot=3,paragraph=[text('Current through\u2000synthetic edition')]),
]
ROOT_SOURCE=dict(titleId=pub(1),titleIdentifier='/us/usc/t3',edition=ED,memberSha256=MEMBER)
ROOT_PRESENTATION=dict(route=ROOT,owner=None,heading='SYNTHETIC TITLE',source=ROOT_SOURCE,
                       directNotes=DIRECT,content=COMPOUND)


def need(ok,why):
    if not ok:
        raise AssertionError(why)


def prepared_input(renderer):
    w,d=renderer['wire'],renderer['digest']
    children=[]
    descriptors=[]
    for i,(ch,num,heading,label) in enumerate(((2,7,'FIRST SYNTHETIC CHAPTER','Fixture Seven'),
                                                (5,21,'SECOND SYNTHETIC CHAPTER','Fixture Twenty-One'))):
        route,leaf=CHAPTERS[i],STATUTES[i]
        addr=f'/us/usc/t3/s{num}'
        chapter_label=f'Chapter {ch}'
        body=[dict(tag='h1',attrs={},children=[dict(text=label)]),
              dict(tag='p',attrs={},children=[dict(text='Invented statute companion.')])]
        owner=dict(route=leaf,owner=pub(10+i),identifier=addr,label=label,
                   bodySha256=d(w(body)),hold=None,sourceStatus=None,disposition='chapter')
        ctx=dict(schema='usct.private-reader-chapter-authority/v1',**{k:ROOT_SOURCE[k] for k in ('titleId','edition','memberSha256')},
                 chapterId=pub(20+i),chapterIdentifier=f'/us/usc/t3/ch{ch}',heading=heading,chapterNotes=None,owners=[owner])
        selected=dict(role='statute',owner=owner['owner'],identifier=addr,memberSha256=MEMBER,label=label)
        props=dict(base=BASE,edition=ED,route=route,content=None,
                   approved=dict(edition=ED,memberSha256=MEMBER,routes={
                       route:dict(role='browse-chapter',heading=heading,label=chapter_label,
                                  notes='none',notesId=None,links=[leaf]),
                       leaf:dict(role='statute',label=label)}))
        own=dict(base=BASE,edition=ED,route=leaf,selected=selected,content=body,approvedRoutes={
                    leaf:{**selected,'externalHrefs':[]}},
                 navigation=dict(edition=ED,memberSha256=MEMBER,titleLabel='Title 3',chapterLabel=chapter_label,
                                 routes={route:dict(role='browse-chapter',links=[leaf])}))
        cap=dict(schema='usct.private-reader-chapter-capsule/v1',partition=f'fixture-{i}',releaseEligible=False,
                 contextSha256=d(w(ctx)),browse=props,bodies={leaf:own})
        children.append((w(ctx),w(cap)))
        descriptors.append(dict(route=route,chapterId=ctx['chapterId'],contextSha256=d(w(ctx)),capsuleSha256=d(w(cap))))
    root=dict(route=ROOT,role='browse-title',owner=None,heading='SYNTHETIC TITLE',
              notes=dict(role='publisher-title-direct',id=pub(30),text='Synthetic compact title note.'))
    authority=dict(schema='usct.private-reader-title-authority/v1',**ROOT_SOURCE,rootSha256=d(w(root)),
                   children=descriptors,roles=ROLES,orderedEdges=EDGES)
    packet=dict(schema='usct.private-reader-title-composition/v1',authoritySha256=d(w(authority)),
                children=descriptors,root=root,orderedEdges=EDGES)
    policy=dict(schema='usct.private-reader-title-preparation-authority/v1',compositionSha256=d(w(packet)),
                compositionAuthoritySha256=d(w(authority)),rootPresentationSha256=d(w(ROOT_PRESENTATION)),
                roles=ROLES,orderedEdges=EDGES)
    return renderer['prepare_title_payloads'](w(packet),d(w(packet)),w(authority),d(w(authority)),children,
                                              w(ROOT_PRESENTATION),w(policy),d(w(policy)))


def fixtures(root):
    # Independent synthetic companions exercise all reciprocal graph edges.
    # Only the supplied root is physical Astro; companion HTML is not a render claim.
    head=b'<!doctype html><html><head><meta name="robots" content="noindex,nofollow"><meta name="candidate-edition" content="pl-120-2"></head><body>'
    def nav(role,path,label):
        return f'<nav aria-label="{role}"><a href="{BASE+path}">{label}</a></nav>'
    result={ROOT+'index.html':root}
    for i,(num,sec,h1,label) in enumerate(((2,7,'FIRST SYNTHETIC CHAPTER','Fixture Seven'),
                                           (5,21,'SECOND SYNTHETIC CHAPTER','Fixture Twenty-One'))):
        chapter,leaf=CHAPTERS[i],STATUTES[i]
        document_nav=nav('Source edition browse',ROOT,'Title 3')
        contents=nav('Sections',leaf,label)
        backlink=nav('Source edition browse',chapter,'Chapter '+str(num))
        result[chapter+'index.html']=head+f'<header>{document_nav}</header><main><h1>{h1}</h1>{contents}</main></body></html>'.encode()
        article=f'''<article data-publisher-id="{pub(10+i)}" data-candidate-role="statute" data-source-sha256="{MEMBER}" data-publisher-identifier="/us/usc/t3/s{sec}" data-served-path="{BASE+leaf}"><div id="current-statute-body" data-title="3" data-chapter="{num}" data-base="{BASE}"><h1>{label}</h1><p>Invented statute companion.</p></div></article>'''
        result[leaf+'index.html']=head+f'<header>{backlink}</header><main>{article}</main></body></html>'.encode()
    return result


def checked(renderer,prepared,root):
    routes=fixtures(root)
    check=renderer['check_title_graph_files']
    must_refuse=renderer['Refused']
    root_file=ROOT+'index.html'

    def refusal(reason,path,new_html,model=prepared):
        trial={**routes,path:new_html}
        if model is prepared:
            need(new_html!=routes[path],'invented mutation had no effect')
        try:
            check(trial,model)
        except must_refuse as exc:
            need(reason in str(exc),f'wrong refusal for {reason}: {exc}')
        else:
            raise AssertionError('accepted invalid private graph: '+reason)

    actual=check(routes,prepared)
    need(actual['files'][root_file]=={'bytes':len(root),'sha256':renderer['digest'](root)},'physical root hash differs')
    need(len(actual['files'])==5 and all(actual[k] is False for k in (
         'stageEligible','searchEligible','releaseEligible','completeTitleSourceReadback')),'proof or route scope broadened')

    # Find sidecar wrappers by independent publisher IDs, not attribute serialization order.
    def match(i):
        anchor=re.escape(pub(i).encode())
        found=list(re.finditer(rb'<div\b(?=[^>]*\bid="'+anchor+rb'")[^>]*>.*?</div>',root,re.S))
        need(len(found)==1,'independent root sidecar not present exactly once')
        return found[0]

    a,b=match(100),match(101)
    gap=root[a.end():b.start()]
    need(a.end()<=b.start() and not gap.strip(),'close ordered sibling sidecar fixture')
    first,second=a[0],b[0]
    empty=root[:a.start()]+root[b.end():]
    notes='title direct Notes identity'
    place='title direct Note placement'
    def swap_body(new):
        return root[:a.start()]+new+root[b.end():]
    refusal(notes,root_file,empty)
    for needle,sub in (
        (b'/us/act/2025-01-02/ch1/s1',b'/us/act/2025-01-02/ch1/s2'),
        (b'/us/stat/139/1',b'/us/stat/139/2'),
        (b'data-source-slot="2"',b'data-source-slot="02"'),
        (b'data-title-direct-note="enacting"',b'data-title-direct-note="miscellaneous"'),
        (pub(100).encode(),pub(904).encode()),
        ('Current through\u2000synthetic edition'.encode(),b'Current through synthetic edition'),
        (b'<p>Enacted by ',b'<p>Enacted by  '),
        (b'<p>Enacted by ',b'<p><b>Enacted by </b>'),
        (b'data-title-direct-note="enacting"',b'hidden data-title-direct-note="enacting"'),
    ):
        refusal(notes,root_file,root.replace(needle,sub,1))
    refusal(notes,root_file,swap_body(second+gap+first))
    refusal(place,root_file,swap_body(b'<div>'+first+gap+second+b'</div>'))
    refusal(place,root_file,empty.replace(b'<nav aria-label="Chapters">',first+gap+second+b'<nav aria-label="Chapters">',1))
    refusal(place,root_file,empty.replace(b'</main>',first+gap+second+b'</main>',1))
    refusal('markup inside physical title direct Note',root_file,
            root.replace(b'<p>Enacted by ',b'<p><!--invented-->Enacted by ',1))
    refusal('physical title direct Note literal cap',root_file,root.replace(b'Enacted by ',b'x'*4097,1))
    refusal('duplicate chapter document id',root_file,swap_body(first+first+gap+second))
    refusal('wrong physical title browse role',root_file,root.replace(b'noindex,nofollow',b'index,follow',1))
    refusal(notes,root_file,root.replace(b'<span data-source-locator="/us/act/2025-01-02/ch1/s1">Synthetic Act</span>',
                                       b'<a href="/us-code-tracker/public/">Synthetic Act</a>',1))
    for path in (CHAPTERS[0]+'index.html',STATUTES[0]+'index.html'):
        refusal('title direct Notes marker outside title root',path,routes[path].replace(b'</main>',
            b'<div data-title-direct-note="enacting" data-source-slot="2"><p>invented</p></div></main>',1))
    wrong=deepcopy(prepared)
    wrong['browseInputs'][ROOT]['directNotes'][0]['sourceSlot']=True
    refusal('wrong ordered ownerless direct title Notes',root_file,root,wrong)
    print('exact physical title direct Notes and 22 controls; no full-source or release authority')


def checked_compound(renderer, prepared, root):
    """Use the same actual Astro root; date/quote variants are readback-only HTML."""
    check = renderer['check_title_graph_files']

    def refusal(new_html, reason='title compound Notes identity', model=prepared):
        need(new_html != root, 'invented compound mutation had no effect')
        try:
            check(fixtures(new_html), model)
        except renderer['Refused'] as exc:
            need(reason in str(exc), f'wrong compound refusal for {reason}: {exc}')
        else:
            raise AssertionError('accepted invalid compound title Notes: '+reason)

    wrapper = re.escape(COMPOUND['id'].encode())
    sections = re.findall(rb'<section\b(?=[^>]*\bid="'+wrapper+rb'")[^>]*>.*?</section>', root, re.S)
    need(len(sections)==1, 'compound title fixture wrapper present exactly once')
    section = sections[0]
    omitted = root.replace(section, b'', 1)
    refusal(omitted)
    refusal(root.replace(b'/us/pl/120/2', b'/us/pl/120/9', 1))
    refusal(root.replace(b'<h2 id=', b'<h3 id=', 1).replace(b'</h2>', b'</h3>', 1))
    for old, new in (
        (b'data-note-role="crossHeading"', b'data-note-role="subheading"'),
        (b'<h4>Crosswalk</h4>', b'<h3>Crosswalk</h3>'),
        (b'<i>Claim</i>', b'<i>Claims</i>'),
        (b'<th scope="col">', b'<th scope="row">'),
        (b'<td><p>One', b'<td colspan="2"><p>One'),
        (b'140 Stat. 1</span>', b'140  Stat. 1</span>'),
        (b'Synthetic amendment.', b'Synthetic  amendment.'),
        (b'</h2> <div', b'</h2>&#8192;<div'),
        (b'<p>No disposition</p>', b'<p>Other disposition</p>'),
        (b'data-note-topic="codification"', b'data-note-topic="repeals"'),
        (b'aria-describedby="id', b'aria-label="id'),
    ):
        refusal(root.replace(old, new, 1))
    refusal(root.replace(section, b'<div>'+section+b'</div>', 1), 'title compound Notes placement')
    refusal(omitted.replace(b'<nav aria-label="Chapters">', section+b'<nav aria-label="Chapters">', 1),
            'title compound Notes placement')
    refusal(root.replace(b'<p>One</p>', b'<p><!--invented-->One</p>', 1),
            'markup inside physical title compound Notes')
    refusal(root.replace(b'<span data-source-locator="/us/pl/120/2">Synthetic Act</span>',
                         b'<a href="/us-code-tracker/browse/title-3/">Synthetic Act</a>', 1), 'active or void')

    # Add only an invented exact physical fragment and corresponding literal typed
    # model to test this verifier's date and inert quote support. Not an Astro claim.
    model = deepcopy(prepared)
    atoms = model['browseInputs'][ROOT]['input']['content']['notes'][1]['paragraphs'][0]
    atoms.extend((text(' On '), dict(kind='date',date='2024-02-29',text='Feb. 29'), text(' read '),
                  dict(kind='quote',origin='/us/pl/120/2',text='“Invented.”')))
    dated = root.replace(b'Synthetic amendment.</p>',
        ('Synthetic amendment. On <time datetime="2024-02-29">Feb. 29</time> read '
         '<span class="editorial-quote" data-source-quote-origin="/us/pl/120/2">“Invented.”</span></p>').encode(), 1)
    need(dated != root, 'date and quote fixture did not amend the existing paragraph')
    observed = check(fixtures(dated), model)
    need(all(observed[k] is False for k in ('stageEligible','searchEligible','releaseEligible',
             'completeTitleSourceReadback')), 'compound readback granted source or release authority')
    refusal(dated.replace(b'datetime="2024-02-29"', b'datetime="2024-02-28"', 1), model=model)
    refusal(dated.replace(b'data-source-quote-origin="/us/pl/120/2"',
                          b'data-source-quote-origin="/us/pl/120/3"', 1), model=model)
    print('exact physical title compound Notes and 20 controls; no full-source or release authority')


def main(argv):
    need(len(argv)==2 and argv[1] in ('--props','--readback'),'expected --props or --readback')
    renderer=runpy.run_path(str(Path(__file__).resolve().parents[1]/'render-private-reader-capsule.py'))
    prepared=prepared_input(renderer)
    if argv[1]=='--props':
        root=prepared['browseInputs'][ROOT]
        print(json.dumps({**root['input'],'directNotes':root['directNotes']},ensure_ascii=False))
    else:
        body=sys.stdin.buffer.read(16384+1)
        need(0<len(body)<=16384,'private root HTML fixture byte limit')
        checked(renderer,prepared,body)
        checked_compound(renderer,prepared,body)


if __name__=='__main__':
    main(sys.argv)
