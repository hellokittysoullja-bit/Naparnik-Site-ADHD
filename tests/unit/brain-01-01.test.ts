import { describe, expect, it } from 'vitest'
import { careOf } from '@/lib/care'
import { talkReply } from '@/lib/brain/answer'
import { putIn } from '@/lib/put'
import { fromTranslit } from '@/lib/translit'

/** Чего кот не понял на двухстах тридцати незнакомых репликах (01.01): время в городах, общий счёт, латиница, «запиши в дела» */
const NOW = Date.parse('2026-12-31T14:20:00+03:00')
const ask = (said: string, turns: { who: 'user' | 'cat'; text: string }[] = []) => talkReply({ said, turns, now: NOW, tz: 180 })

describe('кот 01.01', () => {
  it('время в другом городе и перевод часов', () => {
    expect(ask('в москве 15 00 в токио сколько')?.text).toContain('21:00')
    expect(ask('сколько сейчас времени в токио')?.text).toContain('20:20')
  })

  it('счёт на компанию и дроби', () => {
    expect(ask('счет 3700 нас трое и чаевые 10 процентов. по сколько скинуться')?.text).toContain('1357')
    expect(ask('ужин вышел 5600, нас четверо, по сколько с человека')?.text).toContain('1400')
    expect(ask('сложить 1/3 и 1/4')?.text).toContain('7/12')
  })

  it('русские слова латиницей', () => {
    expect(fromTranslit('privet kak dela')).toBe('привет как дела')
    expect(fromTranslit('kupit hleb')).toBe('купить хлеб')
    expect(fromTranslit('vyuchit slova')).toBe('выучить слова')
    expect(fromTranslit('zapisatsa k vrachu')).toMatch(/^записать?ся к врачу$/)
    expect(ask('ne mogu nachat')?.key).not.toBe('lost')
    expect(careOf('ne hochu zhit')?.key).toBe('life')
    for (const s of ['i wanna die', 'hello how are you', 'focus mode', 'react native', 'ok google', 'python', 'notion', 'docker compose', 'submit form', 'figma', 'netflix', 'duolingo']) expect(fromTranslit(s), s).toBeNull()
  })

  it('«добавь в дела» кладёт в «Дела», а не объясняет', () => {
    expect(ask('добавь в дела купить лампочку и поменять резину')?.put).toEqual(['Купить лампочку', 'Поменять резину'])
    expect(ask('запиши купить хлеб')?.put).toEqual(['Купить хлеб'])
    expect(ask('купить корм, закинь в список')?.put).toEqual(['Купить корм'])
    for (const s of ['запиши меня к врачу', 'запиши что мне 30 лет', 'как добавить дело', 'добавь шаг в дело', 'положи телефон', 'поставь таймер на 15 минут', 'добавить дело можно?']) expect(putIn(s), s).toBeNull()
    // в боте «Дел» нет, и обещать нечего
    expect(talkReply({ said: 'добавь в дела купить хлеб', turns: [], now: NOW, tz: 180, where: { place: 'bot', calls: false } })?.put).toBeUndefined()
  })

  it('письма: прорабу, свекрови, обиженной маме, заказчику', () => {
    expect(ask('надо прорабу написать что завтра не приду, иду к врачу')?.text).toMatch(/Завтра \*не выйду\*: иду к врачу/)
    expect(ask('свекрови 60 надо поздравление в открытку. не слащавое она тетка с юмором')?.text).toContain('60 это возраст')
    expect(ask('мама обиделась что мы не приехали. как ей написать')?.text).toContain('Давай в субботу')
    expect(ask('как написать заказчику что готова только половина')?.text).toContain('Готова половина')
  })

  it('горе: на вопрос отвечает, а похожую карточку рядом не кладёт', () => {
    expect(ask('Жена умерла весной, стирала всегда она. Подскажите, как постирать рубашки, чтобы не испортить.')?.text).toMatch(/^Мне очень жаль\. .*рубашк/)
    expect(ask('кот умер. как сказать ребенку?')?.key).toBe('lv-rebenku-o-smerti')
    expect(ask('муж умер в марте. Как переоформить квартиру?')?.text).not.toMatch(/квитанц|пицц/)
  })

  it('начатый диплом продолжают, а не выбирают тему', () => {
    expect(ask('диплом через 9 дней а у меня введение и половина первой главы. помоги')?.text).not.toMatch(/выбрать тему/)
  })

  it('игра в слова и «похвали меня»', () => {
    expect(ask('давай в слова. арбуз')?.text).toMatch(/^Давай! \*З/)
    expect(ask('похвали меня я наконец выкинула сломанный стул')?.key).toMatch(/^feat/)
  })
})
