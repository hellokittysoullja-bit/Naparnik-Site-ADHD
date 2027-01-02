"""Проверки планов базы, которые не видны тестам (02.01): запускать после каждой партии и ЧИТАТЬ, что напечатано.

    python3 check.py shared            группы готовых дел с одним и тем же текстом плана («точный подгон» потерян)
    python3 check.py first 15          планы и строки, у которых первый шаг длиннее N минут: начать с такого нельзя
    python3 check.py tail run.tsv 0 150 [g]   фразы, чей хвост («на море», «от алиментов») не попал ни в строку, ни в план; g — только общие строки
    python3 check.py diff было.tsv стало.tsv  что изменилось между двумя прогонами: новая строка часто забирает чужие фразы

run.tsv делает run.mts рядом: «фраза, частота» → «фраза, частота, источник, заход, строка плана, шаги».
"""
import collections, glob, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
PLANS = os.path.join(HERE, '..', 'plans')
LIB = os.path.abspath(os.path.join(HERE, '../../../../lib/ai/agents'))
DEALS = ['deals', 'deals-top', 'deals-freq', 'deals-rows', 'deals-rare', 'deals-life']
bare = lambda body: re.sub(r' \d+(?=;|$)', '', body.strip())


def deals():
    for f in DEALS:
        for i, l in enumerate(open(os.path.join(PLANS, f + '.txt'), encoding='utf-8'), 1):
            if l.startswith('= ') and ':' in l:
                head, _, body = l[2:].strip().partition(':')
                yield f, i, head.split('|')[0].strip(), body


def shared():
    same = collections.defaultdict(list)
    for f, i, title, body in deals():
        same[bare(body)].append(title)
    found = sorted((v for v in same.values() if len(v) > 1), key=len, reverse=True)
    print('групп', len(found), 'дел', sum(map(len, found)))
    for v in found:
        print(len(v), '|', ', '.join(v)[:400])


def first(limit):
    n = 0
    for f, i, title, body in deals():
        m = re.search(r' (\d+)$', body.split(';')[0].strip())
        if m and int(m[1]) > limit:
            n += 1
            print(f'{f}:{i} {title}: {body.split(";")[0].strip()}')
    files = [os.path.join(PLANS, x) for x in ('fix.txt', 'zz-kinds.txt')] + sorted(glob.glob(os.path.join(PLANS, 'out-*.txt')))
    files += [os.path.join(LIB, f'frames-{x}.ts') for x in ('any', 'home', 'life', 'more', 'new', 'rows-a', 'rows-b', 'rows-c', 'rows-d')]
    for p in files:
        for i, l in enumerate(open(p, encoding='utf-8'), 1):
            j = l.find(': ')
            if j < 0 or ';' not in l or (p.endswith('.txt') and not l.startswith('+ ')):
                continue
            m = re.search(r' (\d+)$', l[j + 2:].split(';')[0].strip())
            if m and int(m[1]) > limit:
                n += 1
                print(f'{os.path.basename(p)}:{i} {l.strip()[:180]}')
    print('всего', n)


PREP = set('в во на по из с со под над за от через у к ко для о об про без до перед после при против'.split())
LIGHT = set('меня мне себя себе свой свою свои свое своего мой моя мою мои мое дома сегодня завтра вечером утром днем ночью неделе неделю выходных выходные месяц год день вечер утро раз час минут часов нового новый'.split())
stem = lambda w: w[:max(4, len(w) - 2)]
rows = lambda path: [l.rstrip('\n').split('\t') for l in open(path, encoding='utf-8')]


def tail(path, a, b, general):
    out = []
    for c in rows(path):
        if len(c) < 6 or c[2] != 'library' or (general and not re.search(r'(?:^|[|,;] )(?:-|\*|\?)(?:,|$| )', c[4])):
            continue
        w = c[0].lower().replace('ё', 'е').split()
        plan = (c[5] + ' ' + c[4]).lower().replace('ё', 'е')
        for i in range(1, len(w) - 1):
            if w[i] in PREP:
                t = w[i + 1]
                if t not in LIGHT and len(t) > 3 and stem(t) not in plan:
                    out.append((float(c[1]), c[0], c[5]))
                break
    out.sort(reverse=True)
    print('фраз', len(out))
    for _, phrase, steps in out[a:b]:
        print(phrase, '::', bare(' · '.join(steps.split(' · ')[:2]))[:90])


def diff(before, after):
    a, b = ({c[0]: c for c in rows(p) if len(c) > 5} for p in (before, after))
    for name, d in (('было', a), ('стало', b)):
        q = collections.Counter()
        for c in d.values():
            q[c[2]] += float(c[1])
        total = sum(q.values())
        print(name, {k: f'{100 * v / total:.1f} %' for k, v in q.items()})
    moved = sorted((t for t in b if t in a and a[t][5][:60] != b[t][5][:60]), key=lambda t: -float(b[t][1]))
    print('изменилось', len(moved))
    for t in moved:
        print(f'{t} [{a[t][2]} → {b[t][2]}]\n   {a[t][5][:110]}\n   {b[t][5][:110]}')


if __name__ == '__main__':
    what, *rest = sys.argv[1:] or ['']
    if what == 'shared': shared()
    elif what == 'first': first(int(rest[0]))
    elif what == 'tail': tail(rest[0], int(rest[1]), int(rest[2]), len(rest) > 3)
    elif what == 'diff': diff(*rest[:2])
    else: print(__doc__)
