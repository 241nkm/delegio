// Проверка на экране телефона (iPhone 13 и Pixel 7): ввод в полях не теряет фокус, перенос срока,
// сообщение исполнителю, новое дело через большую кнопку, свайп «готово».
// Запуск: npm run build && npx vite preview --port 4173 & node e2e/mobile.mjs
import { createRequire } from 'node:module'

// Playwright берётся из установленного в системе (в проект не добавлен, чтобы не утяжелять сборку)
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const URL = process.env.URL ?? 'http://localhost:4173/'
const fails = []
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) fails.push(what) }

async function typeKeepsFocus(p, selector, text, what) {
  await p.fill(selector, '')
  await p.click(selector)
  let lost = 0
  for (const ch of text) {
    await p.keyboard.type(ch)
    await p.waitForTimeout(30)
    if (!(await p.evaluate((sel) => document.activeElement === document.querySelector(sel), selector))) lost++
  }
  check(lost === 0, `${what}: фокус не уходит после каждой буквы (потерь: ${lost})`)
  check((await p.inputValue(selector)) === text, `${what}: введено целиком`)
}

for (const name of ['iPhone 13', 'Pixel 7']) {
  console.log(`\n${name}`)
  const b = await chromium.launch()
  const ctx = await b.newContext({ ...devices[name], locale: 'ru-RU' })
  await ctx.addInitScript(() => { delete window.webkitSpeechRecognition; delete window.SpeechRecognition; window.open = () => null })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(URL)
  await p.click('text=Сначала посмотреть на примере')

  // Своё дело: заметка, шаг, перенос срока
  await p.locator('.rrow', { hasText: 'Подписать договор' }).click()
  await p.click('text=Подробнее: шаги, критерий, история')
  await typeKeepsFocus(p, '#t-notes', 'Позвонить юристу 2025', 'Заметка')
  await typeKeepsFocus(p, 'input[aria-label="Новый шаг"]', 'Скан 12 страниц', 'Новый шаг')
  await p.locator('.fix button', { hasText: 'На завтра' }).click()
  const toast = await p.locator('.toast').innerText()
  check(/кольцо получит знак/.test(toast), `После переноса понятно, что будет: «${toast.trim()}»`)
  await p.goBack()

  // Дело у исполнителя: написать ему
  await p.click('.nv >> nth=0')
  await p.locator('.rrow', { hasText: 'Отчёт за ноябрь' }).click()
  await typeKeepsFocus(p, '#t-msg', 'Как успехи? 2 вопроса', 'Сообщение исполнителю')
  await p.click('form:has(#t-msg) button[type=submit]')
  const sent = await p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).messages.some((m) => m.text === 'Как успехи? 2 вопроса'))
  check(sent, 'Сообщение исполнителю записано и привязано к делу')
  check(await p.locator('.stage-track').isVisible(), 'В поручении видно, где мяч: Отправлено → В работе → Сдано → Принято')
  const told = await p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).tasks.find((t) => t.title.includes('Отчёт за ноябрь'))?.status)
  check(told !== 'done', `Сообщение исполнителю не делает дело готовым (статус: ${told})`)
  const said = p.locator('.stage-box button', { hasText: 'Говорит: готово' })
  if (told === 'review' || await said.count()) {
    if (told !== 'review') await said.click()
    check(await p.locator('button', { hasText: 'Принять' }).first().isVisible(), 'После «готово» от исполнителя дело ждёт вашей приёмки')
    await p.screenshot({ path: `/tmp/shots3/${name.replace(/ /g, '')}-review.png` })
    await p.getByRole('dialog').locator('button', { hasText: /^Принять$/ }).click()
    const acc = await p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).tasks.find((t) => t.title.includes('Отчёт за ноябрь'))?.status)
    check(acc === 'done', `Зелёная галочка только после приёмки (статус: ${acc})`)
  } else check(false, 'Есть кнопка «Говорит: готово»')
  await p.goBack()

  // Новое дело большой кнопкой
  await p.click('.big-mic')
  await typeKeepsFocus(p, '#cmd', 'Маша, английский к пятнице', 'Новое дело')
  check(await p.locator('.compose .send').isVisible(), 'Видно, как ассистент понял фразу, и кнопку подтверждения')
  await p.click('.compose .send')
  check(await p.locator('.rrow', { hasText: 'английский' }).count() > 0, 'Новое дело появилось в списке')

  // Свайп вправо — готово
  const row = p.locator('.srow:not(.lproj-row) .rrow', { hasText: 'английский' }).first()
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(200)
  const box = await row.boundingBox()
  await p.mouse.move(box.x + 30, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 3 })
  await p.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 6 })
  await p.mouse.up()
  await p.waitForTimeout(300)
  const swiped = await p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).tasks.find((t) => /английский/i.test(t.title))?.status)
  check(swiped === 'done', `Свайп вправо отмечает дело готовым (статус: ${swiped})`)

  // Большая цель: карта плана правится целиком
  await p.click('.nv >> nth=0')
  await p.click('.big-mic')
  await p.fill('#cmd', 'Хочу открыть кофейню')
  await p.click('.compose .send')
  for (let i = 0; i < 12 && !(await p.locator('.map-h').count()); i++) {
    const chip = p.locator('.chips .chip').first()
    if (await chip.count()) await chip.click()
    else break
    await p.waitForTimeout(250)
  }
  await p.waitForSelector('.phase-inp')
  await p.waitForTimeout(3500)
  await typeKeepsFocus(p, '.phase-inp', 'Подготовка', 'Название этапа')
  await p.locator('.step .owner').first().click()
  check(await p.locator('.pop').isVisible(), 'Исполнитель выбирается из списка людей')
  await p.fill('.pop-add .inp', 'Руслан')
  await p.click('.pop-add button')
  await p.locator('.step .mid').first().click()
  await p.locator('.step .more .inp').first().fill('Найти помещение 60 м²')
  await p.locator('.link', { hasText: '+ Добавить шаг' }).first().click()
  await p.keyboard.press('Control+A')
  await p.keyboard.type('Купить кофемашину')
  await p.click('text=Запустить план')
  await p.waitForTimeout(400)
  const plan = await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('delegio:v1'))
    const g = d.goals.at(-1)
    const ts = d.tasks.filter((t) => t.goalId === g.id)
    const room = ts.find((t) => t.title === 'Найти помещение 60 м²')
    return { phase: g.phases[0], who: d.people.find((x) => x.id === room?.assigneeId)?.name, own: ts.some((t) => t.title === 'Купить кофемашину' && t.phase === g.phases[0]) }
  })
  check(plan.phase === 'Подготовка', `Этап переименован: ${plan.phase}`)
  check(plan.who === 'Руслан', `Шаг переименован и поручен новому человеку: ${plan.who}`)
  check(plan.own, 'Свой шаг добавлен в этап')

  // Пульт: дела по зонам, первое дело видно на первом экране, спокойные свёрнуты по людям
  await p.click('.nv >> nth=0')
  await p.evaluate(() => window.scrollTo(0, 0))
  const zones = await p.locator('.zone .zh').allInnerTexts()
  check(zones.some((z) => /Ваш ход/i.test(z)) && zones.some((z) => /Идёт само/i.test(z)), `Зоны пульта на месте: ${zones.map((z) => z.split('\n')[0]).join(', ')}`)
  const firstRow = await p.locator('.zone .rrow').first().boundingBox()
  const vh = p.viewportSize().height
  check(firstRow && firstRow.y + firstRow.height < vh - 90, `Первое дело видно без прокрутки (низ строки ${Math.round(firstRow?.y + firstRow?.height)} из ${vh} px)`)
  const groups = await p.locator('.grow-btn').count()
  check(groups > 0, `«Идёт само» свёрнуто в строки по людям: ${groups}`)
  await p.locator('.grow-btn').first().click()
  check(await p.locator('.gitems .rrow').count() > 0, 'Строка человека раскрывается в его дела')
  const zoneRows = await p.$$eval('.zone.z-you .zcard > .srow, .zone.z-stuck .zcard > .srow, .zone.z-stuck .zcard > .lproj', (xs) => xs.length)
  check(zoneRows <= 6, `В зонах «Ваш ход» и «Застряло» не больше 3 строк каждая (строк: ${zoneRows})`)
  await p.screenshot({ path: `/tmp/shots3/${name.replace(/ /g, '')}-pult.png` })

  check(errors.length === 0, `Без ошибок на странице ${errors.join('; ')}`)
  await b.close()
}

