#!/usr/bin/env python3
"""
Чужие планы без чтения всех подряд (02.01): фраза далеко по смыслу от своего плана, а у того же глагола есть план ближе,
или предмет не похож на соседей по строке. Самое подозрительное — сверху; читать первые 500–1000 строк.

    python suspect.py векторы прогон.tsv папка     # один раз на прогон (tools/run.mts), 1–2 минуты
    python suspect.py список папка 0 300 [ширина] [мин. частота]

Нужны numpy, torch, sentence-transformers и модель deepvk/USER2-small (в сайт не входит). Папка — любая временная.
"""
import collections, json, re, sys
import numpy as np

MODEL, PREFIX = 'deepvk/USER2-small', 'search_query: '
words = lambda s: re.findall(r'[а-яёa-z0-9]+', s.lower())


def masked(phrase, plan):
    """слова самой фразы в плане подсказали бы ответ: без них"""
    own = [w[: max(4, len(w) - 2)][:6] for w in words(phrase)[1:] if len(w) > 3]
    steps = [re.sub(r' \d+$', '', s) for s in plan.split(' · ')]
    return '. '.join(' '.join(w for w in s.split() if not any(w.lower().startswith(x) for x in own)) for s in steps)[:260]


def vectors(run, out):
    import torch
    from sentence_transformers import SentenceTransformer

    torch.set_num_threads(4)
    model = SentenceTransformer(MODEL, device='cpu', trust_remote_code=True)
    rows = [l.rstrip('\n').split('\t') for l in open(run, encoding='utf8')]
    rows = [r for r in rows if len(r) > 5 and r[2] == 'library']
    phrases = [r[0] for r in rows]
    things = [' '.join(p.split(' ')[1:]) or p for p in phrases]
    plans = [masked(r[0], r[5]) for r in rows]
    meta = dict(phrases=phrases, freq=[float(r[1]) for r in rows], row=[r[4] for r in rows], plan=[r[5] for r in rows])
    for name, texts in (('phrase', phrases), ('steps', plans), ('thing', things)):
        uniq = sorted(set(texts), key=len)
        at = {t: i for i, t in enumerate(uniq)}
        meta[name] = [at[t] for t in texts]
        np.save(f'{out}/{name}.npy', model.encode([PREFIX + t for t in uniq], batch_size=256, normalize_embeddings=True, show_progress_bar=True))
    json.dump(meta, open(f'{out}/meta.json', 'w', encoding='utf8'), ensure_ascii=False)


def ranked(out, lo, hi, width=34, least=0):
    m = json.load(open(f'{out}/meta.json', encoding='utf8'))
    phrases, plan, row, freq = m['phrases'], m['plan'], m['row'], np.array(m['freq'])
    p, o = (np.load(f'{out}/{n}.npy')[m[n]] for n in ('phrase', 'thing'))
    q, of = np.load(f'{out}/steps.npy'), np.array(m['steps'])
    own = (p * q[of]).sum(1)
    by = collections.defaultdict(list)
    for i, t in enumerate(phrases):
        by[t.split(' ')[0]].append(i)
    gap = np.zeros(len(phrases))
    for ix in by.values():
        mine = sorted({of[i] for i in ix})
        if len(mine) > 1:
            gap[ix] = (p[ix] @ q[mine].T).max(1) - own[ix]
    near = collections.defaultdict(list)
    for i, r in enumerate(row):
        near[(r, plan[i][:60])].append(i)
    odd = np.zeros(len(phrases))
    for ix in near.values():
        if len(ix) > 2:
            s = (o[ix] @ o[ix].sum(0) - 1) / (len(ix) - 1)
            odd[ix] = (s.mean() - s) / max(s.std(), 0.03)
    z = lambda a: (a - a.mean()) / (a.std() + 1e-9)
    score = z(gap) * 0.9 - z(own) * 0.8 + np.clip(odd, -1, 3) * 0.5
    score[np.array(['|' not in r for r in row])] -= 0.6  # готовые дела написаны руками: им больше веры
    order = [i for i in np.argsort(-score) if freq[i] >= least]
    for i in order[lo:hi]:
        print(phrases[i], '→', ' · '.join(re.sub(r' \d+$', '', s)[:width] for s in plan[i].split(' · ')[:3]))


if __name__ == '__main__':
    if sys.argv[1] == 'векторы':
        vectors(sys.argv[2], sys.argv[3])
    else:
        ranked(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), *(int(x) for x in sys.argv[5:7]))
