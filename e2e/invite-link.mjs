// Ссылка-приглашение: папа отправляет ссылку, мама открывает её, придумывает ник — и они на связи.
// Запуск как e2e/family.mjs (локальный сервер + preview).
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const URL = process.env.URL ?? 'http://localhost:4173/'
const fails = []
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) fails.push(what) }
const run = Date.now() % 100000
const A = 'papa' + run, B = 'mama' + run, C = 'syn' + run
const b = await chromium.launch()

async function open(url) {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }) })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => console.log('ERR', e.message))
  await p.goto(url)
  await p.click('text=Сначала посмотреть на примере')
  await p.click('text=Позже: пока без ИИ')
  await p.click('.nv.me')
  await p.click('.menu >> text=Настройки')
  return p
}
async function nick(p, n) {
  await p.fill('#acc-nick', n)
  await p.click('#account >> text=Создать')
  await p.waitForSelector('text=Ваш ник')
}

const pa = await open(URL); await nick(pa, A)
check(await pa.isVisible('text=Отправить ссылку-приглашение'), 'После ника видна кнопка ссылки-приглашения')
await pa.click('text=Отправить ссылку-приглашение')
const link = await pa.inputValue('input[aria-label="Ссылка-приглашение"]')
check(link.includes('invite=') && link.includes('from=' + A), 'Ссылка получена: ' + link.slice(0, 60))

const pb = await open(link)
check(await pb.isVisible(`text=@${A}`), 'Мама видит, кто её пригласил')
await nick(pb, B)
await pb.waitForTimeout(800)
check(await pb.isVisible(`text=На связи`), 'У мамы «На связи»')
const people = await pb.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).people.map((x) => x.login))
check(people.includes(A), 'Папа добавлен в «Люди» мамы')

await pa.click('#account >> text=Обновить'); await pa.waitForTimeout(800)
check(await pa.isVisible('#account >> text=На связи'), 'У папы «На связи»')

// Приглашение по нику из настроек
const pc = await open(URL); await nick(pc, C)
await pa.fill('input[aria-label="Ник человека"]', C)
await pa.click('#account >> button:has-text("Пригласить")')
await pc.waitForTimeout(500); await pc.click('#account >> text=Обновить'); await pc.waitForTimeout(800)
check(await pc.isVisible('#account >> text=Вас приглашают'), 'Сын видит приглашение по нику')
await pc.click('#account >> button:has-text("Принять")'); await pc.waitForTimeout(800)
check(await pc.isVisible('#account >> text=На связи'), 'Сын на связи')

await b.close()
if (fails.length) { console.log('ПРОВАЛ:', fails.length); process.exit(1) }
console.log('Всё прошло')
