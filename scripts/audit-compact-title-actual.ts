/** Separate unissued actual compact entry. The normal audit CLI and
 * invented compact probe remain unchanged. No actual path is read here.
 */
import {pathToFileURL} from 'node:url';
import {auditActualCompactTitle} from './lib/source-audit.js';
export async function main(args=process.argv.slice(2)):Promise<number>{
  try{
    await auditActualCompactTitle({schema:'usct.private-compact-actual-unissued/v1',args});
    return 2; // no accepted actual output in this unissued revision
  }catch{console.error('Private actual compact admission unissued');return 2;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().then(code=>{process.exitCode=code;});
