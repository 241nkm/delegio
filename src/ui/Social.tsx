// Рабочая соцсеть в ленте главного экрана.
// «Процесс»: ассистент рассказывает, что сделал по делу, как и почему выбрал так; можно согласиться,
// взять другой вариант или сказать, что поправить. Под ответом человека — «Принято», «Долго», «Не так»
// и комментарий, который уходит ему по делу.
// «Подсказки от ассистента»: выжимки по делам в работе (ai/brain/learn.ts), одного вида, без ссылок в карточке; пункты — «В дело».
// Карточки в том же виде, что и карточки дел (.dcard): белые, кольцо-шкала слева, без больших картинок-заливок.

import { BookOpen, Check, ChevronRight, Heart, Lock, Minus, Pencil, Plus, RefreshCw, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LineItem } from '../core/line'
import { buildRings, type RingInfo } from '../core/rings'
import { PER_DAY_MAX, shownArticles, type Article } from '../core/learn'
import type { Person, Task, WorkDecision } from '../types'
import { firstName } from '../lib/format'
import { useStore } from '../store'
import { doBase, useWork } from '../ai/brain/enhance'
import { brainReady, useSmart } from '../ai/brain/engine'
import { addToTask, learnMore, learnTick, patchArticle, setLearnPrefs, useLearn, type TickResult } from '../ai/brain/learn'
import { AddressLine, bornLine, DealBadge, StepList, WhoMark } from './DealCard'
import { topicOf } from '../core/meaning'
import { Sheet, useNow } from './kit'

type S = ReturnType<typeof useStore.getState>

function ringFor(t: Task, s: S, now: Date, pct: number, flag: RingInfo['flag']): LineItem {
  const r = buildRings(s, now).find((x) => x.taskId === t.id)
  return { ring: { ...(r ?? { id: `task:${t.id}`, kind: 'task', title: t.title, why: '', sub: '', taskId: t.id, mine: !t.assigneeId }), pct, flag } } as LineItem
}

// ───── Процесс: ассистент ─────

