import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import json, os, numpy as np
S=SEM
os.environ.setdefault('HF_HOME',S+'hf'); os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY','1'); os.environ.setdefault('HF_HUB_OFFLINE','1'); os.environ.setdefault('TRANSFORMERS_OFFLINE','1')
def cards():
    A=json.load(open(S+'cards.json',encoding='utf8'))['ANSWERS']
    return [c for c in A if c.get('part')!='aside' and c['ask']]
_m={}
def model(name):
    if name not in _m:
        from sentence_transformers import SentenceTransformer
        _m[name]=SentenceTransformer(name,device='cpu',trust_remote_code=True)
    return _m[name]
PRE={S+'teacher1':'search_query: ',S+'teacher2':'search_query: ','deepvk/USER2-small':'search_query: ','intfloat/multilingual-e5-small':'query: ','deepvk/USER-base':'query: ','cointegrated/rubert-tiny2':''}
def enc(name,texts,bs=128):
    return model(name).encode([PRE.get(name,'')+t for t in texts],batch_size=bs,normalize_embeddings=True,show_progress_bar=False).astype(np.float32)
def asks_of(name,A):
    f=S+'asks-'+name.replace('/','_')+'.npz'
    rows=[(i,a) for i,c in enumerate(A) for a in c['ask']]
    if os.path.exists(f):
        z=np.load(f,allow_pickle=True)
        if len(z['own'])==len(rows): return z['E'],z['own'],rows
    E=enc(name,[a for _,a in rows]); own=np.array([i for i,_ in rows]); np.savez(f,E=E,own=own); return E,own,rows
