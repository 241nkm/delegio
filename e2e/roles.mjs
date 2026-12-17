// Роли: руководитель и бухгалтер на двух телефонах. Поручение без «Не смогу», «Попросить пересмотреть» с причиной,
// ответ автора «Оставить как есть»; просьба руководителю; чат с ассистентом в деле; настройки «ИИ в фоне» и «Вход и защита».
// Запуск как e2e/spouse.mjs (сервер wrangler dev --local на 8787, сборка с VITE_API).
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const URL = process.env.URL ?? 'http://localhost:4173/'
const b = await chromium.launch()
const run = Date.now() % 100000
const fails = []; const check = (ok, w) => { console.log(`${ok ? '✓' : '✗'} ${w}`); if (!ok) fails.push(w) }
const dump = p => p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')))
const skipKey = async p => { if (await p.locator('text=Позже: пока без ИИ').count()) await p.click('text=Позже: пока без ИИ') }
async function phone(name) {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  const p = await ctx.newPage(); p.on('pageerror', e => console.log(name, 'ERR', e.message))
  await p.goto(URL); await p.click('text=Нажмите и скажите'); await p.fill('#onb-name', name); await p.click('text=Лучше напишу текстом'); await p.keyboard.press('Escape'); await p.waitForTimeout(500); await skipKey(p); await p.waitForTimeout(300)
  return p
}
const settings = async p => { await p.goto(URL); await skipKey(p); await p.click('.nv.me'); await p.click('.menu >> text=Настройки'); await p.waitForSelector('#account') }
const sync = async p => { await settings(p); await p.click('#account >> text=Обновить'); await p.waitForTimeout(1500) }
const say = async (p, s) => { await p.goto(URL); await p.waitForTimeout(700); await skipKey(p); await p.click('[aria-label="Новое дело"]'); await p.fill('#cmd', s); await p.keyboard.press('Enter'); await p.waitForTimeout(1500) }
const openTask = async (p, title) => {
  await p.goto(URL); await p.waitForTimeout(600); await skipKey(p)
  const card = p.locator(`[aria-label="Открыть дело: ${title}"]`)
  if (await card.count()) await card.first().click(); else await p.locator(`text=${title.split(" ").slice(0, 2).join(" ")}`).first().click()
  await p.waitForTimeout(600)
}

const B = 'boss' + run, E = 'dina' + run
const pb = await phone('Руслан'); const pe = await phone('Дина')
await settings(pb); await pb.fill('#acc-nick', B); await pb.click('#account >> text=Создать'); await pb.waitForSelector('text=Ваш ник')
check(await pb.locator('#bg >> text=ИИ в фоне').count() > 0, 'В Настройках есть переключатель «ИИ в фоне»')
check(await pb.locator('#security >> text=Где вы вошли').count() > 0, 'В Настройках есть «Вход и защита» со списком устройств')
check(await pb.locator('#bg input.switch').isDisabled(), 'Без ключа ИИ переключатель неактивен и объясняет, почему')
await settings(pe); await pe.fill('#acc-nick', E); await pe.click('#account >> text=Создать'); await pe.waitForSelector('text=Ваш ник')
// Связь: у руководителя Дина — бухгалтер, у Дины Руслан — руководитель
await pb.evaluate(({ E }) => { const d = JSON.parse(localStorage.getItem('delegio:v1')); d.people.push({ id: 'p-dina', name: 'Дина', role: 'бухгалтер', login: E, spaceId: d.spaces[0].id, channel: 'whatsapp', autonomy: 1, formal: false, consent: { status: 'none' }, facts: [], promises: [], skills: [], color: '#888' }); localStorage.setItem('delegio:v1', JSON.stringify(d)) }, { E })
await pe.evaluate(({ B }) => { const d = JSON.parse(localStorage.getItem('delegio:v1')); d.people.push({ id: 'p-rus', name: 'Руслан', role: 'руководитель', login: B, spaceId: d.spaces[0].id, channel: 'whatsapp', autonomy: 1, formal: true, consent: { status: 'none' }, facts: [], promises: [], skills: [], color: '#888' }); localStorage.setItem('delegio:v1', JSON.stringify(d)) }, { B })
await settings(pb); await pb.fill('input[aria-label="Ник человека"]', E); await pb.click('#account >> text=Пригласить'); await pb.waitForTimeout(1200)
await settings(pe); await pe.click('#account >> text=Принять'); await pe.waitForTimeout(1500)
await sync(pb)