/** Пост ассистента: что сделал по шагам, почему так, выборы с другими вариантами. */
export function WorkPost({ taskId, s, now, more = 0 }: { taskId: string; s: S; now: Date; more?: number }) {
  const t = s.tasks.find((x) => x.id === taskId)
  const work = useWork()
  const [fix, setFix] = useState(false)
  const [text, setText] = useState('')
  const w = t?.work
  const item = useMemo(() => (t && w ? ringFor(t, s, now, w.share, w.decisions.some((d) => !d.verdict) ? 'you' : 'none') : null), [t, w, s, now])
  if (!t || !w || !item) return null
  const goal = t.goalId ? s.goals.find((g) => g.id === t.goalId) : undefined
  const open = w.decisions.filter((d) => !d.verdict).length
  const busy = work.taskId === t.id
  const redo = (hint: string) => {
    if (!brainReady()) { s.say('Подключите умного помощника в Настройках, чтобы ассистент мог переделать'); return }
    void doBase(t.id, { any: true, hint })
  }
  const setVerdict = (d: WorkDecision, verdict: string) => {
    const decisions = w.decisions.map((x) => (x.id === d.id ? { ...x, verdict } : x))
    s.updateTask(t.id, { work: { ...w, decisions } }, verdict === 'ok' ? `Вы согласились: ${d.chose}` : `Вы выбрали другой вариант: ${verdict}`)
    if (verdict !== 'ok') redo(`вместо «${d.chose}» взять «${verdict}»`)
  }
  const send = () => {
    const h = text.trim()
    if (!h) return
    setText('')
    setFix(false)
    redo(h)
  }
  return (
    <article className={`dcard v8 wpost ${open ? 's-you' : ''}`} aria-label={`Ассистент: ${t.title}`}>
      <AddressLine t={t} goals={s.goals} tasks={s.tasks} spaceName={s.spaces.find((x) => x.id === t.spaceId)?.name} onOpen={(id: string) => s.openGoal(id)} />
      <div className="dc-head">
        <WhoMark assistant />
        <span className="dc-hw"><b>Ассистент</b><span>{bornLine(t, now, 'assistant')}</span></span>
        <DealBadge t={t} icon={topicOf(t.title)} />
      </div>
      <button className="dc-main v8" onClick={() => (goal ? s.openGoal(goal.id) : s.openTask(t.id))} aria-label={`Открыть: ${t.title}`}>
        <span className="dc-title">{t.title}</span>
        <span className="dc-now"><b>Сейчас:</b> {busy ? 'переделывает по вашей правке' : open > 0 ? `сделал основу, ждёт вашего выбора: ${open}` : 'основа готова'}</span>
        <span className="dc-bar"><i style={{ width: `${Math.max(w.share, 3)}%` }} /></span>
        <span className="dc-barl"><span>{w.steps.length ? `${w.steps.length} ${w.steps.length % 10 === 1 && w.steps.length !== 11 ? 'шаг сделан' : 'шага сделано'}` : 'основа'}</span>{open > 0 && <b>ждёт вашего выбора</b>}</span>
        {more > 0 && <span className="dc-more">Ещё {more} по этому проекту</span>}
      </button>
      <div className="wp-body">
        {busy ? (
          <div className="wp-live"><RefreshCw size={15} className="spin" /> Переделываю… {work.text && <span className="wp-live-t">{work.text.slice(-160)}</span>}</div>
        ) : (
          <>
            {w.steps.length > 0 && (
              <StepList steps={w.steps.map((x) => ({ text: x, state: 'done' as const }))} now={now} />
            )}
            {w.approach && <p className="wp-why"><b>Почему так:</b> {w.approach}</p>}
            {w.decisions.map((d) => <Choice key={d.id} d={d} onOk={() => setVerdict(d, 'ok')} onAlt={(a) => setVerdict(d, a)} />)}
          </>
        )}
        {fix && (
          <form className="wp-fix" onSubmit={(e) => { e.preventDefault(); send() }}>
            <input className="inp" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Что поменять: «сначала тест, потом эскизы»" aria-label="Что поправить" enterKeyHint="send" />
            <button className="dc-cta" type="submit" disabled={!text.trim()} aria-label="Отправить правку"><Send size={17} /></button>
          </form>
        )}
      </div>
      <div className="dc-acts">
        <button className="dc-btn" onClick={() => setFix((v) => !v)} disabled={busy}><Pencil size={16} /> Поправить</button>
        <button className="dc-btn" onClick={() => (goal ? s.openGoal(goal.id) : s.openTask(t.id))}>{goal ? 'Этапы' : 'Результат'} <ChevronRight size={16} /></button>
      </div>
    </article>
  )
}

function Choice({ d, onOk, onAlt }: { d: WorkDecision; onOk: () => void; onAlt: (a: string) => void }) {
  const done = !!d.verdict
  return (
    <div className={`wp-dec ${done ? 'done' : ''}`}>
      <div className="wp-dec-k">Выбрал</div>
      <div className="wp-dec-t">{d.chose}</div>
      {d.why && <div className="wp-dec-why">{d.why}</div>}
      {done ? (
        <div className="wp-dec-v"><Check size={14} strokeWidth={3} /> {d.verdict === 'ok' ? 'Вы согласны' : `Вы выбрали: ${d.verdict}`}</div>
      ) : (
        <>
          {d.alts.length > 0 && (
            <div className="wp-alts" aria-label="Другие варианты">
              {d.alts.map((a) => <button key={a} className="wp-alt" onClick={() => onAlt(a)}>Взять: {a}</button>)}
            </div>
          )}
          <button className="dc-cta wp-ok" onClick={onOk}>Согласен</button>
        </>
      )}
    </div>
  )
}

// ───── Процесс: человек ─────

const QUICK = [
  { id: 'ok', label: 'Принято', text: 'Принято, спасибо!' },
  { id: 'slow', label: 'Долго', text: 'Видел. Можно побыстрее? Если что-то мешает — напиши, помогу.' },
  { id: 'wrong', label: 'Не так', text: '' },
] as const

