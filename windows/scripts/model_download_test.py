#!/usr/bin/env python3
"""Model download manager test against a NON-dev WeiweiSub instance.

Exercises: /api/models (missing state) -> download -> progress -> sha256/size
verify -> ready -> idempotent re-request -> remove -> cancel+resume -> ready.

Usage: python model_download_test.py [base_url] [model_id]
Default: http://127.0.0.1:38768 sensevoice
"""
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:38768'
MODEL_ID = sys.argv[2] if len(sys.argv) > 2 else 'sensevoice'
EV = os.path.join(ROOT, 'windows', 'dist', 'evidence')
os.makedirs(EV, exist_ok=True)
REG = json.load(open(os.path.join(ROOT, 'tools', 'model_registry.json'), encoding='utf-8'))
MODELS = {m['id']: m for m in REG['models']}
MD = MODELS[MODEL_ID]

passed = 0
failed = 0
results = []


def check(name, cond, detail=''):
    global passed, failed
    if cond:
        passed += 1
        results.append({'name': name, 'ok': True, 'detail': str(detail)[:300]})
        print('  PASS', name, ('- ' + str(detail)[:160]) if detail else '')
    else:
        failed += 1
        results.append({'name': name, 'ok': False, 'detail': str(detail)[:300]})
        print('  FAIL', name, ('- ' + str(detail)[:200]) if detail else '')


def call(method, path, body=None, timeout=30):
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode('utf-8'))
        except Exception:
            return e.code, {}


def get_model():
    st, d = call('GET', '/api/models')
    for m in d.get('models', []):
        if m['id'] == MODEL_ID:
            return d, m
    return d, None


def poll(job_id, timeout=600, label=''):
    t0 = time.time()
    last = None
    milestones = []
    while time.time() - t0 < timeout:
        st, j = call('GET', '/api/job?id=' + job_id)
        if st != 200:
            return None
        if j.get('state') != last or (j.get('stage') != (milestones[-1] if milestones else None)):
            last = j.get('state')
            milestones.append(j.get('stage'))
            print(f"   [{label}] {j.get('state')} stage={j.get('stage')} {int((j.get('progress') or 0) * 100)}% {j.get('message')}")
        if j.get('state') in ('done', 'error', 'cancelled'):
            return j
        time.sleep(0.35)
    return None


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def model_dir():
    st, h = call('GET', '/api/health')
    return h.get('paths', {}).get('modelsDir', '')


print('== initial state (fresh data dir, no --dev)')
d, m = get_model()
check('models loaded', m is not None)
print('   initial:', m.get('state'), 'downloaded=', m.get('downloaded'), 'source=', m.get('source'))
check('model initially missing', m is not None and m.get('downloaded') is False and m.get('state') == 'missing', m.get('state'))
q = d.get('qwen', {})
check('qwen bundled/ready', q.get('ready') is True and q.get('bundled') is True, q.get('sizeBytes'))

print('== full download (hf-mirror, sha256 verified)')
t0 = time.time()
st, r = call('POST', '/api/models/download', {'id': MODEL_ID})
check('download accepted', st == 200 and r.get('ok') is True and 'jobId' in r, r)
j = poll(r['jobId'], 600, 'dl1') if st == 200 else None
dt = time.time() - t0
ok = bool(j and j.get('state') == 'done')
check('download done', ok, f"{round(dt, 1)}s; " + str((j or {}).get('error') or (j or {}).get('result')))
if ok:
    res = j['result']
    check('result.modelId', res.get('modelId') == MODEL_ID, res)
    expect = sum(f['sizeBytes'] for f in MD['files'])
    check('result.sizeBytes matches registry', res.get('sizeBytes') == expect, f"{res.get('sizeBytes')} vs {expect}")
    d, m = get_model()
    check('state ready + downloaded', m.get('state') == 'ready' and m.get('downloaded') is True and m.get('progress') == 1, (m.get('state'), m.get('downloaded')))
    check('storage.modelsBytes >= model size', d.get('storage', {}).get('modelsBytes', 0) >= expect, d.get('storage', {}).get('modelsBytes'))
    md = model_dir()
    mdir = os.path.join(md, MODEL_ID)
    for f in MD['files']:
        p = os.path.join(mdir, f['name'])
        good = os.path.isfile(p) and os.path.getsize(p) == f['sizeBytes']
        check(f"file {f['name']} size", good, os.path.getsize(p) if os.path.isfile(p) else 'missing')
        if good and f.get('sha256'):
            h = sha256_file(p)
            check(f"file {f['name']} sha256", h == f['sha256'], h[:16] + '...')
    check('part dir cleaned up', not os.path.isdir(os.path.join(md, MODEL_ID + '.part')))

