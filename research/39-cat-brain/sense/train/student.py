# маленькая копия: хэш-признаки слов → смысл фразы. шаг 1 — повторить учителя, шаг 2 — карточки
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import sys, os, json, time, math, random
import numpy as np, torch, torch.nn as nn, torch.nn.functional as TF

from feats import *
S=SEM
torch.set_num_threads(int(os.environ.get('T','3')))
class Net(nn.Module):
    def __init__(s,V=16384,D=64,H=128,out=384):
        super().__init__(); s.V=V; s.D=D
        s.E=nn.Embedding(V+1,D,padding_idx=V); nn.init.normal_(s.E.weight,0,0.1); s.E.weight.data[V]=0
        s.g=nn.Embedding(V+1,1,padding_idx=V); nn.init.zeros_(s.g.weight)
        s.l1=nn.Linear(3*D,H); s.l2=nn.Linear(H,D); nn.init.normal_(s.l2.weight,0,0.01); nn.init.zeros_(s.l2.bias)
        s.out=nn.Linear(D,out,bias=False); s.ln=nn.LayerNorm(D,elementwise_affine=False)
    def words(s,T):  # T: слов × признаков
        return s.E(T).sum(1), s.g(T).sum(1).squeeze(-1)
    def forward(s,X,T,drop=0.0):  # X: фразы × слова (номера в T)
        u,inv=torch.unique(X,return_inverse=True); w,g=s.words(T[u]); w=s.ln(w)*(u>0).float().unsqueeze(1)
        x=w[inv]; gg=g[inv]; m=(X>0).float()
        if drop>0:
            k=(torch.rand_like(m)>drop).float()*m; k=torch.where(k.sum(1,keepdim=True)>0,k,m); m=k
        x=x*m.unsqueeze(-1)
        z=torch.zeros_like(x[:,:1]); L=torch.cat([z,x[:,:-1]],1); R=torch.cat([x[:,1:],z],1)
        h=x+s.l2(TF.relu(s.l1(torch.cat([L,x,R],-1))))
        a=TF.softplus(gg+0.54)*m
        p=(h*a.unsqueeze(-1)).sum(1)
        return TF.normalize(p,dim=1)
    def emb(s,X,T,drop=0.0): return TF.normalize(s.out(s.forward(X,T,drop)),dim=1)
def gold(f=S+'gold2.tsv'):
    G=[l.rstrip('\n').split('\t') for l in open(f,encoding='utf8') if l.strip()]
    return [(r[0],r[1]) for r in G]
def cardlist(f=S+'cards2.json'):
    A=json.load(open(f,encoding='utf8'))['ANSWERS']; return [c for c in A if c.get('part')!='aside' and c['ask']]
def ev(net,v,A,G,dev=None):
    net.eval()
    with torch.no_grad():
        asks=[(i,a) for i,c in enumerate(A) for a in c['ask']]
        X=torch.from_numpy(encode(v,[a for _,a in asks])); Q=torch.from_numpy(encode(v,[q for q,_ in G]))
        T=torch.from_numpy(v.table(net.V))
        E=net.emb(X,T); q=net.emb(Q,T); sim=(q@E.T).numpy()
    own=np.array([i for i,_ in asks]); ids=[c['id'] for c in A]; top1=top3=n=0; R=[]
    for k,(qq,y) in enumerate(G):
        best=np.full(len(A),-1.0); np.maximum.at(best,own,sim[k]); o=np.argsort(-best)[:3]; R.append((best,[ids[j] for j in o]))
        if y in('нет','дело'): continue
        ok=set(y.split('|')); n+=1; top1+=ids[o[0]] in ok; top3+=any(ids[j] in ok for j in o)
    return top1,top3,n,R
if __name__=='__main__':
    V=int(os.environ.get('V','16384')); D=int(os.environ.get('D','64')); ep=int(os.environ.get('EP','20')); out=sys.argv[1]
    phr=json.load(open(S+'corp1.json',encoding='utf8')); Y=np.load(S+'corp1.npy').astype(np.float32); print(len(phr),Y.shape,flush=True)
    A=cardlist(); G=gold(); v=Vocab(); X=encode(v,phr,24); print('слов',len(v.rows),flush=True)
    # заранее завести слова карточек и вопросов — таблица общая
    encode(v,[a for c in A for a in c['ask']]); encode(v,[q for q,_ in G]); T=torch.from_numpy(v.table(V))
    X=torch.from_numpy(X); Y=torch.from_numpy(Y); net=Net(V,D); opt=torch.optim.Adam(net.parameters(),lr=3e-3); B=768; n=len(X); steps=ep*(n//B); k=0; t0=time.time()
    for e in range(ep):
        net.train(); perm=torch.randperm(n); tot=0;c=0
        for i in range(0,n-B+1,B):
            for g in opt.param_groups: g['lr']=3e-3*min(1,(k+1)/200)*(0.5+0.5*math.cos(math.pi*k/steps))+1e-5
            j=perm[i:i+B]; y=TF.normalize(Y[j],dim=1); s=net.emb(X[j],T,0.05)
            cos=(1-(s*y).sum(1)).mean()
            ty=(y@y.T)/0.05; ss=(s@s.T)/0.05; I=torch.eye(B,dtype=torch.bool); ty=ty.masked_fill(I,-1e4); ss=ss.masked_fill(I,-1e4)
            kl=TF.kl_div(TF.log_softmax(ss,1),TF.softmax(ty,1),reduction='batchmean')
            loss=cos*2+kl*0.5; opt.zero_grad(); loss.backward(); opt.step(); tot+=cos.item(); c+=1; k+=1
        t1,t3,m,_=ev(net,v,A,G); print(f'эпоха {e+1}: 1-cos {tot/c:.3f} · верная карточка первой {t1}, в тройке {t3} из {m} · {time.time()-t0:.0f} с',flush=True)
        torch.save({'state':net.state_dict(),'V':V,'D':D},S+out)
