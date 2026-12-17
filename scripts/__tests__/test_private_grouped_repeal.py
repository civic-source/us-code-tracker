"""Small genuine ordered removal atoms plus late-EOF integrity controls."""
import hashlib
import io
import json
from pathlib import Path
import sys
import unittest
from xml.etree import ElementTree as E

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from private_grouped_repeal import CheckedXml, NS, flat, kids

# First authenticated removal Note of former Title20 §§8031–8037 and Title22 §§2622–2624.
EXPECTED=json.loads('[[{"kind":"text","text":"Section 8031, "},{"kind":"inert-locator","locator":"/us/pl/89/10/tX/s10201","text":"Pub. L. 89–10, title X, § 10201"},{"kind":"text","text":", as added "},{"kind":"inert-locator","locator":"/us/pl/103/382/tI/s101","text":"Pub. L. 103–382, title I, § 101"},{"kind":"text","text":", "},{"kind":"date","date":"1994-10-20","text":"Oct. 20, 1994"},{"kind":"text","text":", "},{"kind":"inert-locator","locator":"/us/stat/108/3820","text":"108 Stat. 3820"},{"kind":"text","text":", set forth short title of the Jacob K. Javits Gifted and Talented Students Education Act of 1994."}],[{"kind":"text","text":"Section 2622, "},{"kind":"inert-locator","locator":"/us/pl/89/673/s3","text":"Pub. L. 89–673, § 3"},{"kind":"text","text":", "},{"kind":"date","date":"1966-10-15","text":"Oct. 15, 1966"},{"kind":"text","text":", "},{"kind":"inert-locator","locator":"/us/stat/80/952","text":"80 Stat. 952"},{"kind":"text","text":", prohibited request for or encouragement of a tender of a gift or decoration. See "},{"kind":"inert-locator","locator":"/us/usc/t5/s7342/b","text":"section 7342(b) of Title 5"},{"kind":"text","text":", Government Organization and Employees."}]]')
PARAGRAPHS=(
 '<p xmlns="'+NS+'">Section 8031, <ref href="/us/pl/89/10/tX/s10201">Pub. L. 89–10, title X, § 10201</ref>, as added <ref href="/us/pl/103/382/tI/s101">Pub. L. 103–382, title I, § 101</ref>, <date date="1994-10-20">Oct. 20, 1994</date>, <ref href="/us/stat/108/3820">108 Stat. 3820</ref>, set forth short title of the Jacob K. Javits Gifted and Talented Students Education Act of 1994.</p>',
 '<p xmlns="'+NS+'">Section 2622, <ref href="/us/pl/89/673/s3">Pub. L. 89–673, § 3</ref>, <date date="1966-10-15">Oct. 15, 1966</date>, <ref href="/us/stat/80/952">80 Stat. 952</ref>, prohibited request for or encouragement of a tender of a gift or decoration. See <ref href="/us/usc/t5/s7342/b">section 7342(b) of Title 5</ref>, Government Organization and Employees.</p>',
)

class GroupedSourceTest(unittest.TestCase):
 def test_two_genuine_ordered_literal_models(self):
  for xml,expected in zip(PARAGRAPHS,EXPECTED,strict=True):
   e=E.fromstring(xml)
   self.assertEqual(flat(e,kids(e)),expected)

 def test_same_words_different_target_is_not_expected_model(self):
  xml=PARAGRAPHS[1].replace('/us/usc/t5/s7342/b','/us/usc/t5/s7342/c')
  e=E.fromstring(xml)
  atoms=flat(e,kids(e))
  self.assertEqual(''.join(a['text'] for a in atoms),''.join(a['text'] for a in EXPECTED[1]))
  self.assertNotEqual(atoms,EXPECTED[1])
  with self.assertRaisesRegex(ValueError,'inert source locator'):
   flat(E.fromstring(xml.replace('<ref href=', '<ref mode="active" href=',1)),kids(e))

 def test_late_valid_mutation_after_selected_shape_cannot_commit(self):
  pre=('<uscDoc xmlns="'+NS+'" identifier="/us/usc/t20">'+PARAGRAPHS[0]).encode()
  closed=pre+b'\n</uscDoc>'
  changed=pre+b' </uscDoc>'
  output=io.BytesIO()
  reader=CheckedXml(io.BytesIO(changed),20,len(closed),hashlib.sha256(closed).hexdigest())
  self.assertEqual(reader.read(len(pre)),pre)
  self.assertEqual(reader.read(),b' </uscDoc>')
  with self.assertRaisesRegex(ValueError,'exact original full member SHA'):
   if not reader.read():output.write(b'receipt')
  self.assertFalse(reader.closed)
  self.assertEqual(output.getvalue(),b'')

if __name__=='__main__':unittest.main()
