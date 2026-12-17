// Строка ассистента: единственный вход. Текстом или голосом человек говорит цель, дело, расход,
// срок или рассказывает о человеке. Ассистент показывает, как понял фразу, и сразу действует.

import { Mic, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TimeWheel } from './TimeWheel'
import { addDays } from '../ai/dates'
import { parsePhrase, splitDeals, splitTimes, type ParseResult } from '../ai/parser'
import { DumpReview } from './DumpReview'
import { startAudio, type AudioRec } from './recorder'
import { canHear, hearAsk } from '../ai/brain/cloud'
import { archetypeById, splitPlan } from '../ai/plans'
import { firstName, fmtDate, fmtDue, fmtMoney, plural } from '../lib/format'
import { useStore, type State } from '../store'
import { PLACE_NEAR, placeKnown } from '../core/place'
import type { PlaceKey } from '../types'
import { DelegateSheet, remindTimes, type Over } from './Levels'
import { Bell, Hand, Map as MapIcon, MapPin, UserRound } from 'lucide-react'
import { groupHit, membersOf } from '../core/groups'
import { rememberPlace } from './Places'
import { mergeSense, senseOf, SENSE_SCHEMA, SENSE_SYSTEM, type BrainSense } from '../ai/sense'
import { askJson, useSmart } from '../ai/brain/engine'
import { doBase, prefetchHelp } from '../ai/brain/enhance'
import { memoGet, memoSet } from '../ai/brain/speed'
import { cloudReady, PROVIDERS, useLastCall, warmCloud } from '../ai/brain/cloud'
import { prefetchQuestions } from '../ai/brain/goal'

export interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort?(): void
}

/** iPhone и iPad (включая iPad, который притворяется Mac). */
export const isIOS = () => typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

/** Что сказать, если микрофон не дали: как разрешить насовсем, чтобы сайт не спрашивал каждый раз. */
export function micDeniedText(): string {
  const home = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone)
  if (isIOS()) return home
    ? 'Нет доступа к микрофону. Чтобы iPhone не спрашивал каждый раз: Настройки → Приложения → Safari → Микрофон → «Разрешить». Пока можно набрать текстом'
    : 'Нет доступа к микрофону. Чтобы Safari не спрашивал каждый раз: нажмите «аА» в адресной строке → «Настройки веб-сайта» → Микрофон → «Разрешить»'
  return 'Нет доступа к микрофону. Разрешите его для этого сайта: значок замка в адресной строке → Микрофон → «Разрешить»'
}

/** Есть ли голосовой ввод — без создания объекта распознавания (лишние объекты на iPhone дёргают микрофон). */
export function hasSpeech(): boolean {
  const w = typeof window !== 'undefined' ? (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }) : {}
  return !!(w.SpeechRecognition ?? w.webkitSpeechRecognition)
}

export function recognition(): Recognition | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return Ctor ? new Ctor() : null
}

const INTROS = ['Лейла — моя сестра, живёт в Москве, работает риелтором', 'Рустам — мой брат, живёт в Казани, работает инженером', 'Марина — моя подруга, работает бухгалтером']

