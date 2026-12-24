"""Invented receipt bytes only: no source, filesystem writer or claim."""
import json,unittest
from private_restored_member_registry import wire,digest
from private_restored_replacement_planner import plan_replacement
from test_private_restored_replacement_planner import fixture,H
from private_stage_receipt_index import export_index,import_index,reuse_acquisition,SCOPE,FILE_CAP,COUNT_CAP


def scope_for(stage='notes',state='complete',inputs=None,member='usc02.xml'):
    return dict(schema=SCOPE,stage=stage,member=member,edition='Online@120-1',archiveSha256=H('a'),
                recipeSha256=H('b'),inputPins={} if inputs is None else inputs,observationState=state)


def bundle(s,a):
    raw=wire(s);args=dict(scope_raw=raw,scope_sha256=digest(raw),artifacts=a)
    idx=export_index(**args)
    return dict(args,index_raw=idx,index_sha256=digest(idx))


def acquisition(r,old,state='complete'):
    a=dict(old,review=wire(r))
    s=scope_for('acquisition',state,dict(r['oldPins'],review=digest(a['review'])),r['source']['member'])
    s['recipeSha256']=r['priorRecipeSha256']
    return bundle(s,a)


class ReceiptIndexTest(unittest.TestCase):
    def test_exact_bytes_deterministic_no_inference(self):
        a=dict(input=b'input',terminal=b'{"result":"held"}\n',stderr=b'')
        s=scope_for(inputs={'input':digest(a['input'])})
        b=bundle(s,a);idx=json.loads(b['index_raw'])
        self.assertEqual(b['index_raw'],bundle(s,dict(reversed(list(a.items()))))['index_raw'])
        self.assertEqual(import_index(**b),a)
        self.assertEqual(idx['artifacts']['terminal']['bytes'],len(a['terminal']))
        self.assertEqual(idx['artifacts']['stderr']['sha256'],digest(b''))
        self.assertIs(idx['reuseValidated'],False)
        self.assertTrue(all(v is False for k,v in idx.items() if k.endswith('Authority')))
        with self.assertRaises(ValueError):reuse_acquisition(**b)
    def test_scope_or_payload_substitution_rejected(self):
        a=dict(input=b'input',terminal=b'opaque\n')
        s=scope_for(inputs={'input':digest(a['input'])});b=bundle(s,a)
        for k,v in [('stage','credit'),('member','usc03.xml'),('recipeSha256',H('c')),('edition','Online@120-2'),
                    ('archiveSha256',H('d')),('observationState','held')]:
            foreign=wire(dict(s,**{k:v}))
            with self.assertRaises(ValueError):import_index(**dict(b,scope_raw=foreign,scope_sha256=digest(foreign)))
        for q in (dict(a,terminal=b'opaque'),dict(a,extra=b''),{'input':a['input']},dict(a,input=b'different')):
            with self.assertRaises(ValueError):import_index(**dict(b,artifacts=q))
        ix=json.loads(b['index_raw']);ix['reuseValidated']=True;raw=wire(ix)
        with self.assertRaises(ValueError):import_index(**dict(b,index_raw=raw,index_sha256=digest(raw)))
        with self.assertRaises(ValueError):import_index(**dict(b,index_sha256=H('f')))
    def test_appendix_member_spelling_preserved_and_cross_case_held(self):
        for member in ('usc05A.xml','usc50A.xml','usc11a.xml','usc18a.xml','usc28a.xml'):
            a={'input':b'invented appendix'}
            s=scope_for('census','held',{'input':digest(a['input'])},member)
            b=bundle(s,a);self.assertEqual(import_index(**b),a)
            self.assertEqual(json.loads(b['index_raw'])['scope']['member'],member)
            opposite=member[:-5]+member[-5].swapcase()+member[-4:]
            wrong=wire(dict(s,member=opposite))
            with self.assertRaises(ValueError):import_index(**dict(b,scope_raw=wrong,scope_sha256=digest(wrong)))
            with self.assertRaises(ValueError):bundle(dict(s,member=opposite),a)
            with self.assertRaises(ValueError):reuse_acquisition(**b)
        for member in ('usc12A.xml','usc05B.xml','usc50a.xml'):
            with self.assertRaises(ValueError):bundle(scope_for('census','unknown',member=member),{})

    def test_bounds_and_closed_shape(self):
        s=scope_for(state='unknown')
        for a in ({'../x':b''},{'a':bytearray(b'a')},{'a':b'x'*(FILE_CAP+1)},
                  {f'a{i}':b'' for i in range(COUNT_CAP+1)}):
            with self.assertRaises(ValueError):bundle(s,a)
        chunk=b'x'*FILE_CAP
        with self.assertRaises(ValueError):bundle(s,{f'a{i}':chunk for i in range(17)})
        for q in (dict(s,stage='anything'),dict(s,member='usc00.xml'),dict(s,observationState=True),
                  dict(s,extra='data'),dict(s,inputPins={'missing':H('f')})):
            with self.assertRaises(ValueError):bundle(q,{})
    def test_held_unknown_retained_without_reuse(self):
        for state in ('held','unknown'):
            a={'input':b'input','terminal':b'refused\n'}
            b=bundle(scope_for('acquisition',state,{'input':digest(a['input'])}),a)
            self.assertEqual(import_index(**b),a)
            with self.assertRaises(ValueError):reuse_acquisition(**b)
        self.assertEqual(import_index(**bundle(scope_for(state='unknown'),{})),{})
    def test_acquisition_reuse_is_exact_existing_proposal(self):
        r,old=fixture(True);b=acquisition(r,old)
        review=wire(r)
        self.assertEqual(reuse_acquisition(**b),plan_replacement(review_raw=review,review_sha256=digest(review),old=old))
        result=json.loads(reuse_acquisition(**b))
        self.assertEqual(result['memberSha256'],H('6'));self.assertFalse(result['executionAuthorized'])
        self.assertFalse(result['claimIssued'])
    def test_indexed_coherent_bad_exit_must_not_become_reusable(self):
        for k,change in [('parentExit',{'exit':dict(returncode=31,disposition='returned')}),
                         ('workerExit',{'returncode':False}),
                         ('wrapperExit',{'returncode':0.0})]:
            r,old=fixture(True);old[k]=wire(dict(json.loads(old[k]),**change));r['oldPins'][k]=digest(old[k])
            b=acquisition(r,old)
            self.assertEqual(import_index(**b),b['artifacts'])
            with self.assertRaises(ValueError):reuse_acquisition(**b)
        r,old=fixture(True);r['priorClosed']=False
        with self.assertRaises(ValueError):reuse_acquisition(**acquisition(r,old))
        r,old=fixture(True);b=acquisition(r,old,'held')
        with self.assertRaises(ValueError):reuse_acquisition(**b)
    def test_acquisition_scope_crossjoin_not_merely_valid_review(self):
        r,old=fixture(True);b=acquisition(r,old);s=json.loads(b['scope_raw'])
        for k,v in [('recipeSha256',H('f')),('member','usc03.xml'),('edition','Online@120-2'),
                    ('archiveSha256',H('f')),('inputPins',{'review':digest(b['artifacts']['review'])})]:
            wrong=bundle(dict(s,**{k:v}),b['artifacts'])
            with self.assertRaises(ValueError):reuse_acquisition(**wrong)


if __name__=='__main__':unittest.main()
