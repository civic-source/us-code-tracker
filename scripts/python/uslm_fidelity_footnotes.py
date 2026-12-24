"""Independent exact single-pair current aggregate footnote witness.

No publication or source authority. Supports native direct nested content and
one section-content paragraph with a dated Stat sibling sequence, plus a
plain single-pair native paragraph under direct or nested content. Callers
must still compare all original text lanes and structural list placement.
"""
from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import date
import re
import xml.etree.ElementTree as ET
from urllib.parse import unquote

NS="{http://xml.house.gov/schemas/uslm/1.0}"
ID=re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,95}")
MARKER=re.compile(r"[0-9]{1,6}")
STRUCTURAL={NS+k for k in ("subsection","paragraph","subparagraph","clause","subclause")}


def need(ok):
    if not ok:raise ValueError("aggregate-footnote-shape-held")


def xml_s(value):
    return not (value or "").strip(" \t\r\n")


def plain(element,role,attrs):
    need(element.tag==NS+role and set(element.attrib)==set(attrs) and len(element)==0
         and type(element.text) is str and bool(element.text.strip()))
    return element.text


def slot_path(section,node,parents):
    slots=[]
    while node is not section:
        parent=parents[node];slots.append(list(parent).index(node));node=parent
    return list(reversed(slots))


def global_alias_count(document,attribute,target):
    return sum(1 for e in document.iter() for k,v in e.attrib.items()
               if k.rsplit("}",1)[-1].casefold()==attribute and v.strip(" \t\r\n").casefold()==target.casefold())


def identity_alias(element):
    return any(k.rsplit("}",1)[-1].casefold() in {"id","identifier"} and k not in {"id","identifier"}
               for k in element.attrib)


def native_plain_lineages(document, sections):
    """Independent exact native title/chapter ancestry, no foreign same-local role.
    Existing private plain-paragraph profile excludes subdivision combinations.
    Walk native containers once, without scanning source text or adding parent maps."""
    result=set()
    if document.tag!=NS+"uscDoc":return result
    mains=[e for e in document if e.tag.rsplit("}",1)[-1]=="main"]
    if len(mains)!=1 or mains[0].tag!=NS+"main":return result
    titles=[e for e in mains[0] if e.tag.rsplit("}",1)[-1]=="title"]
    title_counts={}
    for e in titles:
        key=e.get("identifier","").strip(" \t\r\n").casefold()
        title_counts[key]=title_counts.get(key,0)+1
    containers={NS+k for k in ("subtitle","part","subpart","chapter","subchapter","division")}
    for title in titles:
        identifier=title.get("identifier","")
        match=re.fullmatch(r"/us/usc/t([1-9][0-9]?)",identifier)
        if title.tag!=NS+"title" or not match or identity_alias(title) or title_counts.get(identifier)!=1:
            continue
        number=match.group(1)
        stack=[(e,False) for e in title]
        while stack:
            element,chapter=stack.pop()
            if element.tag==NS+"section":
                if (chapter and element in sections and not identity_alias(element)
                        and re.fullmatch(r"/us/usc/t"+number+r"/s[1-9][0-9]*[a-z]?",element.get("identifier",""))):
                    result.add(element)
                continue
            if element.tag not in containers or identity_alias(element):continue
            if element.tag==NS+"chapter":
                # The full identifier must name this title, not a suffix or
                # a foreign same-local chapter. Do not coerce unsupported nesting.
                if chapter or not re.fullmatch(r"/us/usc/t"+number+r"/(?:[A-Za-z0-9-]+/)*ch[A-Za-z0-9-]+",element.get("identifier","")):
                    continue
                chapter=True
            stack.extend((child,chapter) for child in element)
    return result