/** Как ассистент понял фразу: показываем до отправки, чтобы не было сюрпризов. */
function describe(r: ParseResult, s: State): { kind: string; text: string } {
  const name = (id?: string) => s.people.find((p) => p.id === id)?.name ?? ''
  switch (r.kind) {
    case 'plan':
      return { kind: 'План', text: r.fit === 'exact' ? `${archetypeById(r.archetype).label.toLowerCase()}: задам вопросы и соберу карту` : 'задам вопросы и соберу карту' }
    case 'task': {
      const every = { daily: 'каждый день', weekdays: 'по будням', weekly: 'каждую неделю', monthly: 'каждый месяц' } as const
      const at = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
      const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} и ${xs[xs.length - 1]}` : xs[0])
      const parts = [r.assigneeId ? `поручу: ${name(r.assigneeId)}` : 'вам']
      if (r.recur && r.times?.length) parts.push(`${every[r.recur]} в ${list(r.times.map((t) => t.replace(/^0/, '')))}`, `напомню ${r.times.length} ${plural(r.times.length, ['раз', 'раза', 'раз'])} в день`)
      else if (r.recur) parts.push(`${every[r.recur]}${r.due && r.hasTime ? ` в ${at(r.due)}` : ''}`, `первое напоминание ${r.due ? fmtDue(r.due.toISOString(), r.hasTime) : 'сегодня'}`)
      else parts.push(r.due ? fmtDue(r.due.toISOString(), r.hasTime) : r.place ? `напомню ${PLACE_NEAR[r.place]}` : 'без срока')
      return { kind: r.assigneeId ? 'Поручение' : 'Дело', text: parts.join(' · ') }
    }
    case 'expense':
    case 'income':
      return { kind: r.kind === 'expense' ? 'Расход' : 'Доход', text: `${fmtMoney(r.amount, s.settings.currency)} · ${r.category.toLowerCase()}` }
    case 'memo':
      return { kind: 'Запомню срок', text: `${r.memo.title}, до ${fmtDate(r.memo.until.toISOString())}` }
    case 'person':
      return { kind: 'Новый человек', text: `${r.draft.name}, ${r.draft.role}` }
    case 'event':
      return { kind: 'В календарь', text: fmtDue(r.start.toISOString(), true) }
    case 'fact':
      return { kind: 'Запомню о человеке', text: name(r.personId) }
    case 'promise':
      return { kind: 'Обещание', text: name(r.personId) }
  }
}

/** Лист нового дела: открывается большой кнопкой внизу. voice — сразу слушать голос. */
/** held — большую кнопку нажали и держат: отпустили — запись закончена. */
/** «Напомни», «напомню», «напомнить», «напоминание», «не забыть» — в любом месте фразы: это напоминалка. */
export const REMIND = /(^|\s)(напомн|напомин|не\s+забы)/i

export function Bar({ voice, held = false, onClose }: { voice: boolean; held?: boolean; onClose: () => void }) {
  const tab = useStore((s) => s.ui.tab)
  const more = useStore((s) => s.ui.more)
  const prefill = useStore((s) => s.ui.prefill)
  const someone = useStore((s) => s.people[0]?.name)
  // Пример знакомства берём с именем, которого в «Людях» ещё нет, чтобы он не задел знакомого человека
  const introExample = useStore((s) => INTROS.find((x) => !s.people.some((p) => firstName(p.name) === x.split(' ')[0])) ?? INTROS[0])
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  // Уточнения кнопками: если во фразе нет срока или исполнителя, их можно выбрать одним нажатием
  const [when, setWhen] = useState<number | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const brainOn = useSmart()
  // Срок своей датой (ползунок) и полный список людей открываются по кнопке, а не облаком сразу
  const [picking, setPicking] = useState<'date' | 'who' | null>(null)
  // Ответ на уточнение под дело («Электронная») и «сделай сразу» («Подобрать 5 книг»)
  const [answer, setAnswer] = useState<string | null>(null)
  const [assist, setAssist] = useState(true)
  const [think, setThink] = useState<{ title: string; b: BrainSense | null; ms?: number; by?: string } | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => { setChosen(null) }, [think])
  // v8: точное время и место напоминания, путь дела (сам / поручить) и лист «Поручить»
  const [at, setAt] = useState<Date | null>(null)
  // Откуда время на колесе: из слов, предложено или выбрано рукой (рука главнее всего)
  const [atSrc, setAtSrc] = useState<'words' | 'suggest' | 'manual' | null>(null)
  const [placeK, setPlaceK] = useState<PlaceKey | null>(null)
  const [route, setRoute] = useState<'self' | null>(null)
  const [deleg, setDeleg] = useState(false)
  const [spoke, setSpoke] = useState(false)
  const groups = useStore((s) => s.groups)
  const input = useRef<HTMLTextAreaElement>(null)
  // Длинная диктовка: строка растёт до ~9 строк, дальше прокручивается и держит в виду последние слова
  useEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 9 * 22 + 16) + 'px'
    if (el.selectionEnd === el.value.length) el.scrollTop = el.scrollHeight
  })
  const rec = useRef<Recognition | null>(null)
  const timer = useRef<number | undefined>(undefined)
  // Запись идёт, пока человек сам её не закончит: паузы на подумать её не обрывают.
  // Телефон сам завершает распознавание после короткой тишины, поэтому мы тихо перезапускаем его
  // и дописываем к уже сказанному. Заканчивает запись «Готово», отпущенная кнопка (если держали)
  // или долгая тишина: 12 секунд в начале, 10 секунд после последнего слова.
  const active = useRef(false)
  const silentRestarts = useRef(0)
  // Запись звука для точной расшифровки (Gemini): идёт рядом с распознаванием, если есть ключ Gemini
  const audio = useRef<AudioRec | null>(null)
  const startedAt = useRef(0)
  const [elapsed, setElapsed] = useState(0)
  const [noDump, setNoDump] = useState('')
  const dumpSave = useRef<(() => void) | null>(null)
  const said = useRef({ base: '', done: '' })
  const [hold, setHold] = useState<null | 'hold' | 'locked'>(null)
  const holdRef = useRef<{ y: number; at: number } | null>(null)
  const pressed = useRef(false)
  const join = (...xs: string[]) => xs.map((x) => x.trim()).filter(Boolean).join(' ')
  const stopRec = (hard: boolean) => {
    const r = rec.current
    rec.current = null
    if (!r) return
    r.onresult = null; r.onerror = null; r.onend = null
    try { if (hard && r.abort) r.abort(); else r.stop() } catch { /* уже остановлен */ }
    if (!hard) window.setTimeout(() => { try { r.abort?.() } catch { /* уже остановлен */ } }, 1200)
  }
  /** Закончить запись. Сказанное остаётся в поле: его можно поправить, дописать или отправить. */
  const hush = (hard = false) => {
    window.clearTimeout(timer.current)
    active.current = false
    holdRef.current = null
    setHold(null)
    stopRec(hard)
    setListening(false)
    if (!hard) setSpoke(true)
    const a = audio.current
    audio.current = null
    if (a) void a.stop().then(async (blob) => {
      if (hard || !blob || blob.size < 2000) return
      const heardText = await hearAsk(blob)
      if (!heardText) return
      // Расшифровка Gemini точнее распознавания браузера: заменяем, если она заметно полнее или отличается
      setText((cur) => {
        const a1 = cur.trim().split(/\s+/).filter(Boolean)
        const b1 = heardText.trim().split(/\s+/).filter(Boolean)
        const common = b1.filter((w) => a1.includes(w)).length
        const differs = b1.length > a1.length * 1.15 || common < b1.length * 0.8
        return differs ? heardText : cur
      })
    })
  }
  const quiet = (ms: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { if (active.current && !holdRef.current) hush() }, ms) }

  // again — тихий перезапуск без нажатия (телефон сам закончил после паузы). Тот же объект распознавания:
  // новый объект без нажатия на iPhone заново спрашивает микрофон или получает отказ, и запись «отваливалась».
  const inst = useRef<Recognition | null>(null)
  const listen = (again = false) => {
    const r = again && inst.current ? inst.current : recognition()
    if (!r) { hush(true); return }
    inst.current = r
    rec.current = r
    r.lang = 'ru-RU'
    r.interimResults = true
    r.continuous = true
    let mine = ''
    r.onresult = (e) => {
      let fin = ''
      let all = ''
      for (let i = 0; i < e.results.length; i++) {
        all += e.results[i][0].transcript
        if (e.results[i].isFinal) fin = all
      }
      mine = fin
      const now = join(said.current.base, said.current.done, all)
      setText(now)
      silentRestarts.current = 0
      // Длинная диктовка: человек думает между делами — даём паузу подольше
      quiet(now.length > 60 ? 25000 : 10000)
    }
    r.onerror = (e) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return // перезапустим в onend
      const denied = e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture'
      // Перезапуск без нажатия не разрешили: это не отказ человека. Тихо заканчиваем, сказанное остаётся в поле
      if (again && denied) { hush(); return }
      hush(true)
      useStore.getState().say(denied ? micDeniedText() : 'Связь с распознаванием прервалась. Сказанное сохранил: допишите голосом или текстом')
    }
    r.onend = () => {
      said.current.done = join(said.current.done, mine)
      if (rec.current !== r) return
      rec.current = null
      // Телефон закончил сам, а человек ещё говорит или думает: продолжаем слушать
      if (active.current && !mine) silentRestarts.current++
      // Пять перезапусков подряд без единого слова: распознавание отвалилось, заканчиваем и сохраняем сказанное
      if (active.current && silentRestarts.current >= 5) { hush(); useStore.getState().say('Связь с распознаванием прервалась. Сказанное сохранил'); return }
      if (active.current) window.setTimeout(() => { if (active.current && !rec.current) listen(true) }, 150)
      else setListening(false)
    }
    try { r.start() } catch { if (again) hush(); else hush(true) }
  }

  /** Начать запись. append — дописать к тому, что уже есть в поле. */
  const mic = (opts: { append?: boolean; hold?: boolean } = {}) => {
    if (listening && !opts.hold) { hush(); return }
    stopRec(true)
    if (!hasSpeech()) { useStore.getState().say('В этом браузере нет голосового ввода. Наберите фразу текстом'); input.current?.focus(); return }
    said.current = { base: opts.append ? text : '', done: '' }
    if (!opts.append) setText('')
    active.current = true
    setListening(true)
    if (opts.hold) { holdRef.current = { y: -1, at: Date.now() }; setHold('hold') }
    listen()
    quiet(12000)
    silentRestarts.current = 0
    startedAt.current = Date.now()
    setElapsed(0)
    // На iPhone запись звука рядом с распознаванием может сломать диктовку: там только распознавание
    if (canHear() && !isIOS()) void startAudio().then((a) => { if (active.current) audio.current = a; else void a?.stop() })
  }
  // Таймер записи и жёсткий предел 15 минут
  useEffect(() => {
    if (!listening) return
    const id = window.setInterval(() => {
      const ms = Date.now() - startedAt.current
      setElapsed(ms)
      if (ms > 15 * 60e3) { hush(); useStore.getState().say('Записал 15 минут — это предел одной записи. Сказанное сохранил') }
    }, 1000)
    return () => window.clearInterval(id)
  }, [listening]) // eslint-disable-line react-hooks/exhaustive-deps

  // Как в мессенджерах: держите кнопку и говорите, отпустили — запись закончена.
  // Сдвинули палец вверх — запись закрепилась, можно говорить долго без пальца на экране.
  const press = (e: { clientY: number }) => {
    holdRef.current = { y: e.clientY, at: Date.now() }
  }
  const drag = (e: { clientY: number }) => {
    const h = holdRef.current
    if (!h || hold === 'locked') return
    if (h.y < 0) h.y = e.clientY
    if (h.y - e.clientY > 60) { holdRef.current = null; setHold('locked'); quiet(10000) }
  }
  const release = () => {
    const h = holdRef.current
    if (!h) return
    holdRef.current = null
    // Короткое нажатие — обычная запись до «Готово»; долгое удержание — отпустили, значит закончили
    if (Date.now() - h.at < 400) { setHold(null); quiet(10000) }
    else hush()
  }

  const parse = (raw: string, pick = true, o: Over = {}): ParseResult => {
    const s = useStore.getState()
    const r = parsePhrase(raw, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId })
    if (r.kind !== 'task' || !pick) return r
    const out = { ...r }
    if (at) { out.due = at; out.hasTime = true }
    else if (!r.due && when !== null && when >= 0) { const d = addDays(new Date(), when); d.setHours(0, 0, 0, 0); out.due = d }
    if (!r.place && placeK) out.place = placeK
    const w = o.who ?? who
    if (!r.assigneeId && w) out.assigneeId = w
    if (o.withIds?.length) out.withIds = [...new Set([...r.withIds, ...o.withIds])]
    return out
  }
  const bare = useMemo(() => { const raw = text.trim(); return raw.length < 3 ? null : parse(raw, false) }, [text]) // eslint-disable-line react-hooks/exhaustive-deps
  const heard = useMemo(() => {
    const raw = text.trim()
    if (raw.length < 3) return null
    const r = parse(raw)
    return { r, ...describe(r, useStore.getState()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, when, who, at, placeK])

  // Суть дела: масштаб, срок под дело, кто подходит. Правила сразу, умный помощник уточняет через секунду
  const title = bare?.kind === 'task' ? bare.title : bare?.kind === 'plan' ? bare.title : ''
  const sctx = useMemo(() => ({ people, tasks, spaceId: bare?.kind === 'task' ? bare.spaceId : useStore.getState().ui.spaceId }), [people, tasks, bare])
  const sense = useMemo(() => {
    if (!title) return null
    const base = senseOf(title, sctx)
    return think?.title === title ? mergeSense(base, think.b, sctx, title) : base
  }, [title, sctx, think])
  useEffect(() => {
    if (!title || listening || !brainOn) return
    let live = true
    // Эту фразу недавно уже понимали — ответ из памяти сразу, без запроса
    const known = memoGet<BrainSense>('sense', title)
    if (known) { setThink({ title, b: known, ms: 0 }); return }
    const id = window.setTimeout(() => {
      const t0 = performance.now()
      // Помощь по делу начинаем готовить тут же: к нажатию «Записать» она часто уже готова
      prefetchHelp(title)
      void askJson<BrainSense>(SENSE_SYSTEM, `Дело: ${title}`, SENSE_SCHEMA, { maxTokens: 700, timeoutMs: 30000, fast: true }).then((b) => {
        if (b) memoSet('sense', title, b)
        if (live) setThink({ title, b, ms: Math.round(performance.now() - t0), by: useLastCall.getState().provider })
      })
    }, 700)
    return () => { live = false; window.clearTimeout(id) }
  }, [title, listening, brainOn])
  const thinking = brainOn && !!title && think?.title !== title
  // Пока ИИ думает, «Срок» и «Кто» не показываем: он сам решит, нужны ли они
  const project = sense?.scale === 'project' || bare?.kind === 'plan'
  // Похоже на проект: вопросы плана начинаем готовить сразу, к «Разложить» они уже будут
  useEffect(() => {
    if (!project || listening || !cloudReady()) return
    const raw = text.trim()
    const id = window.setTimeout(() => {
      const hit = splitPlan(raw)
      void prefetchQuestions(hit.title, hit.archetype !== 'generic' && hit.archetype !== 'buy' && hit.fit !== 'generic')
    }, 900)
    return () => window.clearTimeout(id)
  }, [project, listening, text])
  const split = () => {
    const s = useStore.getState()
    const raw = text.trim()
    const hit = splitPlan(raw)
    hush(true)
    s.startFlow({ raw, title: hit.title, archetype: hit.archetype, fit: hit.fit, spaceId: heard?.r.kind === 'task' ? heard.r.spaceId : s.ui.spaceId })
    setText(''); setWhen(null); setWho(null); setPicking(null); setSpoke(false)
    // Окно ввода закрываем совсем: иначе после «Запустить» оно вернулось бы с включённым микрофоном
    onClose()
  }

  const grp = useMemo(() => groupHit(text, groups), [text, groups])
  const grpWhen = useMemo(() => {
    if (!grp) return ''
    const r = parsePhrase(grp.rest, { people: [], spaces: useStore.getState().spaces, spaceId: useStore.getState().ui.spaceId })
    return r.kind === 'task' && r.due ? fmtDue(r.due.toISOString(), r.hasTime) : r.kind === 'event' ? fmtDue(new Date(r.start).toISOString(), true) : 'без срока'
  }, [grp])
  const grpCount = grp ? membersOf(grp.group, people).length : 0
  // «Выгрузи всё из головы»: в сказанном несколько отдельных дел — показываем их списком
  const deals = useMemo(() => splitDeals(text, people.map((p) => firstName(p.name))), [text, people])
  const dump = !listening && !grp && deals.length >= 2 && noDump !== text.trim() && (bare?.kind === 'task' || bare?.kind === 'plan') && !(bare.kind === 'task' && bare.times?.length)

  const submit = (value = text, o: Over = {}) => {
    const raw = value.trim()
    if (!raw) return
    const s = useStore.getState()
    if (dump && value === text && dumpSave.current) { dumpSave.current(); return }
    hush(true)
    // «Дом, ужин сегодня в 19:00» — одно дело всей группе
    const gh = groupHit(raw, s.groups)
    if (gh) {
      s.sendToGroup(gh.group.id, gh.rest)
      setText(''); setWhen(null); setWho(null); setPicking(null)
      onClose()
      return
    }
    // «3 раза в день»: на каждое время своё ежедневное напоминание
    const all = splitTimes(parse(raw, true, o))
    const before = new Set(s.tasks.map((t) => t.id))
    for (const r of all) s.apply(r, raw)
    const first = all[0]
    // Уточнение уходит в заметку дела, а то, что ассистент обещал сделать, он начинает сразу
    if (first.kind === 'task' && (answer || sense?.help || sense?.icon || (assist && sense?.assist && brainOn))) {
      const made = useStore.getState().tasks.find((t) => !before.has(t.id))
      if (made) {
        if (answer && sense?.ask) s.updateTask(made.id, { notes: [made.notes, `${sense.ask.text.replace(/\?$/, '')}: ${answer}`].filter(Boolean).join('\n') })
        if (sense?.icon && !made.icon) s.updateTask(made.id, { icon: sense.icon })
        if (chosen) s.updateTask(made.id, { notes: [useStore.getState().tasks.find((t) => t.id === made.id)?.notes, `Выбрал: ${chosen}`].filter(Boolean).join('\n') })
        if (sense?.help) s.updateTask(made.id, { prepared: { kind: 'list', title: sense.help.title, items: sense.help.items, note: 'Подобрал ассистент по своим знаниям. Рейтинги и наличие проверьте перед выбором.' } }, 'Ассистент подобрал варианты')
        if (assist && sense?.assist && brainOn) void doBase(made.id)
      }
    }
    if (first.kind === 'task' && first.place && !useStore.getState().settings.places?.[first.place]) {
      const k = first.place
      s.say(`Записал. Чтобы напомнить ${PLACE_NEAR[k]}, отметьте, где ${k === 'home' ? 'дом' : 'работа'}: нажмите, когда будете там`, { label: k === 'home' ? 'Я сейчас дома' : 'Я на работе', run: () => { void rememberPlace(k) } })
    }
    if (all.length > 1) {
      const t = (r: ParseResult) => (r.kind === 'task' && r.due ? `${r.due.getHours()}:${String(r.due.getMinutes()).padStart(2, '0')}` : '')
      const xs = all.map(t).sort((a, b) => a.padStart(5, '0').localeCompare(b.padStart(5, '0')))
      s.say(`Буду напоминать каждый день в ${xs.slice(0, -1).join(', ')} и ${xs[xs.length - 1]}. Отметите «готово», и следующее напоминание встанет само`)
    }
    setText('')
    setWhen(null)
    setWho(null)
    setPicking(null)
    setAnswer(null)
    setChosen(null)
    setAssist(true)
    setAt(null); setAtSrc(null); setPlaceK(null); setRoute(null); setSpoke(false)
    onClose()
  }

  useEffect(() => {
    if (prefill === null) return
    setText(prefill)
    useStore.getState().prefill(null)
    input.current?.focus()
  }, [prefill])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { hush(true); onClose() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose]) // eslint-disable-line react-hooks/exhaustive-deps

  // Лист закрылся или приложение ушло в фон: микрофон выключаем сразу
  useEffect(() => {
    const away = () => { if (document.hidden) hush(true) }
    document.addEventListener('visibilitychange', away)
    return () => { document.removeEventListener('visibilitychange', away); hush(true) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const examples = more === 'money' ? ['Потратил 2500 на продукты', 'Получил 150 000 зарплата']
    : more === 'calendar' ? ['Встреча с банком завтра в 15:00', 'Созвон с командой в пятницу в 11:00']
    : tab === 'people' && !more ? [introExample, ...(someone ? [`Запомни, что ${firstName(someone)} в отпуске до 20-го`] : [])]
    : tab === 'memory' && !more ? ['Оформил ОСАГО на машину', 'Загранпаспорт действует до 12 мая 2031', 'Гарантия на ноутбук до марта 2027']
    : ['Позвонить в банк завтра в 15:00', someone ? `${firstName(someone)}, подготовить отчёт к пятнице` : 'Оплатить интернет до пятницы', 'Хочу испечь торт']

  // Открыли большой кнопкой: сразу слушаем (жест пользователя ещё действует), иначе ставим курсор в поле
  useLayoutEffect(() => {
    if (prefill !== null) return
    if (voice && hasSpeech() && !held) { mic(); return }
    if (voice && hasSpeech()) {
      // Большую кнопку могли нажать и держать: тогда отпустили — закончили, повели вверх — закрепили
      mic({ hold: true })
      const up = () => release()
      const move = (e: PointerEvent) => drag(e)
      window.addEventListener('pointerup', up, { once: true })
      window.addEventListener('pointercancel', up, { once: true })
      window.addEventListener('pointermove', move)
      return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pointermove', move) }
    }
    input.current?.focus()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // v8: уровень дела. Напоминание — время сразу; дело — сам / поручить / карта; проект — карта советом
  const raw0 = text.trim()
  const remind = bare?.kind === 'task' && !project && !bare.assigneeId && !grp
    && (REMIND.test(raw0) || !!bare.place || (sense?.scale === 'quick' && sense?.delegate === false))
  const times = useMemo(() => remindTimes(), [remind]) // eslint-disable-line react-hooks/exhaustive-deps
  const level: 'remind' | 'task' | 'project' | null = !bare || bare.kind !== 'task' || grp || listening || dump ? null : project ? 'project' : remind ? 'remind' : bare.assigneeId ? null : 'task'
  const advice: 'self' | 'delegate' | 'map' = level === 'project' ? 'map' : sense?.delegate && (sense?.fit.length ?? 0) > 0 ? 'delegate' : 'self'
  const placeShown: PlaceKey | null = bare?.kind === 'task' ? bare.place ?? placeK : null
  // Колесо всегда на каком-то времени: из слов («завтра в 15:30»), иначе предложенное. Повернули рукой — не трогаем
  const wordsAt = bare?.kind === 'task' && bare.due ? (() => { const d = new Date(bare.due); if (!bare.hasTime) d.setHours(9, 0, 0, 0); return d.getTime() })() : 0
  useEffect(() => {
    if (level !== 'remind') { if (at || atSrc) { setAt(null); setAtSrc(null) } return }
    if (atSrc === 'manual') return
    if (placeShown && !wordsAt) { if (at) { setAt(null); setAtSrc(null) } return }
    if (wordsAt) { if (!at || at.getTime() !== wordsAt) { setAt(new Date(wordsAt)); setAtSrc('words') } return }
    if (!at || atSrc === 'words') { const s0 = times.find((x) => x.suggest) ?? times[0]; setAt(s0.at); setAtSrc('suggest') }
  }, [level, wordsAt, placeShown]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickAt = (d: Date | null) => { setAt(d); setAtSrc(d ? 'manual' : null); setSpoke(false) }
  // Сказал голосом и замолчал: через 3 секунды сохраняем напоминание как предложено. Любое касание отменяет
  useEffect(() => {
    if (level !== 'remind' || !spoke || listening || !(at || (bare?.kind === 'task' && (bare.due || bare.place)))) return
    const id = window.setTimeout(() => submit(), 3000)
    return () => window.clearTimeout(id)
  }, [level, spoke, listening, at, text]) // eslint-disable-line react-hooks/exhaustive-deps

  const canSplit = heard?.r.kind === 'task' && !heard.r.assigneeId && !heard.r.recur && !heard.r.place && heard.r.title.split(' ').length >= 3

  return (
    <>
    <div className="scrim" onClick={() => { hush(true); onClose() }} />
    <section className="compose" role="dialog" aria-label="Новое дело" onPointerDown={() => { if (spoke) setSpoke(false) }}>
      <div className="grab" aria-hidden="true" />
      <div className="compose-head">
        <b>{listening ? (elapsed >= 60e3 ? `Слушаю · ${Math.floor(elapsed / 60e3)}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, '0')}` : 'Слушаю') : dump ? 'Выгрузили из головы' : heard ? 'Понял так. Всё верно?' : 'Новое дело'}</b>
        <button className="icon-btn" aria-label="Закрыть" onClick={() => { hush(true); onClose() }}><X size={20} /></button>
      </div>
      <div className="bar">
        <div className="line">
          <label htmlFor="cmd" className="sr">Цель, дело или вопрос</label>
          {listening ? (
            <div className="listening" aria-live="polite">
              <span className="waves" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} style={{ animationDelay: `${i * 0.1}s` }} />)}</span>
              {text || 'Слушаю…'}
            </div>
          ) : (
            <textarea
              id="cmd" ref={input} value={text} autoComplete="off" enterKeyHint="send" rows={2}
              onChange={(e) => { setText(e.target.value); setSpoke(false); warmCloud() }}
              onFocus={() => warmCloud()}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
              placeholder="Что, кому и когда"
            />
          )}
          {/* Одна кнопка микрофона, без стрелки: записывает большая кнопка внизу. Если текст уже есть, микрофон надиктовывает заново */}
          <button className={`mic ${listening ? 'live' : ''}`} style={{ touchAction: 'none' }}
            onPointerDown={(e) => { if (listening) return; pressed.current = true; e.currentTarget.setPointerCapture(e.pointerId); mic({ hold: true }); press(e) }}
            onPointerMove={drag} onPointerUp={release} onPointerCancel={release}
            onClick={() => { if (pressed.current) { pressed.current = false; return } if (listening) hush() }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (listening) hush(); else { mic(); setHold(null); holdRef.current = null } } }}
            aria-label={listening ? 'Закончить запись' : text.trim() ? 'Надиктовать заново: нажмите или держите' : 'Сказать голосом: нажмите или держите'}><Mic size={22} strokeWidth={1.9} /></button>
        </div>
        <div className="under">
          {listening && text.trim().split(/\s+/).length > 12 && <span className="tiny muted">{text.trim().split(/\s+/).length} слов · слушаю дальше</span>}
          {grp && !listening ? (
            <span className="heard"><b>Всей группе «{grp.group.name}»</b> · {grpCount} {plural(grpCount, ['человек', 'человека', 'человек'])} · {grpWhen}</span>
          ) : dump ? (
            <span className="heard"><b>Несколько дел</b> · проверьте список ниже</span>
          ) : heard && !listening ? (
            <>
              <span className="heard">
                <b>{project ? 'Проект' : heard.kind === 'Дело' && sense?.delegate === false && !sense.deadline ? 'Для себя' : heard.kind}</b>
                {project && sense?.note ? ` · ${sense.note.replace(/^Проект\s+/, '')}` : heard.text && !(sense?.delegate === false && !sense.deadline && heard.text === 'вам · без срока') ? ` · ${heard.text}` : ''}
                {!project && sense?.note && think?.title === title && <span className="sense-note">{sense.note}</span>}
                {think?.title === title && think.b && think.ms !== undefined && <span className="sense-by">{think.by ? `${PROVIDERS.find((x) => x.id === think.by)?.label.replace('Google ', '')} · ` : ''}{think.ms === 0 ? 'из памяти' : `${(think.ms / 1000).toFixed(1).replace('.', ',')} с`}</span>}
                {thinking && <span className="sense-think"><i className="dots" aria-hidden="true"><b /><b /><b /></i> думаю, чем помочь…</span>}
                {!thinking && brainOn && think?.title === title && !think.b && <span className="sense-think">Помощник сейчас не ответил, записываю по правилам</span>}
              </span>
              {hasSpeech() && <button className="pill" title="Добавить к записи подробности голосом" onClick={() => mic({ append: true })}>🎤 Уточнить голосом</button>}
            </>
          ) : !listening ? (
            examples.map((c) => <button key={c} className="pill" onClick={() => submit(c)}>{c}</button>)
          ) : (
            <>
              <span className="heard">{hold === 'hold' ? 'Говорите, пока держите. Отпустите, чтобы закончить, или сдвиньте вверх, чтобы не держать' : 'Говорите сколько нужно: паузы не обрывают запись. Когда закончите, нажмите «Готово»'}</span>
              {hold !== 'hold' && <button className="btn accent rec-done" onClick={() => hush()}>Готово</button>}
              <button className="pill" onClick={() => { hush(true); setTimeout(() => input.current?.focus(), 50) }}>Набрать текстом</button>
            </>
          )}
        </div>
      </div>
      {dump && (
        <DumpReview text={text.trim()} saveRef={dumpSave}
          onDone={() => { setText(''); setSpoke(false); onClose() }}
          onBack={() => { setNoDump(text.trim()); setTimeout(() => input.current?.focus(), 50) }} />
      )}
      {heard && !listening && !grp && !dump && bare?.kind === 'task' && !project && (
        <div className="sense">
          {level === 'remind' && (
            <div className="lv-block">
              <div className="lv-kind"><span className="kind"><Bell size={14} strokeWidth={2} /> {placeShown ? 'Напоминание по месту' : 'Напоминание'}</span>{!placeShown && <span className="muted">{atSrc === 'words' ? 'время из ваших слов' : atSrc === 'suggest' ? 'предложил время' : 'когда напомнить?'}</span>}</div>
              <div className="chips">
                {(['home', 'work'] as PlaceKey[]).filter((k) => !placeShown || k === placeShown).map((k) => (
                  <button key={k} className={`chip ${placeShown === k ? 'on' : ''}`} aria-pressed={placeShown === k} disabled={!!bare.place}
                    onClick={() => { setPlaceK(placeK === k ? null : k); if (placeK !== k) { setAt(null); setAtSrc(null) } }}>
                    <MapPin size={16} strokeWidth={1.8} /> {k === 'home' ? (placeShown === 'home' ? 'По пути домой' : 'Когда буду дома') : 'На работе'}
                  </button>
                ))}
                {!placeShown && times.map((x) => (
                  <button key={x.label} className={`chip ${at && at.getTime() === x.at.getTime() ? 'on' : ''}`} aria-pressed={!!at && at.getTime() === x.at.getTime()}
                    onClick={() => { pickAt(x.at); if (!bare.place) setPlaceK(null) }}>{x.label}</button>
                ))}
              </div>
              {!placeShown && at && <TimeWheel value={at} onChange={(d) => { pickAt(d); if (!bare.place) setPlaceK(null) }} />}
              {placeShown ? (
                <p className="lv-note">{placeKnown(placeShown) ? `Напомню, когда будете в 500 м ${placeShown === 'home' ? 'от дома' : 'от работы'}.` : `${placeShown === 'home' ? 'Дом' : 'Работа'} ещё не отмечен${placeShown === 'home' ? '' : 'а'}: после записи нажмите «${placeShown === 'home' ? 'Я сейчас дома' : 'Я на работе'}», когда будете там.`} В браузере сработает, пока сайт открыт; в приложении на телефоне — всегда.</p>
              ) : spoke && at ? (
                <p className="lv-note">Можно ничего не нажимать: через 3 секунды сохраню так.</p>
              ) : null}
            </div>
          )}
          {level === 'task' && (
            <div className="lv-block">
              <div className="lv-kind"><span className="muted">Как поступим?</span></div>
              <div className="lv-opts">
                <button className={`lv-opt ${route === 'self' ? 'on' : ''} ${advice === 'self' ? 'rec' : ''}`} aria-pressed={route === 'self'} onClick={() => setRoute(route === 'self' ? null : 'self')}>
                  <span className="lv-oi"><UserRound size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Сделаю сам</b><span>{sense?.assist && brainOn ? `${sense.assist} — сделаю сразу, вы выберете` : 'Запишу вам и напомню к сроку'}</span></span>{advice === 'self' && <span className="lv-tag">совет</span>}
                </button>
                <button className={`lv-opt ${advice === 'delegate' ? 'rec' : ''}`} onClick={() => setDeleg(true)}>
                  <span className="lv-oi"><Hand size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Поручить</b><span>{sense?.fit.length ? `Подойдёт ${firstName(sense.fit[0].person.name)}. Одному, нескольким или по частям` : 'Одному, нескольким или каждому свою часть'}</span></span>{advice === 'delegate' && <span className="lv-tag">совет</span>}
                </button>
                <button className="lv-opt" onClick={split}>
                  <span className="lv-oi"><MapIcon size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Разложить на карту</b><span>Этапы со сроками: каждый сам или поручить</span></span>
                </button>
              </div>
            </div>
          )}
          {sense?.help && (
            <div className="shelp" aria-label={sense.help.title}>
              <b>{sense.help.title}</b>
              {/* Варианты выбираются нажатием; после выбора ассистент задаёт следующий вопрос */}
              <div className="hopts" role="radiogroup" aria-label={sense.help.title}>
                {sense.help.items.map((x) => (
                  <button key={x} role="radio" aria-checked={chosen === x} className={`hopt ${chosen === x ? 'on' : ''}`} onClick={() => setChosen(chosen === x ? null : x)}>{x}</button>
                ))}
              </div>
              <span className="tiny muted">{chosen ? 'Запомню выбор в деле' : 'Нажмите, что нравится. Факты и цены проверьте перед решением'}</span>
            </div>
          )}
          {sense?.ask && (!sense.help || chosen) && (
            <div className="srow">
              <span className="slbl ask">{sense.ask.text}</span>
              {sense.ask.choices.map((c) => (
                <button key={c} className={`pill ${answer === c ? 'on' : ''}`} aria-pressed={answer === c} onClick={() => setAnswer(answer === c ? null : c)}>{c}</button>
              ))}
            </div>
          )}
          {sense?.assist && brainOn && (
            <div className="srow">
              <button className={`pill assist ${assist ? 'on' : ''}`} aria-pressed={assist} onClick={() => setAssist((v) => !v)}>{assist ? '✓ ' : ''}{sense.assist}</button>
              <span className="tiny muted">{assist ? 'сделаю сразу после записи' : 'нажмите, если нужно'}</span>
            </div>
          )}
          {level !== 'remind' && !bare.due && !bare.recur && !bare.place && sense?.deadline && !thinking && (
            <div className="srow">
              <span className="slbl">Срок</span>
              {sense.when.map((w) => (
                <button key={w.label} className={`pill ${when === w.days ? 'on' : ''}`} aria-pressed={when === w.days} onClick={() => { setWhen(when === w.days ? null : w.days); setPicking(null) }}>{w.label}</button>
              ))}
              <button className={`pill ${picking === 'date' || (when !== null && !sense.when.some((w) => w.days === when)) ? 'on' : ''}`} onClick={() => setPicking(picking === 'date' ? null : 'date')}>
                {when !== null && when >= 0 && !sense.when.some((w) => w.days === when) ? fmtDate(addDays(new Date(), when).toISOString()) : 'Дата…'}
              </button>
            </div>
          )}
          {picking === 'date' && (
            <div className="srow">
              <input type="range" min={0} max={90} value={when ?? 3} onChange={(e) => setWhen(Number(e.target.value))} aria-label="Срок" style={{ flex: 1, accentColor: 'var(--accent)' }} />
              <span className="slbl" style={{ minWidth: 92, textAlign: 'right' }}>{when === null ? 'выберите' : when === 0 ? 'сегодня' : fmtDate(addDays(new Date(), when).toISOString())}</span>
            </div>
          )}
          {level !== 'task' && level !== 'remind' && !bare.assigneeId && !bare.self && people.length > 0 && sense?.delegate !== false && !thinking && (
            <div className="srow">
              <span className="slbl">Кто</span>
              {(sense?.fit ?? []).map((c) => (
                <button key={c.person.id} className={`pill ${who === c.person.id ? 'on' : ''}`} aria-pressed={who === c.person.id} onClick={() => setWho(who === c.person.id ? null : c.person.id)} title={c.why}>→ {firstName(c.person.name)}</button>
              ))}
              {who && !(sense?.fit ?? []).some((c) => c.person.id === who) && <button className="pill on" onClick={() => setWho(null)}>→ {firstName(people.find((p) => p.id === who)?.name ?? '')}</button>}
              <button className={`pill ${picking === 'who' ? 'on' : ''}`} onClick={() => setPicking(picking === 'who' ? null : 'who')}>{sense?.fit.length ? 'Другой…' : 'Поручить…'}</button>
            </div>
          )}
          {picking === 'who' && (
            <div className="srow wrap">
              {people.map((p) => (
                <button key={p.id} className={`pill ${who === p.id ? 'on' : ''}`} onClick={() => { setWho(who === p.id ? null : p.id); setPicking(null) }}>{firstName(p.name)}{p.role ? <small> · {p.role}</small> : null}</button>
              ))}
            </div>
          )}
          {canSplit && level !== 'task' && level !== 'remind' && !sense?.help && sense?.deadline !== false && <button className="link split-link" onClick={split}>Разложить на шаги</button>}
        </div>
      )}
      {dump ? null : heard && !listening && !grp && project && bare?.kind === 'task' ? (
        <>
          {(sense?.fit.length ?? 0) > 0 && <p className="tiny muted" style={{ padding: '0 6px', margin: 0 }}>Подойдут: {sense!.fit.map((c) => `${firstName(c.person.name)} (${c.why.split(' · ')[0].replace(/^навык /, '')})`).join(', ')}. Предложу им шаги на карте.</p>}
          <div className="lv-opts">
            <button className="lv-opt rec" onClick={split}><span className="lv-oi"><MapIcon size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Разложить на карту</b><span>Многоэтапное дело: этапы со сроками, каждый сам или поручить</span></span><span className="lv-tag">совет</span></button>
            {people.length > 0 && <button className="lv-opt" onClick={() => setDeleg(true)}><span className="lv-oi"><Hand size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Поручить</b><span>Одному целиком, нескольким или каждому свою часть</span></span></button>}
            <button className="lv-opt" onClick={() => submit()}><span className="lv-oi"><UserRound size={20} strokeWidth={1.8} /></span><span className="lv-ot"><b>Сделаю сам</b><span>Записать одним делом без этапов</span></span></button>
          </div>
        </>
      ) : grp && !listening ? (
        <button className="btn accent big send" onClick={() => submit()}>Отправить группе «{grp.group.name}»</button>
      ) : heard && !listening && (
        <button className="btn accent big send" onClick={() => submit()}>{heard.r.kind === 'task' && heard.r.assigneeId ? `Поручить: ${firstName(people.find((p) => p.id === (heard.r.kind === 'task' ? heard.r.assigneeId : ''))?.name ?? '')}` : heard.r.kind === 'plan' ? 'Разложить на шаги' : level === 'remind' ? 'Готово' : route === 'self' ? 'Записать себе' : 'Записать'}</button>
      )}
      {deleg && bare?.kind === 'task' && (
        <DelegateSheet title={bare.title} people={people} fit={sense?.fit ?? []} onClose={() => setDeleg(false)}
          onOne={(id) => { setDeleg(false); submit(text, { who: id }) }}
          onTogether={(main, others) => { setDeleg(false); submit(text, { who: main, withIds: others }) }}
          onParts={() => { setDeleg(false); split() }} />
      )}
      {!heard && !listening && <p className="tiny muted" style={{ padding: '0 6px' }}>Скажите или напишите: что, кому и когда. Например: «Дина, отчёт к пятнице, напомни в четверг».</p>}
    </section>
    </>
  )
}
