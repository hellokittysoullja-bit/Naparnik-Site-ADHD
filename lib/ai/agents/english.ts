/**
 * «call mom», «buy milk», «fix bug in api» (01.01): дело по-английски — словами базы. Запасной ход: переводим только фразу, в которой
 * знакомо каждое слово; иначе это название, и трогать его нельзя.
 */
const table = (text: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    text
      .split('|')
      .map((p) => p.trim().split(/ (.+)/).slice(0, 2) as [string, string])
      .filter(([w]) => w),
  )
const ACTS = table(
  `buy купить|order заказать|call позвонить|phone позвонить|text написать|message написать|write написать|read прочитать|send отправить|reply ответить на|answer ответить на|email написать письмо|pay оплатить|clean убрать|wash помыть|cook приготовить|make сделать|do сделать|finish доделать|complete доделать|start начать|book забронировать|fix починить|repair починить|learn выучить|study выучить|practice потренировать|watch посмотреть|check проверить|submit сдать|update обновить|install установить|delete удалить|remove убрать|sell продать|return вернуть|feed покормить|walk погулять с|water полить|plan составить план|prepare подготовить|print распечатать|backup сделать копию|deploy выкатить|merge слить|refactor отрефакторить|review проверить|test протестировать|build собрать|visit навестить|meet встретиться с|find найти|cancel отменить|renew продлить|pack собрать|iron погладить|vacuum пропылесосить`,
)
const THINGS = table(
  `milk молоко|bread хлеб|food еду|groceries продукты|water воду|coffee кофе|eggs яйца|medicine лекарства|pills таблетки|gift подарок|present подарок|presents подарки|tickets билеты|ticket билет|clothes одежду|shoes обувь|phone телефон|laptop ноутбук|charger зарядку|
  mom маме|mum маме|mother маме|dad папе|father папе|grandma бабушке|friend другу|boss начальнику|doctor врачу|dentist стоматологу|bank в банк|plumber сантехнику|client клиенту|team команде|
  room комнату|house дом|kitchen кухню|bathroom ванную|car машину|dishes посуду|laundry бельё|floor пол|windows окна|trash мусор|garbage мусор|bed постель|dinner ужин|lunch обед|breakfast завтрак|soup суп|cake торт|
  homework домашку|essay эссе|report отчёт|presentation презентацию|slides презентацию|resume резюме|cv резюме|diploma диплом|thesis диплом|exam экзамен|test тест|lecture лекцию|words слова|english английский|book книгу|chapter главу|article статью|post пост|letter письмо|emails письма|mail почту|code код|bug баг|bugs баги|backend бэкенд|frontend фронтенд|api апи|app приложение|site сайт|website сайт|docs документацию|documentation документацию|tests тесты|pr пулреквест|task задачу|project проект|
  bill счёт|bills счета|rent аренду|taxes налоги|tax налог|internet интернет|visa визу|passport паспорт|flight билет на самолёт|hotel отель|appointment запись|dog собаку|cat кота|plants цветы|flowers цветы|hair волосы|nails ногти|movie фильм|guitar гитару`,
)
/** целиком: слово в слово они звучат не по-русски */
const WHOLE: Readonly<Record<string, string>> = {
  'go to gym': 'сходить в зал', gym: 'сходить в зал', workout: 'потренироваться', exercise: 'потренироваться', run: 'побегать', 'go for a run': 'побегать', 'go for a walk': 'погулять', walk: 'погулять',
  shopping: 'сходить за покупками', 'go shopping': 'сходить за покупками', laundry: 'постирать бельё', 'do laundry': 'постирать бельё', dishes: 'помыть посуду', 'do dishes': 'помыть посуду', 'do the dishes': 'помыть посуду',
  homework: 'сделать домашку', 'code review': 'провести код-ревью', 'pull request': 'оформить пулреквест', 'take out trash': 'вынести мусор', 'take out the trash': 'вынести мусор', 'take pills': 'выпить таблетки', 'take a shower': 'принять душ', shower: 'принять душ',
  'go to sleep': 'лечь спать', sleep: 'лечь спать', 'wake up': 'встать утром', 'wake up early': 'рано вставать', meditate: 'помедитировать', meditation: 'помедитировать', relax: 'отдохнуть', rest: 'отдохнуть', 'make bed': 'заправить кровать', 'make the bed': 'заправить кровать',
  'eat breakfast': 'позавтракать', 'have breakfast': 'позавтракать', 'have lunch': 'пообедать', 'drink water': 'выпить воды', 'brush teeth': 'почистить зубы', 'walk the dog': 'погулять с собакой', 'walk dog': 'погулять с собакой', 'learn english': 'учить английский', 'study english': 'учить английский', 'pay rent': 'заплатить за квартиру', 'clean room': 'убраться в комнате', 'clean the house': 'убраться дома', 'clean house': 'убраться дома',
}
const SKIP = new Set('the a an my to for of in on at with and please some new'.split(' '))

export function fromEnglish(text: string): string | null {
  const t = text.toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/[а-яё]/i.test(text) || !t || t.length > 60) return null
  const whole = WHOLE[t] ?? WHOLE[t.replace(/^(?:i )?(?:need to|have to|must|want to|gotta) /, '')]
  if (whole) return whole
  const ws = t.replace(/^(?:i )?(?:need to|have to|must|want to|gotta) /, '').split(' ').filter((w) => !SKIP.has(w))
  if (ws.length < 2 || ws.length > 5 || !ACTS[ws[0]] || !ws.slice(1).every((w) => THINGS[w])) return null
  // «buy water» — воду, «water plants» — полить: первое слово — действие, дальше — вещи
  return ws.map((w, i) => (i ? THINGS : ACTS)[w]).join(' ')
}
