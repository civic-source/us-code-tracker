import type {ExactPackProjection} from './source-audit-compact-budget.js';
import type {ObservedAuditHtmlPin} from './source-audit-record.js';
import type {CompactHtmlIntent,CompactHtmlWindow,CompactHtmlPack} from './source-audit-batch.js';
export function plannedCompactHtmlPaths(rows:CompactHtmlIntent[]):string[];
export function createObservedCompactHtmlWindow(parent:string,ordinal:number,intent:string[]):Promise<CompactHtmlWindow & {pack(pins:ObservedAuditHtmlPin[],reserveExact:(plan:ExactPackProjection)=>Promise<void>):Promise<CompactHtmlPack>}>;
