# живые короткие вопросы и реплики из открытых наборов → corpus.txt (по строке)
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import csv, gzip, json, random, re, sys
csv.field_size_limit(10**9)
S=SEM
random.seed(7)
ok=re.compile(r"^[а-яёa-z0-9 ,.!?:;()«»\"'%/+\-–—]+$",re.I)
cyr=re.compile(r'[а-яё]',re.I)
def good(t):
    t=re.sub(r'\s+',' ',t).strip(' "')
    n=len(t.split())
    if not 2<=n<=18 or len(t)>120 or not ok.match(t): return None
    if len(cyr.findall(t))<0.6*len(t.replace(' ','')): return None
    if re.search(r'http|www|\.ru|\.com|\d{5,}',t): return None
    return t
seen=set(); out=[]
with open(S+'data-mail/dataset.csv',encoding='utf8',errors='ignore',newline='') as f:
    r=csv.reader(f); next(r)
    for row in r:
        if not row: continue
        q=row[0].split(' ? ')[0]
        t=good(q)
        if t and t.lower() not in seen: seen.add(t.lower()); out.append(t)
print('вопросов',len(out))
dia=[]
with gzip.open(S+'data-dial/dataset.jsonl.gz','rt',encoding='utf8',errors='ignore') as f:
    for i,l in enumerate(f):
        if i>400000: break
        try: s=json.loads(l)['sample']
        except Exception: continue
        for u in s[:2]:
            t=good(u)
            if t and t.lower() not in seen: seen.add(t.lower()); dia.append(t)
print('реплик',len(dia))
random.shuffle(out); random.shuffle(dia)
open(S+'corpus-q.txt','w',encoding='utf8').write('\n'.join(out))
open(S+'corpus-d.txt','w',encoding='utf8').write('\n'.join(dia))
print(out[:12]); print(dia[:12])
