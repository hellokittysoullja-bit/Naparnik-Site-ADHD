"""Планы для настоящих фраз людей: plans/*.txt → lib/ai/agents/frames-rows-e.ts и nouns-live.txt (01.01).

Строка плана: «+ глаголы (предлоги) | предметы: шаг минуты; шаг минуты». Каждый предмет попадает в строку рамки словом («=чеснок»), а не классом: план написан и
прочитан именно для этих вещей. Предметы, которых в словаре ещё нет, идут в nouns-live.txt классом «узкое»: общие строки («*») их не видят, только свои.
    <python с pymorphy3> research/27-breakdown/live-01-01/tools/rows.py <что знает словарь: файл из known.mts> [список замечаний]
"""
import collections, glob, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cases import nominals
HOME = os.path.abspath(os.path.join(HERE, '..'))
LIB = os.path.abspath(os.path.join(HOME, '../../../lib/ai/agents'))
known = set(l.rstrip('\n') for l in open(sys.argv[1], encoding='utf-8')) if len(sys.argv) > 1 and os.path.exists(sys.argv[1]) else set()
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
THING = re.compile(r'^[a-zA-Zа-яёА-ЯЁ0-9][a-zA-Zа-яёА-ЯЁ0-9 .+&/«»-]*$')
# «должен быть результат», «самому старшему» — о вещи и о другом человеке, это можно
MALE = re.compile(r'(?<![а-яё])(?:готов|рад|уверен|ты|твой|тебе|тебя)(?![а-яё])')
CODE = open(os.path.join(LIB, 'compose.ts'), encoding='utf-8').read()
plain = lambda w: w.lower().replace('ё', 'е')
# действия, у которых предмет сам стоит в дательном или творительном («позвонить маме», «заняться спортом»): им нужен сам предмет
listed = lambda name: set(plain(w) for w in re.search(r'const ' + name + r' = set\([`\'](.*?)[`\']\)', CODE, re.S)[1].split())
DIRECT = {'д': listed('WHO'), 'т': listed('WITH_WHAT')}
blocks = collections.OrderedDict()
things = collections.OrderedDict()
rows = pairs = 0
seen = set()
for path in sorted(glob.glob(os.path.join(HOME, 'plans', '*.txt'))):
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n').strip()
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
        objs = []
        for o in top(m[2], ','):
            o = re.sub(r'\s+', ' ', o.strip().strip('«»').replace('«', '').replace('»', ''))
            if o in ('-', '—', '–'):
                objs.append('-')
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
            text = x[1].rstrip('.,').replace('…', '')
            if re.search(r'[—–?!:;]', text) or not re.match(r'^[«А-ЯЁA-Z]', text) or MALE.search(text.lower()):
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
        took = False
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
            marks = ', '.join(o if o == '-' else f'={o}' for o in fresh)
            blocks.setdefault(', '.join(vs), []).append((f'- + {case} {marks}' if case else marks, '; '.join(steps)))
            for o in fresh:
                if o != '-':
                    things.setdefault(o.lower(), o)
        if not took:
            complain('повтор', line)
            continue
        rows += 1
new = [o for low, o in things.items() if low.replace('ё', 'е') not in known]
text = '\n'.join(f'= {h}\n' + '\n'.join(f'{who}: {steps}' for who, steps in rs) for h, rs in blocks.items())
assert '`' not in text and '${' not in text
open(os.path.join(LIB, 'frames-rows-e.ts'), 'w', encoding='utf-8').write(
    '// СГЕНЕРИРОВАНО research/27-breakdown/live-01-01/tools/rows.py из plans/*.txt: править там, не здесь.\n'
    '/** Планы для того, что люди правда пишут: фразы из открытых русских текстов, которым база отвечала общими словами (01.01) */\n'
    f'export const FRAMES_ROWS_E = `\n{text}\n`\n')
with open(os.path.join(HOME, 'nouns-live.txt'), 'w', encoding='utf-8') as f:
    f.write('# СГЕНЕРИРОВАНО tools/rows.py: предметы из plans/*.txt, которых не было в словаре. Класс «узкое» — только для своих строк, общие («*») его не видят.\n')
    for i in range(0, len(new), 40):
        f.write('узкое: ' + ', '.join(new[i:i + 40]) + '\n')
print(f'строк {rows}, блоков {len(blocks)}, пар глагол×предмет {pairs}, предметов {len(things)}, новых {len(new)}; замечаний {dict(bad)}')
