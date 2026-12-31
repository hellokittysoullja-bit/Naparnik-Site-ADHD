# слова + маленькая копия: python mix2.py s2a.pt [ещё.pt]
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import sys,os,json,numpy as np,torch

from student import *
G=gold(); L=json.load(open(S+'gold2-lex.json'))
def logits(ckp,phr):
    ck=torch.load(S+ckp); net=Net(ck['V'],ck['D']); net.load_state_dict(ck['state']); net.eval(); v=Vocab(); X=torch.from_numpy(encode(v,phr)); T=torch.from_numpy(v.table(ck['V']))
    with torch.no_grad(): return (ck['sc']*(net(X,T)@TF.normalize(ck['C'],dim=1).T)+ck['b']).numpy(),ck['ids']
def lexm(L,ids):
    ix={k:i for i,k in enumerate(ids)}; M=np.zeros((len(L),len(ids)))
    for i,r in enumerate(L):
        for k,s,m,w in r:
            if k in ix: M[i,ix[k]]=s
    return M
def show(name,M,ids,extra=None):
    r1=r3=0; conf=[]; n=0
    for i,(q,y) in enumerate(G):
        o=np.argsort(-M[i]); W=y.split('|'); hit=ids[o[0]] in W; c=M[i][o[0]] if extra is None else extra[i]
        conf.append((c,hit))
        if y in('нет','дело'): continue
        n+=1; r1+=hit; r3+=any(ids[k] in W for k in o[:3])
    conf.sort(reverse=True); hit=bad=0; best=b2=0
    for c,k in conf:
        hit+=k; bad+=not k
        if bad<=0.12*(hit+bad): best=hit
        if bad<=0.2*(hit+bad): b2=hit
    print(f'{name}: первое {r1} тройка {r3} из {n}; верных при ≤12% ошибок {best}, при ≤20% {b2}')
if __name__=='__main__':
    LS=[]
    for c in sys.argv[1:]:
        z,ids=logits(c,[q for q,_ in G]); n=len(ids); X=lexm(L,ids); show('слова',X,ids); show('смысл '+c,z[:,:n],ids)
        P=np.exp(z-z.max(1,keepdims=True)); P/=P.sum(1,keepdims=True); LS.append(z)
        for a in (8,12,16,20,30): show(f'  слова×{a} + смысл',a*X+z[:,:n],ids)
        lp=np.log(P+1e-9)
        for a in (4,8,12,16): 
            M=a*X+lp[:,:n]; q=np.exp(M-M.max(1,keepdims=True)); q/=q.sum(1,keepdims=True); show(f'  слова×{a} + log p',M,ids); 
    if len(LS)>1:
        z=sum(LS)/len(LS)
        for a in (12,16,20): show(f'среднее + слова×{a}',a*X+z[:,:n],ids)
