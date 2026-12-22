"""Pure bridge from externally reviewed raw transport evidence to held V2.

This accepts no source path and performs no I/O. It does not verify the
authenticity of a Library receipt, reviewer, or actor: their exact independent
review pin is the trust boundary, and verified readback bytes are required.
Store raw receipt, review, and normalized record together in durable evidence.
"""
import re
from fresh_member_measurement import approved, pinned, digest, wire as raw_wire, need, HEX
from release_checkpoint import checked, edition, member_row
from release_checkpoint_held import split_inventory, measurement
from release_coverage import wire, fields

def normalize_measurement(raw, raw_pin, readback, review, review_pin, *,
    inventory, listing, plan, policy, policy_pin, restriction, restriction_pin,
    acquisition, acquisition_pin, central, central_pin, stop, stop_pin,
    appendix_stop=None, appendix_stop_pin=None):
    """Normalize a regular member; mixed STOPs require a separately pinned appendix policy."""
    try:
        receipt=pinned(raw,raw_pin,8192)
        approval=pinned(review,review_pin,16384)
        needed={'schema','rawSha256','rawBytes','inventorySha256','listingSha256',
          'planSha256','policySha256','restrictionSha256','acquisitionSha256',
          'centralInventorySha256','heldStopPolicySha256','archive','selected',
          'memberSha256','originalMemberEofVerified','outerCustodyVerified',
          'readback','reviewedOutcome','measurementOnly','releaseAuthority'}
        mixed=appendix_stop is not None or appendix_stop_pin is not None
        review_schema='usct.private-fresh-member-normalization-review/v1'
        if mixed:
            need(type(appendix_stop) is bytes and 0<len(appendix_stop)<=8192 and
                 type(appendix_stop_pin) is str and HEX.fullmatch(appendix_stop_pin))
            needed.add('appendixStopPolicySha256')
            need(approval.get('appendixStopPolicySha256')==appendix_stop_pin)
            review_schema='usct.private-fresh-member-normalization-review/v2'
        need(set(approval)==needed and approval['schema']==review_schema
             and approval['reviewedOutcome']=='verified-digest-measurement' and
             approval['measurementOnly'] is True and approval['releaseAuthority'] is False and
             approval['originalMemberEofVerified'] is approval['outerCustodyVerified'] is True)
        need(type(readback) is bytes and readback==raw and type(approval['rawBytes']) is int and approval['rawBytes']==len(raw))
        rb=approval['readback']
        need(fields(rb,'libraryFileId','backingFileId','version','bytes','sha256','verified') and
             type(rb['libraryFileId']) is str and re.fullmatch(r'libfile[_-][A-Za-z0-9_-]{1,200}',rb['libraryFileId']) and
             type(rb['backingFileId']) is str and re.fullmatch(r'file[_-][A-Za-z0-9_-]{1,200}',rb['backingFileId']) and
             type(rb['version']) is int and rb['version']>=0 and type(rb['bytes']) is int and
             rb['bytes']==len(readback) and rb['sha256']==raw_pin and rb['verified'] is True)
        bindings=dict(rawSha256=raw_pin,inventorySha256=digest(inventory),listingSha256=digest(listing),
             planSha256=digest(plan),policySha256=policy_pin,restrictionSha256=restriction_pin,
             acquisitionSha256=acquisition_pin,centralInventorySha256=central_pin,heldStopPolicySha256=stop_pin)
        need(all(approval[k]==v for k,v in bindings.items()))
        plan_obj,row=approved(inventory,listing,plan,policy,policy_pin,restriction,restriction_pin)
        inv=pinned(inventory,bindings['inventorySha256'],128*1024)
        r=pinned(restriction,restriction_pin,8192)
        acq=pinned(acquisition,acquisition_pin,8192)
        need(acq['schema']=='usct.private-new-aggregate-acquisition/v1' and
             acq['candidateOnly'] is True and acq['releaseAuthority'] is False and acq['sourceMembersOpened'] is acq['oldCustodyReused'] is False and
             type(acq['bytesWritten']) is int and acq['bytesWritten']==plan_obj['archiveBytes'] and
             acq['sha256']==plan_obj['archiveSha256'] and acq['listingSha256']==plan_obj['listingSha256'] and
             inv['aggregate']['acquisitionMetadataSha256']==acquisition_pin)
        i=checked(central,central_pin);regular,appendix=split_inventory(i)
        archive={k:i[k] for k in ('edition','archiveBytes','archiveSha256','archiveEntries')}
        need(i['sourceInventorySha256']==bindings['inventorySha256'] and
             edition(i['edition'])==inv['edition'] and
             acq['publisherEdition']=='PL'+i['edition']['release'][3:]+(' except '+ ' and '.join('PL'+i['edition']['release'].split('-')[1]+'-'+v for v in i['edition']['exclusions']) if i['edition']['exclusions'] else '') and
             all(type(archive[k]) is type(plan_obj[k]) and archive[k]==plan_obj[k] for k in ('archiveBytes','archiveSha256','archiveEntries'))
             and raw_wire(approval['archive'])==raw_wire(archive))
        # Exact full central projection, including original appendix case.
        source={x['slot']:dict(slot=x['slot'],member=x['filename'],memberBytes=x['uncompressedBytes'],memberCrc32=x['crc32']) for x in inv['members']}
        need(len(source)==58 and source=={x['slot']:x for x in regular+appendix} and
             all(raw_wire(source[x['slot']])==raw_wire(x) for x in regular+appendix))
        sp=checked(stop,stop_pin)
        need(fields(sp,'schema','edition','centralInventorySha256','stopSlots') and
             sp['schema']=='usct.checkpoint-stop-policy/v1' and sp['edition']==archive['edition'] and
             sp['centralInventorySha256']==central_pin and type(sp['stopSlots']) is list and
             all(type(a) is str and a in {b['slot'] for b in regular} for a in sp['stopSlots']) and
             len(set(sp['stopSlots']))==len(sp['stopSlots']))
        stops=[source[s]['member'].lower() for s in sp['stopSlots']]
        if mixed:
            ap=checked(appendix_stop,appendix_stop_pin)
            appendix_members={x['slot']:x['member'].casefold() for x in appendix}
            need(fields(ap,'schema','edition','centralInventorySha256','restrictionSha256','stopSlots') and
                 ap['schema']=='usct.checkpoint-appendix-measurement-stop-policy/v1' and
                 ap['edition']==archive['edition'] and ap['centralInventorySha256']==central_pin and
                 ap['restrictionSha256']==restriction_pin and type(ap['stopSlots']) is list and
                 0<len(ap['stopSlots'])<=len(appendix_members) and
                 all(type(s) is str and s in appendix_members for s in ap['stopSlots']) and
                 ap['stopSlots']==sorted(set(ap['stopSlots'])))
            stops.extend(appendix_members[s] for s in ap['stopSlots'])
        need(sorted(stops)==r['stopMembers'])
        selected=next((x for x in regular if x['member']==plan_obj['member']),None)
        need(selected is not None and selected['slot'] not in sp['stopSlots'] and
             raw_wire(approval['selected'])==raw_wire(selected))
        md=receipt.get('memberSha256')
        need(type(md) is str and HEX.fullmatch(md) and approval['memberSha256']==md)
        expected=dict(schema='usct.private-fresh-member-digest-measurement/v1',generation=plan_obj['generation'],
          archiveSha256=plan_obj['archiveSha256'],inventorySha256=plan_obj['inventorySha256'],listingSha256=plan_obj['listingSha256'],
          planSha256=bindings['planSha256'],policySha256=policy_pin,restrictionSha256=restriction_pin,
          member=plan_obj['member'],memberBytes=plan_obj['memberBytes'],memberCrc32=plan_obj['memberCrc32'],memberSha256=md,
          originalMemberEofVerified=True,measurementOnly=True,candidateAuthority=False,censusAuthority=False,
          roleAuthority=False,releaseAuthority=False)
        need(raw==raw_wire(expected))
        measured=dict(selected,memberSha256=md);member_row(measured)
        result=dict(schema='usct.checkpoint-member-measurement/v1',**archive,centralInventorySha256=central_pin,
                    **measured,memberEofVerified=True,outerCustodyVerified=True,releaseAuthority=False)
        measurement(result,dict(archive,centralInventorySha256=central_pin),measured)
        return wire(result)
    except (ValueError,TypeError,KeyError,AttributeError,RuntimeError,RecursionError):
        raise ValueError('normalization-held') from None
