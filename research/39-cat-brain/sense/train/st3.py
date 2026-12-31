# вторая ступень: фраза → карточка / «это дело» / «ничего из этого». python st2.py <первая ступень> <куда> <мягкие ответы> [вектора]
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import sys,os,json,random,re,time,glob,math
import numpy as np, torch, torch.nn as nn, torch.nn.functional as TF

from student import *
from mix2 import lexm
BITS=int(os.environ.get('BITS','3')); CLIP={2:1.4,3:2.0,4:2.5}[BITS]
def quant(w,bits=BITS,clip=CLIP):
    s=w.std(0,keepdim=True).detach()*clip; m=2**(bits-1)-0.5; x=torch.clamp(w/s,-1,1); return (torch.round(x*m-0.5)+0.5)/m*s
class QNet(Net):
    # таблица сразу учится грубой: в телефоне у каждого числа всего BITS бит
    def words(s,T):
        E=s.E.weight; q=E[:-1]+(quant(E[:-1])-E[:-1]).detach(); q=torch.cat([q,torch.zeros_like(E[-1:])]); return TF.embedding(T,q).sum(1), s.g(T).sum(1).squeeze(-1)
init,out,soft=sys.argv[1:4]; src=sys.argv[4] if len(sys.argv)>4 else 'corp1'
EP=int(os.environ.get('EP','12')); HOLD=int(os.environ.get('HOLD','0')); random.seed(3); torch.manual_seed(3)
TH=float(os.environ.get('TH','0.55')); TAU=float(os.environ.get('TAU','0.04')); LR=float(os.environ.get('LR','1e-3'))
FILL=['слушай','а вот','блин','короче','скажи','привет','подскажи','ну','кот','вопрос такой','пж','хз','вот','здравствуйте','слуш','можешь сказать','котик','эй']
Lt='абвгдежзийклмнопрстуфхцчшщъыьэюя'
def typo(t):
    w=t.split(); k=[i for i,x in enumerate(w) if len(x)>4]
    if not k: return t
    i=random.choice(k); x=w[i]; j=random.randrange(1,len(x)-1); r=random.random()
    w[i]=x[:j]+x[j+1:] if r<.4 else x[:j]+x[j+1]+x[j]+x[j+2:] if r<.7 else x[:j]+random.choice(Lt)+x[j+1:]
    return ' '.join(w)