def pair_alias_counts(document, sections):
    """Collect only potentially relevant bounded native identity strings,
    then count their folded aliases in one document walk (saturating at 2).
    Never turn a partial scan into uniqueness evidence."""
    targets = set()
    identifiers = set()
    selected = set()
    for section in sections:
        if not any(node.get("class") == "footnoteRef" for node in section.iter()):
            continue
        selected.add(section)
        owner=section.get("identifier","")
        if re.fullmatch(r"/us/usc/t[1-9][0-9]?/s[1-9][0-9]*[a-z]?",owner):
            identifiers.add(owner.casefold())
        for element in section.iter():
            for key, value in element.attrib.items():
                if key.rsplit("}", 1)[-1].casefold() in {"id", "idref"}:
                    folded = value.strip(" \t\r\n").casefold()
                    if ID.fullmatch(folded):
                        targets.add(folded)
    counts = {}
    if not targets:
        return counts
    for element in document.iter():
        for key, value in element.attrib.items():
            attribute = key.rsplit("}", 1)[-1].casefold()
            folded = value.strip(" \t\r\n").casefold()
            if (attribute in {"id", "idref"} and folded in targets
                    or attribute == "identifier" and folded in identifiers):
                item = (attribute, folded)
                counts[item] = min(2, counts.get(item, 0) + 1)
    for section in native_plain_lineages(document,selected):
        counts[("native-plain-lineage",section.get("identifier").casefold())]=1
    return counts


def alias_value(element,key):
    return [v for k,v in element.attrib.items() if k.rsplit("}",1)[-1].casefold()==key]


@dataclass(frozen=True)
class Pair:
    id: str
    marker: str
    ref: ET.Element
    note: ET.Element
    parent: ET.Element
    owner: str
    publisher_id: str
    parent_publisher_id: str
    content_path: tuple[int,...]
    profile: str
    definition_text: str
    occurrence_locator: str


