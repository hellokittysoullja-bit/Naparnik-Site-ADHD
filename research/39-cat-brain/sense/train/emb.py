# вектора учителя на живых фразах: python emb.py <модель> <сколько> <куда>
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import sys,random,numpy as np,time,torch,os,json
from semlib import *
torch.set_num_threads(int(os.environ.get('T','3')))
N,K,out=sys.argv[1],int(sys.argv[2]),sys.argv[3]; random.seed(7)
def pick(f,n,lo,hi):
    L=[l.strip() for l in open(S+f,encoding='utf8')]; random.shuffle(L); r=[]; seen=set()
    for l in L:
        w=l.split()
        if lo<=len(w)<=hi and len(l)<=110 and l not in seen: seen.add(l); r.append(l)
        if len(r)>=n: break
    return r
A=cards(); P=[a for c in A for a in c['ask']]
P+=random.sample([l.split('\t')[0] for l in open(S+'titles.tsv',encoding='utf8')],16000)
P+=pick('corpus-q.txt',int(K*.62),2,15)+pick('corpus-d.txt',int(K*.38),2,14)
P.sort(key=len); m=model(N); pre=PRE[N]; t0=time.time(); E=np.zeros((len(P),384),dtype=np.float16); B=256
for i in range(0,len(P),B):
    with torch.no_grad(): E[i:i+B]=m.encode([pre+x for x in P[i:i+B]],batch_size=B,normalize_embeddings=True,show_progress_bar=False)
    if i//B%60==0: print(i,len(P),round(time.time()-t0),'с',flush=True)
np.save(S+out+'.npy',E); json.dump(P,open(S+out+'.json','w',encoding='utf8'),ensure_ascii=False); print('готово',flush=True)
