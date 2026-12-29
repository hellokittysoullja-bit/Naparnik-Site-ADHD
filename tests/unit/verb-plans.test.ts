import { describe, expect, it } from 'vitest'
import { simpleFiner, simplePlan } from '@/lib/simple-plan'
import { SIMPLE_PLANS, anyPlan, readable, simpleKind } from '@/lib/verb-plans'

/**
 * Планы без нейросети и без сети (№164): правила шагов те же, что у базы, а глагол не путает дела. Сомневаемся — общий план,
 * а не чужой: «набрать мышцы» не должно предлагать «нажать на звонок»
 */
const ALL = Object.entries(SIMPLE_PLANS)

describe('шаги простых планов — по правилам базы', () => {
  it('от 3 до 8 шагов, у каждого минуты, без точки, тире, рода и повторов', () => {
    for (const [kind, plan] of ALL) {
      expect(plan.length, kind).toBeGreaterThanOrEqual(3)
      expect(plan.length, kind).toBeLessThanOrEqual(8)
      expect(new Set(plan.map(([t]) => t)).size, kind).toBe(plan.length)
      for (const [text, minutes] of plan) {
        expect(text, kind).toMatch(/^[А-ЯЁ]/)
        expect(text, `${kind}: ${text}`).not.toMatch(/[.!—–]|\(а\)|\bты\b/)
        expect(text.length, `${kind}: ${text}`).toBeLessThanOrEqual(70)
        expect(minutes, `${kind}: ${text}`).toBeGreaterThanOrEqual(1)
        expect(minutes, `${kind}: ${text}`).toBeLessThanOrEqual(60)
        // дело ведёт глагол в неопределённой форме: «Открыть…», «За час до начала проверить…»
        expect(text.split(/[\s,:]+/).some((w) => /(ть|ться|ти|тись|чь)$/.test(w)), `${kind}: ${text}`).toBe(true)
      }
      // начать легко: первый шаг простого плана не длиннее 10 минут
      expect(plan[0][1], kind).toBeLessThanOrEqual(10)
    }
  })
})

