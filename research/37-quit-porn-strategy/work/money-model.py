"""«Отбой»: деньги первых 30 дней. Все доли — ДОПУЩЕНИЯ, не данные. 200 тыс. прогонов."""
import numpy as np
r=np.random.default_rng(11); N=200_000
def tri(a,b,c): return np.exp(r.triangular(np.log(a),np.log(b),np.log(c),N))
def B(n,p): return r.binomial(np.maximum(n,0).astype(np.int64),np.clip(p,0,1))
def views(k,med,cap=3e6):
    s=r.triangular(1.5,2.0,2.5,N); o=np.zeros(N)
    for _ in range(k): o+=np.minimum(np.exp(np.log(med)+s*r.standard_normal(N)),cap)
    return o
Q=np.exp(r.normal(0,.6,N))*np.where(r.random(N)<.12,.05,1)      # насколько вообще нужно; 12 % миров — почти нет
def run(videos,mult=1,articles=1,letters=90,personal_cap=12,groups=1,label=''):
    v=views(videos*3,tri(150,450,1500))*mult                      # тема режется: медиана ниже, чем у «Напарника»
    clicks=B(v,tri(.0005,.002,.006))
    habr=B(np.full(N,articles),.65)*tri(2000,6000,25000); clicks+=B(habr,tri(.008,.02,.05))
    clicks+=B(np.full(N,220),tri(.05,.3,.9))                       # полезные ответы: переходов на ответ
    starts=B(clicks,tri(.25,.45,.65))                             # открыл → нажал «Тянет» или выбрал час
    third=B(starts,tri(.10,.25,.45))                              # дошёл до третьего вечера → увидел цену
    direct=B(starts,tri(.05,.12,.25))                             # посмотрел цену сразу
    seen=third+direct
    pay=B(third,tri(.02,.07,.18)*Q)+B(direct,tri(.01,.03,.10)*Q)
    pers=np.minimum(B(starts,tri(.001,.004,.015)*Q),personal_cap)
    spec=B(np.full(N,40),tri(.02,.06,.15)*Q)                      # специалисты, взявшие попробовать
    pay+=B(spec*3,tri(.05,.15,.35))
    grp=np.where((spec>=1)&(r.random(N)<.35),np.minimum(B(starts,tri(.001,.004,.012)*Q),8),0); grp=np.where(grp>=6,grp,0)*groups
    rev=pay*1490+pers*4900+grp*6900*.5
    p=lambda x:'/'.join(f'{q:,.0f}' for q in np.percentile(x,[10,50,90]))
    tot=pay+pers+grp
    print(f'{label}\n просмотры {p(v)} | открыли {p(clicks)} | начали {p(starts)} | видели цену {p(seen)}\n оплат {p(tot)} (28 вечеров {p(pay)}, с ведущим {p(pers)}) | ₽ {p(rev)} | ≥1 {np.mean(tot>=1):.0%} ≥10 {np.mean(tot>=10):.0%} ≥100 {np.mean(tot>=100):.1%} | ₽≥100k {np.mean(rev>=1e5):.0%}')
    return rev
a=run(66,label='Месяц 1')
b=run(66,mult=2,articles=2,label='Месяц 2 (просмотры ×2)')
c=run(66,mult=4,articles=2,groups=3,personal_cap=15,label='Месяц 3 (просмотры ×4)')
t=a+b+c; print('90 дней (независимые месяцы, грубо)',[f'{x:,.0f}' for x in np.percentile(t,[10,50,90])])
print('Потолок рук: с ведущим 12×4900 =',12*4900,'; группа 8×6900/2 =',8*6900//2)
print('Проверка за 7 дней:'); run(15,letters=20,label='7 дней: 15 роликов, статья, 60 ответов')
print('\nНормы «сколько людей увидели цену» нарастающим итогом')
def seen(videos,art,ans):
    v=views(videos*3,tri(150,450,1500)); c=B(v,tri(.0005,.002,.006))
    if art: c+=B(B(np.full(N,1),.65)*tri(2000,6000,25000),tri(.008,.02,.05))
    c+=B(np.full(N,ans),tri(.05,.3,.9)); s=B(c,tri(.25,.45,.65)); return B(s,tri(.10,.25,.45))+B(s,tri(.05,.12,.25))
for d,a in {'02.01':(9,0,30),'09.01':(27,0,90),'16.01':(45,1,150),'23.01':(63,1,210)}.items(): print(d,a,np.percentile(seen(*a),[10,25,50]).round())
print('ложные тревоги:',{f'0 из {n} при {p:.0%}':f'{(1-p)**n:.0%}' for n,p in [(40,.05),(60,.05),(100,.03),(100,.05),(20,.06),(40,.06)]})
