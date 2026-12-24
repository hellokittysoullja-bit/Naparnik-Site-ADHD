"""Рычаги месяца: та же модель, что money-model.py (те же допущения), но меняем одну вещь за раз. Глава 07."""
import io, contextlib, re
src=open(__file__.replace('money-levers','money-model')).read().split("S=(.2,.3,.4)")[0]
exec(src)
import numpy as np
S=(.2,.3,.4);P=(.2,.44,.7)
def run(name,convs=320,posts=240,sr=S,ps=P,pp=(.007,.03,.10),price=2490,cap=20,letters=120,web=1080,vis=1,wconv=1,lead=1,lv=1,parts=False):
    global rng,Q; rng=np.random.default_rng(7)
    Q=np.exp(rng.normal(0,.6,N))*np.where(rng.random(N)<.10,.05,1.0)
    heard=binom(np.full(N,convs),tri(*sr)*tri(*ps)); pers=np.minimum(binom(heard,tri(*pp)*Q),cap)
    v=views(posts); visits=v*tri(.0005,.003,.01)*vis
    w=binom(visits,wconv*Q*(tri(.10,.25,.45)*tri(.4,.65,.85)*tri(.003,.01,.03)+tri(.10,.25,.45)*tri(.05,.12,.25)*tri(.005,.02,.06)))
    l=binom(np.full(N,letters),lead*tri(.002,.008,.03)*Q); pv=binom(l*rng.integers(100,1500,N),tri(.002,.005,.012)*Q)
    pay=pers+w+l+pv; rev=pers*price+(w+pv)*web+l*9900
    q=np.percentile(rev,[10,50,90])
    print(f"{name:52s} опл {np.percentile(pay,10):.0f}/{np.median(pay):.0f}/{np.percentile(pay,90):.0f} ₽ {q[0]:,.0f}/{q[1]:,.0f}/{q[2]:,.0f} 0 оплат {np.mean(pay==0):.0%} ≥30k {np.mean(rev>=30000):.0%}")
    if parts:
        for n,x,m in [('лично',pers,price),('экран',w,web),('ведущие',l,9900),('люди ведущих',pv,web)]:
            print('   ',n,'штук 10/50/90',np.percentile(x,[10,50,90]),'сред ₽',round((x*m).mean()),'≥1',f'{np.mean(x>=1):.0%}')
        print('    визиты',np.percentile(visits,[10,50,90]).round(),'услышали цену',np.percentile(heard,[10,50,90]))
run('База месяца 1',parts=True)
run('Объём календаря (270 разговоров, 210 публ., 105 писем)',convs=270,posts=210,letters=105)
run('Разговоров вдвое больше',convs=640)
run('Публикаций вдвое меньше',posts=120)
run('Публикаций вдвое больше',posts=480)
run('Просмотр → визит вдвое лучше',vis=2)
run('Визит → оплата вдвое лучше',wconv=2)
run('Личная доля оплат вдвое лучше',pp=(.014,.06,.20))
run('Писем ведущим вдвое больше',letters=240)
run('Согласий ведущих вдвое больше',lead=2)
run('Экран по 990 вместо 690 (средн. 1 290)',web=1290)
run('Без роликов (0 публикаций)',posts=0)
run('Без ведущих',letters=0)
run('Без разговоров',convs=0)
# малые числа
from math import comb
from itertools import product
def beta_ci(k,n):
    f=lambda p,k:sum(comb(n,i)*p**i*(1-p)**(n-i) for i in range(k+1))
    def bis(g):
        a,b=0.,1.
        for _ in range(60):
            m=(a+b)/2
            a,b=(m,b) if g(m) else (a,m)
        return a
    lo=0 if k==0 else bis(lambda p:1-f(p,k-1)<.05); hi=1 if k==n else bis(lambda p:f(p,k)>.05); return lo,hi
print('0 оплат при доле 3 %:',{n:f'{.97**n:.0%}' for n in (10,20,40,75,100)})
print('90 % интервалы:',{(k,n):tuple(f'{x:.1%}' for x in beta_ci(k,n)) for k,n in [(0,10),(0,20),(1,20),(3,40),(5,20),(0,60),(5,100),(3,10)]})
print('0 оплат экрана при 1 %:',{n:f'{.99**n:.0%}' for n in (60,100,300)})
# 90 дней: сумма трёх месяцев. Q (нужно ли предложение людям) один на все три месяца; остальные доли тянутся заново.
B=(320,240,S,P,(.007,.03,.10),2490,20,120,1080)
def total(mults):
    tp=np.zeros(N); tr=np.zeros(N)
    for m in mults:
        p,r,_=month(*B,m); tp+=p; tr+=r
    q=np.percentile(tr,[10,50,90]); print('90 дней, просмотры ×',mults,'оплат',np.percentile(tp,[10,50,90]).round(),f'₽ {q[0]:,.0f}/{q[1]:,.0f}/{q[2]:,.0f}','0 оплат',f'{np.mean(tp==0):.1%}')
total((1,2,4)); total((1,1,1))
print('0 оплат за 90 дней среди миров, где предложение почти не нужно:',end=' ')
p=sum(month(*B,m)[0] for m in (1,2,4)); print(f'{np.mean(p[Q<.2]==0):.0%}')