/** Под ответом человека: быстрые реакции и комментарий ему по делу. Ниже — ваша переписка после его поста. */
export function PeopleReact({ t, person, since }: { t: Task; person: Person; since: string }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const name = firstName(person.name)
  const after = s.messages.filter((m) => m.taskId === t.id && m.at > since && m.state !== 'cancelled').slice(-3)
  const mine = after.filter((m) => m.from === 'assistant')
  const picked = QUICK.find((q) => q.text && mine.some((m) => m.text === q.text))?.id
  const react = (q: typeof QUICK[number]) => {
    if (q.id === 'wrong') { setOpen(true); setText('Не так: '); return }
    if (q.id === 'ok' && t.status === 'review') { s.decide(t.id, true); return }
    s.tell(t.id, q.text)
  }
  const send = () => {
    const x = text.trim()
    if (!x || x === 'Не так:') return
    s.tell(t.id, x)
    setText('')
    setOpen(false)
  }
  return (
    <div className="preact">
      <div className="pr-quick" role="group" aria-label={`Реакция для ${name}`}>
        {/* Принять работу уже можно главной кнопкой карточки: второе «Принято» не нужно */}
        {QUICK.filter((q) => !(q.id === 'ok' && (t.status === 'review' || t.decision?.kind === 'accept'))).map((q) => (
          <button key={q.id} className={`pr-q q-${q.id} ${picked === q.id ? 'on' : ''}`} onClick={() => react(q)}>{q.label}</button>
        ))}
      </div>
      {after.length > 0 && (
        <div className="pr-thread">
          {after.map((m) => <div key={m.id} className="pr-msg"><b>{m.from === 'assistant' ? 'Вы' : name}</b> {m.text}</div>)}
        </div>
      )}
      {open ? (
        <form className="wp-fix" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input className="inp" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={`Комментарий ${name}…`} aria-label={`Комментарий ${name}`} enterKeyHint="send" />
          <button className="dc-cta" type="submit" disabled={!text.trim()} aria-label="Отправить"><Send size={17} /></button>
        </form>
      ) : (
        <button className="pr-inp" onClick={() => setOpen(true)}>Комментарий {name}…</button>
      )}
    </div>
  )
}

// ───── Подсказки от ассистента ─────

