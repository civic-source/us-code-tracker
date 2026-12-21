"""Bounded diagnostic-only observation of unknown parsed publisher status.

The independently reviewed witness pin is a trust boundary. This module does
not review or issue the prior acquisition artifacts named by that witness.
Only exact legacy roster rows are compared; no status policy changes or
census, role, route, search, or release authority is provided.
"""
from collections import Counter
from hashlib import sha256
import json
import re

from regular_ordered_census import HEX, MAX_ROWS, need, wire

MAX_SELECTED = 64
MAX_COLLISION_ROWS = 64
TOKEN = re.compile('[A-Za-z][A-Za-z0-9-]{0,31}')


def _status_metadata(value):
    need(type(value) is str,'diagnostic-unknown-status')
    if TOKEN.fullmatch(value):
        return dict(kind='ascii-token',value=value)
    encoded=value.encode('utf-8')
    # XML parser attribute width is bounded first; UTF-8 may use four bytes
    # per codepoint. Consume only the parsed attribute, not legal prose.
    need(len(encoded)<=4*4096,'diagnostic-status-width')
    return dict(kind='opaque',utf8Bytes=len(encoded),sha256=sha256(encoded).hexdigest())


class UnknownStatusDiagnostic:
    def __init__(self,raw,pin,*,archive_bytes,archive_sha256,archive_entries,member,
                 member_bytes,member_sha256,member_crc32,edition,roster_bytes,roster_sha256):
        need(type(raw) is bytes and 0<len(raw)<=8192 and type(pin) is str and
             HEX.fullmatch(pin) and sha256(raw).hexdigest()==pin,'diagnostic-witness-pin')
        try:
            witness=json.loads(raw);canonical=wire(witness)
        except (UnicodeError,ValueError,RecursionError):raise ValueError('diagnostic-witness-wire') from None
        scope=dict(archiveBytes=archive_bytes,archiveSha256=archive_sha256,archiveEntries=archive_entries,
                   member=member,memberBytes=member_bytes,memberSha256=member_sha256,memberCrc32=member_crc32,
                   edition=edition,rosterBytes=roster_bytes,rosterSha256=roster_sha256)
        artifacts=('priorReceiptSha256','priorBundleSha256','priorPlanSha256','priorReviewSha256')
        hashes=(*artifacts,'legacyOrderedIdentitySha256','nativeCoordinatesSha256','selectedSha256')
        need(type(witness) is dict and raw==canonical and set(witness)==set(scope)|set(hashes)|
             {'schema','ownerCount','selectedRows','distinctLocatorCount','collisionPositions','collisionGroupSha256'}
             and witness['schema']=='usct.private-unknown-status-diagnostic-witness/v1','diagnostic-witness-schema')
        need(all(type(witness[k]) is type(v) and witness[k]==v for k,v in scope.items()) and
             all(type(witness[k]) is int and witness[k]>0 for k in ('archiveBytes','archiveEntries','memberBytes','rosterBytes')) and
             all(type(witness[k]) is str and HEX.fullmatch(witness[k]) for k in (*hashes,'archiveSha256','memberSha256','rosterSha256')) and
             len({witness[k] for k in artifacts})==len(artifacts),'diagnostic-witness-scope')
        count=witness['ownerCount'];selected=witness['selectedRows'];distinct=witness['distinctLocatorCount']
        positions=witness['collisionPositions'];commitment=witness['collisionGroupSha256']
        need(type(count) is int and 0<count<=MAX_ROWS and type(selected) is int and
             0<selected<=min(count,MAX_SELECTED) and type(distinct) is int and 0<distinct<=count and
             type(positions) is list and len(positions)<=min(count,MAX_COLLISION_ROWS) and
             all(type(i) is int and 0<=i<count for i in positions) and positions==sorted(set(positions)),
             'diagnostic-witness-count')
        # Every repeated-locator group has at least two rows; each group
        # contributes size-1 to the difference from distinct locator count.
        repeats=count-distinct
        need((not positions and repeats==0 and commitment is None) or
             (0<repeats<len(positions)<=2*repeats and type(commitment) is str and HEX.fullmatch(commitment)),
             'diagnostic-collision-witness')
        self.witness=witness;self.pin=pin;self.count=0
        self.selection=sha256();self.collision=sha256();self.positions=set(positions)
        self.locators=Counter();self.collision_locators=[];self.selected_locators=[];self.selected=[]

    def compare(self,row,prior,declared):
        need(row==prior,'census-independent-ordered-roster-mismatch')
        need(self.count<self.witness['ownerCount'],'diagnostic-owner-count')
        self.locators[row[4]]+=1
        if self.count in self.positions:
            self.collision.update(wire([self.count,*row])+b'\n')
            self.collision_locators.append(row[4])
        if row[5]=='unknown':
            need(self.count not in self.positions and len(self.selected)<self.witness['selectedRows'],
                 'diagnostic-selected-scope')
            self.selection.update(wire([self.count,row[0],row[1],row[3],row[6]])+b'\n')
            self.selected.append(dict(globalIndex=self.count,bucket=row[0],ordinal=row[1],
                                      ownerSha256=row[3],coordinateSha256=row[6],status=_status_metadata(declared)))
            self.selected_locators.append(row[4])
        self.count+=1

    def finish(self,observed):
        w=self.witness;collision_count=sum(n for n in self.locators.values() if n>1)
        collision_sha=self.collision.hexdigest() if self.positions else None
        need(self.count==w['ownerCount']==observed['nativeOwners'] and
             len(self.selected)==w['selectedRows']==observed['publisherStatuses'].get('unknown') and
             self.selection.hexdigest()==w['selectedSha256'] and
             observed['orderedIdentitySha256']==w['legacyOrderedIdentitySha256'] and
             observed['nativeCoordinatesSha256']==w['nativeCoordinatesSha256'],
             'diagnostic-selected-observation')
        need(len(self.locators)==w['distinctLocatorCount'] and
             collision_count==len(self.positions)==len(self.collision_locators) and
             all(self.locators[k]>1 for k in self.collision_locators) and
             all(self.locators[k]==1 for k in self.selected_locators) and
             collision_sha==w['collisionGroupSha256'],'diagnostic-collision-observation')
        return dict(diagnosticWitnessSha256=self.pin,observedNativeRows=self.count,
                    comparedLegacyIdentitySha256=observed['orderedIdentitySha256'],
                    comparedNativeCoordinatesSha256=observed['nativeCoordinatesSha256'],
                    selectedRows=len(self.selected),selectedSha256=self.selection.hexdigest(),
                    selectedStatuses=self.selected,locatorCollisionRows=collision_count,
                    distinctLocatorCount=len(self.locators),collisionPositions=sorted(self.positions),
                    collisionGroupSha256=collision_sha)
