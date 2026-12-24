"""Pure invented nested Notes reference tests, no source or rendering."""
import copy
import hashlib
import unittest
from private_nested_notes_reference import private_nested_notes_reference, wire

SCOPE = "1" * 64
def ident(n):
    return "id00000000-0000-0000-0000-" + str(n).zfill(12)
def txt(t):
    return {"kind":"text","text":t}
def b(k,*children,**extra):
    return {"kind":k,"children":list(children),**extra}
def model():
    return {"schema":"usct.private-nested-notes-invented/v1","scopeSha256":SCOPE,
            "root":b("notes",txt("\n"),b("note",b("heading",txt("Invented heading")),
                     b("quoted-block",b("nested-section",
                        b("num",txt("1.")),b("heading",txt("Nested heading")),
                        b("p",txt("[literal] "),{"kind":"ref","locator":"/us/example/one","text":"[ref]"},txt(" tail ]")),
                        id=ident(3),identifier="/us/example/nested")),
                     id=ident(2)),txt("\n"),id=ident(1))}
def project(m):
    raw=wire(m)
    return private_nested_notes_reference(raw,hashlib.sha256(raw).hexdigest(),SCOPE)

class ReferenceTests(unittest.TestCase):
    def test_exact_hierarchy_and_literal_text(self):
        m=model();saved=copy.deepcopy(m);r=project(m)
        root=r["content"][0];note=root["children"][1];quote=note["children"][1];nested=quote["children"][0]
        self.assertEqual(root["tag"],"section")
        self.assertEqual(note["attrs"],{"data-source-note-id":ident(2)})
        self.assertEqual(quote["attrs"],{"data-source-shape":"quoted-block"})
        self.assertEqual(nested["attrs"],{"data-source-nested-id":ident(3),
                                          "data-source-nested-identifier":"/us/example/nested"})
        self.assertEqual([x["tag"] for x in nested["children"]],["span","h4","p"])
        self.assertEqual(nested["children"][2]["children"],
            [{"text":"[literal] "},{"tag":"span","attrs":{"data-source-locator":"/us/example/one"},"children":[{"text":"[ref]"}]},
             {"text":" tail ]"}])
        self.assertEqual(m,saved)
        self.assertIs(r["releaseAuthority"],False)
    def test_external_pin_and_scope(self):
        m=model();raw=wire(m)
        for sha,scope in (("0"*64,SCOPE),(hashlib.sha256(raw).hexdigest(),"2"*64)):
            with self.assertRaises(ValueError):
                private_nested_notes_reference(raw,sha,scope)
        self.assertRaises(ValueError,private_nested_notes_reference,raw+b"\n",
                          hashlib.sha256(raw+b"\n").hexdigest(),SCOPE)
    def test_closed_shape_and_identity(self):
        for key,val in (("kind","unknown"),("id",ident(1)),("href","https://example.invalid")):
            m=model();m["root"]["children"][1][key]=val
            with self.assertRaises(ValueError):project(m)
        m=model();m["root"]["children"][0]["text"]="untyped block text"
        with self.assertRaises(ValueError):project(m)
    def test_nested_number_and_reference(self):
        m=model();nested=m["root"]["children"][1]["children"][1]["children"][0]
        nested["children"].reverse()
        with self.assertRaises(ValueError):project(m)
        m=model();nested=m["root"]["children"][1]["children"][1]["children"][0]
        nested["children"][2]["children"][1]["locator"]="https://example.invalid"
        with self.assertRaises(ValueError):project(m)
    def test_same_visible_changed_locator_requires_new_expected_pin(self):
        m=model();raw=wire(m);expected=hashlib.sha256(raw).hexdigest()
        m["root"]["children"][1]["children"][1]["children"][0]["children"][2]["children"][1]["locator"]="/us/example/two"
        with self.assertRaises(ValueError):
            private_nested_notes_reference(wire(m),expected,SCOPE)

if __name__=="__main__":
    unittest.main()
