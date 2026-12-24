/** Fixed actual compact owner entry. Source materialization is unreachable
 * until the separately independently issued approval and active registry
 * child gate, exact runtime/recipe and immutable accepted metadata match.
 * Invented marker-only branch never confers a real source capability.
 */
import {pathToFileURL} from 'node:url';
import {inventedOwnerGate} from './lib/source-audit-compact-owner-physical-gate.js';
export async function main(args=process.argv.slice(2)):Promise<number>{
  if(args[0]==='--invented-owner-gate'){
    try{process.stdout.write(await inventedOwnerGate(args.slice(1)));return 0;}
    catch{console.error('Private compact owner gate held');return 31;}
  }
  if(args.length!==3){console.error('Private actual compact admission unissued');return 2;}
  try{
    const {openIssuedActualCompactAdmission}=await import('./lib/source-audit-compact-actual-admission.js');
    const admission=await openIssuedActualCompactAdmission(args);
    const {auditActualCompactTitle}=await import('./lib/source-audit.js');
    const report=await auditActualCompactTitle(admission);
    process.stdout.write(JSON.stringify(report)+'\n');
    return 1; // private V3 diagnostic, independent outer verification required
  }catch{console.error('Private actual compact admission held');return 2;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().then(code=>{process.exitCode=code;});
