"""Invented policy facts only. No filesystem, process, claim, or source access."""
import copy,hashlib,json,unittest
import private_audit_validation_policy as p

# Independently written literal fixture and serialization, no actor helpers.
def W(v):return json.dumps(v,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")+b"\n"
def H(v):return hashlib.sha256(W(v)).hexdigest()
def token(n):return f"{n:064x}"
FAMILY={"purpose":"private-whole-title-fragment-audit-validation/v2","edition":"Online@120-12not11","generation":"invented-generation",
        "archiveSha256":token(1),"inventorySha256":token(2),"listingSha256":token(3),
        "member":{"name":"usc18.xml","bytes":1234,"crc32":"1234abcd","sha256":token(4)},
        "accepted":{"ref":"a"*40,"tree":"b"*40,"pathRosterSha256":token(5)}}
BUDGET={"wallSeconds":240,"sampledRssKiB":1310720,"startFreeBytes":2684354560,"reserveBytes":2147483648,"memberBytesMax":134217728}
PROFILE="sharded-title-report/v2"
def job(f,recipe):return H({"familyKey":H(f),"profile":PROFILE,"recipeSha256":recipe})

def row(f=FAMILY,recipe=token(10),seq=1,ordinal=1,state="complete-negative",reason=None,offset=100,lineage=None):
    complete=state.startswith("complete-")
    positive=state=="complete-positive"
    lineage=lineage or ("legacy-import" if ordinal==1 else "versioned")
    return {"sequence":seq,"jobKey":job(f,recipe),"recipeSha256":recipe,"profile":PROFILE,"ordinal":ordinal,
        "lineage":lineage,"transitionEvidenceSha256":None if lineage=="legacy-import" else token(offset+6),"claimSha256":None if lineage=="legacy-import" else token(offset),
        "attemptSha256":token(offset+1),"waitSha256":token(offset+2),"terminalSha256":token(offset+3) if complete else None,
        "outerReturnSha256":token(offset+4),"postflightSha256":token(offset+5) if complete else None,"status":state,
        "directExit":0 if positive else 1 if complete else -9,"outerExit":0 if complete else 31,"postflightExit":0 if complete else None,
        "drained":True,"reason":reason,"failureClass":None if positive or reason in ("disk-reserve","host-capacity") else "native-structure"}

def fixture(*,family=FAMILY,rows=(),recipe=token(11),disposition="initial",ordinal=1,stop=(),review_changes=None,control_changes=None,material_changes=None):
    f=copy.deepcopy(family);history={"schema":"usct.private-audit-validation-history/v1","familyKey":H(f),"records":copy.deepcopy(list(rows))}
    restriction={"schema":"usct.private-fresh-generation-measurement-restrictions/v1","generation":f["generation"],
        "inventorySha256":f["inventorySha256"],"listingSha256":f["listingSha256"],"stopMembers":list(stop),"measurementOnly":True}
    last=rows[-1] if rows else None
    material=None
    if disposition=="material-remediation" and last is not None:
        material={"schema":"usct.private-audit-validation-material-evidence/v1","familyKey":H(f),"priorJobKey":last["jobKey"],
            "priorAttemptSha256":last["attemptSha256"],"priorWaitSha256":last["waitSha256"],"priorOuterReturnSha256":last["outerReturnSha256"],
            "priorTerminalSha256":last["terminalSha256"],"priorPostflightSha256":last["postflightSha256"],"affectedPriorScopeSha256":token(30),
            "oldRecipeSha256":last["recipeSha256"],"newRecipeSha256":recipe,"oldExecutableClosureSha256":token(31),
            "newExecutableClosureSha256":token(32),"changedCodeSha256":token(20),"regressionReceiptSha256":token(21),
            "failureClass":"native-structure","independentlyReviewed":True,"candidateOnly":True,"releaseAuthority":False}
        material.update(material_changes or {})
    review={"schema":"usct.private-audit-validation-review/v1","familyKey":H(f),"jobKey":job(f,recipe),"historySha256":H(history),
        "restrictionSha256":H(restriction),"disposition":disposition,"previousAttemptSha256":last["attemptSha256"] if last else None,
        "oldRecipeSha256":last["recipeSha256"] if last else None,"newRecipeSha256":recipe,
        "failureClass":"native-structure" if disposition=="material-remediation" else None,
        "changedCodeSha256":token(20) if disposition=="material-remediation" else None,
        "regressionReceiptSha256":token(21) if disposition=="material-remediation" else None,
        "transientEvidenceSha256":token(22) if disposition=="reviewed-operational-retry" else None,
        "materialEvidenceSha256":H(material) if material else None,
        "affectedPriorScopeSha256":token(30) if material else None,"oldExecutableClosureSha256":token(31) if material else None,
        "newExecutableClosureSha256":token(32) if material else None,
        "sourceCustodyReviewSha256":token(23),"runtimeReviewSha256":token(24),"independentReview":True,"historyCompleteReviewed":True}
    review.update(review_changes or {})
    control={"schema":"usct.private-audit-validation-job/v1","family":f,"familyKey":H(f),"jobKey":job(f,recipe),"recipeSha256":recipe,
        "profile":PROFILE,"ordinal":ordinal,"disposition":disposition,"previousAttemptSha256":last["attemptSha256"] if last else None,
        "historySha256":H(history),"restrictionSha256":H(restriction),"budget":copy.deepcopy(BUDGET),"reviewSha256":H(review)}
    control.update(control_changes or {})
    args={k+"_raw":W(v) for k,v in (("control",control),("review",review),("history",history),("restriction",restriction))} | {
           k+"_sha":H(v) for k,v in (("control",control),("review",review),("history",history),("restriction",restriction))}
    if material:args|={"material_raw":W(material),"material_sha":H(material)}
    return args

class PolicyTests(unittest.TestCase):
    def held(self,**args):
        with self.assertRaises(ValueError):p.propose_next(**fixture(**args))
    def test_initial_exact_inert_preimage(self):
        q=p.propose_next(**fixture())
        self.assertEqual(q["familyKey"],H(FAMILY));self.assertEqual(q["jobKey"],job(FAMILY,token(11)));self.assertEqual(q["ordinal"],1)
        self.assertTrue(q["candidateOnly"])
        for key in ("acquisitionAuthority","censusAuthority","dataAccepted","buildCompleted","deploymentVerified","releaseAuthority","claimIssued","actualRunAuthorized"):self.assertIs(q[key],False)
    def test_actual_material_successor_not_same_title_replay(self):
        old=row();raw=W(old)
        q=p.propose_next(**fixture(rows=[old],disposition="material-remediation"))
        self.assertNotEqual(q["jobKey"],old["jobKey"]);self.assertEqual(q["previousAttemptSha256"],old["attemptSha256"])
        self.assertEqual(q["ordinal"],1);self.assertEqual(W(old),raw)
        # Exact old launcher predicate: oldscope!=scope and title!=row_title.
        self.assertFalse(old["jobKey"]!=q["jobKey"] and "18"!="18")
    def test_same_recipe_or_unrelated_or_missing_remediation(self):
        old=row()
        self.held(rows=[old],recipe=old["recipeSha256"],disposition="material-remediation")
        for change in ({"failureClass":"table"},{"changedCodeSha256":None},{"regressionReceiptSha256":None},{"historyCompleteReviewed":False},
                       {"independentReview":1},{"changedCodeSha256":token(21)}):
            self.held(rows=[old],disposition="material-remediation",review_changes=change)
        self.held(rows=[row(state="complete-positive")],disposition="material-remediation")
    def test_unknown_and_unverified_history_fail_closed(self):
        for state in ("unknown","in-flight"):
            self.held(rows=[row(state=state)],disposition="material-remediation")
        for changed in ({"drained":False},{"waitSha256":None},{"outerExit":31},{"postflightExit":False},{"terminalSha256":None}):
            self.held(rows=[dict(row(),**changed)],disposition="material-remediation")
    def test_exact_once_transient_retry_only(self):
        old=row(state="operational-held",reason="disk-reserve")
        q=p.propose_next(**fixture(rows=[old],recipe=old["recipeSha256"],disposition="reviewed-operational-retry",ordinal=2))
        self.assertEqual(q["jobKey"],old["jobKey"]);self.assertEqual(q["ordinal"],2)
        self.held(rows=[old],recipe=old["recipeSha256"],disposition="reviewed-operational-retry",ordinal=1)
        self.held(rows=[old],recipe=token(11),disposition="reviewed-operational-retry",ordinal=2)
        self.held(rows=[old],recipe=old["recipeSha256"],disposition="reviewed-operational-retry",ordinal=2,review_changes={"transientEvidenceSha256":None})
        retry=row(recipe=old["recipeSha256"],seq=2,ordinal=2,state="operational-held",reason="host-capacity",offset=200)
        self.held(rows=[old,retry],recipe=old["recipeSha256"],disposition="reviewed-operational-retry",ordinal=3)
    def test_deterministic_hold_requires_material_review_not_retry(self):
        old=row(state="operational-held",reason="documented-deterministic-hold")
        self.held(rows=[old],recipe=old["recipeSha256"],disposition="reviewed-operational-retry",ordinal=2)
        q=p.propose_next(**fixture(rows=[old],disposition="material-remediation"));self.assertEqual(q["ordinal"],1)
    def test_stop_reserved_appendix_and_extra_fields(self):
        for name in ("usc01.xml","usc25.xml","usc51.xml","usc52.xml","usc53.xml","usc18a.xml"):
            f=copy.deepcopy(FAMILY);f["member"]["name"]=name;self.held(family=f)
        self.held(stop=("usc18.xml",))
        self.held(control_changes={"generatedAt":"invented","outputDirectory":"different"})
    def test_scope_alias_and_budget_fail_closed(self):
        for change in ({"familyKey":token(90)},{"jobKey":token(91)},{"ordinal":True},{"budget":dict(BUDGET,wallSeconds=241)},
                       {"budget":dict(BUDGET,sampledRssKiB=True)},{"profile":"different"}):
            self.held(control_changes=change)
        old=row();f=copy.deepcopy(FAMILY);f["accepted"]["ref"]="c"*40
        self.held(family=f,rows=[old],disposition="material-remediation")
        f=copy.deepcopy(FAMILY);f["member"]["sha256"]=token(99)
        self.held(family=f,rows=[old],disposition="material-remediation")
    def test_history_duplicate_and_cross_role_pin_reject(self):
        old=row();second=row(recipe=token(12),seq=2,offset=200)
        self.held(rows=[old,dict(second,waitSha256=old["attemptSha256"])],disposition="material-remediation")
        self.held(rows=[old,dict(second,sequence=True)],disposition="material-remediation")
        self.held(rows=[old,dict(second,lineage="versioned",claimSha256=None)],disposition="material-remediation")
        self.held(rows=[old,dict(old,sequence=2)],disposition="material-remediation")
    def test_external_pins_not_inferred_from_body(self):
        args=fixture()
        for key in ("control_sha","review_sha","history_sha","restriction_sha"):
            with self.assertRaises(ValueError):p.propose_next(**dict(args,**{key:token(99)}))
        with self.assertRaises(ValueError):p.propose_next(**dict(args,control_raw=args["control_raw"]+b" "))
    def test_predecessor_and_already_consumed_job(self):
        old=row();new=row(recipe=token(12),seq=2,offset=200)
        self.held(rows=[old,new],recipe=old["recipeSha256"],disposition="material-remediation")
        self.held(rows=[old],disposition="initial")
        self.held(rows=[old],disposition="material-remediation",control_changes={"previousAttemptSha256":token(77)})
    def test_versioned_history_transition_and_legacy_prefix(self):
        positive=row(state="complete-positive")
        bad=row(recipe=token(12),seq=2,offset=200,lineage="versioned")
        self.held(rows=[positive,bad],disposition="material-remediation")
        transient=row(state="operational-held",reason="disk-reserve")
        self.held(rows=[transient,bad],disposition="material-remediation")
        self.held(rows=[row(lineage="versioned"),row(recipe=token(12),seq=2,offset=200)],disposition="material-remediation")
        good=row()
        q=p.propose_next(**fixture(rows=[good,bad],disposition="material-remediation"))
        self.assertEqual(q["previousAttemptSha256"],bad["attemptSha256"])
        # Existing genuine legacy prefix remains opaque, even if a prior
        # historical positive/negative sequence would not be issued now.
        later_legacy=row(recipe=token(12),seq=2,offset=200)
        q=p.propose_next(**fixture(rows=[positive,later_legacy],disposition="material-remediation"))
        self.assertEqual(q["previousAttemptSha256"],later_legacy["attemptSha256"])
    def test_exact_native_appendix_stop_key_spellings(self):
        for names in (("usc01.xml","usc05a.xml","usc25.xml","usc51.xml","usc52.xml"),
                      ("usc05A.xml","usc11a.xml","usc18a.xml","usc28a.xml","usc50A.xml")):
            self.assertEqual(p.propose_next(**fixture(stop=names))["ordinal"],1)
        for names in (("usc05A.xml","usc05a.xml"),("usc11A.xml",),("usc07a.xml",)):
            self.held(stop=names)
    def test_material_evidence_exact_prior_scope_recipe_and_review_join(self):
        prior=row();self.assertTrue(p.propose_next(**fixture(rows=[prior],disposition="material-remediation"))["materialEvidenceSha256"])
        for change in ({"affectedPriorScopeSha256":None},{"affectedPriorScopeSha256":token(96)},{"oldExecutableClosureSha256":token(97)},{"priorAttemptSha256":token(90)},{"priorPostflightSha256":token(91)},
                       {"oldRecipeSha256":token(92)},{"newRecipeSha256":token(93)},{"newExecutableClosureSha256":token(31)},
                       {"changedCodeSha256":token(94)},{"regressionReceiptSha256":token(95)},{"independentlyReviewed":1},{"releaseAuthority":True}):
            self.held(rows=[prior],disposition="material-remediation",material_changes=change)
        args=fixture(rows=[prior],disposition="material-remediation")
        with self.assertRaises(ValueError):p.propose_next(**dict(args,material_sha=token(99)))
        with self.assertRaises(ValueError):p.propose_next(**dict(args,material_raw=None))
if __name__=="__main__":unittest.main()
