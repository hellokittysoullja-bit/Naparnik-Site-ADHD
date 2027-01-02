#!/usr/bin/env python3
"""
Проверочный набор, который не зависит от того, что база уже знает (02.01): «как / хочу / надо / пора …» + действие и слова за ним.
Первый набор собирали по глаголам из словаря базы, и целые семьи дел («жить …», «стать …», «не …», «боюсь …») в него не попали.

    python wishes.py выход.tsv текст1.txt текст2.txt …      # фраза<TAB>сколько раз<TAB>1, годится для tools/run.mts

Нужен pymorphy3. Сами тексты в репозиторий не кладём: это чужие слова.
"""
import collections, re, sys
import pymorphy3

PREP = set('в на с к по для о об от из за у до под над про со ко во без при через из-за из-под'.split())
SKIP = set('бы же ли уже еще просто наконец срочно быстро сегодня завтра опять снова свой свою свое свои своего своей своих своим своими своему мне себе мой мою мое мои моей моего хоть тоже там тут и правильно лучше всего самой самому вообще реально можно'.split())
STOP = set('и а но или что чтобы как если когда который которая которые где то так ну вот да нет я ты он она мы вы они кто чем чего кому потому поэтому только даже был была было были будет есть будут то того тем'.split())
NOT_DEED = set('быть мочь хотеть являться казаться оказаться значить стоить считаться бывать происходить случиться находиться существовать иметься зависеть состоять означать называться появиться начаться закончиться длиться хватать нравиться понравиться хотеться приходиться прийтись следовать смочь удаться получиться видеть увидеть слышать услышать выглядеть надоесть сказать знать понять поверить есть говорить иметь представить уметь'.split())
ASKS = re.compile(
    r'(?<![а-яё-])(?:как|хочу|надо|нужно|пора|хочется|собираюсь|планирую|решила|решил|мечтаю|не могу|помогите|сложно|трудно|боюсь)'
    r'(?: (?:мне|бы|уже|все-таки|правильно|быстро|самой|самому|можно|лучше|очень|просто|еще|срочно|наконец|быстрее|легко))*'
    r' ((?:не )?[а-яё]{2,}(?:ться|тись|чься|ть|ти|чь)(?![а-яё-]))((?: [а-яё-]+){0,6})'
)


def phrases(line):
    for m in ASKS.finditer(line.lower().replace('ё', 'е')):
        out, prep, n = [], False, 0
        yield m[1]
        for w in m[2].split():
            if w in PREP:
                if prep:
                    break
                prep = True
                out.append(w)
            elif w in STOP:
                break
            elif w not in SKIP:
                out.append(w)
                n += 1
                yield ' '.join([m[1], *out])
                if n == 3:
                    break


if __name__ == '__main__':
    count = collections.Counter()
    for path in sys.argv[2:]:
        for line in open(path, encoding='utf8', errors='ignore'):
            count.update(phrases(line))
    morph, seen = pymorphy3.MorphAnalyzer(), {}

    def look(w):
        if w not in seen:
            p = morph.parse(w)
            seen[w] = (p[0].tag.POS, p[0].normal_form, p[0].tag.case, any('INFN' in x.tag and x.score > 0.4 for x in p))
        return seen[w]

    with open(sys.argv[1], 'w', encoding='utf8') as out:
        for phrase, n in count.most_common():
            if n < 9:
                break
            ws = phrase.split(' ')
            verb = look(ws[1 if ws[0] == 'не' else 0])
            last = look(ws[-1])
            if not verb[3] or verb[1] in NOT_DEED:
                continue
            if len(ws) > (2 if ws[0] == 'не' else 1):
                if ws[-1] in PREP or last[0] not in ('NOUN', 'ADVB', 'COMP', 'INFN', 'ADJF', 'ADJS'):
                    continue
                if last[0] in ('ADJF', 'ADJS') and last[2] != 'ablt':
                    continue
            out.write(f'{phrase}\t{n}\t1\n')
