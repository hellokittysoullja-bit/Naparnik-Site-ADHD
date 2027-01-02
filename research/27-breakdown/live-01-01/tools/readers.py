"""Находки читателей (reading/out-*.txt) — в базу: python3 research/27-breakdown/live-01-01/tools/readers.py, из корня; повторный запуск ничего не меняет.

#N план: шаг минуты; шаг минуты      — план дела N (reading/keys.txt) написан заново
#N чужой: фраза; фраза               — эти фразы вели к плану чужого дела; строка «+ …» ниже — их собственный план: фраза становится делом
#N недело: фраза                     — так не говорят, ничего не делаем
Строки «+» целиком ложатся ещё и в plans/readers.txt — их собирает rows.py.
"""
import glob, json, os, re, sys
HOME = 'research/27-breakdown/live-01-01'
GP, MP, AP = 'lib/ai/agents/breakdown-goblin.ts', 'research/27-breakdown/minutes/minutes.json', 'lib/ai/agents/breakdown-aliases.ts'
q = lambda x: json.dumps(x, ensure_ascii=False)
names = dict(l.rstrip('\n').split('\t') for l in open(f'{HOME}/reading/keys.txt', encoding='utf8'))
def steps_of(text):
    out = []
    for part in text.split(';'):
        m = re.match(r'^(.+?)\s+(\d+)$', part.strip())
        if not m: raise SystemExit('шаг без минут: ' + part)
        out.append((m[1].strip().replace('—', ',').replace(' ,', ','), int(m[2])))
    if not 2 <= len(out) <= 18: raise SystemExit('длина плана: ' + text[:80])
    return out
plans, own, rows = {}, [], []
NOT_OWN = {'купить по акции'}  # не дело, а «как»: предмета нет
stem = lambda w: re.sub(r'(?:ами|ями|ого|его|ому|ему|ыми|ими|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ам|ям|ах|ях|ом|ем|а|я|о|е|ы|и|у|ю|ь)$', '', w.lower().replace('ё', 'е'))[:5]
def mine(phrase, line):
    """эта строка «+» — про эту фразу?"""
    head = line[1:].split(':', 1)[0]; verbs, things = head.split('|', 1)
    words = phrase.split(); key = [stem(w) for w in re.findall(r'[а-яёa-z]+', things.lower()) if len(w) > 2]
    verb = [v.strip().split()[0] for v in re.sub(r'\([^)]*\)', '', verbs).split(',') if v.strip()]
    return (words[0] in verb) * 2 + any(stem(w) in key for w in words[1:])
for path in sorted(glob.glob(f'{HOME}/reading/out-*.txt')):
    block = []
    everything = [x.rstrip('\n') for x in open(path, encoding='utf8') if x.startswith('+')]
    for l in [x.rstrip('\n') for x in open(path, encoding='utf8')] + ['#end']:
        if l.startswith('#'):
            foreign = [p.strip() for x in block if (m := re.match(r'^#\d+ чужой: (.+)$', x)) for p in m[1].split(';') if p.strip() and p.strip() not in NOT_OWN]
            plus = [x for x in block if x.startswith('+')]
            for p in foreign:
                best = max(plus, key=lambda x: mine(p, x), default=None)
                if best is None or not mine(p, best):  # одна строка на несколько номеров подряд
                    best = max(everything, key=lambda x: mine(p, x))
                    if mine(p, best) < 3: print('нет плана для:', p); continue
                own.append((p, best))
            block = []
        block.append(l)
        m = re.match(r'^#(\d+) план: (.+)$', l)
        if m: plans[names[m[1]]] = steps_of(m[2])
        if l.startswith('+'): rows.append(l)
open(f'{HOME}/plans/readers.txt', 'w', encoding='utf8').write('\n'.join(rows) + '\n')
src, als, mins = open(GP, encoding='utf8').read(), open(AP, encoding='utf8').read(), json.load(open(MP, encoding='utf8'))
def line(text, t): return re.search(r'^  ' + re.escape(q(t)) + r': (\[.*\]),$', text, re.M)
def last(text): return [m.end() for m in re.finditer(r'^  "(?:[^"\\]|\\.)*": \[.*\],$', text, re.M)][-1]  # конец списка дел, а не файла
def put(t, plan):
    global src
    body = '[' + ', '.join(q(s) for s, _ in plan) + ']'; m = line(src, t)
    if m: src = src[:m.start(1)] + body + src[m.end(1):]
    else: i = last(src); src = src[:i] + f'\n  {q(t)}: {body},' + src[i:]
    mins[t] = [n for _, n in plan]
for t, plan in plans.items():
    if line(src, t): put(t, plan)
    else: print('нет дела:', t)
deals = {}
for phrase, row in own: deals.setdefault(row, []).append(phrase)
fresh = 0
for row, said in deals.items():
    title = said[0][0].upper() + said[0][1:]
    flat = lambda x: x.lower().replace('ё', 'е')  # «вернуться к учебе» — то же дело, что «Вернуться к учёбе»
    title = next((n for n in re.findall(r'^  "((?:[^"\\]|\\.)*)": \[', src, re.M) if flat(n) == flat(title)), title)
    fresh += not line(src, title)
    put(title, steps_of(row.split(':', 1)[1]))
    for p in said:  # фраза больше не синоним чужого дела
        for m in reversed(list(re.finditer(r'^  ("(?:[^"\\]|\\.)*"): (\[.*\]),$', als, re.M))):
            a = json.loads(m[2]); b = [x for x in a if flat(x) != flat(p)]
            if a != b and json.loads(m[1]) != title: als = als[:m.start(2)] + q(b) + als[m.end(2):]
    more = [p[0].upper() + p[1:] for p in said[1:]]
    if more:
        m = line(als, title)
        if m: a = json.loads(m[1]); als = als[:m.start(1)] + q(a + [x for x in more if x not in a]) + als[m.end(1):]
        else: i = last(als); als = als[:i] + f'\n  {q(title)}: {q(more)},' + als[i:]
open(GP, 'w', encoding='utf8').write(src); open(AP, 'w', encoding='utf8').write(als)
open(MP, 'w', encoding='utf8').write(json.dumps(mins, ensure_ascii=False, separators=(',', ':')))
print(f'планов переписано {len(plans)} · своих дел из чужих {len(deals)} (новых {fresh}) · строк {len(rows)}')
