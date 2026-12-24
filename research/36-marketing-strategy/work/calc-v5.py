"""Расчёт к tz-v5.md. Запуск: python3 calc-v5.py (нужен numpy). Все доли — ДОПУЩЕНИЕ.
Середина — медиана; внутри половин равномерно по логарифму. «врозь» — доли независимы,
«вместе» — все доли месяца на одном процентиле (плохой месяц плох во всём).
Доля оплаты — отдельными сценариями. Цепочка начинается с публичных ответов, а не с готовых разговоров.
Третий счёт — письма ведущим -> пробный старт -> оплата 9 900 ₽, со сроками."""
import numpy as np
N = 200_000
rng = np.random.default_rng(5)

def draw(u, a, c, b):
    return np.where(u < .5, a * (c / a) ** (2 * u), c * (b / c) ** (2 * u - 1))

# (по какую дату, публичных ответов, приглашений через людей, доля разговоров, где можно назвать цену)
PLAN = [("26.12", 60, 16, (.70, .83, .90)), ("31.12", 70, 9, (.55, .75, .90)), ("05.01", 60, 6, (.70, .85, .95)),
        ("08.01", 60, 9, (.70, .85, .95)), ("12.01", 60, 9, (.70, .85, .95)), ("15.01", 60, 9, (.70, .85, .95)),
        ("22.01", 120, 18, (.70, .85, .95))]
SCREEN = [("08.01", 7 / 21), ("12.01", 11 / 21), ("22.01", 1.0)]   # экран работает со 02.01

def run(name, p, ps, dep, reply=(.15, .30, .45), other=True, hosts=True, full=False):
    u0 = rng.random(N)
    def d(a, c, b):
        return draw(u0 if dep else rng.random(N), a, c, b)
    r, inv = d(*reply), d(.10, .20, .35)
    start, help_ = d(.20, .30, .40), d(.65, .80, .95)
    old = d(.50, .70, .85)                 # дело висит больше месяца или бросал дважды
    listen = d(.30, .55, .80)
    ask = d(.02, .06, .12)                 # короткий путь: сам спросил
    share = ask + (1 - ask) * start * help_ * old * listen
    cum, at, talks, tk = np.zeros(N), {}, np.zeros(N), {}
    for date, n, m, a in PLAN:
        t = n * r + m * inv
        talks = talks + t
        cum = cum + t * d(*a) * share
        at[date], tk[date] = cum.copy(), float(np.median(talks))
    warm = help_ * old * listen
    # ведущие: 30 писем, согласие, пробный старт, оплата
    if hosts:
        trials = rng.binomial(30, d(.03, .08, .18))
        hp = rng.binomial(trials, d(.10, .20, .40))
        cum = cum + trials * d(4, 8, 15) * d(.4, .6, .8) * warm
    else:
        trials = hp = np.zeros(N, int)
    if other:
        cum = cum + d(5, 15, 50) * d(.4, .6, .8) * warm + d(3, 13, 34) * warm
        scr = (d(100, 400, 2000) + d(8e3, 25e3, 250e3) * d(.0005, .003, .01)) * d(.10, .25, .45) * d(.40, .65, .85) * .7
    else:
        scr = np.zeros(N)
    second = cum * (1 - p) * d(.10, .25, .45)
    pay = rng.poisson((cum + second) * p) + rng.poisson(scr * ps)
    tight = rng.binomial(pay, .15)
    rub = pay * 690 + np.maximum(pay - 3, 0) * 300 + tight * (2490 - 690) + hp * 9900
    any_ = (pay + hp) >= 1
    f = lambda x: f"{np.mean(x):.0%}"
    print(f"{name:40s}{'вместе' if dep else 'врозь':7s} показов {np.median(cum):.0f}, вторых {np.median(second):.0f}, экран {np.median(scr):.0f} | "
          f"личных и экранных >=1 {f(pay>=1)} >=3 {f(pay>=3)} | ведущий {f(hp>=1)} | хоть одна {f(any_)} | медиана {np.median(rub):.0f} ₽ >=3000 {f(rub>=3000)} >=9900 {f(rub>=9900)}")
    if full:
        print("   разговоров к дате:", {k: round(v) for k, v in tk.items()})
        for k, v in at.items():
            print(f"   {k}: личных показов медиана {np.median(v):.1f}, 10-й процентиль {np.percentile(v,10):.1f}; >=10 {f(v>=10)}, >=20 {f(v>=20)}")
        print("   к 22.01 всего показов >=20", f(cum >= 20), ">=40", f(cum >= 40))
        for k, w in SCREEN:
            print(f"   экран {k}: медиана {np.median(scr*w):.0f}, >=60 {f(scr*w>=60)}, причин >=20 {f(scr*w*.25>=20)}")
        print("   пробных стартов: медиана", np.median(trials), ">=1", f(trials >= 1), ">=2", f(trials >= 2), ">=3", f(trials >= 3))
        print("   40 ответов, <6 разговоров:", f(rng.binomial(40, r) < 6), "| 80 ответов, <12:", f(rng.binomial(80, r) < 12))

for dep in (0, 1):
    run("Платят 5 % / 1 %", .05, .01, dep, full=True)
    run("Платят 3 % / 0,6 %", .03, .006, dep)
    run("Платят 1 % / 0,3 %", .01, .003, dep)
    run("Отвечают 10 % вместо 30, 3 %", .03, .006, dep, reply=(.099, .10, .101))
    run("Отвечают 10 %, остальное ноль, 3 %", .03, .006, dep, reply=(.099, .10, .101), other=False, hosts=False)
    run("Без ведущих, 3 %", .03, .006, dep, hosts=False)
for q in (.10, .15, .30):
    from math import comb
    b = lambda n, k: sum(comb(n, i) * q**i * (1-q)**(n-i) for i in range(k))
    print(f"отвечают {q:.0%}: 40 ответов дают <6 разговоров в {b(40,6):.0%}, 80 дают <12 в {b(80,12):.0%}")
