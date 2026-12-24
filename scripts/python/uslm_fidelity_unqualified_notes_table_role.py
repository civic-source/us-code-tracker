"""Independent source-role-only map for a diagnostic table lane projection.

Call only with already authenticated PreparedSource and independently retained
inventory row. No source opening, table model or qualification/authority.
"""
import re
from collections import Counter
from uslm_fidelity import source_locator
from uslm_fidelity_inventory import U, SUBDIVISION_CONTAINERS
from uslm_fidelity_notes_tables import X, ID, source_models

def need(ok):
    if not ok:
        raise ValueError("Unqualified Notes table source-role held")

def native_root_chain(document,title):
    need(document.tag in {U+'uscDoc',U+'lawDoc'})
    mains=[e for e in document if e.tag.rsplit('}',1)[-1]=='main']
    need(len(mains)==1 and mains[0].tag==U+'main')
    main=mains[0]; identity='/us/usc/t'+title
    matching=[e for e in main if e.tag.rsplit('}',1)[-1]=='title' and e.get('identifier','').strip(' \t\r\n').casefold()==identity]
    need(len(matching)==1 and matching[0].tag==U+'title' and matching[0].get('identifier')==identity)
    need(not any(k.rsplit('}',1)[-1].casefold() in {'id','identifier'} and k not in {'id','identifier'} for n in (main,matching[0]) for k in n.attrib))
    return main,matching[0]


def role_only(source, row, title, expected_source_sha256, prepared=None):
    need(re.fullmatch(r"[1-9][0-9]?",title) is not None
         and re.fullmatch(r"[a-f0-9]{64}",expected_source_sha256) is not None
         and source.sha256==expected_source_sha256
         and type(row) is dict and set(row)=={"index","identifier","section","identityState","chapter","path","locator"}
         and type(row["index"]) is int and row["index"]>=0
         and row.get("identityState")=="canonical_single")
    owner_id=row.get("identifier")
    need(isinstance(owner_id,str) and re.fullmatch(r"/us/usc/t"+title+r"/s[0-9]+[A-Za-z]*",owner_id) is not None)
    need(row["section"]==owner_id.rsplit("/s",1)[1]
         and isinstance(row["chapter"],str) and re.fullmatch(r"[A-Za-z0-9-]+",row["chapter"]) is not None
         and row["path"]==f'statutes/title-{title}/chapter-{row["chapter"]}/section-{row["section"]}.md')
    section=source.section(owner_id)
    pub=section.get("id","")
    need(section.tag==U+"section" and ID.fullmatch(pub) is not None
         and source.section(owner_id,publisher_id=pub) is section)
    parents=prepared[0] if prepared is not None else {child:parent for parent in source.document.iter() for child in parent}
    path=[]; node=section
    while node in parents:
        node=parents[node]; path.append(node); need(len(path)<=64)
    path.reverse()
    main,title_node=native_root_chain(source.document,title) if prepared is None else prepared[5]
    need(len(path)>=4 and path[0] is source.document and path[0].tag in {U+"uscDoc",U+"lawDoc"}
         and path[1] is main and path[2] is title_node
         and [n.tag for n in path[1:3]]==[U+"main",U+"title"]
         and path[2].get("identifier")=="/us/usc/t"+title
         and all(n.tag in SUBDIVISION_CONTAINERS and n.tag!=U+"subdivision" for n in path[3:])
         and sum(n.tag==U+"chapter" for n in path[3:])==1
         and source_locator(section,parents)==row.get("locator"))
    chapter=next(n for n in reversed(path) if n.tag==U+"chapter")
    need(re.fullmatch(r"/us/usc/t"+title+r"/(?:[A-Za-z0-9-]+/)*ch"+re.escape(str(row.get("chapter"))),
                      chapter.get("identifier","")) is not None)
    need(not any(k.rsplit("}",1)[-1].casefold()=="status" for k in section.attrib))
    tables=[n for n in section.iter() if n.tag.rsplit("}",1)[-1]=="table"]
    need(len(tables)==1 and tables[0].tag==X+"table")
    table=tables[0]; note=parents[table]; wrapper=parents.get(note)
    need(wrapper is not None and parents.get(wrapper) is section and wrapper.tag==U+"notes"
         and set(wrapper.attrib)=={"id","type"} and wrapper.get("type")=="uscNote"
         and note.tag==U+"note" and set(note.attrib)=={"id","topic"}
         and note.get("topic")=="historicalAndRevision"
         and 1<=len(wrapper)<=32 and all(n.tag==U+"note" for n in wrapper)
         and len(note)>=1 and note[0] is table and all(n.tag==U+"p" for n in note[1:]))
    need(set(table.attrib)=={"class","id","style","width"} and table.get("class")=="HNR" and table.get("width")=="50%")
    # Closed native mixed-role exclusion; reject aliases rather than allowing
    # the prefix-stripped candidate parser to interpret them.
    for node in section.iter():
        need(node.tag.rsplit("}",1)[-1] not in {"signature","quotedContent","subdivision"})
        for key,value in node.attrib.items():
            local=key.rsplit("}",1)[-1].casefold()
            if local in {"class","type","role","topic","status","idref"}:
                need(key==local)
                if local in {"class","type","role","topic"}:
                    need(all(token.casefold() not in {"footnoteref","footnote","footnotereference","footnotemark"} for token in value.split()))
                else:need(local!="status" and local!="idref")
    # Admitted source model uses established HNR path, never this diagnostic.
    try:source_models(source.document,section,None if prepared is None else prepared[1])
    except ValueError:pass
    else:raise ValueError("Admitted HNR uses reviewed table projection")
    ids=[pub,wrapper.get("id",""),note.get("id",""),table.get("id","")]
    need(all(ID.fullmatch(i) for i in ids) and len(set(ids))==4)
    if prepared is None:
        targets=set(ids); counts=Counter(); owner_count=0
        for n in source.document.iter():
            for k,v in n.attrib.items():
                local=k.rsplit("}",1)[-1].casefold(); folded=v.strip(" \t\r\n").casefold()
                if local=="id" and folded in targets:
                    need(k=="id" and v==folded); counts[folded]+=1
                if local=="identifier" and folded==owner_id.casefold():
                    need(k=="identifier" and v==owner_id); owner_count+=1
    else:
        _,counts,owners,bad_ids,bad_owners,_=prepared
        need(not set(ids)&bad_ids and owner_id.casefold() not in bad_owners)
        owner_count=owners[owner_id.casefold()]
    need(owner_count==1 and all(counts[i]==1 for i in ids))
    coordinates=[list(section).index(wrapper),list(wrapper).index(note),list(note).index(table)]
    need(all(0<=i<=511 for i in coordinates))
    return {"ownerIdentifier":owner_id,"publisherId":pub,"wrapperId":ids[1],"noteId":ids[2],
            "tableId":ids[3],"path":coordinates}

