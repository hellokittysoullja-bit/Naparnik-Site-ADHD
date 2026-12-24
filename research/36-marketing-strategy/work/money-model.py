"""Сравнение двух денежных моделей месяца. Все доли — ДОПУЩЕНИЯ (facts-money §2, facts-first100 §4-5). 200 тыс. прогонов."""
import numpy as np
rng=np.random.default_rng(7); N=200_000
def tri(a,b,c,n=N):  # треугольное по логарифму: низ/середина/верх
    return np.exp(rng.triangular(np.log(a),np.log(b),np.log(c),n))
def views(per_month):
    # медиана публикации и толщина хвоста: Buffer (медиана ~490, лучшие 10 % от ~10 тыс.) ... Virlo (2349; >100 тыс. 9 %)
    med=tri(300,700,2300); sig=rng.triangular(1.6,2.1,2.6,N)
    out=np.zeros(N)
    for _ in range(per_month): out+=np.minimum(np.exp(np.log(med)+sig*rng.standard_normal(N)),5e6)
    return out
def binom(n,p): return rng.binomial(np.maximum(n,0).astype(np.int64),np.clip(p,0,1))
def show(name,pay,rev):
    q=np.percentile(rev,[10,50,90]); print(f"{name:44s} оплат {np.percentile(pay,10):.0f}/{np.median(pay):.0f}/{np.percentile(pay,90):.0f}  ₽ {q[0]:,.0f}/{q[1]:,.0f}/{q[2]:,.0f}  ≥1 {np.mean(pay>=1):.0%} ≥10 {np.mean(pay>=10):.0%} ≥100 {np.mean(pay>=100):.1%}")
# Общий множитель «насколько предложение вообще нужно людям»: один на все каналы, плюс 10 % миров, где оно почти не нужно
Q=np.exp(rng.normal(0,.6,N))*np.where(rng.random(N)<.10,.05,1.0)
def month(convs,posts,start_rate,price_seen,p_personal,personal_price,personal_cap,letters,web_price,mult=1.0):
    heard=binom(np.full(N,convs),tri(*start_rate)*tri(*price_seen))
    pers=np.minimum(binom(heard,tri(*p_personal)*Q),personal_cap)
    v=views(posts)*mult; visits=v*tri(.0005,.003,.01)
    web=binom(visits,Q*(tri(.10,.25,.45)*tri(.4,.65,.85)*tri(.003,.01,.03)+tri(.10,.25,.45)*tri(.05,.12,.25)*tri(.005,.02,.06)))
    leaders=binom(np.full(N,letters),tri(.002,.008,.03)*Q)
    pv=binom(leaders*rng.integers(100,1500,N),tri(.002,.005,.012)*Q)
    pay=pers+web+leaders+pv
    rev=pers*personal_price+(web+pv)*web_price+leaders*9900
    return pay,rev,v
S=(.2,.3,.4); P=(.2,.44,.7)
A=('Старая: 6 разговоров, 1 ролик, всё 690 ₽',(150,26*3,S,P,(.01,.04,.12),690,10,60,690))
B=(320,80*3,S,P,(.007,.03,.10),2490,20,120,1080)  # 690 спринт кота + ~30 % год 1 990 → в среднем ~1 080 ₽
for name,a in [A,('Новая, месяц 1',B),('Новая, месяц 2 (просмотры ×2)',B+(2.0,)),('Новая, месяц 3 (просмотры ×4)',B+(4.0,))]:
    pay,rev,v=month(*a); show(name,pay,rev); print('    просмотры 10/50/90:',[f'{x:,.0f}' for x in np.percentile(v,[10,50,90])],' ₽≥30k',f'{np.mean(rev>=30000):.0%}','₽≥100k',f'{np.mean(rev>=100000):.0%}')
