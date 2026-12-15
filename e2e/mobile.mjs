// Проверка на экране телефона (iPhone 13 и Pixel 7): ввод в полях не теряет фокус, перенос срока,
// сообщение исполнителю, новое дело через большую кнопку, свайп «готово».
// Запуск: npm run build && npx vite preview --port 4173 & node e2e/mobile.mjs
import { createRequire } from 'node:module'

// Playwright берётся из установленного в системе (в проект не добавлен, чтобы не утяжелять сборку)
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const URL = process.env.URL ?? 'http://localhost:4173/'
const fails = []
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) fails.push(what) }

// Полный список дел: главный экран → кнопка «Все дела списком» в шапке
async function toList(p) {
  await p.click('.nv >> nth=0')
  if (!(await p.locator('.screen.pult').count())) await p.click('.ihead .ih-btn >> nth=1')
  await p.waitForSelector('.screen.pult')
}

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
  await p.click('text=Позже: пока без ИИ')

  // Главный экран: кольца сверху, лента записей, в конце «Вы всё посмотрели»
  const vh0 = p.viewportSize().height
  const strip = await p.locator('.strip .scell').nth(1).boundingBox()
  check(strip && strip.y + strip.height < vh0 / 3, `Кольца дел сверху, на первом экране (низ ${Math.round(strip?.y + strip?.height)} px)`)
  check(await p.locator('.strip .scell').count() >= 4, 'В ленте колец несколько дел')
  check(await p.locator('.dcard').count() > 0, 'Под кольцами — карточки дел: ответы людей и сделанное')
  check(/Вы всё посмотрели/.test(await p.locator('.fend').innerText()), 'Лента конечная: в конце «Вы всё посмотрели»')
  await p.locator('.strip .scell').nth(1).click()
  check(await p.locator('.sheet .sbars').isVisible(), 'Касание кольца открывает дело с полосками, как в историях')
  const t1 = await p.locator('.sheet .shead h2').innerText()
  await p.locator('.sheet .sfoot button', { hasText: 'Дальше' }).click()
  const t2 = await p.locator('.sheet .shead h2').innerText()
  check(t1 !== t2, `«Дальше» листает к следующему делу: ${t1} → ${t2}`)
  await p.locator('.sheet-head button').last().click()
  await p.click('.ihead .fbtn')
  await p.locator('.fperson').first().click()
  check(await p.locator('.ihead .fbtn.on').isVisible(), 'Фильтр по человеку включается касанием аватара')
  check(/Обсудить с/i.test(await p.locator('.ccard .cc-h').first().innerText()), 'С фильтром видно, что обсудить с человеком')
  await p.click('.fbtn-x')
  check(!(await p.locator('.ihead .fbtn.on').count()), 'Крестик снимает фильтр')

  // Своё дело: заметка, шаг, перенос срока
  await toList(p)
  await p.locator('.rrow', { hasText: 'Подписать договор' }).click()
  await p.click('text=Подробнее: шаги, критерий, история')
  await typeKeepsFocus(p, '#t-notes', 'Позвонить юристу 2025', 'Заметка')
  await typeKeepsFocus(p, 'input[aria-label="Новый шаг"]', 'Скан 12 страниц', 'Новый шаг')
  await p.locator('.fix button', { hasText: 'На завтра' }).click()
  const toast = await p.locator('.toast').innerText()
  check(/кольцо получит знак/.test(toast), `После переноса понятно, что будет: «${toast.trim()}»`)
  await p.goBack()

  // Дело у исполнителя: написать ему
  await toList(p)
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
  await toList(p)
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

  // Все дела списком: дела по зонам, первое дело видно на первом экране, спокойные свёрнуты по людям
  await toList(p)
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

  // Группы: Дом на экране «Люди», дело всей группе из шторки и голосом «Офис, …»
  await p.click('.nv >> nth=1')
  check(await p.locator('.gstrip .scell', { hasText: 'Дом' }).isVisible(), 'На экране «Люди» сверху группы')
  await p.locator('.gstrip .scell', { hasText: 'Дом' }).click()
  await typeKeepsFocus(p, '.gsend input', 'Ужин сегодня в 19:00', 'Дело группе')
  await p.click('.gsend button[type=submit]')
  await p.waitForTimeout(300)
  const dinner = await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('delegio:v1'))
    const g = d.goals.find((x) => x.title === 'Дом: Ужин')
    const home = d.groups.find((x) => x.name === 'Дом')
    const ts = g ? d.tasks.filter((t) => t.goalId === g.id) : []
    return { n: ts.length, members: home.memberIds.length, at19: ts.every((t) => new Date(t.due).getHours() === 19) }
  })
  check(dinner.n > 0 && dinner.n === dinner.members && dinner.at19, `«Ужин сегодня в 19:00» — дело у каждого в «Доме» (${dinner.n} из ${dinner.members}), в 19:00`)
  await p.click('.big-mic')
  await p.fill('#cmd', 'Офис, планёрка завтра в 8:00')
  check(/группе «Офис»/.test(await p.locator('.compose .send').innerText()), 'Фраза «Офис, …» понимается как дело всей группе')
  await p.click('.compose .send')
  await p.waitForTimeout(300)
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('delegio:v1')).goals.some((x) => x.title === 'Офис: Планёрка')), 'Планёрка разослана офису')
  await p.click('.nv >> nth=0')
  await p.click('.ihead .fbtn')
  await p.locator('.frow.grp', { hasText: 'Дом' }).click()
  check(/группой «Дом»/i.test(await p.locator('.ccard .cc-h').first().innerText()), 'Фильтр по группе на главном')
  await p.screenshot({ path: `/tmp/shots3/${name.replace(/ /g, '')}-group.png` })
  await p.click('.fbtn-x')

  check(errors.length === 0, `Без ошибок на странице ${errors.join('; ')}`)
  await b.close()
}

