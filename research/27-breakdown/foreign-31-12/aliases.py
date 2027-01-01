"""Синонимы, которые вели к чужому плану (31.12): python3 research/27-breakdown/foreign-31-12/aliases.py — из корня; повторный запуск ничего не меняет."""
import json, re
F = 'lib/ai/agents/breakdown-aliases.ts'
OFF = {
    # метро — это чаще поезд под землёй, а не магазин (01.01)
    'Сходить в магазин': ['съездить в Метро'],
    'Поменять резину': ['Шиномонтаж', 'Сгонять на шиномонтаж'],
    'Пожарить грибы': ['Пожарить картошку с грибами'],
    'Починить сапоги': ['отнести сапоги в ремонт', 'сапоги в ремонт'],
    # не заводится — стоит на месте, съезжать на обочину некуда: свой план в lib/urgent.ts (carDead)
    'Справиться с поломкой машины в дороге': ['машина не заводится'],
}
ON = {
    'Съездить на шиномонтаж': ['Шиномонтаж', 'Доехать до шиномонтажа', 'Заехать на шиномонтаж', 'Сгонять на шиномонтаж'],
    'Отнести обувь в ремонт': ['Отнести сапоги в ремонт', 'Сапоги в ремонт'],
    'Зарядить аккумулятор': ['Зарядить акум', 'Зарядить аккум', 'Зарядить акб', 'Поставить аккумулятор на зарядку', 'Поставить акум на зарядку'],
}
s = open(F, encoding='utf8').read()
def line(t):
    global s
    m = re.search(r'^  ' + re.escape(json.dumps(t, ensure_ascii=False)) + r': (\[.*\]),$', s, re.M)
    if not m:  # у дела синонимов ещё не было
        i = s.rindex('\n}'); s = s[:i] + f'\n  {json.dumps(t, ensure_ascii=False)}: [],' + s[i:]
        return line(t)
    return m
def put(t, names):
    global s
    m = line(t)
    s = s[:m.start(1)] + json.dumps(names, ensure_ascii=False) + s[m.end(1):]
for t, off in OFF.items(): put(t, [x for x in json.loads(line(t).group(1)) if x not in off])
for t, on in ON.items():
    names = json.loads(line(t).group(1)); put(t, names + [x for x in on if x not in names])
open(F, 'w', encoding='utf8').write(s)
