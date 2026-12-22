/** Separately admitted candidate-only Source Credit: exactly two inert publication groups. */
import { createHash } from 'node:crypto';
export type TwoPublicationCreditRun={kind:'text';text:string}
  |{kind:'locator';locator:string;text:string}|{kind:'date';iso:string;text:string};
export type TwoPublicationCreditProof={
  owner:string;identifier:string;memberSha256:string;creditId:string;atomArtifactSha256:string;
};
const id=/^id[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha=/^[a-f0-9]{64}$/;
function keys(v:unknown,s:string):boolean {
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===s;
}
function need(v:unknown,s:string):asserts v { if(!v) throw Error('two-publication Credit: '+s); }
const scalar=(v:unknown,r:RegExp):v is string=>typeof v==='string'&&v.length<=160&&r.test(v);
/** Authority must independently bind a raw atom sequence to a member, owner, and original Credit ID. */
export function admitTwoPublicationCredit(raw:Uint8Array,proof:TwoPublicationCreditProof,
    profile?: 'revised-statutes-section-lead-v1'):TwoPublicationCreditRun[] {
  need(profile === undefined || profile === 'revised-statutes-section-lead-v1', 'unsupported punctuation profile');
  need(raw.byteLength>0&&raw.byteLength<=8192&&keys(proof,'atomArtifactSha256,creditId,identifier,memberSha256,owner')
    &&scalar(proof.atomArtifactSha256,sha)&&createHash('sha256').update(raw).digest('hex')===proof.atomArtifactSha256,'independent atom artifact pin');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw),v=JSON.parse(text);
  need(keys(v,'creditId,identifier,memberSha256,owner,runs')&&JSON.stringify(v)===text,'canonical atom evidence');
  for(const k of ['owner','identifier','memberSha256','creditId'] as const) {
    need(typeof v[k]==='string'&& v[k]===proof[k],'exact source identity '+k);
  }
  need(scalar(proof.owner,id)&&scalar(proof.creditId,id)&&proof.owner!==proof.creditId&&scalar(proof.memberSha256,sha)
    &&scalar(proof.identifier,/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][a-z0-9]*$/),'source ID envelope');
  const runs=v.runs as TwoPublicationCreditRun[];
  need(Array.isArray(runs)&&runs.length===13,'13 exact ordered runs');
  for(const [i,a] of runs.entries()){
    need(a&&typeof a.text==='string'&&a.text.length<=512&&a.text.length>0,'literal atom size');
    if(i%2===0) {
      need(keys(a,'kind,text')&&a.kind==='text','literal punctuation role');
      continue;
    }
    if(i===3||i===9){
      need(keys(a,'iso,kind,text')&&a.kind==='date'&&scalar(a.iso,/^\d{4}-\d{2}-\d{2}$/)
        &&Number.isFinite(Date.parse(a.iso))&&new Date(a.iso).toISOString().slice(0,10)===a.iso,'source date');
    }else{
      const role=i===1||i===7?'pl':'stat';
      need(keys(a,'kind,locator,text')&&a.kind==='locator'
        &&scalar(a.locator,new RegExp('^/us/'+role+'(?:/[a-zA-Z0-9-]+){2,12}$')),'ordered inert publication locator');
    }
  }
  const literal=(i:number)=>runs[i]!.text;
  // A bounded native R.S. section reference is one inert leading text atom.
  // Preserve the exact publisher narrow no-break space and following separator.
  const lead = profile === 'revised-statutes-section-lead-v1'
    ? /^\(R\.S\. §\u202f[1-9][0-9]{0,5}; (?![\s\S])/.test(literal(0)) && literal(6) === '; '
    : (literal(0) === '(' && literal(6) === '; ') || (literal(0) === '(Added ' && literal(6) === '; amended ');
  need(lead &&[2,4,8,10].every(i=>literal(i)===', ')
    &&/^(?:, [0-9]+[A-Z]?(?:[–-][0-9]+[A-Z]?)?)?\.\)$/.test(literal(12)),'exact bounded publisher punctuation profile');
  return runs;
}
