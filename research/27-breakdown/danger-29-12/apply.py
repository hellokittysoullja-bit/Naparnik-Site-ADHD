"""python3 research/27-breakdown/danger-29-12/apply.py [папка с plans.py] — из корня проекта; повторный запуск ничего не меняет."""
import json, re, sys
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else 'research/27-breakdown/danger-29-12')
import plans
from plans import PLANS, STEPS
MAYBE = getattr(plans, 'MAYBE', set())  # правки, которых у дела может и не быть
GP = 'lib/ai/agents/breakdown-goblin.ts'
MP = 'research/27-breakdown/minutes/minutes.json'
src = open(GP, encoding='utf8').read()
mins = json.load(open(MP, encoding='utf8'))
def line_of(t):
    m = re.search(r'^  ' + re.escape(json.dumps(t, ensure_ascii=False)) + r': (\[.*\]),$', src, re.M)
    if not m: raise SystemExit('нет дела: ' + t)
    return m
def put(t, steps, minutes):
    global src
    assert len(steps) == len(minutes) and 2 <= len(steps) <= 18, t
    m = line_of(t)
    src = src[:m.start(1)] + '[' + ', '.join(json.dumps(s, ensure_ascii=False) for s in steps) + ']' + src[m.end(1):]
    mins[t] = minutes
n = 0
for t, plan in PLANS.items():
    line_of(t); put(t, [s for s, _ in plan], [m for _, m in plan]); n += 1
for (t, old), new in STEPS.items():
    steps = json.loads(line_of(t).group(1)); m = list(mins[t])
    if old not in steps:
        assert new is None or new[0] in steps or (t, old) in MAYBE, (t, old)
        continue
    i = steps.index(old)
    if new is None: steps.pop(i); m.pop(i)
    else: steps[i], m[i] = new
    put(t, steps, m)
open(GP, 'w', encoding='utf8').write(src)
open(MP, 'w', encoding='utf8').write(json.dumps(mins, ensure_ascii=False, separators=(',', ':')))
print('планов заменено', n, '· точечных замен', len(STEPS))
