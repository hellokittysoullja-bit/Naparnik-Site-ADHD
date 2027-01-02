"""Планы для настоящих фраз людей: plans/*.txt → lib/ai/agents/frames-rows-e.ts и nouns-live.txt (01.01).

Строка плана: «+ глаголы (предлоги) | предметы: шаг минуты; шаг минуты». Каждый предмет попадает в строку рамки словом («=чеснок»), а не классом: план написан и
прочитан именно для этих вещей. Предметы, которых в словаре ещё нет, идут в nouns-live.txt классом «узкое»: общие строки («*») их не видят, только свои.
    <python с pymorphy3> research/27-breakdown/live-01-01/tools/rows.py [что знает словарь, по умолчанию known.txt.gz] [список замечаний]
"""
import collections, glob, gzip, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cases import nominal, nominals
HOME = os.path.abspath(os.path.join(HERE, '..'))
LIB = os.path.abspath(os.path.join(HOME, '../../../lib/ai/agents'))
# что знал словарь до живых строк: снято один раз и лежит рядом (known.txt.gz). Собранный заново список примет новые слова за старые, и они потеряют класс
KNOWN = sys.argv[1] if len(sys.argv) > 1 and os.path.exists(sys.argv[1]) else os.path.join(HOME, 'known.txt.gz')
with (gzip.open(KNOWN, 'rt', encoding='utf-8') if KNOWN.endswith('.gz') else open(KNOWN, encoding='utf-8')) as f:
    known = set(l.rstrip('\n') for l in f)
out_bad = open(sys.argv[2], 'w', encoding='utf-8') if len(sys.argv) > 2 else None
bad = collections.Counter()


def complain(why, line):
    bad[why] += 1
    if out_bad:
        out_bad.write(f'{why}\t{line}\n')


def top(text, sep):
    """делит по знаку вне скобок"""
    out, depth, cur = [], 0, ''
    for c in text:
        depth += c in '({'
        depth -= c in ')}'
        if c == sep and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += c
    return [x.strip() for x in out + [cur] if x.strip()]


VERB = re.compile(r'^[а-яё][а-яё -]*(?: \([а-яё, -]+\))?$')
RAW = re.compile(r'^~(?:@?[а-яё_]+|[а-яё]+\*)$')  # «~врач», «~@человек», «~золот*»: класс, группа или начало слова, а не сам предмет
# «проголосовать | за меня»: у «я» пустая основа, и предметом становится союз «и» — «в банк и в аптеку» теряло аптеку (02.01)
PRONOUN = set('я меня мне мной мы нас нам нами ты тебя тебе тобой вы вас вам вами он его ему им она её ее ей оно они их ими'.split())
THING = re.compile(r'^[a-zA-Zа-яёА-ЯЁ0-9][a-zA-Zа-яёА-ЯЁ0-9 .+&/«»-]*$')
# «должен быть результат», «самому старшему» — о вещи и о другом человеке, это можно
MALE = re.compile(r'(?<![а-яё])(?:готов|рад|уверен|ты|твой|тебе|тебя)(?![а-яё])')
CODE = open(os.path.join(LIB, 'compose.ts'), encoding='utf-8').read()
plain = lambda w: w.lower().replace('ё', 'е')
# действия, у которых предмет сам стоит в дательном или творительном («позвонить маме», «заняться спортом»): им нужен сам предмет
listed = lambda name: set(plain(w) for w in re.search(r'const ' + name + r' = set\([`\'](.*?)[`\']\)', CODE, re.S)[1].split())
DIRECT = {'д': listed('WHO'), 'т': listed('WITH_WHAT')}
# род действия (frame-details.ts, frames-new.ts, frames-live.ts) знают не все глаголы; первым в заголовке ставим тот, у которого он есть: по первому решается, какие уточнения подходят
KIND = set()
for name in ('frame-details.ts', 'frames-new.ts', 'frames-live.ts'):
    for text in re.findall(r'export const KINDS(?:_NEW|_LIVE)? = `(.*?)`', open(os.path.join(LIB, name), encoding='utf-8').read(), re.S):
        for l in (x for x in text.strip().split('\n') if ':' in x):
            KIND |= set(plain(v.strip()) for v in l[l.index(':') + 1:].split(','))
bare_verb = lambda v: plain(re.sub(r'\s*\(.*', '', v))
nokind = collections.Counter()