def inventory_unqualified_notes_roles(source, result):
    """One native role census shared by all eligible rows; no raw text emitted."""
    title=result["title"]
    try: root_chain=native_root_chain(source.document,title)
    except ValueError: return
    rows=[]; ids=set(); owners={}
    for row in result["records"]:
        if set(row)!={"index","identifier","section","identityState","chapter","path","locator"} or row.get("identityState")!="canonical_single":
            continue
        try: section=source.section(row["identifier"])
        except ValueError: continue
        if not any(n.tag.rsplit("}",1)[-1]=="table" for n in section.iter()):
            continue
        rows.append(row); owners.setdefault(row["identifier"].casefold(),set()).add(row["identifier"])
        for n in section.iter():
            if n is section or n.tag.rsplit("}",1)[-1] in {"notes","note","table"}:
                value=n.get("id","")
                if ID.fullmatch(value): ids.add(value.casefold())
        need(len(rows)<=25600 and len(ids)<=100000)
    parents={child:parent for parent in source.document.iter() for child in parent}
    counts=Counter(); owner_counts=Counter(); bad_ids=set(); bad_owners=set()
    for node in source.document.iter():
        for key,value in node.attrib.items():
            local=key.rsplit("}",1)[-1].casefold(); folded=value.strip(" \t\r\n").casefold()
            if local=="id" and folded in ids:
                counts[folded]+=1
                if key!="id" or value!=folded: bad_ids.add(folded)
            if local=="identifier" and folded in owners:
                owner_counts[folded]+=1
                if key!="identifier" or owners[folded]!={value}: bad_owners.add(folded)
    prepared=(parents,counts,owner_counts,bad_ids,bad_owners,root_chain)
    for row in rows:
        try:
            role=role_only(source,row,title,result["source_xml_sha256"],prepared)
        except ValueError:
            continue
        row["unqualifiedNotesTableRole"]=role