const GOLDEN: Record<string, string> = {
  'Купить билеты в Казань': 'buy', 'Надо срочно купить подарок сестре': 'buy', 'Закупиться к празднику': 'buy', 'Заказать линзы': 'buy',
  'Оплатить квитанцию за свет': 'pay', 'Погасить кредит': 'pay', 'Внести предоплату': 'pay', 'Перевести деньги брату': 'pay',
  'Позвонить арендодателю': 'call', 'Дозвониться до поликлиники': 'call', 'Созвониться с клиентом': 'call', 'Набрать маме': 'call',
  'Написать преподавателю': 'message', 'Ответить на письма': 'message', 'Поздравить тётю': 'message', 'Перенести встречу': 'message', 'Напомнить Диме про деньги': 'message',
  'Поговорить с начальником о повышении': 'talk', 'Помириться с братом': 'talk', 'Отказать заказчику': 'talk',
  'Записаться на маникюр': 'signup', 'Сделать прививку': 'signup', 'Сдать анализы': 'signup', 'Забронировать столик': 'signup',
  'Оформить визу': 'papers', 'Получить справку из вуза': 'papers', 'Подать заявление на вычет': 'papers', 'Восстановить паспорт': 'papers', 'Открыть счёт в банке': 'papers', 'Взять кредит': 'papers',
  'Сходить в банк': 'go', 'Забрать посылку': 'go', 'Отвезти кота к ветеринару': 'go', 'Вернуть книги в библиотеку': 'go', 'Поехать в МФЦ': 'go',
  'Поехать на море': 'trip', 'Съездить в Питер': 'trip',
  'Написать эссе по литературе': 'write', 'Сделать доклад': 'write', 'Подготовить презентацию': 'write', 'Дописать вторую главу': 'write', 'Диплом': 'write', 'Начать писать диплом': 'write',
  'Выучить билеты': 'learn', 'Подготовиться к экзамену по праву': 'learn', 'Сдать сессию': 'learn', 'Начать учить английский': 'learn',
  'Научиться играть на гитаре': 'skill',
  'Прочитать главу': 'read', 'Досмотреть курс': 'read', 'Посмотреть лекцию': 'read',
  'Помыть окна': 'clean', 'Убраться на балконе': 'clean', 'Навести порядок в шкафу': 'clean', 'Постирать шторы': 'clean',
  'Разобрать антресоль': 'sort', 'Рассортировать фотографии': 'sort', 'Расхламить кладовку': 'sort',
  'Приготовить лазанью': 'cook', 'Сварить борщ': 'cook', 'Закрыть огурцы': 'cook',
  'Починить велосипед': 'fix', 'Отремонтировать стул': 'fix',
  'Скачать приложение банка': 'app', 'Обновить драйвер': 'app',
  'Собрать шкаф': 'setup', 'Повесить полку': 'setup', 'Настроить роутер': 'setup',
  'Нарисовать открытку': 'make', 'Сделать макет': 'make', 'Связать шарф': 'make',
  'Собрать документы': 'gather', 'Собрать чемодан': 'gather',
  'Найти репетитора': 'search', 'Искать работу': 'search',
  'Выбрать ноутбук': 'choose', 'Определиться с темой': 'choose',
  'Разобраться с налогами': 'sortout', 'Решить вопрос с соседями': 'sortout',
  'Решить задачи по физике': 'homework', 'Сделать домашку': 'homework', 'Сделать лабу': 'homework',
  'Составить бюджет на месяц': 'plan', 'Посчитать расходы': 'count',
  'Отметить день рождения': 'event', 'Организовать встречу выпускников': 'event',
  'Проверить почту': 'check', 'Отправить отчёт': 'send', 'Распечатать билеты': 'send',
  'Отменить подписку': 'cancel', 'Закончить проект': 'finish', 'Подготовиться к поездке': 'prepare',
  'Наладить режим сна': 'habit', 'Начать бегать': 'habit', 'Меньше сидеть в телефоне': 'quit', 'Перестать грызть ногти': 'quit',
  'Не забыть позвонить бабушке': 'remember', 'Погулять в парке': 'rest', 'Сделать зарядку': 'sport', 'Посадить помидоры': 'plant',
  'Проверить зрение': 'doctor', 'Вылечить зуб': 'doctor', 'Достать мясо из морозилки': 'tiny',
  // глагол тот же, а дело другое: честный общий план лучше чужого
  'Набрать мышечную массу': 'general', 'Поставить спектакль': 'general', 'Открыть кофейню': 'general', 'Взять собаку из приюта': 'general', 'Провести интернет': 'general', 'Закончить отношения': 'general', 'Перекантоваться у друзей': 'general',
}

describe('глагол узнаёт дело, а не созвучие', () => {
  it.each(Object.entries(GOLDEN))('%s → %s', (task, kind) => {
    expect(simpleKind(task)).toBe(kind)
  })
  it('регистр, «ё», знаки и вводные слова ничего не меняют', () => {
    for (const [task, kind] of Object.entries(GOLDEN).filter(([, k]) => k !== 'general'))
      for (const said of [task.toUpperCase(), `${task}!!!`, `  ${task.replace(/ё/g, 'е')} `, `надо ${task.toLowerCase()}`, `мне срочно нужно ${task.toLowerCase()}`]) expect(simpleKind(said), said).toBe(kind)
  })
})

