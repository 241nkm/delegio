// Скорость плана на подменённом DeepSeek: каркас на экране за ~1 с, этапы параллельно, карта без долгого пустого экрана.
// Ответы сервиса подменены с задержками, похожими на настоящие: каркас 0,9 с, этап 2,5 с, весь план одним ответом 15 с.
// Запуск: npx vite build --base=/ && npx vite preview --port 4173 --base=/ & node e2e/ai-speed.mjs
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const URL = process.env.URL ?? 'http://localhost:4173/'
const fails = []; const check = (ok, w) => { console.log(`${ok ? '✓' : '✗'} ${w}`); if (!ok) fails.push(w) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const skeleton = { title: 'Кофейня у дома', short: 'Кофейня', phases: [{ name: 'Место и деньги', goal: 'Найдено помещение' }, { name: 'Оборудование', goal: 'Куплено и привезено' }, { name: 'Запуск', goal: 'Первые гости' }], typicalDays: [90, 150] }
const phase = (n) => ({ steps: [{ title: `Сравнить 3 варианта для этапа ${n}: цена, срок, гарантия`, days: 3, who: 'ai', out: 'таблица вариантов' }, { title: `Выбрать лучший вариант этапа ${n} и оплатить`, days: 2, who: 'me' }] })
const full = { title: 'Кофейня', phases: ['Место', 'Запуск'], steps: [{ title: 'Найти помещение 40 м² у метро', phase: 0, days: 14, who: 'me' }, { title: 'Составить меню на 12 позиций', phase: 1, days: 2, who: 'ai', out: 'меню' }] }
const calls = []

async function mock(ctx) {
  await ctx.route('https://api.deepseek.com/**', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[]}', headers: { 'access-control-allow-origin': '*' } })
    const body = JSON.parse(req.postData() || '{}')
    const sys = body.messages?.[0]?.content ?? ''
    const user = body.messages?.[1]?.content ?? ''
    let out, ms
    if (/Прорабатываешь этап (\d)/.test(user)) { out = phase(Number(user.match(/Прорабатываешь этап (\d)/)[1])); ms = 2500 }
    else if (/КАРКАС/.test(sys)) { out = skeleton; ms = 900 }
    else if (/уточняющих вопросов/.test(sys)) { out = { questions: [{ text: 'Какой формат кофейни?', hint: 'От этого зависит площадь', options: ['С собой', 'С посадкой'] }] }; ms = 700 }
    else if (/редактор планов/.test(sys)) { out = { fixes: [] }; ms = 600 }
    else if (/Формат:/.test(sys)) { out = full; ms = 15000 }
    else if (/надиктовал дело/.test(sys)) { out = { scale: 'project', delegate: false, deadline: true }; ms = 600 }
    else { out = { sphere: 'work', importance: 2, say: 'ok', help_title: 'Помощь', items: [], steps: ['Шаг один', 'Шаг два'] }; ms = 800 }
    calls.push({ at: Date.now(), kind: /этап/.test(user) ? 'phase' : /КАРКАС/.test(sys) ? 'skeleton' : /Формат:/.test(sys) ? 'single' : 'other' })
    await sleep(ms)
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }) })
  })
}

async function phone(b) {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  await mock(ctx)
  const p = await ctx.newPage()
  p.on('pageerror', (e) => console.log('ERR', e.message))
  await p.goto(URL)
  await p.click('text=Нажмите и скажите')
  await p.fill('#onb-name', 'Тест')
  await p.click('text=Лучше напишу текстом')
  await p.keyboard.press('Escape')
  await p.waitForTimeout(400)
  await p.evaluate(() => localStorage.setItem('delegio:cloud', JSON.stringify({ provider: 'deepseek', key: 'sk-test-0000000000000000000000000000', model: 'deepseek-flash', base: '', heavyOnly: false })))
  await p.goto(URL)
  await p.waitForTimeout(600)
  return p
}

async function goal(p, pickSecond) {
  await p.click('[aria-label="Новое дело"]')
  await p.fill('#cmd', 'Открыть кофейню у дома')
  await p.waitForTimeout(1800)
  const split = p.locator('text=/Разложить на (карту|шаги)/').first()
  await split.click()
  await p.waitForSelector('text=Какой формат кофейни?', { timeout: 10000 })
  await p.waitForTimeout(pickSecond ? 300 : 4000)
  await p.click(`.chip >> nth=${pickSecond ? 1 : 0}`)
  const t0 = Date.now()
  // Вопрос про срок (если есть): «Скажите, как реально» или первый вариант
  for (let i = 0; i < 3; i++) {
    if (await p.locator('text=Дорожная карта').count()) break
    if (await p.locator('.chip').count() && await p.locator('.qnum').count()) { await p.click('.chip >> nth=0'); await p.waitForTimeout(100) }
    else break
  }
  let skel = 0
  for (let i = 0; i < 400; i++) {
    if (!skel && await p.locator('text=/Каркас готов/').count()) { skel = Date.now() - t0; await sleep(1200); await p.screenshot({ path: '/tmp/ai-speed-build.png' }) }
    if (await p.locator('text=Дорожная карта').count()) break
    await sleep(50)
  }
  return { skel, map: Date.now() - t0 }
}

const b = await chromium.launch()
const p = await phone(b)
const slow = await goal(p, true)
console.log(`Ответ не совпал с догадкой: каркас на экране ${slow.skel} мс, карта ${slow.map} мс`)
check(slow.map < 6000, `Карта за ${slow.map} мс (прежний способ на тех же задержках ≈ 15 000 мс)`)
check(slow.skel > 0 && slow.skel < 2500, `Каркас виден через ${slow.skel} мс`)
// По очереди три этапа заняли бы 0,9 + 3 × 2,5 ≈ 8,4 с, по два — 5,9 с; одновременно — 3,4 с
check(slow.map < 4500, 'Этапы прорабатываются одновременно')
check(!calls.some((c) => c.kind === 'single'), 'Прежний долгий запрос не понадобился')
await p.screenshot({ path: '/tmp/ai-speed-map.png' })

const p2 = await phone(b)
const fast = await goal(p2, false)
console.log(`Ответ совпал с догадкой: карта ${fast.map} мс`)
check(fast.map < 1500, `План готов к последнему нажатию: карта за ${fast.map} мс`)

// Проверка ИИ в Настройках открывается
await p2.goto(URL); await p2.waitForTimeout(500)
await p2.click('.nv.me'); await p2.click('.menu >> text=Настройки')
await p2.click('text=Проверить скорость и качество ИИ')
check(await p2.locator('text=Быстрая · 10 дел').count() > 0, 'В Настройках есть «Проверить скорость и качество ИИ»')
await b.close()
console.log(fails.length ? `ПРОВАЛ: ${fails.length}` : 'Все проверки прошли')
process.exit(fails.length ? 1 : 0)
