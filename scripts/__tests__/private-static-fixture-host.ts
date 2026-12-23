import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { expect } from 'vitest';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateOwnerLayout.astro', web), 'utf8');
const frameSource = readFileSync(new URL('src/components/ReaderStatuteBody.astro', web), 'utf8');
const slotSource = readFileSync(new URL('src/components/candidate/ContentNodes.astro', web), 'utf8');

type Put = (path: string, bytes: string) => void;
type Stage = (root: string, put: Put) => void;
type StaticRowState = 'matched' | 'absent' | 'held';
export interface PrivateStaticRouteRow {
  owner: string;
  scopeSha256: string;
  frameSha256: string;
  state: StaticRowState;
  route: string | null;
}
const ownerId = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const digest = /^[0-9a-f]{64}$/u;
const routePath = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)+$/u;
const full = (pattern: RegExp, value: string) => pattern.exec(value)?.[0] === value;
function hold(): never {throw new Error('Private static route manifest held');}

function approvedRoutes(rows: readonly PrivateStaticRouteRow[]): PrivateStaticRouteRow[] {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 8) hold();
  const owners = new Set<string>(), scopes = new Set<string>(), frames = new Set<string>(), paths = new Set<string>();
  const selected: PrivateStaticRouteRow[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== 5 ||
        !['owner','scopeSha256','frameSha256','state','route'].every(k => Object.hasOwn(row,k)) ||
        typeof row.owner !== 'string' || !full(ownerId,row.owner) ||
        typeof row.scopeSha256 !== 'string' || !full(digest,row.scopeSha256) ||
        typeof row.frameSha256 !== 'string' || !full(digest,row.frameSha256) ||
        owners.has(row.owner) || scopes.has(row.scopeSha256) || frames.has(row.frameSha256)) hold();
    owners.add(row.owner); scopes.add(row.scopeSha256); frames.add(row.frameSha256);
    if (row.state === 'matched') {
      if (typeof row.route !== 'string' || row.route.length > 180 || !full(routePath,row.route) || paths.has(row.route)) hold();
      paths.add(row.route);
      selected.push(Object.freeze({...row}));
    } else if ((row.state !== 'absent' && row.state !== 'held') || row.route !== null) hold();
  }
  if (!selected.length) hold();
  return selected;
}

function outputHeld(): never {throw new Error('Private static output path held');}
function realDirectory(path:string):void {
  if (!lstatSync(path).isDirectory() || realpathSync(path)!==path) outputHeld();
}
function freshDist(root:string,dist:string):void {
  realDirectory(root);
  try {lstatSync(dist);} catch(error) {
    if ((error as NodeJS.ErrnoException).code==='ENOENT') return;
    throw error;
  }
  outputHeld();
}
function checkParents(root:string,dist:string,route:string):void {
  realDirectory(root);
  realDirectory(dist);
  let path=dist;
  for (const part of route.split('/').filter(Boolean)) {
    path=join(path,part);
    realDirectory(path);
  }
}
function readPrivatePage(path: string,checkPath:()=>void): Buffer {
  checkPath();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd,{bigint:true});
    if (!before.isFile() || before.nlink !== 1n || before.size <= 0n || before.size > 16n * 1024n) {
      throw new Error('Invalid private HTML output');
    }
    const data = Buffer.alloc(Number(before.size) + 1);
    let total = 0;
    while (total < data.length) {
      const count = readSync(fd,data,total,data.length-total,null);
      if (count === 0) break;
      total += count;
    }
    const same = (s:typeof before) => s.isFile() && s.nlink===1n && before.dev===s.dev &&
      before.ino===s.ino && before.size===s.size && before.ctimeNs===s.ctimeNs && before.mtimeNs===s.mtimeNs;
    if (BigInt(total)!==before.size || !same(fstatSync(fd,{bigint:true})) || !same(lstatSync(path,{bigint:true}))) {
      throw new Error('Private HTML output changed during readback');
    }
    checkPath();
    return data.subarray(0,total);
  } finally {closeSync(fd);}
}

