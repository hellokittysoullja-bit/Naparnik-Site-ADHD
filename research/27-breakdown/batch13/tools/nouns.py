"""Предметы конструктора: nouns.txt → lib/ai/agents/nouns-pack.ts (31.12).

У каждого предмета 12 форм (6 падежей × 2 числа), род, одушевлённость и классы. Формы лежат основой и номером набора окончаний.
Запуск: python с pymorphy3 (в сайт не входит, нужен только здесь):
    $S/base1w/venv/bin/python research/27-breakdown/batch13/tools/nouns.py
"""
import json, os, re, sys
import pymorphy3

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
M = pymorphy3.MorphAnalyzer()
CASES = ['nomn', 'gent', 'datv', 'accs', 'ablt', 'loct']

# pymorphy3 таких слов не знает или разбирает не так: не склоняются
FIXED = set('''хаски корги акита дз мфц узи мрт кт экг ээг фгдс лфк егэ огэ ielts toefl кп тз апи мвп пр ип ооо иис осаго каско дмс внж рвп птс стс эцп снилс инн упд ттн гибдд гаи жкх жэк тсж
сфр мвд бти фссп азс то сто снт пвз сдэк вб ук др vpn впн кс wi-fi esim есим usb hdmi ссд свч мфу max whatsapp ozon wildberries reels javascript sql figma blender windows ios linux apple id 1с авто алоэ
пальто пианино фортепиано укулеле какао кофе авокадо киви манго помело тофу смузи брокколи карри роллтон суши тако рагу азу харчо лечо канапе пюре желе портмоне жалюзи бра трюмо депо кино метро
интервью резюме досье видео фото лото домино уно аниме шоу ризотто люля-кебаб лобио чахохбили сулугуни хачапури капучино эскимо кимоно боди поло худи пончо гуппи пони дегу каратэ карате дзюдо кунг-фу айкидо
ретро зумба-степ портфолио такси дз вкр ргр обж изо мкт кпи kpi спа тату фо-бо поке чили латте матча матче тирамису безе киш макаронс мисо меню евро облако-хостинг ло-фи демо бра ноу-хау эльдорадо
оби днс леруа мерлен магнит-косметик мвидео трц тц вк хх плюс бэйби дота wi цигун падел но-шпа фри какао-бобы суфле ателье леггинсы-пуш эссе драже турне купе кашне жюри желе саке виски бренди бри чоу-чау
уно ту-ду чипсеты сбер втб тинькофф сапсан инвитро регтайм реле арт-деко конфетти спагетти кускус-салат равиоли антикафе кафе'''.split()) - {'плюс'}
# слово → род и формы руками: им, р, д, в, т, п (ед.) / (мн.)
HAND = {
    'мейн-кун': ('m', 1, 'мейн-кун мейн-куна мейн-куну мейн-куна мейн-куном мейн-куне', 'мейн-куны мейн-кунов мейн-кунам мейн-кунов мейн-кунами мейн-кунах'),
    'пёс': ('m', 1, 'пёс пса псу пса псом псе', 'псы псов псам псов псами псах'),
    'пес': ('m', 1, 'пёс пса псу пса псом псе', 'псы псов псам псов псами псах'),
    'щенок': ('m', 1, 'щенок щенка щенку щенка щенком щенке', 'щенки щенков щенкам щенков щенками щенках'),
    'щенята': ('p', 1, '', 'щенята щенят щенятам щенят щенятами щенятах'),
    'котёнок': ('m', 1, 'котёнок котёнка котёнку котёнка котёнком котёнке', 'котята котят котятам котят котятами котятах'),
    'котята': ('p', 1, '', 'котята котят котятам котят котятами котятах'),
    'поросята': ('p', 1, '', 'поросята поросят поросятам поросят поросятами поросятах'),
    'цыплята': ('p', 1, '', 'цыплята цыплят цыплятам цыплят цыплятами цыплятах'),
    'ребёнок': ('m', 1, 'ребёнок ребёнка ребёнку ребёнка ребёнком ребёнке', 'дети детей детям детей детьми детях'),
    'ребенок': ('m', 1, 'ребёнок ребёнка ребёнку ребёнка ребёнком ребёнке', 'дети детей детям детей детьми детях'),
    'дети': ('p', 1, '', 'дети детей детям детей детьми детях'),
    'малая': ('f', 1, 'малая малую малой малую малой малой', ''),
    'малой': ('m', 1, 'малой малого малому малого малым малом', ''),
    'мелкая': ('f', 1, 'мелкая мелкой мелкой мелкую мелкой мелкой', ''),
    'доча': ('f', 1, 'доча дочи доче дочу дочей доче', ''),
    'деньги': ('p', 0, '', 'деньги денег деньгам деньги деньгами деньгах'),
    'часы': ('p', 0, '', 'часы часов часам часы часами часах'),
    'духи': ('p', 0, '', 'духи духов духам духи духами духах'),
    'смарт-часы': ('p', 0, '', 'смарт-часы смарт-часов смарт-часам смарт-часы смарт-часами смарт-часах'),
    'комп': ('m', 0, 'комп компа компу комп компом компе', 'компы компов компам компы компами компах'),
    'ноут': ('m', 0, 'ноут ноута ноуту ноут ноутом ноуте', 'ноуты ноутов ноутам ноуты ноутами ноутах'),
    'велик': ('m', 0, 'велик велика велику велик великом велике', 'велики великов великам велики великами великах'),
    'озон': ('m', 0, 'озон озона озону озон озоном озоне', ''),
    'авито': ('n', 0, 'авито авито авито авито авито авито', ''),
    'препод': ('m', 1, 'препод препода преподу препода преподом преподе', 'преподы преподов преподам преподов преподами преподах'),
    'научрук': ('m', 1, 'научрук научрука научруку научрука научруком научруке', 'научруки научруков научрукам научруков научруками научруках'),
    'вет': ('m', 1, 'вет вета вету вета ветом вете', 'веты ветов ветам ветов ветами ветах'),
    'дошик': ('m', 0, 'дошик дошика дошику дошик дошиком дошике', 'дошики дошиков дошикам дошики дошиками дошиках'),
    'доширак': ('m', 0, 'доширак доширака дошираку доширак дошираком дошираке', 'дошираки дошираков доширакам дошираки дошираками дошираках'),
    'бутеры': ('p', 0, '', 'бутеры бутеров бутерам бутеры бутерами бутерах'),
    'оливье': ('m', 0, ' '.join(['оливье'] * 6), ''),
    'цезарь': ('m', 0, 'цезарь цезаря цезарю цезарь цезарем цезаре', ''),
    'мимоза': ('f', 0, 'мимоза мимозы мимозе мимозу мимозой мимозе', ''),
    'прага': ('f', 0, 'прага праги праге прагу прагой праге', ''),
    'наполеон': ('m', 0, 'наполеон наполеона наполеону наполеон наполеоном наполеоне', ''),
    'лего': ('n', 0, ' '.join(['лего'] * 6), ''),
    'салат': ('m', 0, 'салат салата салату салат салатом салате', 'салаты салатов салатам салаты салатами салатах'),
    'стих': ('m', 0, 'стих стиха стиху стих стихом стихе', 'стихи стихов стихам стихи стихами стихах'),
    'зубной': ('m', 1, 'зубной зубного зубному зубного зубным зубном', ''),
    'трудовая': ('f', 0, 'трудовая трудовой трудовой трудовую трудовой трудовой', ''),
    'снег': ('m', 0, 'снег снега снегу снег снегом снегу', ''),
    'лёд': ('m', 0, 'лёд льда льду лёд льдом льду', ''),
    'тема': ('f', 0, 'тема темы теме тему темой теме', 'темы тем темам темы темами темах'),
    'лаба': ('f', 0, 'лаба лабы лабе лабу лабой лабе', 'лабы лаб лабам лабы лабами лабах'),
    'физра': ('f', 0, 'физра физры физре физру физрой физре', ''),
    'курочка': ('f', 0, 'курочка курочки курочке курочку курочкой курочке', 'курочки курочек курочкам курочек курочками курочках'),
    'курица': ('f', 0, 'курица курицы курице курицу курицей курице', 'куры кур курам кур курами курах'),
    'кролик на ужин': None,
    'кот': ('m', 1, 'кот кота коту кота котом коте', 'коты котов котам котов котами котах'),
    'дед': ('m', 1, 'дед деда деду деда дедом деде', 'деды дедов дедам дедов дедами дедах'),
    'гости': ('p', 1, '', 'гости гостей гостям гостей гостями гостях'),
    'ребята': ('p', 1, '', 'ребята ребят ребятам ребят ребятами ребятах'),
    'пацаны': ('p', 1, '', 'пацаны пацанов пацанам пацанов пацанами пацанах'),
    'права': ('p', 0, '', 'права прав правам права правами правах'),
    'коты': None,
    'спиртное': ('n', 0, 'спиртное спиртного спиртному спиртное спиртным спиртном', ''),
    'макбук': ('m', 0, 'макбук макбука макбуку макбук макбуком макбуке', 'макбуки макбуков макбукам макбуки макбуками макбуках'),
    'айпад': ('m', 0, 'айпад айпада айпаду айпад айпадом айпаде', 'айпады айпадов айпадам айпады айпадами айпадах'),
    'айпэд': ('m', 0, 'айпэд айпэда айпэду айпэд айпэдом айпэде', ''),
    'телик': ('m', 0, 'телик телика телику телик теликом телике', 'телики теликов теликам телики теликами теликах'),
    'аирподсы': ('p', 0, '', 'аирподсы аирподсов аирподсам аирподсы аирподсами аирподсах'),
    'гуакамоле': ('n', 0, ' '.join(['гуакамоле'] * 6), ''),
    'котяра': ('m', 1, 'котяра котяры котяре котяру котярой котяре', 'котяры котяр котярам котяр котярами котярах'),
    'отжимания': ('p', 0, '', 'отжимания отжиманий отжиманиям отжимания отжиманиями отжиманиях'),
    'киа': ('f', 0, ' '.join(['киа'] * 6), ''),
    'винда': ('f', 0, 'винда винды винде винду виндой винде', ''),
    'листья': ('p', 0, '', 'листья листьев листьям листья листьями листьях'),
    'лор': ('m', 1, 'лор лора лору лора лором лоре', 'лоры лоров лорам лоров лорами лорах'),
    'глава': ('f', 0, 'глава главы главе главу главой главе', 'главы глав главам главы главами главах'),
    'цветок': ('m', 0, 'цветок цветка цветку цветок цветком цветке', 'цветы цветов цветам цветы цветами цветах'),
    'цветы': ('p', 0, '', 'цветы цветов цветам цветы цветами цветах'),
    'лада': ('f', 0, 'лада лады ладе ладу ладой ладе', ''),
    'дота': ('f', 0, 'дота доты доте доту дотой доте', ''),
    'мандала': ('f', 0, 'мандала мандалы мандале мандалу мандалой мандале', ''),
    'монстера': ('f', 0, 'монстера монстеры монстере монстеру монстерой монстере', ''),
    'калимба': ('f', 0, 'калимба калимбы калимбе калимбу калимбой калимбе', ''),
    'крыска': ('f', 1, 'крыска крыски крыске крыску крыской крыске', 'крыски крысок крыскам крысок крысками крысках'),
    'петрушка': ('f', 0, 'петрушка петрушки петрушке петрушку петрушкой петрушке', ''),
    'вкусняшка': ('f', 0, 'вкусняшка вкусняшки вкусняшке вкусняшку вкусняшкой вкусняшке', 'вкусняшки вкусняшек вкусняшкам вкусняшки вкусняшками вкусняшках'),
    'приора': ('f', 0, 'приора приоры приоре приору приорой приоре', ''),
}
HAND = {k: v for k, v in HAND.items() if v}
G = {'masc': 'm', 'femn': 'f', 'neut': 'n'}