/** Подсказки по делам в ленте. Пока лента открыта, по одной ищет следующую, если сегодня ещё можно. */
export function LearnFeed({ s }: { s: S }) {
  const learn = useLearn()
  const smart = useSmart()
  const [reading, setReading] = useState<Article | null>(null)
  const [privacy, setPrivacy] = useState(false)
  // Догрузка: 'done' — по всем делам всё прочитано, пока дела не изменятся или человек не потянет вниз
  // Дела поменялись — снова есть что искать
  const sig = `${s.tasks.length}:${s.goals.length}`
  const [got, setGot] = useState<{ r: TickResult; sig: string } | null>(null)
  const more = got?.sig === sig ? got.r : null
  const loading = useRef(false)
  const end = useRef<HTMLDivElement>(null)
  const pull = usePull(() => loadMore(true))
  useEffect(() => {
    if (!learn.prefs.on) return
    const go = () => { void learnTick() }
    const first = setTimeout(go, 2500)
    const every = setInterval(go, 90_000)
    return () => { clearTimeout(first); clearInterval(every) }
  }, [learn.prefs.on, smart])

  async function loadMore(fresh = false) {
    if (loading.current) return
    loading.current = true
    const before = useLearn.getState().list.filter((a) => !a.empty).length
    const r = await learnMore()
    loading.current = false
    setGot({ r, sig })
    if (fresh) {
      const list = useLearn.getState().list
      const made = list.filter((a) => !a.empty).length > before ? list[list.length - 1] : null
      s.say(made ? `Новая подсказка: «${made.title}»` : r === 'done' || r === 'none' ? 'Новых подсказок пока нет: по делам всё есть' : r === 'off' ? 'Подсказки ищутся, когда подключён ИИ и есть интернет' : 'Уже ищу подсказку…')
    }
  }

  // Долистал до конца — подгружаем следующую подсказку. Только по прокрутке человека, чтобы не тратить ИИ впустую.
  useEffect(() => {
    if (!learn.prefs.on || more === 'done' || more === 'off') return
    let t = 0
    const onScroll = () => {
      if (t) return
      t = window.setTimeout(() => {
        t = 0
        const el = end.current
        if (el && !useLearn.getState().busy && el.getBoundingClientRect().top < window.innerHeight + 500) void loadMore()
      }, 200)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(t) }
  }, [learn.prefs.on, more]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => shownArticles(learn.list, s), [learn.list, s.tasks, s.goals]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!learn.prefs.on) return null
  const ready = brainReady()
  return (
    <>
      {pull > 0 && (
        <div className="pull" style={{ opacity: Math.min(1, pull / PULL_AT), transform: `translate(-50%, ${Math.round(pull / 3)}px)` }} aria-hidden="true">
          <RefreshCw size={18} className={pull >= PULL_AT ? 'on' : ''} style={{ transform: `rotate(${pull * 4}deg)` }} />
          <span>{pull >= PULL_AT ? 'Отпустите — найду новую подсказку' : 'Потяните, чтобы обновить подсказки'}</span>
        </div>
      )}
      {(shown.length > 0 || learn.busy) && <div className="fsec-h" style={{ padding: '16px 2px 4px' }}>Подсказки от ассистента</div>}
      {shown.map((a) => <LearnPost key={a.id} a={a} s={s} onRead={() => { setReading(a); patchArticle(a.id, { read: true }) }} onPrivacy={() => setPrivacy(true)} />)}
      <div ref={end} className="lp-end">
        {learn.busy ? (
          <div className="lpost-wait"><span className="spin" /> {shown.length ? 'Ищу ещё по вашим делам…' : 'Ищу полезное по вашим делам…'}</div>
        ) : !ready ? null : more === 'done' ? (
          <div className="lp-done"><Check size={16} /> Вы в курсе по всем делам. Новые подсказки появятся с новыми делами</div>
        ) : (
          <button className="lp-more" onClick={() => void loadMore()}><BookOpen size={16} /> Ещё подсказки по делам</button>
        )}
      </div>
      {reading && <Reader a={learn.list.find((x) => x.id === reading.id) ?? reading} s={s} onClose={() => setReading(null)} onNext={(n) => setReading(n)} next={shown.find((x) => x.id !== reading.id && !x.read)} />}
      {privacy && <SentSheet onClose={() => setPrivacy(false)} />}
    </>
  )
}

const PULL_AT = 64

/** Потянуть вниз в самом верху страницы — обновить. Возвращает, на сколько сейчас потянули. */
function usePull(onPull: () => void): number {
  const [d, setD] = useState(0)
  const cb = useRef(onPull)
  useEffect(() => { cb.current = onPull })
  useEffect(() => {
    let y0: number | null = null
    let cur = 0
    const start = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null
      y0 = window.scrollY <= 0 && !t?.closest('.sheet, .strip, input, textarea') ? e.touches[0].clientY : null
    }
    const move = (e: TouchEvent) => {
      if (y0 === null) return
      const dy = e.touches[0].clientY - y0
      if (dy <= 0 || window.scrollY > 0) { if (cur) { cur = 0; setD(0) } return }
      cur = Math.min(96, dy / 2)
      setD(cur)
    }
    const stop = () => {
      if (y0 !== null && cur >= PULL_AT) cb.current()
      y0 = null
      if (cur) { cur = 0; setD(0) }
    }
    window.addEventListener('touchstart', start, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend', stop)
    window.addEventListener('touchcancel', stop)
    return () => {
      window.removeEventListener('touchstart', start)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', stop)
      window.removeEventListener('touchcancel', stop)
    }
  }, [])
  return d
}

