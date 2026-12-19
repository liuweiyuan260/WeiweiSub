import os, sys, urllib.request

DEST = r'D:\Documents\deepseek-harness\default-workspace\weiweiSub\windows\installer\langs'
os.makedirs(DEST, exist_ok=True)
out = os.path.join(DEST, 'ChineseSimplified.isl')
urls = [
    'https://cdn.jsdelivr.net/gh/jrsoftware/issrc@main/Files/Languages/Unofficial/ChineseSimplified.isl',
    'https://raw.githubusercontent.com/jrsoftware/issrc/main/Files/Languages/Unofficial/ChineseSimplified.isl',
    'https://cdn.jsdelivr.net/gh/jrsoftware/issrc@is-6_4_3/Files/Languages/Unofficial/ChineseSimplified.isl',
    'https://raw.githubusercontent.com/jrsoftware/issrc/is-6_4_3/Files/Languages/Unofficial/ChineseSimplified.isl',
]
for u in urls:
    try:
        req = urllib.request.Request(u, headers={'User-Agent': 'WeiweiSub/1.0'})
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read()
        if len(data) > 5000 and b'LanguageName' in data:
            with open(out, 'wb') as f:
                f.write(data)
            print('downloaded', u, len(data), '->', out)
            sys.exit(0)
        print('too small/bad', u, len(data))
    except Exception as e:
        print('fail', u, type(e).__name__, str(e)[:120])
print('NOT_FOUND')
sys.exit(1)