def show(w):
    return w.replace('Ё', 'ё')


def noun_parse(w):
    """разбор слова как главного существительного в именительном"""
    ps = [p for p in M.parse(w) if 'nomn' in p.tag and p.tag.POS == 'NOUN']
    pl = [p for p in ps if 'Pltm' in p.tag]
    if pl:
        return pl[0]
    if ps:
        plain = [p for p in ps if 'Name' not in p.tag and 'Surn' not in p.tag and 'Geox' not in p.tag and 'Patr' not in p.tag]
        same = [p for p in plain if p.normal_form.replace('ё', 'е') == w.replace('ё', 'е')]
        return (same or plain or ps)[0]
    ps = [p for p in M.parse(w) if 'nomn' in p.tag and p.tag.POS in ('ADJF', 'PRTF')]
    return ps[0] if ps else None


def guess(w):
    """слова нет в словаре pymorphy3 («гайд», «настолка»): склоняем по последней букве"""
    hush = lambda x: x[-1] in 'кгхжшщч'
    if re.search('[бвгджзклмнпрстфхцчшщ]$', w):
        i = 'и' if hush(w) else 'ы'
        ov = 'ей' if w[-1] in 'жшщч' else 'ов'
        return 'm', 0, [w, w + 'а', w + 'у', w, w + ('ем' if w[-1] in 'жшщчц' else 'ом'), w + 'е'], [w + i, w + ov, w + 'ам', w + i, w + 'ами', w + 'ах'], False
    if w.endswith('й'):
        b = w[:-1]
        return 'm', 0, [w, b + 'я', b + 'ю', w, b + 'ем', b + 'е'], [b + 'и', b + 'ев', b + 'ям', b + 'и', b + 'ями', b + 'ях'], False
    if w.endswith('а'):
        b = w[:-1]
        i = 'и' if hush(b) else 'ы'
        gen = re.sub('([жшщч])к$', r'\1ек', b) if re.search('[жшщч]к$', b) else re.sub('([бвгджзлмнпрстфхц])к$', r'\1ок', b)
        return 'f', 0, [w, b + i, b + 'е', b + 'у', b + 'ой', b + 'е'], [b + i, gen, b + 'ам', b + i, b + 'ами', b + 'ах'], False
    if w.endswith('я') and not w.endswith('ния'):
        b = w[:-1]
        return 'f', 0, [w, b + 'и', b + 'е', b + 'ю', b + 'ей', b + 'е'], [b + 'и', b + 'й', b + 'ям', b + 'и', b + 'ями', b + 'ях'], False
    if w.endswith('ния'):
        b = w[:-1]
        return 'p', 0, [], [w, b + 'й', b + 'ям', w, b + 'ями', b + 'ях'], False
    if re.search('[ыи]$', w) and len(w) > 4:
        b = w[:-1]
        return 'p', 0, [], [w, b + ('ок' if False else 'ов'), b + 'ам', w, b + 'ами', b + 'ах'], False
    return 'n', 0, [w] * 6, [], True