/** К какому делу подсказка и чьё оно. */
function whose(a: Article, s: S): { label: string; task?: Task; person?: Person } {
  const [kind, id] = a.key.split(':')
  if (kind === 'goal') {
    const g = s.goals.find((x) => x.id === id)
    return { label: g ? `к проекту «${g.title}»` : '' }
  }
  const t = s.tasks.find((x) => x.id === id)
  const person = t?.assigneeId ? s.people.find((p) => p.id === t.assigneeId) : undefined
  return { label: t ? `к делу ${person ? `${firstName(person.name)} ` : ''}«${t.title}»` : '', task: t, person }
}

function LearnPost({ a, s, onRead, onPrivacy }: { a: Article; s: S; onRead: () => void; onPrivacy: () => void }) {
  const w = whose(a, s)
  const add = () => { const n = addToTask(a); s.say(n ? `Добавил в дело: ${n}` : 'Эти пункты уже есть в деле') }
  return (
    <article className="dcard lpost hint" aria-label={`Подсказка: ${a.title}`}>
      <button className="hint-tag" onClick={() => (w.task ? s.openTask(w.task.id) : onRead())}>Подсказка · {w.label.replace(/^к /, '')}</button>
      <button className="lp-main" onClick={onRead}>
        <span className="lp-title">{a.title}</span>
        {a.lead && <span className="lp-lead">{a.lead}</span>}
      </button>
      {a.forTask.length > 0 && <ul className="hint-todo">{a.forTask.slice(0, 3).map((x) => <li key={x}><Check size={14} strokeWidth={2.4} />{x}</li>)}</ul>}
      {a.fact && <div className="hint-fact"><b>{a.fact.big}</b><span>{a.fact.text}</span></div>}
      <div className="dc-acts">
        {a.added ? <span className="wp-dec-v"><Check size={14} strokeWidth={3} /> В деле</span> : <button className="qbtn" onClick={add}><Plus size={15} /> В дело</button>}
        <button className="qbtn2" onClick={onRead}>Читать · {a.minutes} мин</button>
        <span className="grow" />
        <button className={`dc-btn ic ${a.liked ? 'on' : ''}`} aria-label={a.liked ? 'Полезно' : 'Отметить: полезно'} onClick={() => patchArticle(a.id, { liked: !a.liked })}><Heart size={18} fill={a.liked ? 'currentColor' : 'none'} /></button>
        <button className="dc-btn ic" aria-label="Не то: больше по этому делу не искать" onClick={() => { patchArticle(a.id, { hidden: true }); s.say('Понял, по этому делу больше не ищу') }}><X size={18} /></button>
        <button className="dc-btn ic" aria-label="Что ушло в интернет" onClick={onPrivacy}><Lock size={16} /></button>
      </div>
    </article>
  )
}

/** «Собрано из: drom.ru, zr.ru · дек 2026». */
function fromLine(a: Article): string {
  const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
  const doms = a.domains?.length ? a.domains : [...new Set(a.sources.map((x) => (x.from === 'wiki' ? 'Википедия' : x.from === 'science' ? 'OpenAlex' : x.title)))]
  const m = a.month ? (() => { const [y, mm] = a.month!.split('-'); return ` · ${MONTHS[Number(mm) - 1] ?? ''} ${y}` })() : ''
  return doms.length ? `Собрано из: ${doms.join(', ')}${m}` : 'Знания ассистента'
}

