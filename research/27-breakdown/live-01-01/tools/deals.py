"""Готовые дела целиком: plans/deals.txt → breakdown-goblin.ts, breakdown-aliases.ts, minutes.json (01.01).

Дело, которое не складывается из «действие + предмет» («Работать без выходных», «Вернуться через час»), пишется строкой:
  = Название | синоним, синоним: шаг минуты; шаг минуты
Без шагов — только новые синонимы к делу, которое в базе уже есть:
  = Почистить память телефона | Почистить память на айфоне, Освободить место на телефоне
Минуты здесь — настоящие: приложение сжимает время готовых дел (step-time.ts, calibratePlan: время ≈ 0,94 × сумма^0,93), поэтому
в minutes.json кладётся число, которое после сжатия станет тем, что написано.
Название, которое уже есть в базе, получает новый план на своём месте; новые дела и синонимы живут в отмеченном куске в конце
файлов и переписываются при каждом запуске, поэтому запускать можно сколько угодно раз.
  python3 research/27-breakdown/live-01-01/tools/deals.py
Потом — node scripts/build-step-minutes.mjs && node scripts/build-base.mjs
"""
import json
import re
import sys

# deals-top.txt — самые частые дела, переписанные 01.01; deals-rows.txt — старые казённые планы, заменённые своими рядами; deals.txt —
# всё остальное. Дело с шагами — только в одном из них
SRC = [f'research/27-breakdown/live-01-01/plans/{f}.txt' for f in ('deals', 'deals-top', 'deals-freq', 'deals-rows')]
GOB = 'lib/ai/agents/breakdown-goblin.ts'
ALI = 'lib/ai/agents/breakdown-aliases.ts'
MIN = 'research/27-breakdown/minutes/minutes.json'
OPEN = '  // ——— из plans/deals.txt (tools/deals.py), руками не править ———\n'
CLOSE = '  // ——— конец plans/deals.txt ———\n'
BAD = re.compile(r'[—–?!]| ты | тво[йяёеию]| теб[ея]\b| готов | рад | уверен ')


def key(s: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'[^\w ]+', ' ', s.lower().replace('ё', 'е'))).strip()


def read():
    out, errs = [], []
    for n, line in ((f'{src.rsplit("/", 1)[1]}:{i}', s) for src in SRC for i, s in enumerate(open(src, encoding='utf8'), 1)):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        only = re.match(r'^= ([^|:]+?) \| ([^:]+)$', line)
        if only:
            out.append((only[1].strip(), [a.strip() for a in only[2].split(', ') if a.strip()], [], []))
            continue
        m = re.match(r'^= ([^|:]+?)(?: \| ([^:]+))?: (.+)$', line)
        if not m:
            errs.append(f'{n}: не разобрать: {line[:80]}')
            continue
        steps, mins = [], []
        for s in m[3].split(';'):
            k = re.match(r'^(.*\S) (\d+)$', s.strip())
            if not k:
                errs.append(f'{n}: у шага нет минут: {s.strip()[:60]}')
                continue
            steps.append(k[1]); mins.append(int(k[2]))
            # слова в кавычках человек говорит другому: там «ты» к месту, знаки всё равно нельзя
            bare = re.sub(r'«[^»]*»', lambda q: re.sub(r'[^—–?!]', '', q[0]) or '«»', k[1])
            if BAD.search(f' {bare} ') or len(k[1]) > 90:
                errs.append(f'{n}: слова шага: {k[1]}')
        if not 2 <= len(steps) <= 9:
            errs.append(f'{n}: шагов {len(steps)}')
        out.append((m[1].strip(), [a.strip() for a in (m[2] or '').split(', ') if a.strip()], steps, mins))
    return out, errs


WAITS = re.compile(r'^(?:Дождаться|Подождать|Ждать|Дать )|духовк', re.I)


def raw(steps: list, mins: list) -> list:
    work = sum(m for s, m in zip(steps, mins) if not WAITS.search(s))
    if work <= 3:
        return mins
    up = (work / 0.94) ** (1 / 0.93) / work
    return [m if WAITS.search(s) else near(m * up) for s, m in zip(steps, mins)]


# разных значений минут в базе помещается 91 (один знак на шаг, scripts/build-base.entry.ts), поэтому свои — по общей сетке; на экране
# время всё равно встаёт в красивую сетку (nice в step-time.ts), и 31 вместо 30 ничего не меняло
SCALE = [*range(1, 16), 17, 20, 22, 25, 28, 30, 35, 40, 45, 50, 60, 70, 90, 105, 120, 150, 180, 240, 300, 360, 480, 600, 720, 960, 1440, 2880, 4320, 7200, 10080, 20160, 43200]


def near(m: float) -> int:
    return min(SCALE, key=lambda x: abs(x - m))


def cut(text: str) -> str:
    return re.sub(re.escape(OPEN) + r'.*?' + re.escape(CLOSE), '', text, flags=re.S)


