# дообучение учителя на наших карточках: python ft.py <куда> <шагов> [файлы формулировок…]
import os as _os, sys as _sys
SEM=_os.environ.get('SEM', _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'work'))+'/'
_sys.path.insert(0,_os.path.dirname(_os.path.abspath(__file__)))
import json,random,sys,time,torch,numpy as np,glob,re
from semlib import *
out=sys.argv[1]; steps=int(sys.argv[2]); extra=sys.argv[3:]
random.seed(1); torch.manual_seed(1); torch.set_num_threads(int(os.environ.get('T','3')))
A=cards(); ids=[c['id'] for c in A]; P={c['id']:list(c['ask']) for c in A}
for f in extra:
    for l in open(f,encoding='utf8'):
        p=l.rstrip('\n').split('\t')
        if len(p)>=3 and p[1]=='+' and p[0] in P: P[p[0]]+= [p[2]]*2
noise=[l.strip() for l in open(S+'corpus-d.txt',encoding='utf8').read().split('\n')[:60000] if 3<=len(l.split())<=12]
FILL=['слушай','а вот','блин','короче','скажи','привет','подскажи','ну','кот','вопрос такой','пж','хз','вот','здравствуйте','слуш','можешь сказать']
L='абвгдежзийклмнопрстуфхцчшщъыьэюя'
def typo(t):
    w=t.split(); k=[i for i,x in enumerate(w) if len(x)>4]
    if not k: return t
    i=random.choice(k); x=w[i]; j=random.randrange(1,len(x)-1); r=random.random()
    w[i]=x[:j]+x[j+1:] if r<.4 else x[:j]+x[j+1]+x[j]+x[j+2:] if r<.7 else x[:j]+random.choice(L)+x[j+1:]
    return ' '.join(w)
def aug(t):
    r=random.random()
    if r<.3: n=random.choice(noise); t=f'{n}. {t}' if random.random()<.5 else f'{t}. {n}'
    elif r<.45: t=f'{random.choice(FILL)} {t}'
    if random.random()<.15: t=typo(t)
    if random.random()<.5: t=re.sub(r'[,.!?]','',t)
    return t.lower() if random.random()<.7 else t
m=model('deepvk/USER2-small'); m.train(); pre=PRE['deepvk/USER2-small']
opt=torch.optim.AdamW(m.parameters(),lr=3e-5,weight_decay=0.01); t0=time.time(); B=int(os.environ.get("B","48"))
sched=torch.optim.lr_scheduler.LambdaLR(opt,lambda s:min(1,(s+1)/40)*max(.05,1-s/steps))
for s in range(steps):
    c=random.sample(ids,B); a=[];b=[]
    for k in c:
        x=random.sample(P[k],2) if len(P[k])>1 else P[k]*2
        a.append(pre+aug(x[0])); b.append(pre+aug(x[1]) if random.random()<.85 else pre+A[ids.index(k)]['say'][0].replace('*',''))
    f=m.tokenize(a+b); f={k:(v[:, :36] if torch.is_tensor(v) and v.dim()==2 else v) for k,v in f.items()}
    e=torch.nn.functional.normalize(m(f)['sentence_embedding'],dim=1); x,y=e[:B],e[B:]
    z=x@y.T/0.04; loss=(torch.nn.functional.cross_entropy(z,torch.arange(B))+torch.nn.functional.cross_entropy(z.T,torch.arange(B)))/2
    loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(),1.0); opt.step(); sched.step(); opt.zero_grad()
    if s%10==0: print(s,round(loss.item(),3),round(time.time()-t0),'с',flush=True)
m.eval(); m.save(S+out); print('готово',flush=True)
