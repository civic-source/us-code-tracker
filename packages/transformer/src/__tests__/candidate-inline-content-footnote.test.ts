import { describe, expect, it } from 'vitest';
import { decodeDetachedOwner } from '../owned-owner-frame.js';
import { projectReviewedContentFootnote } from '../candidate-inline-content-footnote.js';

const ns = '{http://xml.house.gov/schemas/uslm/1.0}';
const plans = [
  { role: 'subsection', title: '4', section: '8001', owner: 'idSyntheticOwnerA', parent: 'idSyntheticParentA' },
  { role: 'paragraph', title: '52', section: '9001', owner: 'idSyntheticOwnerB', parent: 'idSyntheticParentB' },
] as const;
const literalHead = 'Start with the provision ';
const definitionBody = ' This note retains an em dash — and its exact spaces.';
const afterDefinition = ' End the operative sentence.';
type Plan = typeof plans[number];

function make(plan: Plan) {
  const identifier = '/us/usc/t' + plan.title + '/s' + plan.section;
  const ancestors = [['title', '/us/usc/t' + plan.title, 'idSyntheticTitle'], 
    ['chapter', '/us/usc/t' + plan.title + '/ch1', 'idSyntheticChapter']] as const;
  const element = (name: string, attrs: [string, string][], ...nested: unknown[][]): unknown[][] =>
    [['open', ns + name, attrs], ...nested, ['close', ns + name]];
  const content = element('content', [],
    ['text', literalHead],
    ...element('ref', [['class', 'footnoteRef'], ['idref', 'fnSynthetic1']], ['text', '1']),
    ...element('note', [['id', 'fnSynthetic1'], ['type', 'footnote']],
      ...element('num', [], ['text', '1']), ['tail', definitionBody]),
    ['tail', afterDefinition],
  );
  const events = element('section', [['id', plan.owner], ['identifier', identifier]],
    ...element('num', [], ['text', '§ ' + plan.section + '.']),
    ...element(plan.role, [['id', plan.parent]], ...element('num', [], ['text', '(a)']), ...content),
    ...element('sourceCredit', [], ['text', 'Independent ordinary Credit.']),
    ...element('notes', [], ...element('note', [['type', 'general']], ['text', 'Independent ordinary Notes.'])),
  );
  const raw = JSON.stringify({ownerOrdinal:0,outcome:'ordinary',
    context:ancestors.map(([role,key,id])=>[ns+role,key,id]),events});
  const owner = decodeDetachedOwner(raw, { batchOrdinal: 0, ancestors });
  return { owner, placement: { ownerIdentifier: identifier, publisherId: plan.owner,
    parentPublisherId: plan.parent, contentPath: [1,1] }, raw, ancestors };
}
type WireElement = { ':@'?: Record<string, unknown> } & Record<string, unknown>;
function ownerChildren(node: unknown, key: string) {
  return (node as Record<string, unknown>)[key] as unknown[];
}
function mutate(plan: Plan, edit: (owner: ReturnType<typeof make>['owner'], content: unknown[]) => void) {
  const { owner, placement } = make(plan);
  const parent = ownerChildren(owner.children[1], plan.role);
  const content = ownerChildren(parent[1], 'content');
  edit(owner, content);
  return () => projectReviewedContentFootnote(owner, placement);
}

