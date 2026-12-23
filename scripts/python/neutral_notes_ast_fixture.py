from collections import Counter
import hashlib,json
from xml.etree import ElementTree as ET

U="http://xml.house.gov/schemas/uslm/1.0"
N="{"+U+"}"
def uid(n):return "id00000000-0000-0000-0000-"+str(n).zfill(12)
def canon(v):return json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def sha(b):return hashlib.sha256(b).hexdigest()
OWNER,TITLE,CHAPTER,WRAPPER=uid(1),uid(2),uid(3),uid(4)
TITLE_LOC="/us/usc/t99";CHAPTER_LOC=TITLE_LOC+"/ch1";LOC=TITLE_LOC+"/s1"
XML=(f'<section xmlns="{U}" id="{OWNER}" identifier="{LOC}"><num value="1">1</num>'
     f'<notes id="{WRAPPER}" type="uscNote">\n'
     f'<note id="{uid(5)}" topic="editorialNotes" style="-uslm-lc:I74" role="crossHeading">'
     '<heading class="centered"> <b>Invented cross heading</b>\t</heading>\n</note>\n'
     f'<note id="{uid(6)}" topic="amendments" style="-uslm-lc:I74">'
     '<heading class="centered smallCaps">Invented amendments</heading>\n'
     '<p class="indent0" style="-uslm-lc:I21">Before <ref href="/us/pl/120/1">PL</ref>, '
     '<ref href="urn:invented:opaque">Opaque</ref>.</p>\n</note>\n'
     f'<note id="{uid(7)}" topic="unclassified publisher topic" style="-uslm-lc:I74" role="crossHeading">'
     '<heading class="centered"><b>Invented category</b></heading></note>\n'
     f'<note id="{uid(8)}" topic="executiveOrder" style="-uslm-lc:I86">\n'
     '<heading class="centered smallCaps">Invented multi paragraph</heading>\n'
     '<p class="indent0" style="-uslm-lc:I21">A <date date="2024-02-29">same day</date>, '
     '<date date="2025-02-28">same day</date>, <date date="2026-02-28">same day</date>.</p>\n'
     '<p class="indent0" style="-uslm-lc:I21"><ref href="/us/usc/t99/s2">Same display</ref> '
     '<date date="2024-02-29">same day</date>, <ref href="/us/stat/1/2">Stat</ref> '
     '<ref href="/us/usc/t99/s3">Same display</ref>.</p>\n'
     + ''.join(f'<p class="indent0" style="-uslm-lc:I21">Invented literal {i}.</p>\n' for i in range(1,6))+
     '</note>\n</notes>\t</section>')
def fixture_events(node):
    # Test-only generic XML infoset tape, independent of the production projector.
    yield ["open",node.tag,[list(pair) for pair in sorted(node.attrib.items())]]
    if node.text:yield ["text",node.text]
    for child in node:
        yield from fixture_events(child)
        if child.tail:yield ["tail",child.tail]
    yield ["close",node.tag]
ROOT=ET.fromstring(XML)
FRAME=canon(dict(context=[[N+"title",TITLE_LOC,TITLE],[N+"chapter",CHAPTER_LOC,CHAPTER]],
                 events=list(fixture_events(ROOT)),ownerOrdinal=0,outcome="ordinary"))
SCOPE=dict(schema="usct.private-owner-notes-frame-scope/v1",member="usc99.xml",edition="Online@120-1",
           memberSha256="a"*64,owner=OWNER,identifier=LOC,ownerOrdinal=0,
           physicalOrdinals=[0,1,0,1,1],ownerQName=N+"section",publisherStatus=None,frameSha256=sha(FRAME))
PIN=sha(canon(SCOPE))
def text(v):return dict(kind="text",text=v)
def ref(l,v):return dict(kind="ref",locator=l,text=v)
def dt(i,v="same day"):return dict(kind="date",iso=i,text=v)
def head(cls,kind,v,lead="",inner="",tail=""):
    return dict(**{"class":cls},body=dict(kind=kind,text=v),leadingWhitespace=lead,
                innerTrailingWhitespace=inner,followingWhitespace=tail)
def p(*atoms):return dict(**{"class":"indent0"},style="-uslm-lc:I21",atoms=list(atoms),followingWhitespace="\n")
def note(i,topic,style,role,h,pp,lead="",tail="\n"):
    return dict(id=uid(i),topic=topic,style=style,role=role,heading=h,paragraphs=pp,
                leadingWhitespace=lead,followingWhitespace=tail)
# Independently literal expected model, not produced by ET or candidate projector.
WANT=dict(schema="usct.private-neutral-notes-ast/v1",member="usc99.xml",edition="Online@120-1",memberSha256="a"*64,
          owner=OWNER,identifier=LOC,ownerOrdinal=0,frameSha256=sha(FRAME),scopeSha256=PIN,wrapperSlot=1,
          wrapper=dict(id=WRAPPER,type="uscNote",leadingWhitespace="\n",followingWhitespace="\t",notes=[
          note(5,"editorialNotes","-uslm-lc:I74","crossHeading",head("centered","strong","Invented cross heading"," ","\t","\n"),[]),
          note(6,"amendments","-uslm-lc:I74",None,head("centered smallCaps","text","Invented amendments",tail="\n"),
               [p(text("Before "),ref("/us/pl/120/1","PL"),text(", "),ref("urn:invented:opaque","Opaque"),text("."))]),
          note(7,"unclassified publisher topic","-uslm-lc:I74","crossHeading",head("centered","strong","Invented category"),[]),
          note(8,"executiveOrder","-uslm-lc:I86",None,head("centered smallCaps","text","Invented multi paragraph",tail="\n"),
               [p(text("A "),dt("2024-02-29"),text(", "),dt("2025-02-28"),text(", "),dt("2026-02-28"),text(".")),
                p(ref("/us/usc/t99/s2","Same display"),text(" "),dt("2024-02-29"),text(", "),ref("/us/stat/1/2","Stat"),text(" "),
                  ref("/us/usc/t99/s3","Same display"),text(".")),
                *[p(text(f"Invented literal {i}.")) for i in range(1,6)]],lead="\n")
          ]))
COUNTS=Counter(node.get("id") for node in ROOT.iter() if node.get("id") is not None)
