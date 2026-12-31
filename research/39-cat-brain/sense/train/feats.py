# признаки фразы — один в один как будет в TypeScript: слово, начала слова, тройки букв; хэш FNV-1a
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import re,numpy as np
TOK=re.compile(r'[а-яa-z]+|\d+')
def toks(s,limit=40):
    s=s.lower().replace('ё','е'); return ['#' if t.isdigit() else t for t in TOK.findall(s)][:limit]
def h(s):
    x=2166136261
    for c in s: x=((x^ord(c))*16777619)&0xffffffff
    return x
F=18
def wfeat(w):
    out=[h('w'+w)]
    for n in (4,5,6,8):
        if len(w)>n: out.append(h('p'+w[:n]))
    b='<'+w+'>'
    for i in range(len(b)-2): out.append(h('g'+b[i:i+3]))
    return out[:F]
class Vocab:
    def __init__(s): s.ix={'':0}; s.rows=[[]]; s.short=[0]
    def id(s,w):
        i=s.ix.get(w)
        if i is None:
            i=len(s.rows); s.ix[w]=i; s.rows.append(wfeat(w)); s.short.append(h('b'+w[:5]))
        return i
    def table(s,V):
        # две строки таблицы на признак: коллизии почти не мешают; V — пустая
        T=np.full((len(s.rows),F*2),V,dtype=np.int64)
        for i,r in enumerate(s.rows):
            for j,x in enumerate(r): T[i,2*j]=x%V; T[i,2*j+1]=((x*2654435761)&0xffffffff)>>7
        T=np.where(T==V,V,T%V) if V&(V-1) else np.where(T==V,V,T&(V-1))
        return T
def encode(v,phr,L=32):
    X=np.zeros((len(phr),L),dtype=np.int64)
    for i,p in enumerate(phr):
        w=toks(p,L)
        for j,t in enumerate(w): X[i,j]=v.id(t)
    return X
