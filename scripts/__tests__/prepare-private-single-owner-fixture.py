"""Run only in a permitted disposable /tmp. No real stage or runtime."""
import json
import os
import runpy
from pathlib import Path
import subprocess
import sys
import tempfile
from hashlib import sha256

def W(x,sort=True):return json.dumps(x,ensure_ascii=False,sort_keys=sort,separators=(',',':')).encode()
def H(x):return sha256(x).hexdigest()
def need(ok,msg):
    if not ok:raise ValueError(msg)

# argv: revised CLI, revised core, exact patched collector, reviewed dedicated route.
with tempfile.TemporaryDirectory(dir='/tmp',prefix='synthetic-private-prepare-') as d:
    root=Path(d)
    repo=root/'repo'; scripts=repo/'scripts'; scripts.mkdir(parents=True)
    scratch=root/'scratch';scratch.mkdir(mode=0o700)
    cli=scripts/'prepare-private-single-owner.py'
    for arg,file in zip(sys.argv[1:],(cli,scripts/'private_single_owner_prepare.py',
         scripts/'render-private-reader-capsule.py',scripts/'private-single-owner-route.astro'),strict=True):
        file.write_bytes(Path(arg).read_bytes())
    cfg=b"export default { base:'/us-code-tracker/', output:'static',\n  trailingSlash:'always', compressHTML:true, build:{format:'directory'} };\n"
    app={}
    for rel in ('src/components/ReaderStatuteBody.astro','src/components/candidate/ContentNodes.astro',
                'src/components/candidate/PrivateOwnerLayout.astro'):
        source=repo/'apps/web'/rel
        source.parent.mkdir(parents=True,exist_ok=True)
        b=('fixture component '+rel).encode()
        source.write_bytes(b);app[rel]=b
    app['src/pages/statute/[...slug].astro']=(scripts/'private-single-owner-route.astro').read_bytes()
    uid='id00000000-0000-0000-0000-000000000001'
    wid='id00000000-0000-0000-0000-000000000002'
    route='statute/title-9/chapter-2/section-201/'
    ident='/us/usc/t9/s201'
    picked=dict(owner=uid,identifier=ident,memberSha256='a'*64)
    scope=dict(**picked,edition='pl-119-154',route=route)
    selected=dict(**picked,role='statute',label='fixture')
    content=[dict(tag='div',attrs={'data-editorial-lane':'notes','data-pagefind-ignore':'all'},
                  children=[dict(tag='section',attrs={'id':wid},children=[])])]
    policy=dict(**scope,profile='private-single-owner-v1',notesPosition=0,notesWrapper=wid,
                contentSha256=H(W(content,False)))
    grant=dict(**scope,position=0,wrapper=wid)
    inp=dict(base='/us-code-tracker/',route=route,edition='pl-119-154',selected=selected,
             approvedRoutes={route:{**selected,'externalHrefs':[]}},content=content)
    dto=W(dict(profile='private-composite-owner-v1',role='candidate-only',route=route,owner=uid,
               notes={'model':dict(**picked,edition='PL 119-154',wrapper=wid)},stageEligible=False,releaseEligible=False))
    (root/'dto').write_bytes(dto)
    argv=[sys.executable,'-I','-S','-BO',str(cli),'--plan',str(root/'plan'),'--composite',str(root/'dto'),
          '--input',str(root/'input'),'--policy',str(root/'policy'),'--grant',str(root/'grant')]
    def write(g):
        payloads={**app,'package.json':b'{"private":true,"type":"module"}','astro.config.mjs':cfg,
          'src/inputs/single-owner.json':W(inp,False),'src/inputs/single-owner-policy.json':W(policy),
          'src/inputs/source-notes-grant.json':W(g)}
        for name,x in (('input',inp),('policy',policy),('grant',g)):
            (root/name).write_bytes(payloads['src/inputs/'+{'input':'single-owner.json','policy':'single-owner-policy.json','grant':'source-notes-grant.json'}[name]])
        plan=W(dict(schema='usct.private-one-owner-expected-stage/v1',compositeSha256=H(dto),
                    files={k:[len(v),H(v)] for k,v in payloads.items()}))
        (root/'plan').write_bytes(plan)
        return H(plan),payloads
    def run(pin,scratch_path=scratch):
        return subprocess.run(argv+['--scratch-dir',str(scratch_path),'--expected-plan-sha256',pin],
           env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'},text=True,capture_output=True,timeout=10)
    pin, expected=write(grant)
    good=run(pin)
    need(good.returncode==0 and not good.stderr,good.stderr)
    report=json.loads(good.stdout);stage=Path(report['stage'])
    observed={str(p.relative_to(stage)):p.read_bytes() for p in stage.rglob('*') if p.is_file()}
    need(observed==expected and set(report['files'])==set(expected) and len(observed)==9
         and report['approvedLinks']==[] and not report['serveEligible'] and not report['compiled'],'exact CLI stage')
    alias=root/'alias';alias.symlink_to(scratch,target_is_directory=True)
    def red(result,reason):
        need(result.returncode!=0 and not result.stdout and reason in result.stderr
             and list(scratch.iterdir())==[stage], 'unexpected CLI refusal '+result.stderr)
    red(run('0'*64),'independent single-owner prepare pin')
    red(run(pin,alias),'Not a directory')
    (root/'policy').unlink()
    red(run(pin),'No such file or directory')
    write(grant)
    (root/'input').write_bytes(b'x'*(128*1024+1))
    red(run(pin),'bounded')
    altered_pin,_=write({**grant,'position':False})
    red(run(altered_pin),'exact source Notes grant required')

    # A same-UID replacement of the stage name must not redirect the tracked leaf writer.
    writer=runpy.run_path(str(cli),run_name='held_fd_fixture')
    original=root/'fd-before'; original.mkdir(mode=0o700)
    held=root/'fd-held'
    stage_fd=writer['open_dir'](original)
    before=writer['ident'](os.fstat(stage_fd))
    leaf='src/inputs/probe.txt'
    try:
        original.rename(held)
        substituted=original/leaf
        substituted.parent.mkdir(parents=True)
        substituted.write_bytes(b'untouched replacement')
        writer['write_leaf'](stage_fd,leaf,b'held stage fixture')
        need(writer['ident'](held.stat())==before and writer['ident'](original.stat())!=before
             and (held/leaf).read_bytes()==b'held stage fixture'
             and substituted.read_bytes()==b'untouched replacement','held stage was redirected')
        try:
            writer['write_leaf'](stage_fd,leaf,b'must not overwrite')
        except FileExistsError:
            pass
        else:
            raise ValueError('held stage writer accepted existing leaf')
        need((held/leaf).read_bytes()==b'held stage fixture'
             and substituted.read_bytes()==b'untouched replacement','existing fixture leaf changed')
    finally:
        os.close(stage_fd)
    print('synthetic CLI: python -I -S -BO, 9 actual byte-exact files, five negatives no stdout/allocation')
    print('tracked writer: same-UID stage pathname replacement cannot redirect or overwrite leaf')
