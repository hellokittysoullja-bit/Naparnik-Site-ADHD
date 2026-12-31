# мягкие ответы учителя: к каким карточкам ближе каждая фраза из живых вопросов. python soft.py <учитель> <векторы corpN> <куда>
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import sys,json,time,glob,torch
from semlib import *
from student import cardlist
torch.set_num_threads(int(os.environ.get('T','3')))
t,src,out=sys.argv[1:4]; A=cardlist(); ix={c['id']:i for i,c in enumerate(A)}
rows=[(i,a) for i,c in enumerate(A) for a in c['ask']]
for f in sorted(glob.glob(S+'para/out-*.tsv')):
    for l in open(f,encoding='utf8'):
        p=l.rstrip('\n').split('\t')
        if len(p)>=3 and p[1]=='+' and p[0] in ix: rows.append((ix[p[0]],p[2]))
t0=time.time(); E=torch.from_numpy(enc(S+t,[a for _,a in rows])); own=torch.tensor([i for i,_ in rows]); print(len(rows),'фраз карточек',round(time.time()-t0),'с',flush=True)
Y=np.load(S+src+'.npy',mmap_mode='r'); n=len(Y); K=8; I=np.zeros((n,K),np.int16); V=np.zeros((n,K),np.float32)
for s in range(0,n,4096):
    y=torch.nn.functional.normalize(torch.from_numpy(np.asarray(Y[s:s+4096],dtype=np.float32)),dim=1); z=y@E.T
    b=torch.full((len(y),len(A)),-1.0).scatter_reduce_(1,own.expand(len(y),-1),z,'amax'); v,i=b.topk(K,1); I[s:s+4096]=i.numpy(); V[s:s+4096]=v.numpy()
np.savez(S+out,I=I,V=V); print('готово',round(time.time()-t0),'с; доля с близкой карточкой >0.6:',float((V[:,0]>.6).mean()),'>0.5:',float((V[:,0]>.5).mean()),flush=True)
from student import gold
G=gold(); q=torch.from_numpy(enc(S+t,[a for a,_ in G])); z=q@E.T; b=torch.full((len(q),len(A)),-1.0).scatter_reduce_(1,own.expand(len(q),-1),z,'amax'); v,i=b.topk(3,1); ids=[c['id'] for c in A]
ok=[(ids[i[k,0]] in y.split('|'),float(v[k,0]),y) for k,(_,y) in enumerate(G)]; r=[x for x in ok if x[2] not in('нет','дело')]
print('верная первой',sum(x[0] for x in r),'из',len(r)); 
for name,xs in(('верные',[x[1] for x in r if x[0]]),('неверные',[x[1] for x in r if not x[0]]),('нет',[x[1] for x in ok if x[2]=='нет']),('дело',[x[1] for x in ok if x[2]=='дело'])): print(name,len(xs),np.round(np.percentile(xs,[10,50,90]),2))