def main() -> None:
    deals, errs = read()
    if errs:
        print('\n'.join(errs))
        sys.exit(1)
    gob, ali = open(GOB, encoding='utf8').read(), open(ALI, encoding='utf8').read()
    minutes = json.load(open(MIN, encoding='utf8'))
    old = re.search(re.escape(OPEN) + r'(.*?)' + re.escape(CLOSE), gob, flags=re.S)
    for name in re.findall(r'^  "([^"]+)": \[', old[1], flags=re.M) if old else []:
        minutes.pop(name, None)
    gob, ali = cut(gob), cut(ali)
    have = {key(k): k for k in re.findall(r'^  "([^"]+)": \[', gob, flags=re.M)}
    sheet = {key(k): k for k in re.findall(r"title: '([^']+)'", open('lib/templates.ts', encoding='utf8').read()) if key(k) not in have}
    said = {}
    for m in re.finditer(r'^  "([^"]+)": \[(.*)\],$', ali, flags=re.M):
        for a in re.findall(r'"((?:[^"\\]|\\.)*)"', m[2]):
            said[key(a)] = m[1]
    # одно дело может встретиться в файле дважды: шаги в одном месте, добавленные синонимы в другом
    one = {}
    for name, also, steps, mins in deals:
        k = key(name)
        if k not in one:
            one[k] = [name, list(also), steps, mins]
            continue
        if steps and one[k][2]:
            print(f'шаги два раза: {name}'); sys.exit(1)
        one[k][1] += [a for a in also if key(a) not in {key(x) for x in one[k][1]}]
        if steps:
            one[k][2:] = [steps, mins]
    deals = [tuple(v) for v in one.values()]
    new_gob, new_ali, fixed, taken = [], [], 0, set()
    dump = lambda v: json.dumps(v, ensure_ascii=False)
    for name, also, steps, real_mins in deals:
        mins = raw(steps, real_mins)
        # дело листа «Готовые шаги»: план там, здесь ему добавляют только слова
        if not steps and key(name) in sheet:
            name = sheet[key(name)]
        elif not steps and key(name) not in have:
            print(f'нет такого дела: {name}'); sys.exit(1)
        if key(name) in taken:
            print(f'два раза: {name}'); sys.exit(1)
        taken.add(key(name))
        if key(name) in have:
            real = have[key(name)]
            if not steps:
                name = real
                n = 1
            else:
                gob, n = re.subn(r'^  ' + re.escape(dump(real)) + r': \[.*\],$', lambda _: f'  {dump(real)}: {dump(steps)},', gob, flags=re.M)
            assert n == 1, (real, n)
            if steps:
                minutes[real] = mins
                name, fixed = real, fixed + 1
        elif steps:
            if key(name) in said:
                print(f'«{name}» — уже синоним дела «{said[key(name)]}»: снимаю его там')
                ali = re.sub(r'^(  ' + re.escape(dump(said[key(name)])) + r': \[.*\],)$', lambda m: drop(m[1], key(name)), ali, flags=re.M)
            new_gob.append(f'  {dump(name)}: {dump(steps)},\n')
            minutes[name] = mins
        fresh = []
        for a in also:
            k = key(a)
            if k in have or k in taken:
                print(f'«{a}» — само дело базы, синонимом к «{name}» не беру')
            elif k in said and said[k] != name:
                # синоним переезжает к делу, которое написано здесь: этот файл главнее
                ali = re.sub(r'^(  ' + re.escape(dump(said[k])) + r': \[.*\],)$', lambda m: drop(m[1], k), ali, flags=re.M)
                fresh.append(a)
            elif k not in said:
                fresh.append(a)
            said[k] = name
        if fresh:
            line = re.search(r'^  ' + re.escape(dump(name)) + r': \[(.*)\],$', ali, flags=re.M)
            if line:
                ali = ali.replace(line[0], f'  {dump(name)}: [{line[1]}, {", ".join(dump(a) for a in fresh)}],')
            else:
                new_ali.append(f'  {dump(name)}: {dump(fresh)},\n')
    gob = re.sub(r'(export const GOBLIN_PLANS[^\n]*\n(?:.*\n)*?)\}\n', lambda m: f'{m[1]}{OPEN}{"".join(new_gob)}{CLOSE}}}\n', gob, count=1)
    ali = re.sub(r'\}\n?$', lambda _: f'{OPEN}{"".join(new_ali)}{CLOSE}}}\n', ali.rstrip('\n') + '\n', count=1)
    open(GOB, 'w', encoding='utf8').write(gob)
    open(ALI, 'w', encoding='utf8').write(ali)
    open(MIN, 'w', encoding='utf8').write(json.dumps(minutes, ensure_ascii=False))
    print(f'дел: новых {len(new_gob)}, исправленных {fixed}; всего в базе {len(re.findall(r"^  .[^:]+.: .", gob, flags=re.M))}')


def drop(line: str, k: str) -> str:
    return re.sub(r'(?:, )?"((?:[^"\\]|\\.)*)"(?=[,\]])', lambda m: '' if key(m[1]) == k else m[0], line).replace('[, ', '[')


main()