def headed(vs):
    at = next((i for i, v in enumerate(vs) if bare_verb(v) in KIND), None)
    if at is None:
        nokind[bare_verb(vs[0])] += 1
        return vs
    return [vs[at]] + vs[:at] + vs[at + 1:]


# «запечь | в микроволновке»: предлог — к глаголу, предмет — в именительный. «С нуля», «на заказ» предметом не бывают
LED = re.compile(r'^(в|во|на|к|ко|с|со|у|за|из|от|до|по|о|об|обо|про|для|без|под|над|при|через|между|после|перед) ([а-яё-]+(?: [а-яё-]+)?)$', re.I)
AS_HOW = set('''с нуля|с чистого листа|с добрым утром|на минималку|без опыта|с пользой|на карманные|с себя грязь|до болячек|под гребёнку|в капусту|на ночь|по пути|без ошибок|без детских ошибок
|по совместительству|по знакомству|в чай лимон|в паспорте фото|в школу ребенка|на курицу мясо|до утра|до вечера|до конца дня|по душам|при встрече|по дереву|при свечах|в весе|на громкость|в цвета
|на заказ|на дом|из-за границы|из-за бугра|с дипломом|по головам|с лица|с волос|до урны|от костей'''.replace('\n', '').split('|'))
# с каким предлогом или падежом предмет стоит у людей при этом глаголе (binds.py)
BINDS = collections.defaultdict(lambda: collections.defaultdict(set))
if os.path.exists(os.path.join(HOME, 'binds.txt')):
    for l in open(os.path.join(HOME, 'binds.txt'), encoding='utf-8'):
        if ': ' in l and not l.startswith('#'):
            (v, h), objs = l.rstrip('\n').split(': ', 1)[0].split(' '), l.rstrip('\n').split(': ', 1)[1]
            for o in objs.split(', '):
                BINDS[v][o].add(h)