/** Выжимка на 1–2 минуты: что важно, как сделать, частые ошибки, для вашего дела. Источники — по нажатию. */
function Reader({ a, s, onClose, next, onNext }: { a: Article; s: S; onClose: () => void; next?: Article; onNext: (a: Article) => void }) {
  const w = whose(a, s)
  const [src, setSrc] = useState(false)
  const sec = a.sections
  const parts: [string, string][] = sec
    ? [['Что важно', sec.important], ['Как сделать', sec.how], ['Частые ошибки', sec.mistakes], ['Для вашего дела', sec.forYou]]
    : a.paras.map((p, i) => [i === 0 ? 'Что важно' : '', p] as [string, string])
  return (
    <Sheet title={w.label ? `Подсказка ${w.label}` : 'Подсказка'} onClose={onClose}>
      <article className="reader">
        <h1 className="rd-title">{a.title}</h1>
        {a.lead && <p className="rd-lead">{a.lead}</p>}
        {a.fact && <div className="rd-fact"><b>{a.fact.big}</b><span>{a.fact.text}</span></div>}
        {parts.filter(([, t]) => !!t).map(([h, t], i) => (
          <section key={i} className="rd-sec">{h && <h2>{h}</h2>}<p className="rd-p">{t}</p></section>
        ))}
        {a.forTask.length > 0 && (
          <section className="rd-mean">
            <h2>Что сделать</h2>
            <ul>{a.forTask.map((x) => <li key={x}>{x}</li>)}</ul>
            {a.added ? <div className="wp-dec-v"><Check size={14} strokeWidth={3} /> Добавлено в дело</div>
              : <button className="qbtn" onClick={() => { const n = addToTask(a); s.say(n ? `Добавил в дело: ${n}` : 'Эти пункты уже есть в деле') }}><Plus size={15} /> В дело</button>}
          </section>
        )}
        <button className="rd-from" onClick={() => setSrc((v) => !v)} aria-expanded={src}>{fromLine(a)}</button>
        {src && (
          <section className="rd-src">
            {a.sources.map((x, i) => <a key={x.url + i} href={x.url} target="_blank" rel="noreferrer">{x.title} — {(() => { try { return new URL(x.url).hostname.replace(/^www\./, '') } catch { return x.url } })()}</a>)}
          </section>
        )}
        {next && (
          <button className="rd-next" onClick={() => { patchArticle(next.id, { read: true }); onNext(next) }}>
            <Sparkles size={18} />
            <span><span className="small muted">Следующая подсказка · {whose(next, s).label}</span><b>{next.title}</b></span>
            <ChevronRight size={18} />
          </button>
        )}
      </article>
    </Sheet>
  )
}

/** Что уходило в интернет сегодня и настройки подсказок. */
function SentSheet({ onClose }: { onClose: () => void }) {
  const learn = useLearn()
  const now = useNow()
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const today = learn.sent.filter((x) => new Date(x.at) >= start).slice().reverse()
  return (
    <Sheet title="Что ушло в интернет" onClose={onClose}>
      <p className="small muted">Только темы дел. Имена, телефоны, суммы, адреса и переписка не уходят никогда.</p>
      {today.length ? (
        <ul className="sent-list">
          {today.map((x, i) => <li key={i}><b>«{x.q}»</b><span>{x.to} · {new Date(x.at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</span></li>)}
        </ul>
      ) : <p className="small muted">Сегодня ничего не уходило.</p>}
      <div className="sent-set">
        <label className="sent-row"><span>Подсказки по моим делам</span><input type="checkbox" checked={learn.prefs.on} onChange={(e) => setLearnPrefs({ on: e.target.checked })} /></label>
        <label className="sent-row"><span>И по делам моих людей</span><input type="checkbox" checked={learn.prefs.people} onChange={(e) => setLearnPrefs({ people: e.target.checked })} /></label>
        <div className="sent-row"><span>Сами, без прокрутки, в день</span>
          <span className="stepper">
            <button className="icon-btn" aria-label="Меньше" onClick={() => setLearnPrefs({ perDay: Math.max(1, learn.prefs.perDay - 1) })}><Minus size={16} /></button>
            <b>{learn.prefs.perDay}</b>
            <button className="icon-btn" aria-label="Больше" onClick={() => setLearnPrefs({ perDay: Math.min(PER_DAY_MAX, learn.prefs.perDay + 1) })}><Plus size={16} /></button>
          </span>
        </div>
      </div>
    </Sheet>
  )
}