describe('private namespace-decoded single inline content footnote profile', () => {
  it.each(plans)('preserves exact roles under synthetic $role without rewriting the whole owner', plan => {
    const { owner, placement } = make(plan);
    const before = JSON.stringify(owner);
    const frozen = Object.freeze({ ...placement, contentPath: Object.freeze(placement.contentPath) });
    expect(projectReviewedContentFootnote(owner, frozen)).toEqual({
      candidateOnly:true, releaseEligible:false, refTail:null,
      operative:[{kind:'text',text:literalHead},{kind:'footnote-reference',id:'fnSynthetic1',marker:'1'},
        {kind:'text',text:afterDefinition}],
      definition:{kind:'footnote-definition',id:'fnSynthetic1',marker:'1',text:definitionBody},
    });
    expect(JSON.stringify(owner)).toBe(before);
  });

  it('refuses ambiguous alternate element keys, invalid text objects and attribute coercions before projection', () => {
    const plan=plans[0];
    expect(mutate(plan,(_owner,c)=>{ (c[1] as WireElement).note=[]; })).toThrow('native-node-keys');
    expect(mutate(plan,(_owner,c)=>{ (c[0] as WireElement).ref=[]; })).toThrow('native-node-keys');
    expect(mutate(plan,(_owner,c)=>{ (c[1] as WireElement)[':@']={ '@_class':'footnoteRef','@_idref':1 }; }))
      .toThrow('native-string');
    expect(mutate(plan,(_owner,c)=>{ (c[1] as WireElement)[':@']!['@_x:idref']='fnSynthetic1'; }))
      .toThrow('native-attributes');
    expect(mutate(plan,(_owner,c)=>{ Object.defineProperty(c[0] as object,'#text',{
      enumerable:true,get:()=>{ throw Error('getter must not run'); }}); })).toThrow('native-data-property');
    expect(mutate(plan,(_owner,c)=>{ (c[0] as WireElement)['#text']='\ud800'; })).toThrow('native-unicode');
    const {raw,ancestors}=make(plan);
    const foreign=raw.replace(ns+'ref','{urn:foreign}ref');
    expect(()=>decodeDetachedOwner(foreign,{batchOrdinal:0,ancestors})).toThrow('Invalid detached expanded open');
  });

  it('preserves unique actual owner and enclosing IDs, and rejects any extra idref to the selected note', () => {
    const plan=plans[0];
    const credit = (owner: ReturnType<typeof make>['owner']) => owner.children[2] as WireElement;
    for (const id of [plan.owner,plan.parent]) {
      expect(mutate(plan,owner=>{ credit(owner)[':@']={ '@_id':id }; })).toThrow('unique-owner-and-parent');
    }
    for (const cls of [undefined,'ordinary','footnoteRef']) {
      expect(mutate(plan,owner=>{
        ownerChildren(credit(owner),'sourceCredit').push({
          ref:[{'#text':'1'}], ':@':{'@_idref':'fnSynthetic1',...(cls?{'@_class':cls}:{})},
        });
      })).toThrow('all-targeting-idrefs');
    }
    const left=make(plans[0]), right=make(plans[1]);
    expect(()=>projectReviewedContentFootnote(right.owner,left.placement)).toThrow('owner-scope');
    expect(()=>projectReviewedContentFootnote(left.owner,{...left.placement,parentPublisherId:plans[0].owner}))
      .toThrow('owner-scope');
  });

  it('checks placement own data descriptors and never calls a caller array method', () => {
    const { owner, placement } = make(plans[0]);
    let calls = 0;
    const getter = () => { calls++; return placement.publisherId; };
    const withGetter = { ...placement };
    Object.defineProperty(withGetter, 'publisherId', { enumerable: true, get: getter });
    expect(() => projectReviewedContentFootnote(owner, withGetter)).toThrow('native-data-property');

    const indexedGetter = [...placement.contentPath];
    Object.defineProperty(indexedGetter, '0', { enumerable: true, get: () => { calls++; return 1; } });
    expect(() => projectReviewedContentFootnote(owner, { ...placement, contentPath: indexedGetter }))
      .toThrow('native-data-property');

    const overriddenEntries = [...placement.contentPath];
    Object.defineProperty(overriddenEntries, 'entries', {
      value: () => { calls++; return placement.contentPath.entries(); },
    });
    expect(() => projectReviewedContentFootnote(owner, { ...placement, contentPath: overriddenEntries }))
      .toThrow('placement-array');
    expect(calls).toBe(0);
    expect(() => projectReviewedContentFootnote(owner, { ...placement, extra: true } as typeof placement))
      .toThrow('placement-envelope');
  });

  it('refuses wrong marker, ordinary Notes substitution or interstitial ref tail', () => {
    const plan=plans[0];
    expect(mutate(plan,(_owner,c)=>{ ownerChildren(c[1],'ref')[0]={'#text':'2'}; })).toThrow('marker');
    expect(mutate(plan,(_owner,c)=>{ (c[2] as WireElement)[':@']!['@_type']='general'; })).toThrow('reference-pair');
    expect(mutate(plan,(_owner,c)=>{ c.splice(2,0,{'#text':' '}); })).toThrow('content-slot-count');
  });
});
