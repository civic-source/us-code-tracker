"""Invented retained frame-pin bridge; no genuine source or claims."""
import hashlib,json,os,tempfile,unittest,zlib
from pathlib import Path
from unittest.mock import patch
import private_retained_frame_pins as f
from private_restored_batch_runner import stamp
U="http://xml.house.gov/schemas/uslm/1.0";N="{"+U+"}"
def uid(i):return "id00000000-0000-0000-0000-"+str(i).zfill(12)
def canon(x):return json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def sha(b):return hashlib.sha256(b).hexdigest()
def wire(x):return json.dumps(x,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode()
def domain(k,x):return sha(k.encode()+b"\0"+wire(x))
def append(h,x):
 b=wire(x);h.update(len(b).to_bytes(4,"big"));h.update(b)
def fixture():
 title="/us/usc/t54";chapter=title+"/ch1";edition="Online@120-1"
 source=(f'<uscDoc xmlns="{U}" identifier="{title}"><meta><docNumber>54</docNumber>'
         f'<docPublicationName>{edition}</docPublicationName></meta><main><title id="{uid(10)}" identifier="{title}">'
         f'<num value="54">54</num><chapter id="{uid(11)}" identifier="{chapter}"><num value="1">1</num>'
         + ''.join(f'<section id="{uid(i)}" identifier="{title}/s{i}"><num value="{i}">{i}</num><heading>Invented {i}</heading></section>' for i in (1,2))
         + '</chapter></title></main></uscDoc>').encode()
 m=sha(source);member="usc54.xml"
 roster=[];rows=[];scopes=[]
 ih=hashlib.sha256(b"usct-identity-census-v1\0");gh=hashlib.sha256(b"usct-coordinates-v1\0")
 for i in (1,2):
  loc=title+"/s"+str(i);owner=uid(i)
  coords=[[U+" uscDoc",0,title,None],[U+" main",1,None,None],[U+" title",0,title,uid(10)],
          [U+" chapter",1,chapter,uid(11)],[U+" section",i,loc,owner]]
  co=domain("usct-large-coordinate-v1",coords)
  row=[1,i-1,"native",domain("usct-native-owner-id-v1",owner),domain("usct-native-locator-v1",loc),"active",co,"unseen"]
  roster.append(wire(row)+b"\n");append(ih,row[:6]);append(gh,co)
  rows.append(dict(ordinal=i-1,owner=owner,identifier=loc,publisherStatus="active",physical=[1,i-1],coordinateSha256=co,coordinates=coords))
  frame=canon(dict(context=[[N+"title",title,uid(10)],[N+"chapter",chapter,uid(11)]],ownerOrdinal=i-1,outcome="ordinary",
     events=[["open",N+"section",[["id",owner],["identifier",loc]]],["open",N+"num",[["value",str(i)]]],
             ["text",str(i)],["close",N+"num"],["open",N+"heading",[]],["text","Invented "+str(i)],
             ["close",N+"heading"],["close",N+"section"]]))
  scope=dict(schema="usct.private-owner-notes-frame-scope/v1",member=member,edition=edition,memberSha256=m,
     owner=owner,identifier=loc,ownerOrdinal=i-1,physicalOrdinals=[0,1,0,1,i],ownerQName=N+"section",
     publisherStatus=None,frameSha256=sha(frame))
  scopes.append([scope,sha(canon(scope))])
 rr=b"".join(roster)
 census=canon(dict(schema="usct.private-independent-native-ordered-census/v1",edition=edition,member=member,memberSha256=m,
   memberBytes=len(source),memberCrc32=f"{zlib.crc32(source):08x}",archiveSha256="a"*64,comparedRosterSha256=sha(rr),
   originalMemberEofVerified=True,independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,
   nativeOwners=2,publisherStatuses={"active":2},orderedIdentitySha256=ih.hexdigest(),nativeCoordinatesSha256=gh.hexdigest(),
   roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False))
 witness=canon(dict(schema="usct.private-regular-coordinate-preimages/v1",censusSha256=sha(census),rosterSha256=sha(rr),
   member=member,memberSha256=m,edition=edition,rows=rows,censusAuthority=False,roleAuthority=False,
   routeAuthority=False,searchAuthority=False,releaseAuthority=False))
 selection=canon(dict(schema="usct.private-regular-chapter-frame-selection/v1",member=member,memberBytes=len(source),
   memberSha256=m,memberCrc32=f"{zlib.crc32(source):08x}",edition=edition,rosterSha256=sha(rr),
   titleId=uid(10),chapterId=uid(11),chapterIdentifier=chapter,start=0,count=2))
 kw=dict(selection_raw=selection,selection_sha256=sha(selection),roster_raw=rr,census_raw=census,census_sha256=sha(census),
         witness_raw=witness,witness_sha256=sha(witness))
 want=canon(dict(report=dict(phase="neutral-chapter-frame-pins-observed",custody="retained-member-bytes-verified",
    censusAuthority=False,roleAuthority=False,releaseAuthority=False),scopes=scopes))+b"\n"
 return source,kw,rows,want

class TestFramePins(unittest.TestCase):
 def setUp(self):
  source,self.kw,rows,self.want=fixture()
  self.owners=[dict(ownerOrdinal=r["ordinal"],owner=r["owner"],coordinateSha256=r["coordinateSha256"]) for r in rows]
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);path=Path(tmp.name)/"invented.xml"
  path.write_bytes(source);path.chmod(0o400);self.source=[str(path),stamp(path.lstat())]
 def run_it(self):return f.run_frame_pins(source=self.source,approved_owners=self.owners,**self.kw)
 def test_exact_real_invented_one_call(self):
  with patch.object(f,"issue_retained_regular_chapter_frame_pins",wraps=f.issue_retained_regular_chapter_frame_pins) as call:
   self.assertEqual(self.run_it(),self.want);self.assertEqual(call.call_count,1)
 def test_exact_selected_second_position(self):
  p=json.loads(self.kw["selection_raw"]);p.update(start=1,count=1)
  self.kw["selection_raw"]=canon(p);self.kw["selection_sha256"]=sha(canon(p));self.owners=self.owners[1:]
  want=json.loads(self.want);want["scopes"]=want["scopes"][1:]
  self.assertEqual(self.run_it(),canon(want)+b"\n")
 def test_wrong_approval_or_witness_before_read(self):
  with patch.object(f,"issue_retained_regular_chapter_frame_pins") as call:
   self.owners.reverse()
   with self.assertRaises(ValueError):self.run_it()
   self.owners.reverse()
   v=json.loads(self.kw["witness_raw"]);v["rows"][1]["coordinates"][-1][1]=3
   self.kw["witness_raw"]=canon(v);self.kw["witness_sha256"]=sha(canon(v))
   with self.assertRaises(ValueError):self.run_it()
   call.assert_not_called()
 def test_full_roster_and_numeric_aliases(self):
  with patch.object(f,"issue_retained_regular_chapter_frame_pins") as call:
   w=json.loads(self.kw["witness_raw"]);w["rows"][1]["ordinal"]=True
   self.kw["witness_raw"]=canon(w);self.kw["witness_sha256"]=sha(canon(w))
   with self.assertRaises(ValueError):self.run_it()
   call.assert_not_called()
 def test_same_count_coherent_scope_repin_refused(self):
  original=f.issue_retained_regular_chapter_frame_pins
  def wrong(*a,**kw):
   report,scopes=original(*a,**kw);v=json.loads(scopes[1][0]);v["identifier"]="/us/usc/t54/s9"
   raw=canon(v);return report,(scopes[0],(raw,sha(raw)))
  with patch.object(f,"issue_retained_regular_chapter_frame_pins",side_effect=wrong):
   with self.assertRaises(ValueError):self.run_it()
 def test_mistyped_false_oracle_report_refused(self):
  original=f.issue_retained_regular_chapter_frame_pins
  for alias in (0,0.0):
   with self.subTest(alias=type(alias).__name__):
    def wrong(*a,**kw):
     report,scopes=original(*a,**kw)
     return dict(report,censusAuthority=alias),scopes
    with patch.object(f,"issue_retained_regular_chapter_frame_pins",side_effect=wrong):
     with self.assertRaises(ValueError):self.run_it()
 def test_late_source_stamp_refuses(self):
  original=f.issue_retained_regular_chapter_frame_pins
  def changed(*a,**kw):
   result=original(*a,**kw);os.chmod(self.source[0],0o600);return result
  with patch.object(f,"issue_retained_regular_chapter_frame_pins",side_effect=changed):
   with self.assertRaises(ValueError):self.run_it()
if __name__=="__main__":unittest.main()
