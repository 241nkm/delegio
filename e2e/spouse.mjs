// Супруги на двух телефонах. Муж уже записал «Айгуль» в «Люди» без ника, приглашает ссылкой; жена входит по ссылке.
// Поручения туда и обратно, переписка в чате дела в обе стороны.
// Запуск: сервер локально (в delegio-server: npx wrangler dev --local), затем
// VITE_API=http://localhost:8787 npx vite build --base=/ && npx vite preview --port 4173 --base=/ & node e2e/spouse.mjs
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const URL = process.env.URL ?? 'http://localhost:4173/'
async function phone(b, name, url = URL) {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  const p = await ctx.newPage()
  p.on('pageerror', e => console.log(name, 'ERR', e.message))
  await p.goto(url)
  await p.click('text=Нажмите и скажите')
  await p.fill('#onb-name', name)
  await p.click('text=Лучше напишу текстом')
  await p.keyboard.press('Escape')
  await p.waitForTimeout(500)
  if (await p.locator('text=Позже: пока без ИИ').count()) await p.click('text=Позже: пока без ИИ')
  await p.waitForTimeout(500)
  return p
}
const dump = p => p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')))
const text = async p => (await p.locator('body').innerText())

const b = await chromium.launch()
const run = Date.now() % 100000
const H = 'alex' + run, W = 'aigul' + run
const fails = []; const check = (ok, w) => { console.log(`${ok ? '✓' : '✗'} ${w}`); if (!ok) fails.push(w) }
const skipKey = async p => { if (await p.locator('text=Позже: пока без ИИ').count()) await p.click('text=Позже: пока без ИИ') }
const say = async (p, s) => { await p.goto(URL); await p.waitForTimeout(700); await skipKey(p); await p.click('[aria-label="Новое дело"]'); await p.fill('#cmd', s); await p.keyboard.press('Enter'); await p.waitForTimeout(1500) }
const settings = async p => { await p.goto(URL); await skipKey(p); await p.click('.nv.me'); await p.click('.menu >> text=Настройки'); await p.waitForSelector('#account') }
const sync = async p => { await settings(p); await p.click('#account >> text=Обновить'); await p.waitForTimeout(1500) }

const ph = await phone(b, 'Алексей')
// Айгуль уже в «Людях», без ника
await ph.evaluate(() => { const d = JSON.parse(localStorage.getItem('delegio:v1')); d.people.push({ id: 'p-aigul', name: 'Айгуль', role: 'жена', spaceId: d.spaces[0].id, channel: 'whatsapp', autonomy: 1, formal: false, consent: { status: 'none' }, facts: [], promises: [], skills: [], color: '#888' }); localStorage.setItem('delegio:v1', JSON.stringify(d)) })
await settings(ph)
await ph.fill('#acc-nick', H); await ph.click('#account >> text=Создать'); await ph.waitForSelector('text=Ваш ник')
await ph.click('text=Отправить ссылку-приглашение'); await ph.waitForTimeout(1500)
const link = await ph.locator('input[aria-label="Ссылка-приглашение"]').inputValue()

// Жена открывает ссылку: сразу экран «Вас пригласил»
const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
const pw = await ctx.newPage(); pw.on('pageerror', e => console.log('W ERR', e.message))
await pw.goto(link)
await pw.waitForTimeout(800)
check(await pw.locator(`text=Вас пригласил @${H}`).count() > 0, 'Жена по ссылке сразу видит «Вас пригласил» с полем ника')
await pw.fill('#onb-name', 'Айгуль'); await pw.fill('#onb-nick', W); await pw.click('text=Присоединиться')
await pw.waitForTimeout(2500)
await skipKey(pw)
let dw = await dump(pw)
check(dw.people.some(p => p.login === H && p.name === 'Алексей'), 'У жены муж в «Людях» с ником')

await sync(ph)
let dh = await dump(ph)
const aig = dh.people.filter(p => p.name === 'Айгуль')
check(aig.length === 1 && aig[0].login === W, `У мужа старая «Айгуль» связана с ником, без двойника (${JSON.stringify(aig.map(p => p.login))})`)

// Муж → жена
await say(ph, 'Айгуль, купи хлеб завтра')
await ph.waitForTimeout(2500)
dh = await dump(ph)
const bread = dh.tasks.find(t => /хлеб/i.test(t.title))
check(bread?.assigneeId === aig[0].id && bread?.share?.role === 'owner', `Поручение «хлеб» назначено Айгуль и отправлено в её приложение (${JSON.stringify(bread?.share)})`)
check(!dh.messages.some(m => m.taskId === bread?.id && m.from === 'assistant' && !m.handed), 'Мужу не предлагают пересылать поручение в WhatsApp')
await sync(pw)
dw = await dump(pw)
const wb = dw.tasks.find(t => t.id === bread?.id)
check(wb?.share?.role === 'assignee', 'У жены появилось дело «хлеб»')

// Жена → муж
await say(pw, 'Алексей, забери детей из школы сегодня в 17:00')
await pw.waitForTimeout(2500)
dw = await dump(pw)
const kids = dw.tasks.find(t => /дет/i.test(t.title))
check(kids?.share?.role === 'owner', `Поручение жены «дети» ушло мужу (${JSON.stringify(kids?.share)})`)
await sync(ph)
dh = await dump(ph)
check(dh.tasks.some(t => t.id === kids?.id && t.share?.role === 'assignee'), 'У мужа появилось дело «дети»')

// Чат: муж пишет по делу «хлеб»
await ph.goto(URL); await ph.evaluate(() => 0)
const openChat = async (p, title) => {
  await p.goto(URL); await p.waitForTimeout(600); await skipKey(p)
  await p.locator(`text=${title}`).first().click(); await p.waitForTimeout(600)
}
await openChat(ph, 'хлеб')
await ph.locator('.schat-inp').fill('Возьми чёрный, пожалуйста')
await ph.keyboard.press('Enter'); await ph.waitForTimeout(1500)
await sync(pw)
dw = await dump(pw)
check(dw.messages.some(m => m.taskId === bread?.id && m.from === 'them' && /чёрный/.test(m.text)), 'Сообщение мужа пришло жене в чат дела')
await openChat(pw, 'хлеб')
check(await pw.locator('text=Переписка с Алексей').count() + await pw.locator('text=Переписка с Алексеем').count() > 0, 'У жены в деле есть переписка с мужем')
check(await pw.locator('text=/Айгуль!/').count() > 0, 'Жена видит текст поручения от мужа')
await pw.locator('.schat-inp').fill('Хорошо, куплю после работы')
await pw.keyboard.press('Enter'); await pw.waitForTimeout(1500)
await sync(ph)
dh = await dump(ph)
check(dh.messages.some(m => m.taskId === bread?.id && m.from === 'them' && /после работы/.test(m.text)), 'Ответ жены пришёл мужу в чат дела')
// Жена отмечает «Готово», муж видит на приёмке
await pw.goto(URL); await pw.waitForTimeout(500); await pw.locator('text=хлеб').first().click(); await pw.waitForTimeout(400)
await pw.getByRole('button', { name: 'Готово' }).first().click(); await pw.waitForTimeout(1500)
await sync(ph); dh = await dump(ph)
check(dh.tasks.find(t => t.id === bread?.id)?.status === 'review', 'Жена нажала «Готово» — у мужа дело на приёмке')
console.log(fails.length ? `\nНЕ ПРОШЛО: ${fails.length}` : '\nВСЁ ПРОШЛО')
await b.close()
if (fails.length) process.exit(1)