// Голос: паузы не обрывают запись, «Готово» заканчивает, можно дописать, можно держать кнопку как в мессенджере
{
  console.log('\nГолос')
  const b = await chromium.launch()
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'ru-RU' })
  await ctx.addInitScript(() => {
    window.__mic = { live: 0, starts: 0 }
    // Распознавание под нашим управлением: телефон может закончить его сам (onend), а может не закончить никогда
    class Fake {
      start() { window.__mic.live++; window.__mic.starts++; window.__rec = this }
      stop() { window.__mic.live = Math.max(0, window.__mic.live - 1) }
      abort() { window.__mic.live = Math.max(0, window.__mic.live - 1) }
    }
    window.SpeechRecognition = Fake
    window.__say = (text, fin = true) => window.__rec.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: fin })] })
    window.open = () => null
  })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(URL)
  await p.click('text=Сначала посмотреть на примере')
  await p.click('text=Позже: пока без ИИ')
  const field = async () => (await p.locator('.compose .listening, #cmd').first().evaluate((el) => el.value ?? el.textContent)).replace('Слушаю…', '').trim()
  const live = () => p.evaluate(() => window.__mic.live)

  await p.click('.big-mic')
  check(await p.locator('.listening').isVisible(), 'Большая кнопка включает микрофон')
  await p.evaluate(() => window.__say('позвонить в банк'))
  await p.waitForTimeout(300)
  check(await p.locator('.listening').isVisible(), 'Пауза после фразы не обрывает запись')
  // Телефон сам закончил распознавание на паузе — ассистент продолжает слушать
  const before = await p.evaluate(() => window.__mic.starts)
  await p.evaluate(() => { window.__mic.live--; window.__rec.onend() })
  await p.waitForTimeout(400)
  check((await p.evaluate(() => window.__mic.starts)) === before + 1 && await live() === 1, 'Телефон оборвал распознавание: запись продолжилась сама')
  await p.evaluate(() => window.__say('завтра в 15:00'))
  await p.waitForTimeout(200)
  check(/позвонить в банк завтра в 15:00/i.test(await field()), `Сказанное до и после паузы собрано вместе: «${await field()}»`)
  await p.click('.compose .rec-done')
  check(!(await p.locator('.listening').count()) && await live() === 0, '«Готово» заканчивает запись и выключает микрофон')
  // Дописать голосом
  await p.click('.compose .pill:has-text("Уточнить голосом")')
  await p.evaluate(() => window.__say('и взять паспорт'))
  await p.click('.compose .rec-done')
  check(/15:00 и взять паспорт/i.test(await p.inputValue('#cmd')), `«Дописать голосом» добавляет к сказанному: «${await p.inputValue('#cmd')}»`)
  await p.click('.compose button[aria-label="Закрыть"]')

  // Долгая тишина: через 12 секунд запись заканчивается сама
  await p.click('.big-mic')
  await p.waitForTimeout(12600)
  check(!(await p.locator('.listening').count()) && await live() === 0, 'Тишина 12 секунд: микрофон выключается сам')
  await p.click('.compose button[aria-label="Закрыть"]')

  // Как в мессенджере: держу большую кнопку, говорю, отпускаю
  const mic = await p.locator('.big-mic').boundingBox()
  await p.mouse.move(mic.x + mic.width / 2, mic.y + mic.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(300)
  check(await p.locator('.listening').isVisible(), 'Держу кнопку: идёт запись')
  await p.evaluate(() => window.__say('купить хлеб'))
  await p.waitForTimeout(600)
  await p.mouse.up()
  await p.waitForTimeout(200)
  check(!(await p.locator('.listening').count()) && await live() === 0 && /купить хлеб/.test(await p.inputValue('#cmd')), 'Отпустил кнопку: запись закончена, текст на месте')
  await p.click('.compose button[aria-label="Закрыть"]')

  // Держу и сдвигаю вверх: запись закрепилась, отпускаю — продолжает слушать
  await p.mouse.move(mic.x + mic.width / 2, mic.y + mic.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(500)
  await p.mouse.move(mic.x + mic.width / 2, mic.y - 100, { steps: 5 })
  await p.mouse.up()
  await p.waitForTimeout(200)
  check(await p.locator('.listening').isVisible() && await live() === 1, 'Сдвинул вверх: запись закреплена и не обрывается, когда отпускаю')
  await p.click('.compose .rec-done')

  // Закрыл лист во время записи
  await p.click('.compose button[aria-label="Закрыть"]')
  await p.click('.big-mic')
  await p.click('.compose button[aria-label="Закрыть"]')
  check(await live() === 0, 'Закрыл лист: микрофон выключен')
  check(errors.length === 0, `Без ошибок на странице ${errors.join('; ')}`)
  await b.close()
}

console.log(fails.length ? `\nНе прошло: ${fails.length}` : '\nВсё прошло')
process.exit(fails.length ? 1 : 0)