def main():
    ck=torch.load(S+init); net=QNet(ck['V'],ck['D']); net.load_state_dict(ck['state']); D=ck['D']
    A=cardlist(); ids=[c['id'] for c in A]; ix={k:i for i,k in enumerate(ids)}; n=len(A); v=Vocab()
    P=json.load(open(S+src+'.json',encoding='utf8')); Y=np.load(S+src+'.npy',mmap_mode='r'); z=np.load(S+soft+'.npz'); SI,SV=z['I'].astype(np.int64),z['V']
    titles=set(l.split('\t')[0] for l in open(S+'titles.tsv',encoding='utf8'))
    said=[l.split('\t')[0].strip() for f in sorted(glob.glob(SEM+'said/*.tsv')) for l in open(f,encoding='utf8') if l.strip()]; random.shuffle(said); sdev,said=said[:300],said[300:]
    noise=[p for p in random.sample(P,40000) if p not in titles and 3<=len(p.split())<=10][:12000]
    pos=[(a,i) for i,c in enumerate(A) for a in c['ask']]; live=[]; neg=[]; dev=[]
    for f in sorted(glob.glob(S+'para/out-*.tsv')):
        k={}
        for l in open(f,encoding='utf8'):
            p=l.rstrip('\n').split('\t')
            if len(p)<3 or p[0] not in ix: continue
            if p[1]=='+':
                k[p[0]]=k.get(p[0],0)+1; (dev if HOLD and k[p[0]]>10-HOLD else live).append((p[2],ix[p[0]]))
            else: neg.append((p[2],ix[p[0]]))
    print('вопросов',len(pos),'живых',len(live),'обманок',len(neg),'отложено',len(dev),flush=True)
    def variants(t,k):
        out=[t]
        for _ in range(k):
            x=t; r=random.random()
            if r<.3: m=random.choice(noise); x=f'{m} {t}' if random.random()<.5 else f'{t} {m}'
            elif r<.5: x=f'{random.choice(FILL)} {t}'
            if random.random()<.35: x=typo(x)
            out.append(x)
        return out
    tx=[];ty=[]; byc=[[] for _ in range(n)]
    for (t,i),k in [(p,3) for p in pos]+[(p,5) for p in live]:
        for x in variants(t,k): byc[i].append(len(tx)); tx.append(x); ty.append(i)
    X=torch.from_numpy(encode(v,tx)); ty=torch.tensor(ty); XN=torch.from_numpy(encode(v,[t for t,_ in neg])) if neg else None; yn=torch.tensor([i for _,i in neg])
    XP=torch.from_numpy(encode(v,P,24)); isdeal=torch.tensor([p in titles for p in P]); G=gold(); XG=torch.from_numpy(encode(v,[q for q,_ in G])); XD=torch.from_numpy(encode(v,[t for t,_ in dev])) if dev else None; yd=np.array([i for _,i in dev])
    T=torch.from_numpy(v.table(net.V)); print('фраз',len(tx),'слов',len(v.rows),flush=True)
    SI=torch.from_numpy(SI); SV=torch.from_numpy(SV); soft_t=torch.softmax(torch.cat([SV,torch.full((len(SV),1),TH)],1)/TAU,1)
    # начало: карточка — середина своих фраз
    C=nn.Parameter(torch.zeros(n+2,D)); b=nn.Parameter(torch.zeros(n+2)); sc=nn.Parameter(torch.tensor(12.0))
    XS=torch.from_numpy(encode(v,said)); XV=torch.from_numpy(encode(v,sdev)); T=torch.from_numpy(v.table(net.V)); LX=lexm(json.load(open(S+'gold2-lex.json')),ids)
    net.eval()
    with torch.no_grad():
        E=torch.cat([net(X[i:i+4096],T) for i in range(0,len(X),4096)]); cc=torch.zeros(n,D).index_add_(0,ty,E); C.data[:n]=TF.normalize(cc,dim=1)
        d=isdeal.nonzero().squeeze(1)[:4000]; C.data[n]=TF.normalize(net(XP[d],T).mean(0),dim=0)
    head=[C,b,sc]; opt=torch.optim.AdamW([{'params':net.parameters(),'lr':LR,'k':1.0},{'params':head,'lr':LR*3,'k':3.0}],weight_decay=0.0)
    own=[torch.tensor(x) for x in byc]; nd=isdeal.nonzero().squeeze(1); nc=(~isdeal).nonzero().squeeze(1); per=int(os.environ.get('PER','400')); steps=EP*per; k=0; t0=time.time()
    def logits(e): return sc*(e@TF.normalize(C,dim=1).T)+b
    for e in range(EP):
        net.train(); tot=np.zeros(4)
        for _ in range(per):
            f=min(1,(k+1)/100)*(0.5+0.5*math.cos(math.pi*k/steps))+0.01
            for g in opt.param_groups: g['lr']=LR*g['k']*f
            c=torch.randint(0,n,(320,)); j=torch.stack([own[i][torch.randint(0,len(own[i]),(1,))[0]] for i in c.tolist()])
            z1=logits(net(X[j],T,0.1)); l1=TF.cross_entropy(z1,c,label_smoothing=0.05)
            jd=nd[torch.randint(0,len(nd),(64,))]; js=torch.randint(0,len(XS),(64,)); l2=TF.cross_entropy(logits(net(torch.cat([TF.pad(XP[jd],(0,XS.shape[1]-XP.shape[1])),XS[js]]),T,0.05)),torch.full((128,),n))
            jc=nc[torch.randint(0,len(nc),(320,))]; q=net(XP[jc],T,0.05); lq=TF.log_softmax(logits(q),1); st=soft_t[jc]
            l3=-(lq.gather(1,SI[jc])*st[:,:8]).sum(1).mean()-(lq[:,n+1]*st[:,8]).mean()
            y=TF.normalize(torch.from_numpy(np.asarray(Y[jc.numpy()],dtype=np.float32)),dim=1); l4=(1-(TF.normalize(net.out(q),dim=1)*y).sum(1)).mean()
            loss=l1+0.3*l2+1.0*l3+1.0*l4
            if XN is not None:
                jn=torch.randint(0,len(XN),(48,)); zn=logits(net(XN[jn],T)); loss=loss+0.3*TF.softplus(zn.gather(1,yn[jn].unsqueeze(1)).squeeze(1)-zn[:,n+1]+1).mean()
            opt.zero_grad(); loss.backward(); opt.step(); k+=1; tot+=np.array([l1.item(),l2.item(),l3.item(),l4.item()])
        net.eval()
        with torch.no_grad(): L=logits(net(XG,T)); p=torch.softmax(L,1).numpy(); LV=logits(net(XV,T)); ds=(LV.argmax(1)==n).float().mean().item(); M=8*LX+L[:,:n].numpy(); dv=(logits(net(XD,T))[:,:n].argmax(1).numpy()==yd).mean() if dev else 0
        t1=t3=m=0; conf=[]
        for i,(q,y) in enumerate(G):
            o=np.argsort(-M[i])[:3]; good=ids[o[0]] in y.split('|'); conf.append((M[i,o[0]],good))
            if y in('нет','дело'): continue
            m+=1; t1+=good; t3+=any(ids[a] in y.split('|') for a in o)
        conf.sort(reverse=True); hit=bad=best=0
        for _,g in conf:
            hit+=g; bad+=not g
            if bad<=0.12*(hit+bad): best=hit
        nn_=[i for i,(q,y) in enumerate(G) if y=='нет']; dd=[i for i,(q,y) in enumerate(G) if y=='дело']
        print(f'{e+1}: потери {np.round(tot/per,2)} · первой {t1}, тройка {t3} из {m}; верных при ≤12% ошибок {best}; чужие дела узнаны {ds:.2f}, вопросы приняты за дело {sum(p[i].argmax()==n for i in range(len(G)) if i not in dd)}/{len(G)-len(dd)}, дела {sum(p[i].argmax()==n for i in dd)}/{len(dd)}; отложенные {dv:.2f} · {time.time()-t0:.0f} с',flush=True)
        torch.save({'state':net.state_dict(),'V':net.V,'D':D,'C':C.data,'b':b.data,'sc':sc.data,'ids':ids},S+out)
if __name__=='__main__': main()