// Голос: после фразы микрофон выключается сам, даже если браузер не завершает распознавание
{
  console.log('\nГолос')
  const b = await chromium.launch()
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  await ctx.addInitScript(() => {
    window.__mic = { live: 0 }
    // Распознавание, которое само никогда не заканчивается: так ведут себя некоторые телефоны
    class Stuck {
      start() { window.__mic.live++; window.__rec = this }
      stop() { window.__mic.live = Math.max(0, window.__mic.live - 1); window.__mic.stopped = true }
      abort() { window.__mic.live = Math.max(0, window.__mic.live - 1); window.__mic.aborted = true }
    }
    window.SpeechRecognition = Stuck
    window.open = () => null
  })
  const p = await ctx.newPage()
  await p.goto(URL)
  await p.click('text=Сначала посмотреть на примере')
  await p.click('.big-mic')
  check(await p.locator('.listening').isVisible(), 'Большая кнопка включает микрофон')
  await p.evaluate(() => { const r = window.__rec; const res = [Object.assign([{ transcript: 'позвонить в банк завтра' }], { isFinal: true })]; r.onresult({ results: res }) })
  await p.waitForTimeout(300)
  check(!(await p.locator('.listening').count()), 'После фразы «Слушаю» пропадает')
  check(await p.evaluate(() => window.__mic.live === 0), 'После фразы микрофон выключен')
  await p.click('.compose .send')
  // Начал слушать и замолчал: через 8 секунд микрофон выключается сам
  await p.click('.big-mic')
  await p.waitForTimeout(8600)
  check(!(await p.locator('.listening').count()) && await p.evaluate(() => window.__mic.live === 0), 'Тишина: микрофон выключается сам через 8 секунд')
  // Закрыл лист во время записи
  await p.click('.compose button[aria-label="Закрыть"]')
  await p.click('.big-mic')
  await p.click('.compose button[aria-label="Закрыть"]')
  check(await p.evaluate(() => window.__mic.live === 0), 'Закрыл лист: микрофон выключен')
  await b.close()
}

console.log(fails.length ? `\nНе прошло: ${fails.length}` : '\nВсё прошло')
process.exit(fails.length ? 1 : 0)