# классы, где предмет живой; в остальных винительный — как именительный («купить цитрамон», «сыграть в крокодил»)
LIVE = set('собака кошка грызун кролик птица рыбки рептилия скот ребёнок родные друг коллега имя врач ветеринар процедура специалист попутчик вредители вакансия игрушка'.split())
# а здесь живые все, даже если pymorphy3 так не думает («бигль», «младший», «нефролог»)
ALIVE = set('имя собака кошка грызун кролик птица рептилия скот ребёнок родные друг коллега врач ветеринар специалист попутчик'.split())
NOT_ALIVE = set('клиника ветклиника передержка бригада команда пара отношения знакомства начальство руководство родня семья клининг класс коллектив отдел гувернантка-час сервис компания персонал народ'.split())


def forms_of_noun(w):
    """род, одушевлённость, 6 форм ед., 6 форм мн."""
    if w in FIXED or not re.search('[а-яё]', w):
        return 'n', 0, [w] * 6, [], True
    if w in HAND:
        g, a, sg, pl = HAND[w]
        return g, a, sg.split(), pl.split(), False
    if '-' in w and not M.word_is_known(w):
        head, tail = w.rsplit('-', 1)
        got = forms_of_noun(tail)
        if got is None:
            return None
        g, a, sg, pl, fx = got
        return g, a, [f'{head}-{x}' for x in sg], [f'{head}-{x}' for x in pl], fx
    p = noun_parse(w)
    if p is None:
        return guess(w)
    g = G.get(p.tag.gender or '', 'p' if p.tag.number == 'plur' else 'm')
    anim = 1 if 'anim' in p.tag else 0
    if 'Fixd' in p.tag:
        return g, anim, [w] * 6, [], True

    def line(number):
        out = []
        for c in CASES:
            want = {number, c}
            if p.tag.POS != 'NOUN':
                want |= {'inan'} if c == 'accs' and (number == 'plur' or g == 'm') else set()
                if number == 'sing':
                    want.add({'m': 'masc', 'f': 'femn', 'n': 'neut'}[g])
            f = None
            if c == 'loct' and number == 'sing':
                f = p.inflect({number, 'loc2'})
            f = f or p.inflect(want)
            if f is None and c == 'accs':
                f = p.inflect({number, 'gent' if anim else 'nomn'})
            if f is None:
                return []
            out.append(f.word)
        return out
    if p.tag.number == 'plur' or 'Pltm' in p.tag:
        # так и написали — во множественном: единственное не нужно
        return 'p', anim, [], line('plur'), False
    sg, pl = line('sing'), line('plur')
    if 'Sgtm' in p.tag:
        pl = []
    return g, anim, sg, pl, False


