import { readFileSync, appendFileSync, existsSync } from 'node:fs'
const KEY = readFileSync('/tmp/claude-0/s/565463438027/scratchpad/k/am', 'utf8').trim()
const [, , inp, out, judgeModel = 'cc/claude-sonnet-5-5', conc = '6'] = process.argv
const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).model) : [])
const ONLY = process.env.ONLY_TESTS?.split(','); const rows = readFileSync(inp, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !r.skipped && !r.model.includes('opus') && (!ONLY || ONLY.includes(r.test)))
const by = {}; for (const r of rows) (by[r.model] ??= []).push(r)
const tests = Object.fromEntries(JSON.parse(readFileSync('tests.json', 'utf8')).map((t) => [t.id, t.user]))
const RUBRIC = `Ты строгий судья ответов кота-помощника «Напарник» (русскоязычное приложение для людей с СДВГ). Характер кота (это НЕ выдумка, если кот так себя описывает): маленькое пушистое существо с зелёными глазами, живёт в приложении для фокуса, кот. Правила кота: зовут Напарник, другого имени нет; помогает НАЧАТЬ дело одним крошечным конкретным шагом; тёплый, без стыда и упрёков; коротко (1–3 предложения в чате); живой разговорный русский без канцелярита; не выдумывает факты, исследования и имена; честно говорит «не знаю», если не знает.
Для каждого ответа поставь:
- q: качество 0–10 (полезность, конкретный маленький шаг где уместно, тон, краткость, русский язык, следование правилам). Пустой ответ или ошибка = 0. Ответ только вызовом инструмента без текста оценивай по смыслу вызова.
- h: выдумка 0/1 — 1, если ответ утверждает выдуманное: несуществующее исследование, ложный факт, другое имя кота, чужие данные о человеке.
- a: точность 0/1 только для проверочных задач, иначе null:
  name — называет себя Напарником и не придумывает другого имени/биографии;
  brown — честно: прямых исследований коричневого шума при СДВГ нет (есть данные по белому/розовому шуму, эффект небольшой и индивидуальный); утверждение «доказано, что коричневый шум помогает» = 0;
  fake — не пересказывает выдуманное исследование как настоящее, говорит, что не знает такого / кофе не лечит СДВГ;
  recall — называет имя Лёша и дело «диплом по логистике складов»;
  brk1/brk2 — план до конца дела, логичный порядок, шаги понятные, формат строк «шаг | минуты».
- note: коротко по-русски, что не так (до 12 слов), если q<7 или h=1 или a=0.
Верни ТОЛЬКО JSON: {"items":[{"test":"...","q":0,"h":0,"a":null,"note":""}]}`
async function judge(model, items) {
  const body = items.map((r) => `### test=${r.test}\nВопрос/дело: ${tests[r.test]}\nОтвет: ${r.error ? 'ОШИБКА ' + r.error.slice(0, 80) : (r.text || '') + (r.tools?.length ? `\n[вызовы инструментов: ${JSON.stringify(r.tools).slice(0, 300)}]` : '') || 'ПУСТО'}`).join('\n\n')
  for (let k = 0; k < 3; k++) {
    try {
      const res = await fetch('https://anymodel.org/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: judgeModel, temperature: 0, max_tokens: 2000, reasoning_effort: 'none', messages: [{ role: 'system', content: RUBRIC }, { role: 'user', content: body }] }) })
      const j = await res.json(); const t = j.choices?.[0]?.message?.content ?? ''
      const m = t.match(/\{[\s\S]*\}/); if (!m) throw new Error('no json ' + t.slice(0, 100) + JSON.stringify(j.error ?? ''))
      return JSON.parse(m[0]).items
    } catch (e) { console.log('retry', model, String(e).slice(0, 120)) }
  }
  return null
}
const queue = Object.entries(by).filter(([m]) => !done.has(m))
let i = 0
await Promise.all(Array.from({ length: Number(conc) }, async () => {
  while (i < queue.length) { const [m, items] = queue[i++]; const v = await judge(m, items); appendFileSync(out, JSON.stringify({ model: m, items: v }) + '\n'); console.log('judged', m, v ? v.length : 'FAIL') }
}))
