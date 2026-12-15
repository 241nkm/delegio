// Семья на двух телефонах: ник, приглашение, поручение уходит в приложение Сони, «Готово», приёмка, «Не успеваю».
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
// Запуск: сервер локально (в delegio-server: npx wrangler dev --local), затем
// VITE_API=http://localhost:8787 npx vite build --base=/ && npx vite preview --port 4173 --base=/ & node e2e/family.mjs
const URL = process.env.URL ?? 'http://localhost:4173/'
const fails = []
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) fails.push(what) }
const run = Date.now() % 100000
const A = 'papa' + run, B = 'sonya' + run
const b = await chromium.launch()

async function phone(nick) {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => console.log(nick, 'ERR', e.message))
  await p.goto(URL)
  await p.click('text=Сначала посмотреть на примере')
  await p.click('text=Позже: пока без ИИ')
  await p.click('.nv.me')
  await p.click('.menu >> text=Настройки')
  await p.fill('#acc-nick', nick)
  await p.click('#account >> text=Создать')
  await p.waitForSelector('text=Ваш ник')
  return p
}
const dump = async (p) => p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')))

const pa = await phone(A)
const pb = await phone(B)
check(true, 'Оба завели ник')

// Папа: в «Людях» открывает Соню, вписывает её ник и приглашает
await pa.locator('.sheet-head button, .in .back').first().click().catch(() => {})
await pa.goto(URL)
await pa.click('.nv[aria-label="Люди"]')
await pa.locator('text=Соня').first().click()
await pa.locator('text=Профиль').first().click()
await pa.fill('#p-login', B)
await pa.click('text=Пригласить в приложение')
await pa.waitForSelector('text=Приглашение отправлено')
check(true, 'Папа отправил приглашение Соне')

// Соня принимает в настройках
await pb.click('#account >> text=Обновить')
await pb.waitForSelector('#account >> text=Вас приглашают', { timeout: 10000 })
await pb.click('#account >> text=Принять')
await pb.waitForSelector('#account >> text=На связи')
check(true, 'Соня приняла приглашение')

// У папы связь видна, открытые дела Сони уходят к ней
await pa.waitForSelector('text=На связи: поручения уходят', { timeout: 25000 })
check(true, 'Папа видит «На связи»')
await pa.waitForTimeout(1500)
const da = await dump(pa)
const sonyaId = da.people.find((x) => x.name === 'Соня').id
const shared = da.tasks.filter((t) => t.assigneeId === sonyaId && t.share)
check(shared.length > 0, `Поручения Соне отправлены в её приложение: ${shared.length}`)

await pb.click('#account >> text=Обновить')
await pb.waitForTimeout(1500)
let db = await dump(pb)
const mine = db.tasks.filter((t) => t.share?.role === 'assignee')
check(mine.length === shared.length, `У Сони появились дела от папы: ${mine.length}`)
const one = mine[0]
console.log('  дело:', one?.title)

// Соня отмечает «Готово» в карточке дела
await pb.evaluate((id) => { history.replaceState(null, '', '/') ; window.__open = id }, one.id)
await pb.goto(URL)
await pb.locator('.strip .scell', { hasText: '' }).first().waitFor()
// Открываем дело через список «Все дела»
await pb.click('.nv.me'); await pb.click('.menu >> text=Все дела')
await pb.locator(`text=${one.title}`).first().click()
await pb.waitForSelector('text=Поручил')
await pb.click('.sheet >> button:has-text("Готово")')
await pb.waitForTimeout(1500)
db = await dump(pb)
check(db.tasks.find((t) => t.id === one.id).share.status === 'review', 'Сонино «Готово» ушло на приёмку')

// Папа получает «сдал», принимает
await pa.goto(URL)
await pa.waitForTimeout(2500)
let a2 = await dump(pa)
let at = a2.tasks.find((t) => t.id === one.id)
check(at.status === 'review' && at.decision?.kind === 'accept', `У папы дело на приёмке: ${at.status}, ${at.decision?.text}`)
await pa.click('.nv.me'); await pa.click('.menu >> text=Все дела')
await pa.locator('.seg button').nth(1).click()
await pa.locator(`text=${one.title}`).first().click()
await pa.waitForSelector('text=примите работу')
const acceptBtn = pa.locator('.sheet button', { hasText: /Принять/ }).first()
await acceptBtn.click()
await pa.waitForTimeout(1500)
a2 = await dump(pa)
check(a2.tasks.find((t) => t.id === one.id).status === 'done', 'Папа принял работу')

await pb.goto(URL)
await pb.waitForTimeout(2500)
db = await dump(pb)
check(db.tasks.find((t) => t.id === one.id).share.status === 'done', 'У Сони: работа принята')

// Не успеваю: второе дело
if (mine[1]) {
  await pb.click('.nv.me'); await pb.click('.menu >> text=Все дела')
  await pb.locator(`text=${mine[1].title}`).first().click()
  await pb.click('.sheet >> button:has-text("Не успеваю")')
  await pb.fill('.sheet input[placeholder^="Что мешает"]', 'Заболела, сделаю в субботу')
  await pb.click('.sheet >> button:has-text("Отправить")')
  await pb.waitForTimeout(1500)
  await pa.goto(URL)
  await pa.waitForTimeout(2500)
  a2 = await dump(pa)
  const t2 = a2.tasks.find((t) => t.id === mine[1].id)
  check(t2.decision?.kind === 'question' && /Заболела/.test(t2.decision.text), `Папа видит «не успевает»: ${t2.decision?.text}`)
}
await pa.screenshot({ path: '/tmp/papa.png' })
await pb.screenshot({ path: '/tmp/sonya.png' })
await b.close()
console.log(fails.length ? `\nПровалено: ${fails.length}` : '\nВсё прошло')
process.exit(fails.length ? 1 : 0)