def derive_single_pair(document,section,alias_counts=None):
    """Strict source-native, parent-scoped pair; all other shapes remain held."""
    from uslm_fidelity import source_locator
    need(section.tag==NS+"section" and re.fullmatch(r"/us/usc/t[1-9][0-9]?/s[1-9][0-9]*[a-z]?",section.get("identifier",""))
         and ID.fullmatch(section.get("id","")) and "status" not in section.attrib)
    def count(attribute,target):
        return (global_alias_count(document,attribute,target) if alias_counts is None
                else alias_counts.get((attribute,target.casefold()),0))
    owner_id=section.get("id");need(count("id",owner_id)==1)
    parents={c:p for p in section.iter() for c in p}
    refs=[e for e in section.iter() if "footnoteRef" in alias_value(e,"class")]
    notes=[e for e in section.iter() if "footnote" in alias_value(e,"type")]
    need(len(refs)==len(notes)==1)
    ref,note=refs[0],notes[0]
    marker=plain(ref,"ref",{"class","idref"})
    need(MARKER.fullmatch(marker) and ref.get("class")=="footnoteRef" and
         note.tag==NS+"note" and set(note.attrib)=={"id","type"} and note.get("type")=="footnote")
    note_id=note.get("id","")
    need(ID.fullmatch(note_id) and note_id!=owner_id and ref.get("idref")==note_id and
         count("id",note_id)==1 and count("idref",note_id)==1)
    need(ref in parents and note in parents and parents[ref] is parents[note] and ref.tail in (None,"") and
         len(note)==1 and note.text in (None,"") and plain(note[0],"num",set())==marker and
         isinstance(note[0].tail,str) and note[0].tail.strip() and isinstance(note.tail,str) and note.tail.strip())
    parent=parents[ref];children=list(parent)
    need(children[:2]==[ref,note] and isinstance(parent.text,str) and parent.text.strip())
    if parent.tag==NS+"content":
        need(not parent.attrib and len(children)==2 and parent in parents)
        containing=parents[parent]
        need(containing.tag in STRUCTURAL and ID.fullmatch(containing.get("id","")))
        ancestor=containing
        while ancestor is not section:
            need(ancestor.tag in STRUCTURAL and ancestor in parents);ancestor=parents[ancestor]
        parent_id=containing.get("id")
        need(parent_id not in (owner_id,note_id) and count("id",parent_id)==1)
        profile="direct-content";content_path=slot_path(section,parent,parents)
    elif parent.tag==NS+"p" and len(children)==2:
        # Distinct plain paragraph profile. Native role/namespace and ancestor,
        # single paragraph, no optional inline or date/Stat siblings.
        need(parent.attrib in ({},{"class":"indent0","style":"-uslm-lc:I11"})
             and parent in parents and not alias_value(section,"status") and not identity_alias(section)
             and count("identifier",section.get("identifier"))==1)
        need(section in native_plain_lineages(document,{section}) if alias_counts is None else
             alias_counts.get(("native-plain-lineage",section.get("identifier").casefold()),0)==1)
        need(all(e.tag.startswith(NS) and e.tag.rsplit("}",1)[-1] not in
                 {"table","signature","item","subitem","subdivision"} and
                 (e is section or e.tag!=NS+"section") for e in section.iter()))
        content=parents[parent]
        need(content.tag==NS+"content" and not content.attrib and list(content)==[parent]
             and xml_s(content.text) and xml_s(parent.tail) and content in parents)
        containing=parents[content]
        need((containing is section or containing.tag in STRUCTURAL)
             and sum(c.tag.rsplit("}",1)[-1] in {"content","chapeau"} for c in containing)==1)
        ancestor=containing
        while ancestor is not section:
            need(ancestor.tag in STRUCTURAL and ancestor in parents and not alias_value(ancestor,"status")
                 and not identity_alias(ancestor))
            ancestor=parents[ancestor]
        parent_id=containing.get("id","")
        need(ID.fullmatch(parent_id) and parent_id!=note_id and count("id",parent_id)==1
             and (containing is section)==(parent_id==owner_id))
        content_path=slot_path(section,parent,parents)
        need(2<=len(content_path)<=8 and all(0<=i<=511 for i in content_path))
        profile="paragraph-plain"
    else:
        need(parent.tag==NS+"p" and parent.attrib=={"class":"indent0","style":"-uslm-lc:I11"} and
             parent in parents and len(children)==4)
        content=parents[parent]
        need(content.tag==NS+"content" and not content.attrib and list(content)==[parent] and
             xml_s(content.text) and xml_s(parent.tail) and parents.get(content) is section)
        dt,stat=children[2:]
        plain(dt,"date",{"date"});plain(stat,"ref",{"href"})
        value=dt.get("date","")
        need(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}",value) and not value.startswith("0000"))
        try:need(date.fromisoformat(value).isoformat()==value)
        except ValueError:need(False)
        need(re.fullmatch(r"/us/stat/[1-9][0-9]{0,5}/[1-9][0-9]{0,5}",stat.get("href","")) and
             isinstance(dt.tail,str) and dt.tail and isinstance(stat.tail,str) and stat.tail.strip())
        parent_id=owner_id;profile="paragraph-date-stat";content_path=slot_path(section,parent,parents)
    return Pair(note_id,marker,ref,note,parent,section.get("identifier"),owner_id,parent_id,
                tuple(content_path),profile,note[0].tail,source_locator(ref,parents))


def verify_single_pair_html(document,section,html,fragment,alias_counts=None):
    """Parse raw HTML before choosing a paired target. The ordinary oracle's
    parser remains unchanged; this opt-in path rejects ambiguous duplicate
    attributes instead of inheriting dict()'s last-value interpretation."""
    from uslm_fidelity import PageParser,walk

    class FootnotePageParser(PageParser):
        def handle_starttag(self,tag,attrs):
            names=[name.casefold() for name,_ in attrs]
            need(len(names)==len(set(names)))
            super().handle_starttag(tag,attrs)

    parser=FootnotePageParser()
    parser.feed(html);parser.close()
    roots=[parser.root] if fragment else [node for node in walk(parser.root)
                                         if node.attrs.get("id")=="current-statute-body"]
    need(len(parser.stack)==1 and len(roots)==1)
    return _verify_single_pair_dom(document,section,roots[0],alias_counts,parser.root)


def paired_ancestry(node):
    """Refuse explicit hidden/styled/inert ancestry of the actual pair, not
    unrelated note attributes. External CSS/browser layout is not qualified."""
    while node is not None:
        need(not {"hidden","style","aria-hidden","inert"}.intersection(node.attrs)
             and node.tag not in {"head","script","style","template","noscript","details","dialog"})
        node=node.parent