# fix.txt — исправления: их строки база смотрит первыми и в обоих заходах (frames-rows-f.ts), поэтому план отсюда главнее любого старого
SETS = {True: (collections.OrderedDict(), collections.OrderedDict()), False: (collections.OrderedDict(), collections.OrderedDict())}
rows = pairs = 0
raw_on, raw_rows = False, []
seen = set()
FIX = os.path.join(HOME, 'plans', 'fix.txt')
# zz-kinds.txt — планы сразу на целый вид предметов («подарить | ~инструмент»). Он последний: сработает, только если точнее ничего нет
KINDS_FILE = os.path.join(HOME, 'plans', 'zz-kinds.txt')
for path in [p for p in [FIX] if os.path.exists(p)] + [p for p in sorted(glob.glob(os.path.join(HOME, 'plans', '*.txt'))) if p != FIX]:
    blocks, things = SETS[path == FIX]
    by_hand = path in (FIX, KINDS_FILE)
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n').strip()
        # в fix.txt можно написать рамку как есть, с соседним словом: «= сходить (с)» и под ней «@близкий + в|к больниц*: шаг 5; шаг 10»
        if path == FIX and (line.startswith('= ') or (raw_on and line and line[0] not in '+#')):
            if not line.startswith('= ') and not all(re.search(r'\S \d{1,6}$', s) for s in top(line.split(': ', 1)[1], ';')):
                complain('рамка', line)
            raw_on = True
            raw_rows.append(line)
            continue
        raw_on = False
        if not line.startswith('+'):
            continue
        m = re.match(r'^\+\s*([^|]+)\|([^:]+?):\s*(.+)$', line)
        if not m:
            complain('не разобрать', line)
            continue
        verbs = []
        for v in top(m[1].lower(), ','):
            v = re.sub(r'\s+', ' ', v)
            if VERB.match(v):
                verbs.append(v)
            else:
                complain('глагол', f'{v} :: {line}')
        # в fix.txt предлог у одного последнего глагола — общий для всех: «лечь, ложиться, попасть (в, на)»
        if by_hand and verbs and '(' in verbs[-1] and not any('(' in v for v in verbs[:-1]):
            verbs = [v if '(' in v else v + ' ' + verbs[-1][verbs[-1].index('('):] for v in verbs]
        objs = []
        for o in top(m[2], ','):
            o = re.sub(r'\s+', ' ', o.strip().strip('«»').replace('«', '').replace('»', ''))
            if o in ('-', '—', '–'):
                objs.append('-')
            elif by_hand and RAW.match(o):
                objs.append(o)
            elif o.lower() in PRONOUN:
                complain('местоимение', f'{o} :: {line}')
            elif THING.match(o) and len(o.split()) <= 5:
                objs.append(o)
            else:
                complain('предмет', f'{o} :: {line}')
        steps = []
        ok = True
        for s in top(m[3], ';'):
            x = re.match(r'^(.*\S)\s+(\d{1,6})$', s.rstrip('.'))
            if not x:
                ok = False
                complain('шаг без минут', f'{s} :: {line}')
                break
            text = x[1].rstrip('.,').replace('…', '')  # отбор от шагов отделяет первое двоеточие строки, остальные — знаки самого шага
            if re.search(r'[—–?!;]', text) or not re.match(r'^[«А-ЯЁA-Z]', text) or MALE.search(text.lower()):
                complain('слова шага', f'{text} :: {line}')
                ok = False
                break
            if any(h not in ('{и}', '{р}', '{д}', '{в}', '{т}', '{п}') and not re.match(r'^\{[^{}|]*(?:\|[^{}|]*){3}\}$', h) for h in re.findall(r'\{[^}]*\}', text)) or text.count('{') != text.count('}'):
                complain('знак', f'{text} :: {line}')
                ok = False
                break
            steps.append(f'{text} {max(1, int(x[2]))}')
        if not ok or not verbs or not objs:
            continue
        if not 2 <= len(steps) <= 9:
            complain('сколько шагов', line)
            continue
        if '-' in objs and any('{' in s and not s.startswith('{') and re.search(r'\{[ирдвтп]\}', s) for s in steps):
            objs = [o for o in objs if o != '-']
        # «рисовать акварелью», «учить химии»: предмет стоит не в винительном. С предлогом в заголовке это просто предмет, без предлога — слово рядом («- + т =акварель»)
        raw = [o for o in objs if o.startswith('~')]
        objs = [o for o in objs if not o.startswith('~')]
        ahead = [(m2[1].lower(), nominal(m2[2])[0]) for m2 in (LED.match(o) for o in objs if o.lower() not in AS_HOW) if m2]
        objs = [o for o in objs if not LED.match(o) and o.lower() not in AS_HOW]
        ahead = [(q, n) for q, n in ahead if n.lower() not in PRONOUN]  # «уйти | от него»
        cased = nominals(list(dict.fromkeys(objs)))
        bare = [v for v in verbs if '(' not in v]
        led = [v for v in verbs if '(' in v]
        parts = []
        for case in ('', 'т', 'д', 'р', 'п'):
            mine = [n for n, c in cased if c == case]
            if not mine:
                continue
            if case in ('', 'р'):
                parts.append((verbs, mine, None))
                continue
            direct = [v for v in bare if plain(v.split()[0]) in DIRECT.get(case, ())]
            if led or direct:
                parts.append((led + direct, mine, None))
            rest = [v for v in bare if v not in direct]
            if rest and case != 'п':
                parts.append((rest, mine, case))
        names = list(dict.fromkeys(bare_verb(v) for v in verbs if ' ' not in re.sub(r'\s*\(.*', '', v)))
        for p in dict.fromkeys(p for p, _ in ahead):
            parts.append(([f'{v} ({p})' for v in names], [n for q, n in ahead if q == p], None))
        plain_verbs = [v for v in bare if ' ' not in v]
        for h in sorted({h for v in plain_verbs for n, c in cased if c == '' for h in BINDS[plain(v)].get(plain(n), ())}):
            mine = [n for n, c in cased if c == '' and any(h in BINDS[plain(v)].get(plain(n), ()) for v in plain_verbs)]
            if h in 'тдр':
                parts.append((plain_verbs, mine, h))
            else:
                parts.append(([f'{v} ({h})' for v in plain_verbs], mine, None))
        took = False
        if raw:
            parts.append((verbs, raw, None))
        for vs, mine, case in parts:
            # одно и то же «глагол + предмет» второй раз не нужно: первый план остаётся
            fresh = []
            for o in dict.fromkeys(mine):
                k = [(v, case, o.lower()) for v in vs]
                if all(x in seen for x in k):
                    continue
                seen.update(k)
                fresh.append(o)
            if not fresh:
                continue
            took = True
            pairs += len(vs) * len(fresh)
            marks = ', '.join(o if o == '-' else o[1:] if o[0] == '~' else f'={o}' for o in fresh)
            blocks.setdefault(', '.join(headed(vs)), []).append((f'- + {case} {marks}' if case else marks, '; '.join(steps)))
            for o in fresh:
                if o != '-' and o[0] != '~':
                    things.setdefault(o.lower(), o)
        if not took:
            complain('повтор', line)
            continue
        rows += 1
