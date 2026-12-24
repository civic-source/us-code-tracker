/** Source-only candidate projection of literal bracket glyphs. Does not modify
 * the shared legacy transformer, source tree, generated link syntax or metadata.
 */
import { generateSectionBody,getElementName } from '@civic-source/transformer';
const TEXT_ROOTS=new Set(['heading','content','chapeau','continuation']);
const STRUCTURAL=new Set(['subsection','paragraph','subparagraph','clause','subclause','notes','note']);
const INLINE=new Set(['p','ref','date','span','i','b','em','strong','sup','sub','term','definedTerm','quotedText','text','br']);
const SPECIAL=new Set(['table','signature','item','subitem','section']);
const MAX_NODES=100000,MAX_DEPTH=64,MAX_TEXT=2*1024**2;
export const LITERAL_BRACKET_PROJECTION_PROFILE='source-owned-literal-brackets/v1' as const;
export interface LiteralBracketProjection {profile:typeof LITERAL_BRACKET_PROJECTION_PROFILE;glyphs:number;originalBodySha256:string;projectedBodySha256:string}
export function literalBracketOwnerEligible(row:{identityState:string}):boolean{
  return row.identityState==='canonical_single'&&!['footnote','notesTables','operativeBlank','deepItems','nativeSubdivision'].some(key=>Object.hasOwn(row,key));
}
const LEFT='&#91;',RIGHT='&#93;';
function need(ok:unknown):asserts ok{if(!ok)throw new Error('Private literal bracket source projection held');}
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);

/** Call only for ordinary, independently scoped aggregate candidate owner
 * after existing table/footnote/blank/deep/signature plans are ruled out.
 * This pure code is not an independent XML ownership or namespace witness.
 */
export function projectLiteralBracketBody(children:unknown[]):{body:string;glyphs:number}{
  let count=0,visited=0,textBytes=0,backslash=false,special=false,unsupportedBracket=false,unsupportedStructure=false;
  function scan(nodes:unknown[],mode:'structure'|'text'|'unsupported',depth:number):unknown[]{
    need(depth<=MAX_DEPTH);
    return nodes.map(node=>{
      need(++visited<=MAX_NODES&&plain(node));
      if(Object.hasOwn(node,'#text')){
        need(typeof node['#text']==='string'&&Object.keys(node).every(k=>k==='#text'));
        const source=node['#text'];textBytes+=Buffer.byteLength(source);need(textBytes<=MAX_TEXT);
        if(mode!=='text'){
          if(!/^[ \t\r\n]*$/.test(source)){
            unsupportedStructure=true;
            if(/[\[\]]/.test(source))unsupportedBracket=true;
          }
          return node;
        }
        if(source.includes('\\'))backslash=true;
        const value=source.replace(/[\[\]]/g,glyph=>{count++;return glyph==='['?LEFT:RIGHT;});
        return value===source?node:{'#text':value};
      }
      const tag=getElementName(node);
      need(typeof tag==='string'&&Array.isArray(node[tag])&&Object.keys(node).every(k=>k===tag||k===':@'));
      if(tag==='sourceCredit')return node; // Exact old generated links and label escaping.
      if(tag==='num')return node; // Native markers are not Markdown source prose.
      if(SPECIAL.has(tag))special=true;
      if(tag==='ref'&&plain(node[':@'])&&node[':@']['@_class']==='footnoteRef')special=true;
      if(tag==='note'&&plain(node[':@'])&&node[':@']['@_type']==='footnote')special=true;
      let childMode:'structure'|'text'|'unsupported';
      if(mode==='unsupported'||SPECIAL.has(tag))childMode='unsupported';
      else if(TEXT_ROOTS.has(tag))childMode='text';
      else if(tag==='note')childMode='text';
      else if(mode==='text'&&INLINE.has(tag))childMode='text';
      else if(mode==='structure'&&STRUCTURAL.has(tag))childMode='structure';
      else childMode='unsupported';
      if(childMode==='unsupported')unsupportedStructure=true;
      const copied=scan(node[tag] as unknown[],childMode,depth+1);
      return {...node,[tag]:copied};
    });
  }
  const copied=scan(children,'structure',0);
  const original=generateSectionBody(children);
  if(count===0){
    // No optimized bytes claimed. Unsupported bracket-bearing text is an
    // explicit hold, not a silent fallback under the opted-in profile.
    need(!unsupportedBracket);
    return {body:original,glyphs:0};
  }
  need(!special&&!unsupportedBracket&&!unsupportedStructure&&!backslash&&!original.includes(LEFT)&&!original.includes(RIGHT));
  const body=generateSectionBody(copied);
  let emitted=0;
  const reverse=body.replace(/&#(?:91|93);/g,entity=>{emitted++;return entity===LEFT?'[':']';});
  need(emitted===count&&reverse===original&&Buffer.byteLength(body)<=MAX_TEXT);
  return {body,glyphs:count};
}