print('== idempotent re-request')
st, r2 = call('POST', '/api/models/download', {'id': MODEL_ID})
check('re-download accepted', st == 200 and 'jobId' in r2, r2)
j2 = poll(r2['jobId'], 30, 'dl2') if st == 200 else None
check('re-download done instantly', bool(j2 and j2.get('state') == 'done'), (j2 or {}).get('state'))

print('== remove')
st, r = call('POST', '/api/models/remove', {'id': MODEL_ID})
check('remove ok', st == 200 and r.get('ok') is True, r)
time.sleep(0.5)
d, m = get_model()
check('state missing after remove', m.get('state') == 'missing' and m.get('downloaded') is False, (m.get('state'), m.get('downloaded')))
md = model_dir()
check('model dir deleted', not os.path.isdir(os.path.join(md, MODEL_ID)))

print('== cancel + resume')
st, r = call('POST', '/api/models/download', {'id': MODEL_ID})
check('download restarted', st == 200 and 'jobId' in r, r)
job_id = r['jobId']
cancelled = False
part_seen = False
t0 = time.time()
while time.time() - t0 < 60:
    st, j = call('GET', '/api/job?id=' + job_id)
    stage = j.get('stage')
    prog = j.get('progress') or 0
    pdir = os.path.join(md, MODEL_ID + '.part')
    if os.path.isdir(pdir):
        sz = sum(os.path.getsize(os.path.join(pdir, n)) for n in os.listdir(pdir) if os.path.isfile(os.path.join(pdir, n)))
        if sz > 1_000_000:
            part_seen = True
    if prog > 0.12 and not cancelled:
        print(f"   cancel at {int(prog * 100)}% ...")
        st2, cr = call('POST', '/api/models/cancel', {'id': MODEL_ID})
        check('cancel accepted', st2 == 200 and cr.get('ok') is True, cr)
        cancelled = True
        break
    if j.get('state') in ('done', 'error', 'cancelled'):
        break
    time.sleep(0.2)
jc = poll(job_id, 30, 'dlc') if cancelled else None
if cancelled:
    check('job cancelled', bool(jc and jc.get('state') == 'cancelled'), (jc or {}).get('state'))
    d, m = get_model()
    check('model back to missing after cancel', m.get('state') == 'missing' and m.get('downloaded') is False, m.get('state'))
    pdir = os.path.join(md, MODEL_ID + '.part')
    psz = sum(os.path.getsize(os.path.join(pdir, n)) for n in os.listdir(pdir) if os.path.isfile(os.path.join(pdir, n))) if os.path.isdir(pdir) else 0
    check('partial .part kept for resume', part_seen and psz > 0, f"{psz} bytes")
    t0 = time.time()
    st, r3 = call('POST', '/api/models/download', {'id': MODEL_ID})
    check('resume accepted', st == 200 and 'jobId' in r3, r3)
    j3 = poll(r3['jobId'], 600, 'dl3') if st == 200 else None
    ok3 = bool(j3 and j3.get('state') == 'done')
    check('resume done', ok3, f"{round(time.time() - t0, 1)}s; " + str((j3 or {}).get('error') or (j3 or {}).get('result')))
    if ok3:
        mdir = os.path.join(md, MODEL_ID)
        for f in MD['files']:
            p = os.path.join(mdir, f['name'])
            good = os.path.isfile(p) and os.path.getsize(p) == f['sizeBytes']
            check(f"resumed {f['name']} size", good, os.path.getsize(p) if os.path.isfile(p) else 'missing')
            if good and f.get('sha256'):
                check(f"resumed {f['name']} sha256", sha256_file(p) == f['sha256'])
        d, m = get_model()
        check('state ready after resume', m.get('state') == 'ready', m.get('state'))
else:
    print('   (download finished before cancel threshold; skipped resume checks)')

print()
print(f'RESULT: {passed} passed, {failed} failed')
with open(os.path.join(EV, 'model_download_summary.json'), 'w', encoding='utf-8') as f:
    json.dump({'base': BASE, 'model': MODEL_ID, 'passed': passed, 'failed': failed, 'results': results}, f, ensure_ascii=False, indent=1)
sys.exit(1 if failed else 0)
