"""Как люди ставят предмет при этом глаголе: «расплатиться картой», «покрасить в цвет» (01.01).

В планах предмет записан именительным и часто без предлога («+ расплатиться | карта: …»), а во фразе, ради которой план написан, он стоит в другом
падеже или с предлогом. Здесь это берётся из самих фраз: если с этим глаголом предмет говорят только так, строка нужна и в таком виде.
    <python с pymorphy3> research/27-breakdown/live-01-01/tools/binds.py <фразы: «фраза\tчастота…»>   →   binds.txt
"""
import collections, glob, os, re, sys
import pymorphy3
HERE = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.abspath(os.path.join(HERE, '..'))
M = pymorphy3.MorphAnalyzer()
plain = lambda w: w.lower().replace('ё', 'е')
PREPS = {'во': 'в', 'ко': 'к', 'со': 'с', 'об': 'о', 'обо': 'о'}
for p in 'в на к с у за из от до по о про для без под над при через между после перед из-за'.split():
    PREPS[p] = p
LETTER = {'ablt': 'т', 'datv': 'д', 'gent': 'р', 'gen2': 'р', 'gen1': 'р'}
memo = {}


def parses(w):
    if w not in memo:
        memo[w] = [(plain(x.normal_form), str(x.tag.case or ''), str(x.tag.POS or ''), 'anim' in x.tag, x.tag.number) for x in M.parse(w)[:12]]
    return memo[w]


# глагол → [(предлог, слова, сколько раз)]
said = collections.defaultdict(list)
for l in open(sys.argv[1], encoding='utf-8'):
    f = l.rstrip('\n').split('\t')
    ws = plain(f[0]).split()
    if not 2 <= len(ws) <= 5:
        continue
    prep = PREPS.get(ws[1])
    rest = ws[2:] if prep else ws[1:]
    if not rest or any(w in PREPS for w in rest):
        continue
    said[ws[0]].append((prep, rest, float(f[1] or 1)))

by_last = {}
for v, rows in said.items():
    at = collections.defaultdict(list)
    for prep, rest, n in rows:
        for lemma in {x[0] for x in parses(rest[-1])}:
            at[lemma].append((prep, rest, n))
    by_last[v] = at


def how(verbs, obj):
    """«» — предмет говорят прямо; иначе предлоги и падежи, с которыми его говорят"""
    ws = plain(obj).split()
    lemma = {x[0] for x in parses(ws[-1]) if x[1] == 'nomn'} or {ws[-1]}
    got = collections.Counter()
    for v in verbs:
        for k in lemma:
            for prep, rest, n in by_last.get(v, {}).get(k, ()):
                if len(ws) > 1 and (len(rest) < len(ws) or any(not ({y[0] for y in parses(a)} & {y[0] for y in parses(b)}) for a, b in zip(ws[:-1], rest[-len(ws):-1]))):
                    continue
                if prep:
                    got[prep] += n
                    continue
                mine = [x for x in parses(rest[-1]) if x[0] == k and x[2] in ('NOUN', 'NPRO', 'ADJF', 'PRTF', '')]
                cases = {x[1] for x in mine}
                if not mine or 'accs' in cases or 'nomn' in cases:
                    got[''] += n
                    continue
                for c in ('ablt', 'datv', 'gent', 'gen2'):
                    if c in cases:
                        got[LETTER[c]] += n
                        break
    return got


out = collections.defaultdict(set)
pairs = 0
for path in sorted(glob.glob(os.path.join(HOME, 'plans', '*.txt'))):
    for line in open(path, encoding='utf-8'):
        m = re.match(r'^\+\s*([^|]+)\|([^:]+?):\s*(.+)$', line.strip())
        if not m:
            continue
        verbs = [v.strip() for v in re.split(r',\s*(?![^(]*\))', m[1].lower())]
        bare = [plain(v) for v in verbs if '(' not in v and ' ' not in v]
        led = {(plain(re.sub(r'\s*\(.*', '', v)), PREPS.get(p.strip(), p.strip())) for v in verbs if '(' in v for p in re.search(r'\((.*?)\)', v)[1].split(',')} if '(' in m[1] else set()
        if not bare:
            continue
        # «купить в магазине, в столовой» — где, а не что: магазин тут не покупают
        shop = bool({'купить', 'покупать', 'приобрести'} & set(bare))
        for o in re.split(r',\s*(?![^(]*\))', m[2]):
            o = re.sub(r'\s+', ' ', o.strip().strip('«»'))
            if o in ('-', '—', '') or plain(o).split()[0] in PREPS or not re.match(r'^[а-яё]', plain(o)):
                continue
            got = how(bare, o)
            if shop:
                got = collections.Counter({k: n for k, n in got.items() if k not in ('в', 'на', 'т')})
            if not got:
                continue
            top = max(got.values())
            # прямо тоже говорят, и не реже: план — про него («помыть швабру», а не «помыть шваброй»)
            if got.get('', 0) * 2 >= top:
                continue
            for h, n in got.items():
                if h and n * 4 >= top and not any((v, h) in led for v in bare):
                    for v in bare:
                        out[(v, h)].add(plain(o))
                        pairs += 1
with open(os.path.join(HOME, 'binds.txt'), 'w', encoding='utf-8') as f:
    f.write('# СГЕНЕРИРОВАНО tools/binds.py: с каким предлогом или падежом (т, д, р) предмет плана стоит у людей при этом глаголе, если не прямо\n')
    for (v, h), objs in sorted(out.items()):
        f.write(f'{v} {h}: {", ".join(sorted(objs))}\n')
print('глаголов с предлогом или падежом', len(out), 'пар', sum(len(x) for x in out.values()))
