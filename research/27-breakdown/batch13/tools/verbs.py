"""Глаголы рамок (lib/ai/agents/frames-*.ts) → lib/ai/agents/verbs-pack.ts: все их формы («помой», «помою», «помыла») (31.12). Нужен pymorphy3:
    $S/base1w/venv/bin/python research/27-breakdown/batch13/tools/verbs.py
Форма, которая бывает и другим словом («суши», «постели», «пила»), помечена «!»: глаголом её читают, только если другого глагола во фразе нет.
"""
import os, re
import pymorphy3
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.abspath(os.path.join(HERE, '../../../../lib/ai/agents'))
M = pymorphy3.MorphAnalyzer()
WANT = [{'impr', 'sing', 'excl'}, {'impr', 'plur', 'excl'}, {'indc', '1per', 'sing'}, {'indc', '1per', 'plur'}, {'indc', '2per', 'sing'}, {'indc', '3per', 'sing'}, {'indc', '3per', 'plur'},
        {'past', 'masc'}, {'past', 'femn'}, {'past', 'neut'}, {'past', 'plur'}]
SKIP = {'мой', 'три', 'стой', 'дай', 'нет', 'есть', 'буду', 'стать', 'клей', 'дели', 'тем', 'пока', 'мои', 'домой', 'ушей', 'полей', 'дам', 'дали'}
verbs = {}
for name in ('frames-home.ts', 'frames-life.ts', 'frames-any.ts', 'frames-more.ts', 'frames-new.ts', 'frames-rows-a.ts', 'frames-rows-b.ts', 'frames-rows-c.ts', 'frames-rows-d.ts'):
    for line in open(os.path.join(LIB, name), encoding='utf-8'):
        # SAME_ACTS: «позвонить: отзвониться, …»
        if name == 'frames-new.ts' and re.match(r'[а-яё ]+: [а-яё, ]+$', line.strip()):
            line = '= ' + line.strip().replace(': ', ', ')
        if line.startswith('= '):
            for s in re.sub(r'\([^)]*\)', '', line[2:]).split(','):
                w = s.split()
                if w:
                    verbs[w[0].replace('ё', 'е')] = 1
rows = []
for v in verbs:
    ps = [p for p in M.parse(v) if p.tag.POS == 'INFN']
    if not ps:
        continue
    got = {}
    for w in WANT:
        f = ps[0].inflect(w)
        x = f.word.replace('ё', 'е') if f else None
        if not x or x in SKIP or x == v:
            continue
        got[x] = any(q.tag.POS not in ('VERB', 'INFN', 'GRND', 'PRTS') and q.score > 0.02 for q in M.parse(f.word))
    if not got:
        continue
    stem = os.path.commonprefix(list(got) + [v])
    rows.append(f"{v}:{len(stem)}:" + ','.join(('!' if o else '') + x[len(stem):] for x, o in got.items()))
text = ';'.join(rows)
assert "'" not in text
open(os.path.join(LIB, 'verbs-pack.ts'), 'w', encoding='utf-8').write(
    '// СГЕНЕРИРОВАНО research/27-breakdown/batch13/tools/verbs.py из глаголов frames-*.ts — руками не править.\n'
    '/** «глагол:сколько букв общие:окончания форм»; «!» — форма бывает и другим словом */\n'
    f"export const VERB_FORMS_PACK = '{text}'\n")
print(len(verbs), len(rows), len(text.encode()))