blocks, things = SETS[False]
fixed = [o for low, o in SETS[True][1].items() if low.replace('ё', 'е') not in known]
fixed_names = set(plain(o) for o in fixed)
new = [o for low, o in things.items() if low.replace('ё', 'е') not in known and plain(o) not in fixed_names]
printed = lambda bs: '\n'.join(f'= {h}\n' + '\n'.join(f'{who}: {steps}' for who, steps in rs) for h, rs in bs.items())
text = printed(blocks)
front = '\n'.join(raw_rows) + ('\n' if raw_rows else '') + printed(SETS[True][0])
assert '`' not in text + front and '${' not in text + front
open(os.path.join(LIB, 'frames-rows-f.ts'), 'w', encoding='utf-8').write(
    '// СГЕНЕРИРОВАНО research/27-breakdown/live-01-01/tools/rows.py из plans/fix.txt: править там, не здесь.\n'
    '/** Исправления: эти строки база смотрит раньше всех остальных и в обоих заходах (compose.ts), план отсюда главнее старого (01.01) */\n'
    f'export const FRAMES_ROWS_F = `\n{front}\n`\n')
open(os.path.join(LIB, 'frames-rows-e.ts'), 'w', encoding='utf-8').write(
    '// СГЕНЕРИРОВАНО research/27-breakdown/live-01-01/tools/rows.py из plans/*.txt: править там, не здесь.\n'
    '/** Планы для того, что люди правда пишут: фразы из открытых русских текстов, которым база отвечала общими словами (01.01) */\n'
    f'export const FRAMES_ROWS_E = `\n{text}\n`\n')
# виды слов руками (nouns-classes.txt): остальные новые слова — «узкое», их видят только свои строки
kinds = collections.OrderedDict()
for l in open(os.path.join(HOME, 'nouns-classes.txt'), encoding='utf-8'):
    if ': ' in l and not l.startswith('#'):
        c, ws = l.rstrip('\n').split(': ', 1)
        for w in (x.strip() for x in ws.split(',')):
            if w and plain(w) not in known:
                kinds.setdefault(c, []).append(w)
named = set(plain(w) for ws in kinds.values() for w in ws)
class_of = {plain(w): c for c, ws in kinds.items() for w in ws}
with open(os.path.join(HOME, 'nouns-fix.txt'), 'w', encoding='utf-8') as f:
    f.write('# СГЕНЕРИРОВАНО tools/rows.py: предметы из plans/fix.txt, которых не было в словаре; их знают оба захода\n')
    by = collections.OrderedDict()
    for o in fixed:
        by.setdefault(class_of.get(plain(o), 'узкое'), []).append(o)
    for c, ws in by.items():
        for i in range(0, len(ws), 40):
            f.write(f'{c}: ' + ', '.join(ws[i:i + 40]) + '\n')
with open(os.path.join(HOME, 'nouns-live.txt'), 'w', encoding='utf-8') as f:
    f.write('# СГЕНЕРИРОВАНО tools/rows.py: предметы из plans/*.txt и nouns-classes.txt, которых не было в словаре. «Узкое» — только для своих строк, общие («*») его не видят.\n')
    for c, ws in kinds.items():
        f.write(f'{c}: ' + ', '.join(dict.fromkeys(ws)) + '\n')
    new = [o for o in new if plain(o) not in named]
    for i in range(0, len(new), 40):
        f.write('узкое: ' + ', '.join(new[i:i + 40]) + '\n')
print(f'исправлений: блоков {len(SETS[True][0])}, новых предметов {len(fixed)}')
print(f'строк {rows}, блоков {len(blocks)}, пар глагол×предмет {pairs}, предметов {len(things)}, новых {len(new) + len(named)}, из них с видом {len(named)}; замечаний {dict(bad)}')
print('без рода', len(nokind), ', '.join(f'{k} {n}' for k, n in nokind.most_common()))
