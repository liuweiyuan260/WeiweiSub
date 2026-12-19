#!/usr/bin/env python3
"""WeiweiSub Windows host API regression (against a running instance).

Usage: python api_regression.py [base_url] [media_path]
  base_url   default http://127.0.0.1:38765
  media_path default weiweiSub/tests/media/sample_zh.mp4 (video with speech)
Writes evidence JSON into windows/dist/evidence/.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:38765'
MEDIA = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'tests', 'media', 'sample_zh.mp4')
EV = os.path.join(ROOT, 'windows', 'dist', 'evidence')
os.makedirs(EV, exist_ok=True)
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


def call(method, path, body=None, timeout=90):
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            ct = r.headers.get('Content-Type', '')
            if 'json' in ct:
                return r.status, json.loads(raw.decode('utf-8'))
            if ct.startswith('text/'):
                return r.status, raw.decode('utf-8', 'replace')
            return r.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw.decode('utf-8'))
        except Exception:
            return e.code, raw.decode('utf-8', 'replace')


def poll(job_id, timeout=300, label=''):
    t0 = time.time()
    last = ''
    while time.time() - t0 < timeout:
        st, j = call('GET', '/api/job?id=' + job_id)
        if st != 200:
            return None
        key = f"{j.get('state')}|{j.get('stage')}|{j.get('message')}"
        if key != last:
            last = key
            print(f"   [{label}] {j.get('state')} stage={j.get('stage')} progress={j.get('progress')} {j.get('message')}")
        if j.get('state') in ('done', 'error', 'cancelled'):
            return j
        time.sleep(0.35)
    return None


print('== health / models')
st, h = call('GET', '/api/health')
check('health 200', st == 200 and h.get('ok') is True)
check('ffmpeg.version clean', h.get('ffmpeg', {}).get('version') == '7.1', h.get('ffmpeg', {}).get('version'))
check('qwen ready', h.get('qwen', {}).get('ready') is True)
st, m = call('GET', '/api/models')
models = m.get('models', [])
ready = [x for x in models if x.get('downloaded')]
check('models list', st == 200 and len(models) >= 3, f"{len(models)} models, {len(ready)} ready")
check('storage.modelsBytes > 0', m.get('storage', {}).get('modelsBytes', 0) > 0, m.get('storage', {}).get('modelsBytes'))
check('qwen bundled size', m.get('qwen', {}).get('sizeBytes', 0) > 700_000_000, m.get('qwen', {}).get('sizeBytes'))

print('== inspect / waveform / range')
st, ins = call('POST', '/api/media/inspect', {'path': MEDIA})
check('inspect video', st == 200 and ins.get('media', {}).get('hasVideo') is True, ins.get('media', {}).get('durationMs'))
st, wf = call('POST', '/api/media/waveform', {'path': MEDIA, 'buckets': 120})
check('waveform', st == 200 and 0 < len(wf.get('peaks', [])) <= 120 and wf.get('durationMs', 0) > 0, f"{len(wf.get('peaks', []))} peaks")
req = urllib.request.Request(BASE + '/media?path=' + urllib.parse.quote(MEDIA), headers={'Range': 'bytes=0-1023'})
with urllib.request.urlopen(req, timeout=10) as r:
    rb = r.read()
    check('media Range 206', r.status == 206 and len(rb) == 1024 and 'bytes 0-1023/' in r.headers.get('Content-Range', ''), r.headers.get('Content-Range'))

print('== transcribe (SenseVoice, no fake speakers)')
st, tr = call('POST', '/api/transcribe', {'path': MEDIA, 'modelId': 'sensevoice', 'language': 'auto', 'maxChars': 18})
check('transcribe accepted', st == 200 and 'jobId' in tr, tr)
j = poll(tr['jobId'], 180, 'tr') if st == 200 else None
ok_tr = bool(j and j.get('state') == 'done')
cues = j['result']['cues'] if ok_tr else []
check('transcribe done', ok_tr and len(cues) > 0, f"{len(cues)} cues")
check('cues have no speaker field', all('speaker' not in c for c in cues), [c.get('speaker') for c in cues[:3]])
check('cues monotonic', all(cues[i]['start'] <= cues[i]['end'] <= (cues[i + 1]['start'] if i + 1 < len(cues) else 10**9) for i in range(len(cues))))
with open(os.path.join(EV, 'regression_transcribe.json'), 'w', encoding='utf-8') as f:
    json.dump(j, f, ensure_ascii=False, indent=1)

print('== export (speaker prefix only when requested)')
st, ex = call('POST', '/api/export', {'format': 'srt', 'cues': cues, 'title': 'sample_zh', 'includeSpeakers': False, 'includeTimestamps': False, 'outputName': 'regress_no_speaker'})
je = poll(ex['jobId'], 30, 'exp') if st == 200 else None
ok_e = bool(je and je.get('state') == 'done')
st2, txt = call('GET', '/api/file?path=' + urllib.parse.quote(je['result']['outputPath'])) if ok_e else (0, '')
check('export srt no speaker prefix', ok_e and isinstance(txt, str) and 'S1:' not in txt, je['result']['fileName'] if ok_e else je)
if ok_e:
    with open(os.path.join(EV, 'regression_export.srt'), 'w', encoding='utf-8') as f:
        f.write(txt)
st, ex = call('POST', '/api/export', {'format': 'srt', 'cues': [{'id': 'c1', 'start': 0, 'end': 1000, 'text': '你好。', 'speaker': 'S2'}], 'includeSpeakers': True, 'outputName': 'regress_with_speaker'})
je = poll(ex['jobId'], 30, 'exp') if st == 200 else None
st2, txt = call('GET', '/api/file?path=' + urllib.parse.quote(je['result']['outputPath'])) if (je and je.get('state') == 'done') else (0, '')
check('export srt explicit speaker', isinstance(txt, str) and 'S2: 你好。' in txt, txt.strip()[:80] if isinstance(txt, str) else txt)
st, bad = call('GET', '/api/file?path=' + urllib.parse.quote(os.path.join(ROOT, 'docs', 'API.md')))
check('file read outside exports 403', st == 403, st)

print('== burn (no S1 prefix)')
style = {'font': 'sans', 'fontSize': 46, 'bold': True, 'textColor': '#FFFFFF', 'outlineColor': '#0B0D12',
         'outlineWidth': 4, 'shadow': 1, 'bgEnabled': False, 'bgColor': '#000000', 'bgOpacity': 0.55,
         'position': 'bottom', 'marginV': 56, 'align': 'center', 'maxWidth': 84, 'lineHeight': 1.25}
st, bu = call('POST', '/api/burn', {'media': MEDIA, 'cues': cues, 'style': style, 'crf': 23, 'preset': 'fast', 'outputName': 'regress_burn'})
jb = poll(bu['jobId'], 300, 'burn') if st == 200 else None
ok_b = bool(jb and jb.get('state') == 'done')
check('burn done', ok_b, jb.get('result', {}).get('outputPath') if ok_b else (jb or {}).get('error'))
if ok_b:
    st2, info = call('POST', '/api/media/inspect', {'path': jb['result']['outputPath']})
    check('burn output inspect', st2 == 200 and info.get('media', {}).get('hasVideo') is True, info.get('media', {}).get('sizeBytes'))
    with open(os.path.join(EV, 'regression_burn.json'), 'w', encoding='utf-8') as f:
        json.dump(jb, f, ensure_ascii=False, indent=1)
st, bad = call('POST', '/api/burn', {'media': os.path.join(ROOT, 'tests', 'audio', 'zh_short_xiaoxiao.16k.wav'), 'cues': cues, 'style': style})
check('audio-only burn 400', st == 400 and bad.get('error') == '仅支持含视频轨的文件', bad.get('error'))

print('== qwen single cue (fast path)')
c1 = [{'id': 'c1', 'text': '这个功能真的很好用，我们明天在继续讨论吧。'}]
st, q = call('POST', '/api/llm/correct', {'cues': c1, 'level': 'standard'})
jq = poll(q['jobId'], 240, 'llm') if st == 200 else None
ok_q = bool(jq and jq.get('state') == 'done')
corr = jq['result']['corrections'] if ok_q else []
check('qwen single done', ok_q and len(corr) == 1, (corr[0] if corr else (jq or {}).get('error')))
check('qwen single fixes 在->再', ok_q and corr and ('继续' in corr[0]['after']) and ('在继续' not in corr[0]['after']), corr[0]['after'] if corr else '')

print('== qwen batch 8')
cues8 = [
    {'id': 'c1', 'text': '大家好，欢迎收听本期节目。'},
    {'id': 'c2', 'text': '今天我们来聊一聊人工只能如何改变我们的日常生活。'},
    {'id': 'c3', 'text': '根据最新的统计，2025年全球智能手机的出货量已经超过了12亿部。'},
    {'id': 'c4', 'text': '很多人每天早上做的第一件是就是打开手机查看消息。'},
    {'id': 'c5', 'text': '比如我常用的AI助手，可以帮我在3分钟内整理好一份会议纪要。'},
    {'id': 'c6', 'text': '当然，技术并不是万能的，我们仍然需要保持独立思考。'},
    {'id': 'c7', 'text': '另外，有60%的受访者表示。'},
    {'id': 'c8', 'text': '希望今天的分享能对你有所帮助，我们下期在见。'},
]
t0 = time.time()
st, q = call('POST', '/api/llm/correct', {'cues': cues8, 'level': 'standard'})
jq = poll(q['jobId'], 420, 'llm8') if st == 200 else None
ok_q = bool(jq and jq.get('state') == 'done')
corr = jq['result']['corrections'] if ok_q else []
check('qwen batch done', ok_q and len(corr) == 8, f"{round(time.time() - t0, 1)}s, changed={jq['result'].get('changedCount') if ok_q else '?'}")
by = {c['id']: c for c in corr}
check('qwen fixes 人工只能', ok_q and '人工智能' in by.get('c2', {}).get('after', ''), by.get('c2', {}).get('after'))
check('qwen fixes 第一件是', ok_q and '第一件事' in by.get('c4', {}).get('after', ''), by.get('c4', {}).get('after'))
check('qwen fixes 在见', ok_q and '再见' in by.get('c8', {}).get('after', ''), by.get('c8', {}).get('after'))
check('qwen no CJK/ASCII space noise', ok_q and all('2025年' in c['after'] and '2025 年' not in c['after'] for c in corr if c['id'] == 'c3'), by.get('c3', {}).get('after'))
check('qwen keeps count', ok_q and all(c['id'] == cues8[i]['id'] for i, c in enumerate(corr)))
if ok_q:
    with open(os.path.join(EV, 'regression_qwen.json'), 'w', encoding='utf-8') as f:
        json.dump(jq, f, ensure_ascii=False, indent=1)

print('== window action')
st, d = call('POST', '/api/window/action', {'action': 'maximize'})
check('window action ok', st == 200 and d.get('ok') is True, d)
st, d = call('POST', '/api/window/action', {'action': 'nope'})
check('window action invalid 400', st == 400 and d.get('ok') is False, d)

print()
print(f'RESULT: {passed} passed, {failed} failed')
with open(os.path.join(EV, 'regression_summary.json'), 'w', encoding='utf-8') as f:
    json.dump({'base': BASE, 'passed': passed, 'failed': failed, 'results': results}, f, ensure_ascii=False, indent=1)
sys.exit(1 if failed else 0)