await say(pb, 'Дина, подготовь акт сверки к пятнице')
await pb.waitForTimeout(2000)
let db = await dump(pb)
const act = db.tasks.find(t => /акт/i.test(t.title))
check(act?.share?.role === 'owner' && act?.share?.kind === 'order', `Бухгалтеру ушло поручение (${JSON.stringify(act?.share?.kind)})`)
await sync(pe)
let de = await dump(pe)
check(de.tasks.find(t => t.id === act?.id)?.share?.kind === 'order', 'У Дины дело пришло как поручение')
// Карточка у Дины: нет «Не смогу», есть «Попросить пересмотреть»
await openTask(pe, act.title)
const body = await pe.locator('body').innerText()
check(/Попросить пересмотреть/.test(body) && !/Не смогу/.test(body), 'У поручения нет «Не смогу», есть «Попросить пересмотреть»')
await pe.click('text=Попросить пересмотреть'); await pe.click('text=Не успеваю к сроку'); await pe.click('text=Другой срок'); await pe.click('.note >> text=Отправить'); await pe.waitForTimeout(2000)
await sync(pb)
db = await dump(pb)
const a2 = db.tasks.find(t => t.id === act.id)
check(a2?.review?.reason === 'Не успеваю к сроку', `У руководителя просьба пересмотреть с причиной (${JSON.stringify(a2?.review)})`)
check(db.messages.some(m => m.taskId === act.id && /Прошу пересмотреть/.test(m.text)), 'Причина пришла в чат дела')
await openTask(pb, a2.title)
check(await pb.locator('text=просит пересмотреть').count() > 0, 'Руководитель видит карточку «просит пересмотреть»')
await pb.click('text=Оставить как есть'); await pb.fill('input[placeholder^="Почему важно"]', 'Нужно к пятнице для банка'); await pb.click('.fix >> text=Отправить'); await pb.waitForTimeout(2000)
await sync(pe)
de = await dump(pe)
const e2 = de.tasks.find(t => t.id === act.id)
check(e2?.review?.answer === 'kept', `Дина получила ответ «оставить как есть» (${JSON.stringify(e2?.review)})`)

// Дина → руководитель: просьба утвердить — «решение»
await say(pe, 'Руслан, утвердить счёт поставщику')
await pe.waitForTimeout(2000)
de = await dump(pe)
const ask = de.tasks.find(t => /сч[её]т/i.test(t.title))
check(ask?.share?.kind === 'decision', `Руководителю ушло «нужно ваше решение» (${ask?.share?.kind})`)
await sync(pb)
await openTask(pb, ask?.title)
check(await pb.locator('text=Утвердить').count() > 0 && await pb.locator('text=Не сейчас').count() > 0, 'У руководителя кнопки «Утвердить · Не сейчас»')

// Своё дело: чат с ассистентом
await say(pb, 'Купить подарок маме')
db = await dump(pb)
const gift = db.tasks.find(t => /подарок/i.test(t.title))
await openTask(pb, gift.title)
check(await pb.locator('text=Спросить ассистента').count() > 0, 'В своём деле есть вход «Спросить ассистента»')
await pb.click('text=Спросить ассистента'); await pb.fill('input[aria-label="Сообщение"]', 'Что подарить?'); await pb.keyboard.press('Enter'); await pb.waitForTimeout(1200)
check(await pb.locator('text=Подключите ключ ИИ').count() > 0, 'Без ключа ассистент честно отвечает, что нужен ключ (не молчит)')

console.log(fails.length ? `\nПровалено: ${fails.length}` : '\nВсё прошло')
await b.close()
process.exit(fails.length ? 1 : 0)