def _verify_single_pair_dom(document,section,html_root,alias_counts=None,document_root=None):
    """Qualify pair association and exact normalized text position, not date/ref DOM.
    Existing independent complete text/list witness must also pass.
    """
    from uslm_fidelity import source_lanes,page_lanes,page_text,normalized,walk,Node
    pair=derive_single_pair(document,section,alias_counts)
    expected_id="civic-fn-"+pair.id;ref_id="civic-fnref-"+pair.id
    all_nodes=list(walk(html_root))
    # A full document can contain anchors preceding or following the selected
    # statute body. Enforce uniqueness and closure over the actual document,
    # but keep original source/text/list comparisons scoped to the body.
    scope_nodes=all_nodes if document_root is None or document_root is html_root else list(walk(document_root))
    refs=[n for n in scope_nodes if n.attrs.get("role")=="doc-noteref"]
    definitions=[n for n in scope_nodes if n.attrs.get("role")=="doc-footnote"]
    backs=[n for n in scope_nodes if n.attrs.get("role")=="doc-backlink"]
    need(len(refs)==len(definitions)==len(backs)==1)
    ref,definition,back=refs[0],definitions[0],backs[0]
    need(all(any(node is endpoint for node in all_nodes) for endpoint in (ref,definition,back)))
    need(ref.tag=="a" and ref.attrs=={"id":ref_id,"href":"#"+expected_id,"role":"doc-noteref"} and ref.children==[pair.marker]
         and definition.tag=="p" and definition.attrs=={"id":expected_id,"role":"doc-footnote"}
         and len(definition.children)>=2 and definition.children[0] is back
         and all(isinstance(child,str) for child in definition.children[1:])
         and back.tag=="a" and back.attrs=={"href":"#"+ref_id,"role":"doc-backlink",
                                          "aria-label":"Back to reference "+pair.marker}
         and back.children==[pair.marker]
         and normalized(page_text(definition))==normalized(pair.marker+" "+pair.definition_text))
    for node in (ref,definition,back):
        paired_ancestry(node)
    for identifier in (ref_id,expected_id):
        need(sum(1 for n in scope_nodes if n.attrs.get("id")==identifier)==1)
    reserved=[]
    for n in scope_nodes:
        href=n.attrs.get("href") or ""
        decoded=unquote(href)
        if decoded.startswith(("#civic-fn-","#civic-fnref-")):
            need(decoded==href)
            reserved.append(n)
    need(len(reserved)==2 and any(n is ref for n in reserved) and any(n is back for n in reserved))
    parent={c:p for p in section.iter() for c in p}
    expected=source_lanes(section,parent)
    actual,operative=page_lanes(html_root)
    need(expected==actual and any(n is ref for n in operative) and not any(n is definition for n in operative))
    # Mark only copies and reuse the original independent lane projection,
    # verifying the reference/returned marker positions amid equal visible text.
    sentinel="CIVIC-WITNESS-FOOTNOTE-SLOT"
    need(all(sentinel not in text for text in (*expected.values(),*actual.values())))
    copied=deepcopy(section); nodes=list(section.iter()); copies=list(copied.iter())
    copied_ref=next(c for original,c in zip(nodes,copies) if original is pair.ref)
    copied_note=next(c for original,c in zip(nodes,copies) if original is pair.note)
    copied_ref.text=sentinel+pair.marker;copied_note[0].text=sentinel+pair.marker
    expected_marked=source_lanes(copied,{c:p for p in copied.iter() for c in p})
    rendered=deepcopy(html_root);rendered_nodes=list(walk(rendered))
    copied_html_ref=next(c for original,c in zip(all_nodes,rendered_nodes) if original is ref)
    copied_html_back=next(c for original,c in zip(all_nodes,rendered_nodes) if original is back)
    copied_html_ref.children=[sentinel+pair.marker];copied_html_back.children=[sentinel+pair.marker]
    actual_marked,_=page_lanes(rendered)
    need(expected_marked==actual_marked)
    return pair
