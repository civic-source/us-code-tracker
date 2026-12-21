"""Opt-in independent Appendix 50A source census. No default or publish caller.

A caller must independently authorize the original archive/member and expected
literal DTO commitment. No CLI, rendering, filesystem writes or release hooks.
"""
import hashlib
import json
import re
from xml.etree import ElementTree as ET
import zlib

from appendix_owner_inventory import NS as U, DC as D
from olrc_archive_member import read_pinned

T = "{http://purl.org/dc/terms/}"
META = (D+"title", D+"type", U+"docNumber", U+"docPublicationName", U+"property",
        D+"publisher", T+"created", D+"creator")
XML_S = " \t\r\n"
MEMBER = "usc50A.xml"
MAX_NOTICE = 4096
EDITION = re.compile(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?")
HEX = re.compile(r"[a-f0-9]{64}")


def need(ok,reason):
    if not ok:raise ValueError(reason)


def h(b):
    return hashlib.sha256(b).hexdigest()


def wire(obj,*,sorted_keys=True):
    return json.dumps(obj,ensure_ascii=False,sort_keys=sorted_keys,
                      separators=(",",":"),allow_nan=False).encode("utf-8")


class NoticeTree(ET.TreeBuilder):
    def __init__(self):
        super().__init__()
        self.depth=0
        self.starts=0
        self.pi_seen=False

    def start(self,tag,attrs):
        self.depth+=1;self.starts+=1
        need(self.depth<=6 and self.starts<=32 and len(attrs)<=16,"notice-shape-cap")
        for name in attrs:
            local=name.rsplit("}",1)[-1]
            need(local not in ("id","idref","identifier","status") and
                 not (name.startswith("{") and local in ("value","type","topic","role")),"notice-identity-forbidden")
        return super().start(tag,attrs)

    def end(self,tag):
        self.depth-=1
        return super().end(tag)

    def pi(self,target,text):
        need(not self.pi_seen and self.starts==0 and (target,text)==
             ("xml-stylesheet",'type="text/css" href="usctitle.css"'),"notice-pi")
        self.pi_seen=True

    def comment(self,_):
        raise ValueError("notice-comment")

    def doctype(self,*_):
        raise ValueError("notice-declaration")


def shape(node,names):
    kids=list(node)
    need(tuple(x.tag for x in kids)==names and not (node.text or "").strip(XML_S) and
         all(not (x.tail or "").strip(XML_S) for x in kids),"notice-closed-element-layout")
    return kids


def plain(node):
    text=node.text or ""
    need(len(node)==0 and text.strip(XML_S) and len(text.encode("utf-8"))<=2048,"notice-nonliteral")
    return text


def _observe(raw,pin):
    name,width,crc,digest,edition=pin
    need(name == MEMBER and type(edition) is str and EDITION.fullmatch(edition),"notice-member-edition")
    need(type(raw) is bytes and type(width) is int and 0<width==len(raw)<=MAX_NOTICE and h(raw)==digest and
         f"{zlib.crc32(raw):08x}"==crc,"notice-source-pin")
    raw.decode("utf-8",errors="strict")
    declaration=re.match(br'(?:\xef\xbb\xbf)?<\?xml(?=[ \t\r\n])',raw)
    if declaration:
        need(re.match(br'''(?:\xef\xbb\xbf)?<\?xml[ \t\r\n]+version=(['"])1\.0\1(?:[ \t\r\n]+encoding=(['"])(?:utf-8|UTF-8)\2)?(?:[ \t\r\n]+standalone=(['"])(?:yes|no)\3)?[ \t\r\n]*\?>''',raw[:256])
             is not None,"notice-declaration")
    need(not re.search(br"<!\s*(?:DOCTYPE|ENTITY)\b",raw,re.I),"notice-declaration")
    root=ET.fromstring(raw,parser=ET.XMLParser(encoding="utf-8",target=NoticeTree()))
    need(root.tag==U+"uscDoc","notice-document-root")
    meta,app=shape(root,(U+"meta",U+"appendix"))
    mt,typ,dn,public,positive,publisher,*tail=shape(meta,META)
    need(tuple(map(plain,(mt,typ,dn,public,positive,publisher)))==
         ("Title 50 Appendix","USCTitleAppendix","50a",edition,"no","OLRC") and
         positive.get("role")=="is-positive-law" and all(plain(x) for x in tail),"notice-native-metadata")
    number,heading,printed,notes=shape(app,(U+"num",U+"heading",U+"note",U+"notes"))
    primary,=shape(printed,(U+"p",)); editorial,=shape(notes,(U+"note",))
    secondary,=shape(editorial,(U+"p",))
    need(number.get("value")=="50a" and notes.get("type")=="uscNote" and
         printed.get("topic")==editorial.get("topic")=="miscellaneous","notice-native-roles")
    source=dict(edition=edition,memberName=name,memberBytes=width,memberSha256=digest,documentNumber="50a")
    notice=dict(kind="document-notice",number=plain(number),heading=plain(heading),
                paragraphs=[plain(primary),plain(secondary)])
    candidate=dict(schema="usct.appendix-candidate/v1",scope="50a-document-notice-only",releaseEligible=False,
                   source=source,records=[notice])
    notice_sha=h(wire(["usct.independent-notice-literals/v1",source,notice]))
    census_sha=h(wire(["usct.independent-zero-owner-notice-census/v1",list(pin),0,[],notice_sha]))
    # The raw literals and projection never leave this function.
    return dict(censusSha256=census_sha,noticeSha256=notice_sha,ownerCount=0,owners=[],
                noticeParagraphCount=2,sourceDtoSha256=h(wire(candidate,sorted_keys=False)))


def read_appendix_notice_census(archive_path, *, archive_bytes, archive_sha256,
                                archive_entries, edition, member_bytes, member_crc32,
                                member_sha256, expected_source_dto_sha256):
    """Return private metadata only after maintained exact held EOF + outer custody.

    Independently parsed notice literals must match the detached DTO commitment.
    A successful return cannot authorize a route, a role, release or a search.
    Archive, member and literal expectations are caller-supplied trusted pins;
    this helper does not procure them, establish their provenance or publish.
    """
    need(type(edition) is str and EDITION.fullmatch(edition) and
         type(member_bytes) is int and 0 < member_bytes <= MAX_NOTICE and
         type(member_crc32) is str and re.fullmatch(r"[a-f0-9]{8}",member_crc32) and
         all(type(x) is str and HEX.fullmatch(x) for x in
             (archive_sha256,member_sha256,expected_source_dto_sha256)),"notice-pinned-scope")
    pin = MEMBER,member_bytes,member_crc32,member_sha256,edition

    def observer(read):
        chunks = bytearray()
        while len(chunks)<member_bytes:
            part=read(member_bytes-len(chunks))
            need(bool(part),"notice-short-read")
            chunks.extend(part)
        need(read(1)==b"","notice-observer-eof")
        facts=_observe(bytes(chunks),pin)
        need(facts["sourceDtoSha256"]==expected_source_dto_sha256,"notice-detached-literal-parity")
        return facts

    observed=read_pinned(archive_path,archive_bytes,archive_sha256,MEMBER,member_bytes,member_sha256,
                         archive_entries=archive_entries,member_crc32=int(member_crc32,16),
                         verify_only=True,_observer=observer)
    return dict(schema="usct.private-independent-zero-owner-notice-receipt/v1",edition=edition,
                member=MEMBER,memberBytes=member_bytes,memberCrc32=member_crc32,memberSha256=member_sha256,
                archiveSha256=archive_sha256,originalMemberEofVerified=True,closedIndependentSourceCensus=True,
                routeAuthority=False,searchAuthority=False,roleAuthority=False,releaseEligible=False,**observed)