def adj_forms(w, g, anim, plural_only):
    ps = [p for p in M.parse(w) if p.tag.POS in ('ADJF', 'PRTF') and 'nomn' in p.tag]
    if not ps:
        return None
    p = ps[0]

    def one(number, c):
        want = {number, c}
        if number == 'sing':
            want.add({'m': 'masc', 'f': 'femn', 'n': 'neut'}[g])
        if c == 'accs' and (number == 'plur' or g == 'm'):
            f = p.inflect({number, 'gent' if anim else 'nomn'} | ({'masc'} if number == 'sing' else set()))
        else:
            f = p.inflect(want)
        return f.word if f else None
    sg = [] if plural_only else [one('sing', c) for c in CASES]
    pl = [one('plur', c) for c in CASES]
    return None if None in sg or None in pl else (sg, pl)


# стоят перед существительным и не склоняются: «жд билеты», «usb кабель», «онлайн курс»
BEFORE = set('мед жд ж/д usb hdmi гугл яндекс онлайн офлайн видео фото аудио смарт веб vip спа авиа 3d it айти hr smm seo мини медиа аудио эко фитнес бизнес рок поп'.split())


def build(entry):
    ws = entry.split()
    # главное слово — первое, что читается существительным и стоит не перед существительным как прилагательное
    head = None
    for i, w in enumerate(ws):
        if w in BEFORE and i + 1 < len(ws) and re.search('[а-яё]', ws[i + 1]) and any('nomn' in p.tag for p in M.parse(ws[i + 1])):
            continue
        # «зубной врач», «трудовая книжка»: само по себе — предмет, перед существительным — прилагательное
        if w in ('зубной', 'трудовая', 'малая', 'малой', 'мелкая') and i + 1 < len(ws) and any('nomn' in p.tag and p.tag.POS == 'NOUN' for p in M.parse(ws[i + 1])):
            continue
        if w in FIXED or w in HAND or not re.search('[а-яё]', w):
            head = i
            break
        isadj = any(p.tag.POS in ('ADJF', 'PRTF') and 'nomn' in p.tag for p in M.parse(w))
        nxt = i + 1 < len(ws)
        if isadj and nxt:
            n = ws[i + 1]
            if n in HAND or (n not in FIXED and any('nomn' in p.tag and p.tag.POS in ('NOUN', 'ADJF', 'PRTF') for p in M.parse(n))):
                continue
            if n in FIXED:
                continue
        head = i
        break
    if head is None:
        return None
    got = forms_of_noun(ws[head])
    if got is None:
        return None
    g, anim, sg, pl, fixed = got
    words = []
    for w in ws[:head]:
        a = ([w] * 6, [w] * 6) if w in BEFORE else adj_forms(w, 'm' if g == 'p' else g, anim, g == 'p')
        if a is None:
            return None
        words.append(a)
    words.append((sg, pl))
    words += [([w] * 6, [w] * 6) for w in ws[head + 1:]]
    if fixed:
        pl = []
    out_sg = [w[0] for w in words] if sg else None
    out_pl = [w[1] for w in words] if (pl and all(w[1] for w in words)) else None
    return g, anim, out_sg, out_pl, head


