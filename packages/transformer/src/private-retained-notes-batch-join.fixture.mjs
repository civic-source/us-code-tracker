/** Independently literal invented batch controls; no publisher fixtures. */
import { Buffer } from 'node:buffer';
import {createHash} from 'node:crypto';
export const H=s=>createHash('sha256').update(s).digest('hex');
export const W=JSON.stringify;
export const canon=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0)):x);
export const pinned=(raw)=>({raw,sha256:H(raw)});
const N='{http://xml.house.gov/schemas/uslm/1.0}';
export const id=n=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const member='usc99.xml',edition='Online@120-1',memberSha256='a'.repeat(64);
const title=id(1),chapter=id(2),titleLocator='/us/usc/t99',chapterLocator=titleLocator+'/ch1';
const anchor=[['title',titleLocator,title],['chapter',chapterLocator,chapter]];
const flags={censusAuthority:false,roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseAuthority:false};
const open=(local,attrs={})=>['open',N+local,Object.entries(attrs).sort(([a],[b])=>a<b?-1:a>b?1:0)];
const node=(name,attrs,...events)=>[open(name,attrs),...events.flat(),['close',N+name]];
const text=s=>[['text',s]];
function fold(key,rows){
 const hash=createHash('sha256').update(key+'\0');
 for(const row of rows){const raw=Buffer.from(W(row));const length=Buffer.alloc(4);length.writeUInt32BE(raw.length);hash.update(length).update(raw);}
 return hash.digest('hex');
}
export function fixture({duplicate=false,supported=2}={}){
 const owners=[],frames=[],models=[],scopePairs=[],occ=[],catalog=[];
 for(let i=0;i<supported+3;i++){
  const owner=id(i+100),identifier=titleLocator+'/s'+(i+1),wrapper=id(200+i),note=id(300+i),slot=i===1?2:1;
  const geometry=[[N.slice(1,-1)+' uscDoc',0,titleLocator,id(10)],[N.slice(1,-1)+' main',1,null,id(11)],
      [N.slice(1,-1)+' title',0,titleLocator,title],[N.slice(1,-1)+' chapter',3,chapterLocator,chapter],
      [N.slice(1,-1)+' section',i+1,identifier,owner]];
  const coordinateSha256=H('usct-large-coordinate-v1\0'+W(geometry));
  owners.push({ordinal:i,owner,identifier,publisherStatus:'active',physical:[3,i],coordinateSha256,coordinates:geometry});
  occ.push([3,i,'native',H('usct-native-owner-id-v1\0'+W(owner)),H('usct-native-locator-v1\0'+W(identifier)),'active',coordinateSha256,'unseen']);
  catalog.push({publisherId:owner,identifier,label:'invented',chapterIdentifier:chapterLocator,sourceStatus:null,disposition:'chapter',path:'invented',members:null});
  const notes=node('notes',{id:wrapper,type:'uscNote'},node('note',{id:note,topic:'editorialNotes',style:'-uslm-lc:I74'},
       node('heading',{class:'centered smallCaps'},text('Same visible heading')),
       node('p',{class:'indent0',style:'-uslm-lc:I21'},text('Same visible.'),node('date',{date:'2024-02-29'},text('same day')))));
  const raw=canon({context:anchor.map(([role,loc,n])=>[N+role,loc,n]),outcome:'ordinary',ownerOrdinal:i,
    events:node('section',{id:owner,identifier},node('num',{value:String(i+1)},text(String(i+1))),
       i===1?node('heading',{},text('Invented statute heading')):[],i<supported?notes:[],
       duplicate&&i===0?notes:[])});
  frames.push(raw);
  if(i<supported+2){
   const scope={schema:'usct.private-owner-notes-frame-scope/v1',member,edition,memberSha256,owner,identifier,
     ownerOrdinal:i,frameSha256:H(raw),physicalOrdinals:geometry.map(r=>r[1]),ownerQName:N+'section',publisherStatus:null};
   scopePairs.push([scope,H(canon(scope))]);
   if(i<supported){
    const independent={schema:'usct.private-neutral-notes-ast/v1',member,edition,memberSha256,owner,identifier,ownerOrdinal:i,
      frameSha256:H(raw),scopeSha256:scopePairs[i][1],wrapperSlot:slot,wrapper:{id:wrapper,type:'uscNote',leadingWhitespace:'',followingWhitespace:'',notes:[{
       id:note,topic:'editorialNotes',style:'-uslm-lc:I74',role:null,leadingWhitespace:'',followingWhitespace:'',
       heading:{class:'centered smallCaps',body:{kind:'text',text:'Same visible heading'},leadingWhitespace:'',innerTrailingWhitespace:'',followingWhitespace:''},
       paragraphs:[{class:'indent0',style:'-uslm-lc:I21',atoms:[{kind:'text',text:'Same visible.'},{kind:'date',iso:'2024-02-29',text:'same day'}],followingWhitespace:''}]}]}};
    models.push(canon(independent));
   }
  }
 }
 const roster=pinned(occ.map(x=>W(x)+'\n').join(''));
 const census=pinned(canon({schema:'usct.private-independent-native-ordered-census/v1',edition,member,memberSha256,
   memberBytes:1234,memberCrc32:'12345678',archiveSha256:'f'.repeat(64),comparedRosterSha256:roster.sha256,
   originalMemberEofVerified:true,independentMembershipStatusChecked:true,independentPhysicalOrderChecked:true,
   nativeOwners:occ.length,publisherStatuses:{active:occ.length},orderedIdentitySha256:fold('usct-identity-census-v1',occ.map(r=>r.slice(0,6))),
   nativeCoordinatesSha256:fold('usct-coordinates-v1',occ.map(r=>r[6])),roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseEligible:false}));
 const witness=pinned(canon({schema:'usct.private-regular-coordinate-preimages/v1',censusSha256:census.sha256,rosterSha256:roster.sha256,
    member,memberSha256,edition,...flags,rows:owners}));
 const inventory=pinned(canon({schema:'usct.publisher-owner-inventory/v1',sourceSha256:memberSha256,title:'99',release:'PL 120-1',records:catalog}));
 const scopes=pinned(canon({report:{phase:'neutral-chapter-frame-pins-observed',custody:'retained-member-bytes-verified',censusAuthority:false,roleAuthority:false,releaseAuthority:false},scopes:scopePairs})+'\n');
 const selection=pinned(canon({schema:'usct.private-regular-chapter-frame-selection/v1',member,edition,memberSha256,memberBytes:1234,memberCrc32:'12345678',rosterSha256:roster.sha256,titleId:title,chapterId:chapter,chapterIdentifier:chapterLocator,start:0,count:supported+2}));
 const expected=pinned(canon({schema:'usct.private-neutral-notes-ast-plan/v1',selectionSha256:selection.sha256,scopeFileSha256:scopes.sha256,inventorySha256:inventory.sha256,memberSha256,edition,
  owners:models.map((raw,i)=>({owner:scopePairs[i][0].owner,ownerOrdinal:i,scopeSha256:scopePairs[i][1],modelBytes:Buffer.byteLength(raw),modelSha256:H(raw)}))}));
 const report={phase:'neutral-ast-plan-ready',rows:[...Array(supported).fill('neutral-ast-plan-row'),'neutral-ast-notes-absent','neutral-ast-source-shape-held'].map((phase,i)=>({ownerOrdinal:i,phase})),...flags};
 const orderedScopes=scopePairs.map(([s,pin])=>({ownerOrdinal:s.ownerOrdinal,scopeSha256:pin}));
 const base={schema:'usct.private-neutral-notes-batch-receipt/v2',memberSha256,edition,orderedScopes,candidateOnly:true,...flags};
 const etReceipt=pinned(canon({...base,mode:'independent-et',controlSha256:'b'.repeat(64),attemptSha256:'c'.repeat(64),report,outputs:{'expected.json':[Buffer.byteLength(expected.raw),expected.sha256]}})+'\n');
 const candidateFrames=frames.slice(0,supported).map((raw,i)=>({name:'frame-'+String(i).padStart(4,'0')+'.json',raw,sha256:H(raw)}));
 const candidateReceipt=pinned(canon({...base,mode:'candidate-frame',controlSha256:'d'.repeat(64),attemptSha256:'e'.repeat(64),
    report:{phase:'neutral-owner-notes-observed',custody:'retained-member-bytes-verified',memberEofVerified:true,roleAuthority:false,releaseAuthority:false},
    reviewedEtReceiptSha256:etReceipt.sha256,expectedSha256:expected.sha256,independentReport:report,observedScopes:orderedScopes.slice(0,supported),
    outputs:Object.fromEntries(candidateFrames.map(f=>[f.name,[Buffer.byteLength(f.raw),f.sha256]]))})+'\n');
 return {inputs:{roster,census,witness,inventory,scopes,selection,expected,etReceipt,candidateReceipt,frames:candidateFrames},models};
}
