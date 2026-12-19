/** Package-internal structural decoder; grants and legal roles belong to its caller. */
import type { findElements } from './xml-utils.js';

type Element = ReturnType<typeof findElements>[number];

function requireDetached(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unbound detached source frame');
}

export function decodeDetachedOwner(raw: string, expected: {
  batchOrdinal: number;
  ancestors: readonly (readonly [string, string, string])[];
}): Element {
  const uslm='{http://xml.house.gov/schemas/uslm/1.0}';
  const value:unknown=JSON.parse(raw);
  requireDetached(value && typeof value==='object' && !Array.isArray(value));
  const decoded=value as {ownerOrdinal:number;outcome:string;context:unknown;events:unknown[][]};
  requireDetached(Object.keys(value).sort().join(',')==='context,events,outcome,ownerOrdinal' &&
    decoded.ownerOrdinal===expected.batchOrdinal && decoded.outcome==='ordinary' &&
    JSON.stringify(decoded.context)===JSON.stringify(expected.ancestors.map(([role,key,id])=>[uslm+role,key,id])) &&
    Array.isArray(decoded.events) && decoded.events.length>=2 && decoded.events.length<=32768);
  requireDetached(decoded.events.every(Array.isArray));
  const stack: {name:string;element:Element;slot:'head'|'child'|'tail'}[]=[];
  let ownerElement: Element|undefined;
  for (const event of decoded.events) {
    const [kind,name,attributes]=event;
    const parent=stack.at(-1);
    if (kind==='open') {
      if (event.length!==3 || typeof name!=='string' || !name.startsWith(uslm) ||
        !/^[A-Za-z][A-Za-z0-9-]*$/.test(name.slice(uslm.length)) ||
        !Array.isArray(attributes) || attributes.length>64 || stack.length>=32) throw new Error('Invalid detached expanded open');
      const attrs:Record<string,string>=Object.create(null);
      let previous='';
      for (const item of attributes) {
        if (!Array.isArray(item) || item.length!==2 || typeof item[0]!=='string' ||
            !/^[A-Za-z][A-Za-z0-9-]*$/.test(item[0]) || item[0]<=previous ||
            typeof item[1]!=='string') throw new Error('Invalid detached expanded attribute');
        previous=item[0];
        attrs['@_'+previous]=item[1];
      }
      const local=name.slice(uslm.length);
      const child:Element={attrs,children:[]};
      if (parent) { parent.element.children.push({[local]:child.children, ':@':attrs}); parent.slot='child'; }
      else { requireDetached(!ownerElement && local==='section'); ownerElement=child; }
      stack.push({name,element:child,slot:'head'});
    } else if (kind==='close') {
      requireDetached(event.length===2 && !!parent && parent.name===name);
      stack.pop();
    } else {
      if (!parent || event.length!==2 || typeof name!=='string' || !name ||
        !(kind==='text'&&parent.slot==='head'&&parent.element.children.length===0 ||
          kind==='tail'&&parent.slot==='child')) throw new Error('Invalid detached text or tail slot');
      parent.element.children.push({'#text':name});
      if (kind==='tail') parent.slot='tail';
    }
  }
  if (!ownerElement || stack.length) throw new Error('Incomplete detached owner');
  return ownerElement;
}
