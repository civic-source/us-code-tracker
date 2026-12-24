import type {AuditPayload} from './source-audit-transport.js';
export const COMPACT_PROFILE:'sharded-title-compact-html/v3';
export interface CompactPackDescriptor {
  batch:string;packedRelative:string;index:AuditPayload;archive:AuditPayload;expected:AuditPayload[];
  planSha256:string;verificationSha256:string;retirementSha256:string;
}
export interface CompactLogicalSpec {
  profile:typeof COMPACT_PROFILE;logical:AuditPayload[];operational:AuditPayload[];packs:CompactPackDescriptor[];
}
export interface CompactLogicalEvidence {
  logicalRows:AuditPayload[];logicalBytes:number;logicalFiles:number;
  read(path:string,expected:{byteLength:number;sha256:string}):Promise<Buffer>;
  releaseAuthority:false;
}
export function withCompactLogicalTransport<T>(root:string,spec:CompactLogicalSpec,consume:(evidence:CompactLogicalEvidence)=>Promise<T>):
  Promise<{value:T;logicalBytes:number;logicalFiles:number;physicalBytes:number;allocatedBytes:number;physicalFiles:number;directories:number;releaseAuthority:false}>;
