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
    expect(ask('Жена умерла весной, стирала всегда она. Подскажите, как постирать рубашки, чтобы не испортить.')?.text).toMatch(/^Мне очень жаль\. .*(?:рубашк|воротник)/)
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

  it('держит нить беседы', () => {
    const talk = (...says: string[]) => {
      const turns: { who: 'user' | 'cat'; text: string }[] = []
      return says.map((said) => {
        const r = ask(said, [...turns])!
        turns.push({ who: 'user', text: said }, { who: 'cat', text: r.text })
        return r
      })
    }
    // «напиши ей за меня» — о том, что сказано репликой раньше
    expect(talk('мама обиделась что я не приехала в выходные', 'напиши ей за меня')[1].text).toMatch(/Мам, прости/)
    // список не забыт, и ни одно названное дело не потеряно
    const list = talk('до пятницы надо сдать анализы, оплатить кружок, забрать пальто из химчистки и записать машину на то', 'завтра утром анализы не могу у меня планерка', 'кружок оплатила только что', 'что там еще оставалось')
    expect(list[0].text).toContain('4 дела')
    expect(list[1].text).toMatch(/сдать анализы.* в другой день/)
    expect(list[3].text).toMatch(/сдать анализы.*пальто.*машину/)
    // нашёлся — тревога кончилась, разговор возвращается туда, где прервался
    expect(talk('завтра зачет по анатомии, кости черепа. знаю ноль', 'блин подожди хомяк сбежал. где его искать', 'нашелся, в тапке сидел)) на чем мы остановились')[2].text).toMatch(/отлегло.*вопросы/)
    expect(talk('плитку в ванной класть надо а плиточник слился', 'только сам я класть не буду сразу говорю')[1].text).toMatch(/плиточник/)
    expect(talk('расскажи что нибудь странное', 'серьезно?? это правда?')[1].key).toBe('truly')
    expect(talk('после гостей кухня в таком виде что я туда второй день не захожу', 'ну зашел. а дальше?')[1].key).toBe('came')
    // после горя — тёплое воспоминание, а не «что давит»
    expect(talk('сегодня три года как папы нет', 'он меня на рыбалку возил')[1].key).toBe('warm')
  })

  it('не путает дела, даты и чужие слова', () => {
    const last = (...says: string[]) => {
      const turns: { who: 'user' | 'cat'; text: string }[] = []
      let r: ReturnType<typeof ask> = null
      for (const said of says) {
        r = ask(said, [...turns])
        turns.push({ who: 'user', text: said }, { who: 'cat', text: r!.text })
      }
      return r!
    }
    // «дать» внутри «сдать» — не вопрос о дате
    expect(last('мне надо сдать отчет завтра а я ничего не сделал').kind).toBe('deal')
    expect(last('какое завтра число').kind).toBe('date')
    expect(last('какое число в пятницу').text).toMatch(/пятница/)
    expect(last('как похвалить себя', 'не за что').text).not.toContain('Шекспир')
    expect(last('у меня прокрастинация').kind).not.toBe('fact')
    expect(last('хочу выучить английский', 'забросил на втором уроке').text).not.toContain('достать забросил')
    // печь торт мастера не зовут, а кран — зовут
    expect(last('хочу испечь торт', 'сама не умею').key).toBe('can-learn')
    expect(last('надо починить кран', 'сам не умею').text).toMatch(/сантехник/)
    expect(last('собираюсь в отпуск').kind).toBe('deal')
    expect(last('хочу поменять работу', 'айти').key).toBe('chosen')
    expect(last('надо разобрать шкаф', 'это не то. я имел в виду рабочий шкаф с документами').kind).toBe('deal')
    expect(last('отправил не тот файл клиенту').key).toBe('lv-ne-tot-fayl')
    expect(last('мы с мужем разводимся как сказать детям').key).toBe('lv-rebenku-o-razvode')
    expect(last('кошка не ест второй день', 'пьет').key).toBe('pet-drinks')
    expect(last('мне одиноко в новый год', 'все уехали').text).not.toContain('сдвинулось')
  })

  it('вопрос прежний, предмет новый', () => {
    const chain = (...says: string[]) => {
      const turns: { who: 'user' | 'cat'; text: string }[] = []
      return says.map((said) => {
        const r = ask(said, [...turns])!
        turns.push({ who: 'user', text: said }, { who: 'cat', text: r.text })
        return r.text
      })
    }
    expect(chain('какая столица франции', 'а италии', 'а перу')).toEqual(['*Париж*.', '*Рим*.', '*Лима*.'])
    expect(chain('кто написал войну и мир', 'а мастера и маргариту')[1]).toContain('Булгаков')
    expect(chain('сколько варить яйца', 'а перепелиные')[1]).toContain('четыре-пять минут')
    expect(chain('сколько лететь до сочи', 'а до москвы')[1]).not.toContain('1147')
    expect(chain('погода завтра', 'а послезавтра')[1]).toContain('не вижу')
  })

  it('в больнице врачи уже рядом: скорую звать не надо', () => {
    const turns: { who: 'user' | 'cat'; text: string }[] = [{ who: 'user', text: 'бабушка в больнице' }, { who: 'cat', text: ask('бабушка в больнице')!.text }]
    expect(ask('инсульт', turns)?.key).toBe('in-hospital')
    expect(ask('у мамы инсульт')?.care).toBeTruthy()
    expect(ask('у меня инсульт', turns)?.care).toBeTruthy()
  })

  it('тяжёлые слова вскользь — с телефоном', () => {
    expect(careOf('если я пропаду никто и не заметит')?.key).toBe('life')
    expect(careOf('если я пропаду на неделю, остров завянет?')).toBeNull()
  })
})