describe('план есть у любого дела, а опасное и пустое — не «сделай сам»', () => {
  it('понятное дело всегда получает шаги с минутами', () => {
    for (const task of [...Object.keys(GOLDEN), 'Курсовая', 'to do list', 'Собрать дирижабль из спичек', 'Полюбить себя', 'сделать презу до пт']) {
      const p = simplePlan(task)
      expect(p?.steps.length, task).toBeGreaterThanOrEqual(3)
      expect(p?.minutes.length, task).toBe(p?.steps.length)
    }
  })
  it('набор букв — не дело: кот просит написать словами', () => {
    for (const task of ['фывапролд', 'Hh', 'ggg hhh', '...', '123', 'ъъъ', 'ббб', '🙂']) {
      expect(readable(task), task).toBe(false)
      expect(simplePlan(task), task).toBeNull()
    }
  })
  it('ток, газ, высота, лекарства: только через мастера или врача, даже если слово незнакомо', () => {
    for (const task of ['Поменять розетку', 'Зашаманить проводку на кухне', 'Перекинуть кабель через щиток', 'Подключить газовую плиту', 'Починить газовый котёл', 'Залезть на крышу и поправить антенну', 'Разобрать микроволновку', 'Починить бойлер', 'Повесить люстру', 'Прочистить дымоход', 'Удвоить дозу таблеток', 'Снять швы самому']) {
      const p = simplePlan(task)
      expect(p, task).not.toBeNull()
      expect(p!.steps.join(' '), task).toMatch(/мастер|электрик|газов|служб|врач|специалист|сервис|аптек|трубочист|альпинист|поликлиник/i)
      // и «Ещё мельче» руками тоже не предлагает
      expect(simpleFiner(task, 30), task).toBeNull()
    }
  })
  it('рядом с током и газом безопасное остаётся обычным делом', () => {
    for (const [task, kind] of [['Купить провод', 'buy'], ['Оплатить газ', 'pay'], ['Позвонить электрику', 'call'], ['Записать показания за электричество', 'general']] as const) {
      expect(simpleKind(task), task).toBe(kind)
      expect(simplePlan(task)!.steps.length, task).toBeGreaterThanOrEqual(3)
    }
    expect(simplePlan('Купить провод')!.steps).toEqual(SIMPLE_PLANS.buy.map(([t]) => t))
  })
})

describe('«Ещё мельче» без нейросети', () => {
  const BOX = SIMPLE_PLANS.box.map(([t]) => t)
  it('большой шаг дробится всегда: по глаголу, а незнакомый — по пять минут; маленький — честное «не вышло»', () => {
    expect(simpleFiner('Написать введение', 30)?.steps).toEqual(SIMPLE_PLANS.write.map(([t]) => t))
    expect(simpleFiner('Перекантоваться', 40)?.steps).toEqual(BOX)
    // свой шаг без минут и без сети: человек просит мельче — значит, для него он большой
    expect(simpleFiner('Написать введение', undefined)?.steps).toEqual(SIMPLE_PLANS.write.map(([t]) => t))
    for (const [step, minutes] of [['Написать введение', 5], ['Открыть переписку', undefined], ['Не забыть позвонить', 30]] as const) expect(simpleFiner(step, minutes), `${step} ${minutes}`).toBeNull()
  })
  it('шаг простого плана не возвращает тот же план по кругу', () => {
    for (const [kind, plan] of ALL)
      for (const [text, minutes] of plan) {
        const finer = simpleFiner(text, minutes)
        if (!finer) continue
        expect(finer.steps, `${kind}: ${text}`).toEqual(BOX)
        expect(finer.steps, text).not.toContain(text)
      }
  })
  it('глагол шага не путается с похожим: «связаться» не вяжут, «приготовить тетрадь» не варят', () => {
    const steps: Record<string, string> = {
      'Связаться с психологом для записи на приём': 'message', 'Связать шапку': 'make', 'Приготовить тетрадь': 'prepare', 'Приготовить материалы и место': 'prepare', 'Приготовить картошку': 'cook', 'Приготовить что-нибудь вкусное': 'cook',
      'Устроить спокойное место для занятий': 'general', 'Устроить праздник': 'event', 'Повторить движение несколько раз': 'general', 'Повторить билеты': 'learn', 'Установить финансовые цели': 'general', 'Установить полку': 'setup',
      'Открыть приложение магазина и найти спальник': 'tiny', 'Открыть свой магазин': 'papers', 'Оформить праздничный стол': 'make', 'Оформить заказ': 'buy', 'Оформить вычет': 'papers', 'Получить подтверждение об отправке': 'general', 'Получить справку': 'papers', 'Получить посылку': 'go',
      'Вынести мусор': 'clean', 'Вынести животных из террариума': 'general', 'Анализировать свои ошибки': 'general', 'Потренироваться в презентации': 'general', 'Потренироваться дома': 'sport',
    }
    for (const [step, kind] of Object.entries(steps)) expect(simpleKind(step), step).toBe(kind)
  })
  it('anyPlan не отдаёт общий объект: правка шагов не портит следующий план', () => {
    anyPlan('Купить хлеб')[0].text = 'испорчено'
    expect(anyPlan('Купить хлеб')[0].text).not.toBe('испорчено')
  })
})
