"""Таблица слов для времени шага: сколько минут добавляет каждое слово (02.01).

Чужой шаг (свой у человека, от нейросети, из старого дела) раньше получал минуты девяти похожих шагов базы. Когда планы базы стали короче и
крупнее, похожие шаги стали врать вдвое: «Подтвердить перевод» — 12 минут. Здесь логарифм минут шага складывается из весов его слов: у
каждого слова свой вес, у первого (глагол) ещё один, у частой пары «глагол + слово» — ещё один (гребневая регрессия, 100 тысяч шагов с
минутами). Проверка «без своего дела» (5 частей по названиям): в пределах ×2 — печатается в конце.
  python3 research/30-estimate/steps/fit.py /tmp/steps.json   → lib/ai/agents/step-words.ts   (нужны numpy, scipy, scikit-learn)
"""
import collections
import json
import re
import sys

import numpy as np
from sklearn.feature_extraction import DictVectorizer
from sklearn.linear_model import Ridge

OUT = 'lib/ai/agents/step-words.ts'
WORD, FIRST, PAIR, ALPHA = 8, 10, 12, 5
key = lambda s: re.sub(r'[^\w ]', '', s.lower().replace('ё', 'е')).strip()
rows = json.load(open(sys.argv[1], encoding='utf8'))


def feats(k: list) -> dict:
    f = {'T:' + t: 1 for t in k}
    f['F:' + k[0]] = 1
    for t in k[1:4]:
        f[f'P:{k[0]} {t}'] = 1
    f['n'] = min(len(k), 8) / 8
    return f


y = np.log(np.array([min(max(r[3], 1), 1200) for r in rows], float))
old = np.array([r[0] == 1 for r in rows])
w = np.where(old, 1.0, 0.6)
part = {t: i % 5 for i, t in enumerate(sorted({key(r[1]) for r in rows}))}
fold = np.array([part[key(r[1])] for r in rows])
dv = DictVectorizer()
X = dv.fit_transform([feats(r[2]) for r in rows])
names = dv.get_feature_names_out()
count = np.asarray((X != 0).sum(0)).ravel()
least = {'T': WORD, 'F': FIRST, 'P': PAIR, 'n': 1}
keep = np.array([c >= least[n[0]] and re.fullmatch(r'(?:[TFP]:)?[а-яa-z ]+', n) is not None for n, c in zip(names, count)])
X, names = X[:, keep], names[keep]


def share(p, mask):
    q = np.exp(p[mask] - y[mask])
    return f'{((q >= .5) & (q <= 2)).mean():.3f}, сдвиг ×{np.exp((p[mask] - y[mask]).mean()):.2f}'


p = np.zeros(len(y))
for g in range(5):
    tr = fold != g
    p[~tr] = Ridge(alpha=ALPHA, solver='sparse_cg').fit(X[tr], y[tr], sample_weight=w[tr]).predict(X[~tr])
print('проверка без своего дела: мелкие шаги', share(p, old), '· планы базы', share(p, ~old))

m = Ridge(alpha=ALPHA, solver='sparse_cg').fit(X, y, sample_weight=w)
weight = dict(zip(names, m.coef_))
words = sorted(n[2:] for n in names if n[0] == 'T')
at = {t: i for i, t in enumerate(words)}
# знаки таблицы: печатные, кроме кавычек, косой черты и доллара; вес — один знак, шаг 0,08, ноль посередине; номер — два знака
SIGNS = ''.join(chr(c) for c in range(33, 127) if chr(c) not in '\\`$\'"')
MID = 44
sign = lambda v: SIGNS[min(max(round(v / 0.08) + MID, 0), len(SIGNS) - 1)]
two = lambda i: SIGNS[i // len(SIGNS)] + SIGNS[i % len(SIGNS)]
front, last = [], ''
for t in words:
    n = 0
    while n < min(len(t), len(last)) and t[n] == last[n]:
        n += 1
    front.append(f'{n}{t[n:]}')
    last = t
first = sorted((at[n[2:]], v) for n, v in weight.items() if n[0] == 'F' and n[2:] in at)
pairs = sorted((at[a], at[b], v) for (a, b), v in ((n[2:].split(' '), v) for n, v in weight.items() if n[0] == 'P') if a in at and b in at)
body = f'''/**
 * Сколько минут добавляет слово шага: собрано research/30-estimate/steps/fit.py, руками не править. Слова — основы по шесть букв
 * (stepTokens в step-time.ts), у каждого вес одним знаком; у первого слова и у частых пар «глагол + слово» — свой добавок
 */
export const BASE = {m.intercept_:.3f}
export const LENGTH = {weight['n']:.3f}
/** {len(words)} основ: цифра — сколько букв взято у предыдущей */
export const STEMS = '{"".join(front)}'
export const WEIGHTS = '{"".join(sign(weight['T:' + t]) for t in words)}'
/** {len(first)} первых слов: номер двумя знаками и вес */
export const FIRST = '{"".join(two(i) + sign(v) for i, v in first)}'
/** {len(pairs)} пар: номер первого, номер второго, вес */
export const PAIRS = '{"".join(two(a) + two(b) + sign(v) for a, b, v in pairs)}'
'''
open(OUT, 'w', encoding='utf8').write(body)
print(f'слов {len(words)}, первых {len(first)}, пар {len(pairs)}; {len(body.encode())} байт')