// Shared static build. Legacy exact path sets and single-page verifier stay supported.
function withPrivateStaticBuild(routes:readonly string[],stage:Stage,
  verify:(pages:Buffer[],root:string)=>void, fixturePaths?:readonly string[], strictOutput=false) {
  const astro = realpathSync(new URL('node_modules/astro/', web));
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'astro-one-private-static-'));
  try {
    const put = (path: string, bytes: string) => {
      const dest = join(root, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: 'wx' });
    };
    if (!fixturePaths) {
      put('package.json', '{"private":true,"type":"module"}');
      put('astro.config.mjs', "export default {base:'/us-code-tracker/',output:'static',trailingSlash:'always',compressHTML:true,build:{format:'directory'}};");
      put('src/components/candidate/PrivateOwnerLayout.astro', source);
      put('src/components/ReaderStatuteBody.astro', frameSource);
      put('src/components/candidate/ContentNodes.astro', slotSource);
    }
    stage(root, put);
    const dist = join(root, 'dist');
    if (strictOutput) freshDist(root,dist);
    mkdirSync(join(root, 'node_modules'));
    symlinkSync(astro, join(root, 'node_modules/astro'), 'dir');
    const run = spawnSync(process.execPath, [join(astro, 'bin/astro.mjs'), 'build', '--root', root], {
      cwd: root, encoding: 'utf8', timeout: 12_000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024,
      env: { PATH: process.env.PATH, HOME: root, XDG_CACHE_HOME: join(root, '.cache'), TMPDIR: root,
        CI: 'true', ASTRO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NPM_CONFIG_OFFLINE: 'true' },
    });
    if (run.error) throw run.error;
    expect(run.status, run.stderr.slice(-1500)).toBe(0);
    if (strictOutput) {realDirectory(root); realDirectory(dist);}
    const output = readdirSync(dist, { withFileTypes: true, recursive: true });
    const ordinaryEntries=output.every(e => e.isDirectory() || e.isFile());
    if (strictOutput && !ordinaryEntries) outputHeld();
    expect(ordinaryEntries).toBe(true);
    expect(output.filter(e => e.isFile()).map(e => relative(dist, join(e.parentPath, e.name))).sort()).toEqual((fixturePaths ?? routes.map(route => `${route}index.html`)).slice().sort());
    const pages = routes.map(route => readPrivatePage(join(dist,route,'index.html'),()=>{if(strictOutput)checkParents(root,dist,route);}));
    verify(pages,root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function withOnePrivateStaticRoute(route:string,stage:Stage,
  verify:(raw:Buffer,root:string)=>void,fixturePaths?:string[]) {
  return withPrivateStaticBuild([route],stage,(pages,root)=>verify(pages[0]!,root),fixturePaths);
}

/** Bounded test-only Notes route set. Absent/held rows remain in the manifest but emit no pages.
 * Callers must independently verify every matched page against the corresponding pinned model.
 * The fixture stage is trusted test code; path checks do not isolate a hostile concurrent same-UID process.
 * This helper does not certify source, owner, route, search, or publication authority.
 */
export function withPrivateStaticRoutes(rows:readonly PrivateStaticRouteRow[],stage:Stage,
  verify:(row:PrivateStaticRouteRow,raw:Buffer,root:string)=>void) {
  const selected=approvedRoutes(rows);
  const routes=selected.map(row=>row.route!);
  const stageBounded:Stage=(root,put)=>stage(root,(path,bytes)=>{
    if (typeof path!=='string' || path.length>256 ||
        path.split('/').some(part=>!part || part==='.' || part==='..' || !full(/^[A-Za-z0-9_.-]+$/u,part))) hold();
    put(path,bytes);
  });
  return withPrivateStaticBuild(routes,stageBounded,(pages,root)=>{
    for(const [i,row] of selected.entries())verify(row,pages[i]!,root);
  },routes.map(route=>route+'index.html'),true);
}
