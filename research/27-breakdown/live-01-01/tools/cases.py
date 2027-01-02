"""Предмет из плана → (именительный падеж, падеж, в котором он написан): «акварелью» → («акварель», «т»), «машину после аварии» → («машина после аварии», «»)"""
import re, pymorphy3
M = pymorphy3.MorphAnalyzer()
# pymorphy не знает их именительного падежа: это он и есть
ASIS = set('''тату блонд настолка мод ютуб гайд вин инфа геймпад хамам малой плацкарт катка оффер винда гранта матиз автозапчасти соляра секонд сэконд пауч фатин тенге биткоин заеды акне лонгета
фурацилин манту заявы реп транскрипт квиз сяоми ксиоми хонор попа летом'''.split())
PREPS = set('в во на к ко с со у за из от до по о об про для без под над при через между после перед'.split())
FIX = {'рабочим': ('рабочий', 'т'), 'попу': ('попа', ''), 'деду': ('дед', 'д'), 'английскому': ('английский', 'д'), 'русскому': ('русский', 'д'), 'кодингу': ('кодинг', 'д'),
       'пайтону': ('пайтон', 'д'), 'скретчу': ('скретч', 'д'), 'инвайту': ('инвайт', 'д'), 'кинологу': ('кинолог', 'д'), 'врачу-дерматологу': ('врач-дерматолог', 'д'),
       'больного': ('больной', ''), 'новенького': ('новенький', ''), 'травмпункте': ('травмпункт', 'п'), 'пузику': ('пузик', 'д'), 'ютубе': ('ютуб', 'п'), 'скайпе': ('скайп', 'п'), 'мастерской': ('мастерская', 'п')}
# «гифку», «озвучку»: слова он не знает, а стоит оно в винительном
NEWER = re.compile(r'^(?:гифк|винд|развлекух|ачивк|криптовалют|озвучк|изолент|ветклиник|аватарк|термонаклейк)у$')
LETTER = {'ablt': 'т', 'datv': 'д', 'gent': 'р', 'gen2': 'р', 'accs': '', 'loct': 'п', 'loc2': 'п', 'nomn': '', 'voct': ''}


TAG = {'т': 'ablt', 'д': 'datv'}


def nominal(text, force=None):
    """force — падеж соседей по списку: «математике, химии, дробям» — «химии» здесь тоже дательный"""
    words = text.split()
    low = [w.lower() for w in words]
    if len(words) == 1 and low[0] in FIX:
        return FIX[low[0]]
    if NEWER.match(low[0]):
        return ' '.join([words[0][:-1] + 'а'] + words[1:]), ''
    if low[0] in ASIS or low[0] in PREPS or not re.match(r'^[а-яё-]+$', low[0]):
        return text, ''
    # «домашняя фанта», «новая гранта», «отжимания»: первое слово уже в именительном, остальное он просто не знает
    if not force and any('nomn' in x.tag and x.tag.POS in ('ADJF', 'PRTF', 'NOUN') for x in M.parse(low[0])) or re.search(r'(?:ания|ения)$', low[0]):
        return text, ''
    # именная группа: прилагательные и первое существительное; дальше — как написано
    head = None
    for i, w in enumerate(low[:4]):
        p = M.parse(w)
        if any(x.tag.POS in ('NOUN', 'NPRO') for x in p):
            adj = [x for x in p if x.tag.POS in ('ADJF', 'PRTF', 'NUMR')]
            if not adj or i + 1 == len(low) or not any(x.tag.POS == 'NOUN' for x in M.parse(low[i + 1])):
                head = i
                break
        elif not any(x.tag.POS in ('ADJF', 'PRTF', 'NUMR') for x in p):
            return text, ''
    if head is None:
        return text, ''
    nouns = [x for x in M.parse(low[head]) if x.tag.POS in ('NOUN', 'NPRO')]
    if force:
        nouns = [x for x in nouns if TAG[force] in x.tag]
        if not nouns:
            return text, ''
    elif any('nomn' in x.tag for x in nouns):
        return text, ''
    if not M.word_is_known(low[head]):
        return text, ''
    order = ['accs', 'ablt', 'datv', 'gent', 'gen2', 'loct', 'loc2']
    nouns = sorted(nouns, key=lambda x: -x.score)
    best = nouns[0]
    case = str(best.tag.case)
    # «духовку», «курицу»: только винительный; «экзаменов», «психолога» — родительный, но у живого это и винительный
    done = []
    for i in range(head + 1):
        ps = [x for x in M.parse(low[i]) if (i == head and x.tag.POS in ('NOUN', 'NPRO')) or (i < head and x.tag.POS in ('ADJF', 'PRTF', 'NUMR'))]
        ps = [x for x in ps if str(x.tag.case) == case] or ps
        ps = [x for x in ps if i == head or not best.tag.number or x.tag.number == best.tag.number] or ps
        if not ps:
            return text, ''
        want = {'nomn'}
        if best.tag.number:
            want.add(best.tag.number)
        if i < head and best.tag.number == 'sing' and best.tag.gender:
            want.add(best.tag.gender)
        got = (best if i == head else ps[0]).inflect(want)
        if not got:
            return text, ''
        w = got.word
        done.append(w.capitalize() if words[i][:1].isupper() else w)
    return ' '.join(done + words[head + 1:]), LETTER.get(case, '')


def nominals(objs):
    got = [(o, '') if o == '-' else nominal(o) for o in objs]
    for c in TAG:
        sure = sum(1 for _, k in got if k == c)
        if sure >= 2 or (sure and sure * 2 >= len(got)):
            got = [nominal(o, c) if k == '' and n == o and o != '-' else (n, k) for o, (n, k) in zip(objs, got)]
    return got


if __name__ == '__main__':
    # проверка глазами: cases.py <папка со строками «+ глагол | предмет: шаги» (out-*.txt)>
    import collections, glob, sys
    S = sys.argv[1]
    seen = collections.OrderedDict()
    for p in sorted(glob.glob(S + '/out-*.txt')):
        for l in open(p, encoding='utf8'):
            q = re.match(r'^\+\s*([^|]+)\|([^:]+?):\s*(.+)$', l.strip())
            if not q:
                continue
            for o in re.split(r',\s*(?![^(]*\))', q[2]):
                o = o.strip().strip('«»')
                if o in ('-', '—', ''):
                    continue
                n, c = nominal(o)
                if n != o:
                    seen.setdefault(f'{o} → {n} {c}', q[1].strip()[:30])
    print(len(seen))
    print(' | '.join(f'{k} [{v}]' for k, v in seen.items()))
