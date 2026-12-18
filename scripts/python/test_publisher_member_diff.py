"""Receipt-only synthetic unit tests; no ZIP, real measurement, or publisher source."""
from copy import deepcopy
from hashlib import sha256
import unittest

from publisher_member_diff import compare_pinned_member_catalogues, wire


def row(name, dig="1"):
    # Deliberately fabricated metadata for isolating comparison behavior.
    return {"name":name,"role":"appendix" if name.endswith(("a.xml","A.xml")) else "regular",
            "bytes":29,"crc32":"01234567","sha256":dig*64}


def docs():
    old={"schema":"usct.publisher-member-catalogue/v1",
         "edition":{"congress":119,"law":154,"except":[],"slug":"119-154"},
         "archiveBytes":205,"archiveSha256":"a"*64,"members":[row("usc18A.xml"),row("usc01.xml"),row("usc02.xml")]}
    new={"schema":old["schema"],"edition":{"congress":119,"law":162,"except":[155],"slug":"119-162not155"},
         "archiveBytes":206,"archiveSha256":"b"*64,
         "members":[row("usc18a.xml"),row("usc03.xml"),row("usc02.xml"),row("usc01.xml","2")]}
    return old,new


def synthetic_pin(data):
    return {k:deepcopy(data[k]) for k in ("edition","archiveBytes","archiveSha256")} | {
        "memberRoles":{r["name"]:r["role"] for r in data["members"]},
        "manifestSha256":sha256(wire(data)).hexdigest(),
    }


def compare(old,new,**pins):
    return compare_pinned_member_catalogues(wire(old),wire(new),
        old_policy=pins.get("old_policy",synthetic_pin(old)),new_policy=pins.get("new_policy",synthetic_pin(new)))


class CatalogueComparison(unittest.TestCase):
    def test_exact_order_changed_sha_despite_equal_size_and_crc_case_change_explicit_hold(self):
        old,new=docs()
        result=compare(old,new)
        self.assertTrue(result["candidateOnly"])
        self.assertFalse(result["releaseEligible"])
        self.assertEqual([(r["name"],r["state"]) for r in result["members"]],
                         [("usc01.xml","changed"),("usc02.xml","identical"),("usc03.xml","added"),
                          ("usc18A.xml","removed"),("usc18a.xml","added")])
        self.assertEqual(result["caseDispositionHolds"],[{"previous":"usc18A.xml","successor":"usc18a.xml"}])
        change=result["members"][0]
        self.assertEqual(change["previous"]["bytes"],change["successor"]["bytes"])
        self.assertEqual(change["previous"]["crc32"],change["successor"]["crc32"])
        self.assertNotEqual(change["previous"]["sha256"],change["successor"]["sha256"])

    def test_coherently_pinned_copied_archive_relabel_refuses(self):
        old,new=docs()
        copied=deepcopy(old)
        copied["edition"]=new["edition"]
        with self.assertRaisesRegex(ValueError,"publisher catalogue refused"):
            compare(old,copied)

    def test_differently_spelled_and_duplicate_names_inside_one_catalogue_refuse(self):
        for duplicate in ("usc18A.xml","usc18a.xml"):
            with self.subTest(duplicate=duplicate):
                old,new=docs()
                new["members"].append(row(duplicate))
                with self.assertRaisesRegex(ValueError,"publisher catalogue refused"):
                    compare(old,new)

    def test_wrong_explicit_exclusion_key_under_coherent_synthetic_hash_refuses(self):
        old,new=docs()
        new["edition"]["slug"]="119-162"
        with self.assertRaisesRegex(ValueError,"publisher catalogue refused"):
            compare(old,new)

    def test_exact_detached_successor_cannot_accept_other_valid_edition(self):
        old,new=docs()
        pin=synthetic_pin(new)
        new["edition"]["except"]=[156]
        new["edition"]["slug"]="119-162not156"
        # Simulate a caller presenting fresh arbitrary manifest bytes but the real edition policy unchanged.
        pin["manifestSha256"]=sha256(wire(new)).hexdigest()
        with self.assertRaisesRegex(ValueError,"publisher catalogue refused"):
            compare(old,new,new_policy=pin)


if __name__=="__main__":
    unittest.main()
