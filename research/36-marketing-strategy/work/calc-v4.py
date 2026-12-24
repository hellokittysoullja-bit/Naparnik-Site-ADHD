"""Расчёт к tz-v4.md. Запуск: python3 calc-v4.py (нужен numpy). Все доли — ДОПУЩЕНИЕ.
Распределение: середина — медиана; половина месяцев ниже неё, половина выше; внутри каждой
половины равномерно по логарифму от середины до края (длинный верх не раздувает итог). Две зависимости:
  «врозь»  — доли независимы;
  «вместе» — все доли месяца берут один и тот же процентиль (плохой месяц плох во всём).
Доля оплаты не разыгрывается: сценарии 1 / 3 / 5 %. Оплаты — биномиально."""
import numpy as np
N = 400_000
rng = np.random.default_rng(4)

def draw(u, a, c, b):
    return np.where(u < .5, a * (c / a) ** (2 * u), c * (b / c) ** (2 * u - 1))

# Разговоры в середине по отрезкам: (день месяца от 24.12, сколько, доля «можно назвать цену»: низ/сер/верх)
PLAN = [("26.12", 18, (.70, .83, .90)), ("31.12", 24, (.55, .75, .90)), ("05.01", 20, (.70, .85, .95)),
        ("12.01", 42, (.70, .85, .95)), ("15.01", 21, (.70, .85, .95)), ("22.01", 45, (.70, .85, .95))]

def run(name, p, ps, dep, talk=None, other=True, short=True, talk_flat=None):
    u0 = rng.random(N)
    def d(a, c, b):
        return draw(u0 if dep else rng.random(N), a, c, b)
    k = d(.65, 1, 1.3) if talk is None else np.full(N, talk)
    start, help_, dm = d(.20, .30, .40), d(.65, .80, .95), d(.30, .55, .80)
    ask = d(.02, .06, .12) if short else 0          # сам спросил «ещё» / «кто ты» / «сколько»
    share = ask + (1 - ask) * start * help_ * dm
    cum, dates = np.zeros(N), {}
    for date, n, a in PLAN:
        cum = cum + n * k * d(*a) * share
        dates[date] = np.median(cum)
    if other:
        cum = cum + d(5, 15, 50) * d(.4, .6, .8) * help_ * dm          # общий старт
        cum = cum + d(3, 13, 34) * help_ * dm                          # ответы под своими роликами
        screen = (d(100, 400, 2000) + d(8e3, 25e3, 250e3) * d(.0005, .003, .01)) * d(.10, .25, .45) * d(.40, .65, .85) * .7
    else:
        screen = np.zeros(N)
    second = cum * (1 - p) * d(.10, .25, .45)       # назвал причину и получил вторую версию
    pay = rng.poisson(cum * p + second * p) + rng.poisson(screen * ps)
    m = lambda x: round(float(np.median(x)), 1)
    tight = rng.binomial(pay, .15)                  # доля плотных среди купивших
    rub = np.where(pay > 0, 690 + (pay - 1) * 990, 0) + tight * (2490 - 990)
    print("   выручка, ₽: медиана", int(np.median(rub)), "| >=3000:", f"{np.mean(rub>=3000):.0%}", "| >=8000:", f"{np.mean(rub>=8000):.0%}")
    print(f"{name:44s} {'вместе' if dep else 'врозь ':6s} лично {m(cum):5} вторых {m(second):4} экран {m(screen):5} | >=1 {np.mean(pay>=1):.0%}  >=3 {np.mean(pay>=3):.0%}  >=6 {np.mean(pay>=6):.0%}  ср {pay.mean():.1f}", {a: round(float(b), 1) for a, b in dates.items()})

for dep in (0, 1):
    run("Норма, 5 % и 1 %", .05, .01, dep)
    run("Норма, 3 % и 0,6 %", .03, .006, dep)
    run("Норма, 1 % и 0,3 %", .01, .003, dep)
    run("Без короткого пути, 5 %", .05, .01, dep, short=False)
    run("Половина разговоров, 5 %", .05, .01, dep, talk=.5)
    run("Только разговоры, остальное ноль, 5 %", .05, .01, dep, other=False)
    run("Половина разговоров, остальное ноль, 5 %", .05, .01, dep, talk=.5, other=False)
for p in (.05, .03, .01):
    print(p, {n: f"{(1-p)**n:.0%}" for n in (3, 10, 20, 40)})