entries = {}   # (формы) → данные
order = []
bad = []
alive = []
classes = []
for line in open(os.path.join(HERE, '../nouns.txt'), encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    cls, words = line.split(': ', 1)
    if cls not in classes:
        classes.append(cls)
    for e in words.split(','):
        raw = e.strip()
        if not raw:
            continue
        low = raw.lower()
        r = build(low)
        if r is None:
            bad.append(f'{cls}: {raw}')
            continue
        g, anim, sg, pl, head = r
        # «монстера», «тиндер»: слова нет в словаре — «ё» в нём придумана
        for i, w in enumerate(low.split()):
            if 'ё' not in w and not M.word_is_known(w):
                for line in (sg, pl):
                    if line:
                        line[i] = [f.replace('ё', 'е') for f in line[i]]
        hw = low.split()[head]
        if (cls in ALIVE or hw in ('репетитор', 'няня', 'тренер')) and hw not in NOT_ALIVE and not all(x == hw for x in ((sg or pl)[head])):
            was = (sg[head][3] if sg else '', pl[head][3] if pl else '')
            anim = 1
            # только там, где винительный стоял как у вещи: «бигль» → «бигля», а «дядю» и «котяру» не трогаем
            for line, on in ((sg, g != 'f'), (pl, True)):
                if line and on and line[head][3] == line[head][0]:
                    for w in line[:head + 1]:
                        w[3] = w[1]
            if was != (sg[head][3] if sg else '', pl[head][3] if pl else ''):
                alive.append(raw)
        if anim and cls not in LIVE and hw not in ('репетитор', 'няня', 'тренер'):
            anim = 0
            for w in (sg or []) if g != 'f' else []:
                w[3] = w[0]
            for w in pl or []:
                w[3] = w[0]
        n = len(low.split())
        names = cls == 'имя'
        up = lambda s: s[:1].upper() + s[1:]
        table = []
        for i in range(n):
            f = (sg[i] if sg else [''] * 6) + (pl[i] if pl else [''] * 6)
            table.append(tuple(up(x) if names and x else x for x in f))
        key = tuple(table)
        if key in entries:
            if cls not in entries[key]['classes']:
                entries[key]['classes'].append(cls)
        else:
            entries[key] = {'classes': [cls], 'g': g, 'anim': anim, 'head': head, 'raw': raw}
            order.append(key)

# «тарелка» и «тарелки» — один предмет: множественное уходит, если у единственного те же классы и те же формы
bypl = {}
for key in order:
    if all(k[0] for k in key):
        bypl.setdefault(tuple(k[6:] for k in key), []).append(key)
drop = set()
for key in order:
    if not all(k[0] for k in key):
        for other in bypl.get(tuple(k[6:] for k in key), []):
            mine = [c for c in entries[key]['classes'] if c not in entries[other]['classes']]
            entries[key]['classes'] = mine
            if not mine:
                drop.add(key)
order = [k for k in order if k not in drop]

paradigms = {}
def packed(forms):
    full = [f for f in forms if f]
    if len(set(full)) == 1 and len(full) == 12:
        return full[0], None
    stem = os.path.commonprefix(full)
    par = tuple('-' if not f else f[len(stem):] for f in forms)
    n = paradigms.setdefault(par, len(paradigms))
    return stem, n

rows = []
for key in order:
    d = entries[key]
    ws = []
    for forms in key:
        stem, n = packed(forms)
        ws.append(stem if n is None else f'{stem}~{n}')
    rows.append((' '.join(ws), d))
D36 = '0123456789abcdefghijklmnopqrstuvwxyz'
b36 = lambda n: D36[n] if n < 36 else b36(n // 36) + D36[n % 36]
text = ';'.join(f"{re.sub(r'~(\d+)', lambda m: '~' + b36(int(m.group(1))), w)}:{d['g'].upper() if d['anim'] else d['g']}{d['head']}{','.join(b36(classes.index(c)) for c in d['classes'])}" for w, d in rows)
par = '|'.join(','.join(p) for p in paradigms)
out = f"""// СГЕНЕРИРОВАНО research/27-breakdown/batch13/tools/nouns.py из nouns.txt — руками не править.
/** классы предметов по номерам */
export const NOUN_CLASSES = {json.dumps(' '.join(classes), ensure_ascii=False)}
/** наборы окончаний: 6 падежей ед. числа, 6 — множественного; «-» — такой формы нет */
export const NOUN_ENDINGS = {json.dumps(par, ensure_ascii=False)}
/** «основа~набор»: род (М — одушевлённый) и какое слово главное, потом номера классов */
export const NOUN_WORDS = {json.dumps(text, ensure_ascii=False)}
"""
open(os.path.join(ROOT, 'lib/ai/agents/nouns-pack.ts'), 'w', encoding='utf-8').write(out)
print('классов', len(classes), 'предметов', len(rows), 'наборов', len(paradigms), 'байт', len(out.encode()), 'не разобрано', len(bad))
print('\n'.join(bad[:80]))
print('живые по классу:', ', '.join(alive))
if '--dump' in sys.argv:
    with open(sys.argv[sys.argv.index('--dump') + 1], 'w', encoding='utf-8') as f:
        for key in order:
            d = entries[key]
            sg = [' '.join(k[i] for k in key) for i in range(6)] if all(k[0] for k in key) else []
            pl = [' '.join(k[i] for k in key) for i in range(6, 12)] if all(k[6] for k in key) else []
            f.write(f"{d['g']}{d['anim']} {'/'.join(d['classes'])}\t{', '.join(sg)}\t{', '.join(pl)}\n")
