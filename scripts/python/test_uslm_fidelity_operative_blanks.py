"""Invented only: actual maintained PreparedSource/inventory -> independent scope."""
import hashlib
import os
from pathlib import Path
import unittest
from uslm_fidelity import prepare_source
from uslm_fidelity_inventory import source_inventory
from uslm_fidelity_operative_blanks import classify_operative_blanks,inventory_operative_blanks

U="http://xml.house.gov/schemas/uslm/1.0"
TITLE="18";RELEASE="PL 119-162not155"
def uid(n):return f"id00000000-0000-0000-0000-{n:012d}"
def section(n,body,attrs=""):
    return f'<section identifier="/us/usc/t18/s{n}" id="{uid(n)}" {attrs}><num>{n}.</num><heading>Invented form</heading>{body}</section>'
def doc(*sections,edition="Online@119-162not155",extra=""):
    return (f'<uscDoc xmlns="{U}"><meta><docPublicationName>{edition}</docPublicationName></meta><main><title identifier="/us/usc/t18"><chapter identifier="/us/usc/t18/ch2">{"".join(sections)}</chapter></title>{extra}</main></uscDoc>').encode()
def prepared(raw):
    fd=os.memfd_create("invented-blank-source")
    try:
        os.write(fd,raw)
        s=prepare_source(Path(f"/proc/self/fd/{fd}"),hashlib.sha256(raw).hexdigest())
        return s,source_inventory(s,TITLE,RELEASE)
    finally:os.close(fd)
def owner(n):return f"/us/usc/t18/s{n}"
class Classifier(unittest.TestCase):
    def test_actual_independent_source_inventory(self):
        examples=[("Name _ end.",[1]),("Signed __name__ end.",[2,2]),("Signed ___name_ end.",[3,1]),("Signed ____name_ end.",[4,1])]
        s,i=prepared(doc(*(section(n+1,"<content>"+text+"</content>") for n,(text,_) in enumerate(examples)),
            section(5,"<paragraph><num>(1)</num><content><p>Signed ____name_ end.</p></content></paragraph>"),
            section(6,"<content>No blank.</content>")))
        got=classify_operative_blanks(s,i)
        for n,(text,widths) in enumerate(examples,1):
            self.assertEqual(got[owner(n)],{"state":"eligible","scope":{"ownerIdentifier":owner(n),"publisherId":uid(n),
                "path":[2],"textSha256":hashlib.sha256(text.encode()).hexdigest(),"blankWidths":widths}})
        self.assertEqual(got[owner(5)]["scope"]["path"],[2,1,0])
        self.assertEqual(got[owner(6)]["state"],"not-applicable")
        self.assertEqual(inventory_operative_blanks(s,i),{"eligible":5,"not-applicable":1})
        self.assertEqual(len([r for r in i["records"] if "operativeBlank" in r]),5)
    def test_mixed_unsupported_and_global_aliases(self):
        s,i=prepared(doc(section(1,"<content>Signed ____name_ end.</content><notes><note>Other _ text.</note></notes>"),
            section(2,"<content>Signed ____name_ end.</content><signature><name>Other</name></signature>"),
            section(3,"<content>Signed ____<i>name</i> end.</content>"),
            section(4,"<content>Signed "+("_"*65)+"name end.</content>"),
            section(5,"<content>Signed ____name_ end.</content><chapeau>Other</chapeau>"),
            section(6,"<content>Signed ____name_ end.</content>"),
            section(7,"<content xmlns=\"urn:foreign\">Signed ____name_ end.</content>"),
            section(8,"<content>Signed ____name_ end.</content>"),
            extra=f'<foreign xmlns="urn:foreign" xmlns:x="urn:alias" x:ID="{uid(6).upper()}" x:Identifier=" /US/USC/T18/S8 "/>'))
        got=classify_operative_blanks(s,i)
        expected=["held-multiple-or-mixed","held-mixed-profile","held-unsupported-atom","held-unsupported-widths",
                  "held-unsupported-path","held-identity","held-foreign-role","held-identity"]
        self.assertEqual([got[owner(n)]["state"] for n in range(1,9)],expected)
        inventory_operative_blanks(s,i);self.assertFalse(any("operativeBlank" in r for r in i["records"]))
    def test_stale_edition_source_and_mixed_scope(self):
        s,i=prepared(doc(section(1,"<content>Signed ____name_ end.</content>")))
        i["releaseLabel"]="PL 119-142";self.assertEqual(inventory_operative_blanks(s,i),{"held-envelope":1})
        self.assertNotIn("operativeBlank",i["records"][0]);i["releaseLabel"]=RELEASE
        i["records"][0]["notesTables"]={"invented":True};self.assertEqual(inventory_operative_blanks(s,i),{"held-mixed-profile":1})
        self.assertNotIn("operativeBlank",i["records"][0])
        i["source_xml_sha256"]="0"*64;self.assertEqual(inventory_operative_blanks(s,i),{"held-envelope":1})

    def test_status_and_existing_repair_scope(self):
        attrs=['status="repealed"','status="renumbered"','status="active"','status="unknown"','xmlns:x="urn:alias" x:Status="active"','Status="active"']
        for attr in attrs:
            with self.subTest(attr=attr):
                s,i=prepared(doc(section(1,"<content>Signed ____name_ end.</content>",attr)))
                self.assertEqual(inventory_operative_blanks(s,i),{"held-status":1})
                self.assertNotIn("operativeBlank",i["records"][0])
        s,i=prepared(doc(section(1,"<content>Signed ____name_ end.</content>")))
        for key in ("footnote","notesTables","nativeSubdivision"):
            i["records"][0][key]={}
            self.assertEqual(inventory_operative_blanks(s,i),{"held-mixed-profile":1})
            self.assertNotIn("operativeBlank",i["records"][0])
            del i["records"][0][key]
        i["records"][0]["operativeBlank"]={}
        with self.assertRaises(ValueError):inventory_operative_blanks(s,i)

if __name__=="__main__":unittest.main()
