// Кольца-сторис: лента колец сверху главного экрана, лист дела по нажатию и выбор фильтра.
// Внутри кольца — лицо исполнителя, иначе значок сферы; свою картинку можно выбрать в листе дела.
// На кольце один знак: синяя точка — ваш ход, жёлтый треугольник — застряло. Нет знака — всё идёт.

import {
  BookOpen, Briefcase, CalendarClock, Car, ChevronDown, FileText, Flag, Gift, HeartPulse, Home as HomeIcon, Mic,
  Plane, Plus, Presentation, ShoppingCart, Store as StoreIcon, Users, X, type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { LineItem } from '../core/line'
import { projectSteps } from '../core/line'
import type { RingInfo } from '../core/rings'
import { involves, shortTitle, withName, type StoryFilter } from '../core/stories'
import { quickAct, QUICK_LABEL } from '../core/zones'
import { firstName, fmtDue, fmtShort, initials, plural } from '../lib/format'
import { useStore } from '../store'
import type { Person } from '../types'
import { Sheet } from './kit'

export const STORY_ICONS: Record<string, LucideIcon> = {
  work: Briefcase, home: HomeIcon, doc: FileText, cart: ShoppingCart, book: BookOpen, car: Car,
  health: HeartPulse, trip: Plane, gift: Gift, slides: Presentation, store: StoreIcon, flag: Flag, people: Users, date: CalendarClock,
}
const ICON_BG: Record<string, string> = {
  work: '#3F51D0', home: '#B45309', doc: '#2F6FDB', cart: '#BE185D', book: '#2563EB', car: '#475569', health: '#C2410C',
  trip: '#0E7490', gift: '#9333EA', slides: '#7A3FD0', store: '#0F766E', flag: '#16161D', people: '#4B3FF0', date: '#5E5E6A',
}

type S = ReturnType<typeof useStore.getState>

const C = (r: number) => 2 * Math.PI * r
const arcOf = (f: RingInfo['flag']) => (f === 'you' ? 'var(--accent)' : f === 'stuck' ? 'var(--amber)' : 'var(--ok)')

/** Что внутри кольца: своя картинка, лицо исполнителя или значок сферы. */
function face(it: LineItem, s: S): { icon?: string; person?: Person } {
  const r = it.ring
  const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const own = r.kind === 'goal' ? g?.icon : t?.icon
  if (own && STORY_ICONS[own]) return { icon: own }
  if (r.kind === 'memo') return { icon: 'date' }
  if (r.kind === 'goal') return { icon: 'flag' }
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  if (p) return { person: p }
  const sp = s.spaces.find((x) => x.id === t?.spaceId)
  return { icon: sp?.type === 'family' || /дом|семь/i.test(sp?.name ?? '') ? 'home' : 'work' }
}

/** Кольцо с картинкой и одним знаком. size — внешний диаметр. */
export function StoryRing({ it, s, size = 68 }: { it: LineItem; s: S; size?: number }) {
  const r = it.ring
  const w = size >= 60 ? 3.5 : 3
  const rad = size / 2 - w / 2
  const inner = size - 2 * (w + 3)
  const f = face(it, s)
  const Icon = f.icon ? STORY_ICONS[f.icon] : null
  const pct = Math.max(r.pct, 2)
  return (
    <span className="sring" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke="var(--line3)" strokeWidth={w} />
        <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={arcOf(r.flag)} strokeWidth={w} strokeLinecap="round"
          strokeDasharray={`${(C(rad) * Math.min(pct, 100)) / 100} ${C(rad)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span className="sface" style={{ width: inner, height: inner, background: f.person ? f.person.color : ICON_BG[f.icon ?? 'work'] }}>
        {f.person ? <span className="sini" style={{ fontSize: Math.round(inner * 0.33) }}>{initials(f.person.name)}</span>
          : Icon ? <Icon size={Math.round(inner * 0.44)} color="#FFF" strokeWidth={1.9} /> : null}
      </span>
      {r.flag === 'you' && <span className="sbadge you"><i /></span>}
      {r.flag === 'stuck' && (
        <span className="sbadge stuck">
          <svg width="10" height="10" viewBox="0 0 10 10"><path d="M5 1.2l3.8 7H1.2z" fill="#FFF" /></svg>
        </span>
      )}
    </span>
  )
}

/** Лента колец. Первое кольцо — «Новое дело», последнее — «+N Все дела». */
export function StoryStrip({ rings, more, s, onOpen, onAll, onAdd }: {
  rings: LineItem[]; more: number; s: S; onOpen: (i: number) => void; onAll: () => void; onAdd: () => void
}) {
  return (
    <div className="strip" role="list" aria-label="Дела">
      <button className="scell" onClick={onAdd} aria-label="Новое дело: сказать или написать">
        <span className="sring add"><Mic size={24} strokeWidth={2.1} /><span className="sadd"><Plus size={14} strokeWidth={3} /></span></span>
        <span className="slab">Новое</span>
      </button>
      {rings.map((it, i) => {
        const r = it.ring
        const state = r.flag === 'you' ? 'нужен ваш ход' : r.flag === 'stuck' ? 'застряло' : 'идёт'
        return (
          <button key={r.id} role="listitem" className={`scell ${r.flag !== 'none' ? 'hot' : ''}`} onClick={() => onOpen(i)} aria-label={`${r.title}: ${state}, ${r.pct}%`}>
            <StoryRing it={it} s={s} />
            <span className="slab">{shortTitle(r.title)}</span>
          </button>
        )
      })}
      {more > 0 && (
        <button className="scell" onClick={onAll} aria-label={`Ещё ${more}: все дела списком`}>
          <span className="sring more"><b>+{more}</b></span>
          <span className="slab">Все дела</span>
        </button>
      )}
    </div>
  )
}

/** Кнопка фильтра в шапке: «Все ▾», «Работа ▾» или «С Диной ✕». */
export function FilterButton({ f, s, onOpen, onReset }: { f: StoryFilter; s: S; onOpen: () => void; onReset: () => void }) {
  if (f.kind === 'person') {
    const p = s.people.find((x) => x.id === f.id)
    return (
      <span className="fbtn on">
        <button className="fbtn-main" onClick={onOpen} aria-label={`Фильтр: дела с ${p?.name ?? ''}. Сменить`}>
          {p && <span className="fav" style={{ background: p.color }}>{initials(p.name)}</span>}
          С {withName(firstName(p?.name ?? ''))}
        </button>
        <button className="fbtn-x" onClick={onReset} aria-label="Показать все дела"><X size={16} strokeWidth={2.4} /></button>
      </span>
    )
  }
  const name = f.kind === 'space' ? s.spaces.find((x) => x.id === f.id)?.name ?? 'Все' : 'Все'
  return <button className="fbtn" onClick={onOpen} aria-label={`Фильтр: ${name}. Сменить`}>{name} <ChevronDown size={16} strokeWidth={2.4} /></button>
}

/** Шторка фильтра: все, сферы и люди (по сферам, у кого больше дел — раньше). */
export function FilterSheet({ f, s, people, onPick, onClose }: {
  f: StoryFilter; s: S; people: { id: string; n: number }[]; onPick: (f: StoryFilter) => void; onClose: () => void
}) {
  const groups = s.spaces.map((sp) => ({ sp, list: people.filter((x) => s.people.find((p) => p.id === x.id)?.spaceId === sp.id) })).filter((g) => g.list.length)
  const rest = people.filter((x) => !groups.some((g) => g.list.includes(x)))
  const opt = (label: string, nf: StoryFilter, on: boolean) => (
    <button key={label} className={`frow ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick(nf)}>{label}</button>
  )
  const grid = (list: { id: string; n: number }[]) => (
    <div className="fgrid">
      {list.map((x) => {
        const p = s.people.find((q) => q.id === x.id)!
        const on = f.kind === 'person' && f.id === x.id
        return (
          <button key={x.id} className={`fperson ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick({ kind: 'person', id: x.id })}
            aria-label={`${p.name}: ${x.n} ${plural(x.n, ['дело', 'дела', 'дел'])}`}>
            <span className="fp-av" style={{ background: p.color }}>{initials(p.name)}<b>{x.n}</b></span>
            <span className="fp-n">{firstName(p.name)}</span>
          </button>
        )
      })}
    </div>
  )
  return (
    <Sheet title="Показать" onClose={onClose}>
      <div className="frows">
        {opt('Все дела', { kind: 'all' }, f.kind === 'all')}
        {s.spaces.map((sp) => opt(sp.name, { kind: 'space', id: sp.id }, f.kind === 'space' && f.id === sp.id))}
      </div>
      {people.length > 0 && <p className="fhint">Встретились с человеком? Нажмите на него — покажу всё, что с ним связано.</p>}
      {groups.map((g) => <div key={g.sp.id}><div className="fgh">{g.sp.name}</div>{grid(g.list)}</div>)}
      {rest.length > 0 && grid(rest)}
    </Sheet>
  )
}

/** Лист дела из ленты: полоски как в сторис, что нужно от вас, ход дела, переписка, одна главная кнопка. */
export function StorySheet({ rings, index, s, filter, onIndex, onClose }: {
  rings: LineItem[]; index: number; s: S; filter: StoryFilter; onIndex: (i: number) => void; onClose: () => void
}) {
  const it = rings[index]
  const [text, setText] = useState('')
  const [pics, setPics] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)
  if (!it) return null
  const r = it.ring
  const t = r.taskId && r.kind === 'task' ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const act = quickAct(it, s)
  const go = (d: number) => { setText(''); setPics(false); onIndex((index + d + rings.length) % rings.length) }
  const who = filter.kind === 'person' ? involves(it, filter.id, s) : null
  const now = new Date()
  const sub = [r.kind === 'goal' ? 'Проект' : p ? firstName(p.name) : r.kind === 'memo' ? 'Память о сроках' : 'Вы', r.due ? `до ${fmtDue(r.due, false, now)}` : '', `${r.pct}%`].filter(Boolean).join(' · ')

  const runAct = () => {
    const a = useStore.getState()
    if (!act) return
    if (act === 'open' || !t) { if (r.memoId) a.openMemo(r.memoId); else if (t) a.openTask(t.id); return }
    if (act === 'accept' || act === 'agree') a.decide(t.id, true)
    else if (act === 'send') { if (t.decision?.kind === 'draft') a.sendDraft(t.id, t.decision.draft); else a.openTask(t.id) }
    else if (act === 'answer') a.openTask(t.id)
    else if (act === 'remind') a.remind(t.id)
    else if (act === 'done') { a.setStatus(t.id, 'done'); a.say(`Готово: ${t.title}`) }
  }

  let timeline: ReactNode
  if (g) {
    const steps = projectSteps(g, s, now)
    const firstOpen = steps.findIndex((x) => x.task.status !== 'done')
    const from = Math.max(0, Math.min(firstOpen < 0 ? steps.length - 5 : firstOpen - 2, steps.length - 5))
    timeline = (
      <ol className="tl">
        {steps.slice(from, from + 5).map((x, i) => {
          const st = x.task.status === 'done' ? 'is-done' : from + i === firstOpen ? 'is-now' : 'is-next'
          const q = x.task.assigneeId ? s.people.find((y) => y.id === x.task.assigneeId) : undefined
          return (
            <li key={x.task.id} className={`tl-i ${st}`}>
              <span className="tl-dot" aria-hidden="true" />
              <span className="tl-t"><b>{x.task.title}</b><span>{q ? firstName(q.name) : 'Вы'}{x.task.due ? ` · ${fmtDue(x.task.due, false, now)}` : ''}</span></span>
              {q && <span className="tl-av" style={{ background: q.color }}>{initials(q.name)}</span>}
            </li>
          )
        })}
      </ol>
    )
  } else if (t) {
    const hist = t.history.slice(-3).reverse()
    timeline = hist.length ? (
      <ol className="tl small">
        {hist.map((h, i) => (
          <li key={i} className={`tl-i ${i === 0 ? 'is-now' : 'is-done'}`}>
            <span className="tl-dot" aria-hidden="true" />
            <span className="tl-t"><b>{h.text}</b><span>{fmtShort(h.at, now)}</span></span>
          </li>
        ))}
      </ol>
    ) : null
  }

  const chat = t ? s.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').slice(-2) : []
  const pick = (key: string) => {
    if (g) s.updateGoal(g.id, { icon: key })
    else if (t) s.updateTask(t.id, { icon: key })
    setPics(false)
  }

  return (
    <Sheet title={r.kind === 'goal' ? 'Проект' : 'Дело'} onClose={onClose}>
      <div
        className="story"
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
        onTouchEnd={(e) => {
          const st = touch.current
          touch.current = null
          if (!st) return
          const dx = e.changedTouches[0].clientX - st.x
          const dy = e.changedTouches[0].clientY - st.y
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1)
        }}
      >
        {rings.length > 1 && (
          <div className="sbars" role="tablist" aria-label="Дела в ленте">
            {rings.map((x, i) => (
              <button key={x.ring.id} role="tab" aria-selected={i === index} aria-label={x.ring.title} className={`sbar ${i < index ? 'past' : i === index ? 'cur' : ''}`} onClick={() => go(i - index)}><i /></button>
            ))}
          </div>
        )}
        <div className="shead">
          <StoryRing it={it} s={s} size={56} />
          <div className="grow">
            <h2>{r.title}</h2>
            <div className="small muted">{sub}{who === 'with' ? ' · обсудить' : ''}</div>
          </div>
        </div>

        {r.flag !== 'none' && (
          <div className={`sneed f-${r.flag}`}>
            <div className="sneed-t">{r.why}</div>
            <div className="row" style={{ gap: 8 }}>
              {act && act !== 'open' && <button className="btn dark" onClick={runAct}>{QUICK_LABEL[act]}</button>}
              <button className="btn line" onClick={() => (r.memoId ? s.openMemo(r.memoId) : t ? s.openTask(t.id) : g && s.openGoal(g.id))}>Подробнее</button>
            </div>
          </div>
        )}

        {timeline && <section><h3 className="slabel">Ход дела</h3>{timeline}</section>}

        {p && t && (
          <section>
            <h3 className="slabel">Переписка с {withName(firstName(p.name))}</h3>
            {chat.map((m) => <div key={m.id} className={`bub ${m.from === 'them' ? 'b-them' : 'b-me'}`}>{m.text}</div>)}
            <form className="schat" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { s.tell(t.id, text); setText('') } }}>
              <input className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Написать ${firstName(p.name)}…`} aria-label={`Сообщение для ${p.name}`} enterKeyHint="send" />
              <button className="btn dark" type="submit" disabled={!text.trim()}>Отправить</button>
            </form>
          </section>
        )}

        {pics ? (
          <div className="spics" role="group" aria-label="Картинка в кольце">
            {Object.entries(STORY_ICONS).map(([k, I]) => (
              <button key={k} className="spic" style={{ background: ICON_BG[k] }} onClick={() => pick(k)} aria-label={`Картинка: ${k}`}><I size={20} color="#FFF" /></button>
            ))}
          </div>
        ) : (r.kind !== 'memo' && <button className="link muted" onClick={() => setPics(true)}>Сменить картинку в кольце</button>)}

        <div className="sfoot">
          {t && t.status !== 'done' && !t.assigneeId && <button className="btn dark big" onClick={() => { s.setStatus(t.id, 'done'); s.say(`Готово: ${t.title}`); if (rings.length > 1) go(1); else onClose() }}>Готово</button>}
          {t && t.assigneeId && r.flag === 'none' && <button className="btn dark big" onClick={() => s.remind(t.id)}>Спросить, как дела</button>}
          {g && <button className="btn dark big" onClick={() => s.openGoal(g.id)}>Весь план</button>}
          {rings.length > 1 && <button className="btn line" onClick={() => go(1)} aria-label="Следующее дело">Дальше ›</button>}
        </div>
      </div>
    </Sheet>
  )
}
