// Кольца-сторис: лента колец сверху главного экрана, лист дела по нажатию и выбор фильтра.
// Внутри кольца — лицо исполнителя, иначе значок сферы; свою картинку можно выбрать в листе дела.
// На кольце один знак: синяя точка — ваш ход, жёлтый треугольник — застряло. Нет знака — всё идёт.

import {
  BookOpen, Briefcase, CalendarClock, Car, ChevronDown, FileText, Flag, Gift, HeartPulse, Home as HomeIcon, ListTodo, Phone, UtensilsCrossed, Wallet, Bell, Trash2, Camera, Check, Clock, Maximize2, Pencil, Send, UserPlus,
  Plane, Presentation, Clapperboard, Paintbrush, Dumbbell, GraduationCap, Factory, Laptop, Music, ShoppingCart, Store as StoreIcon, Users, X, type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { LineItem } from '../core/line'
import { projectSteps } from '../core/line'
import { involves, withName, type StoryFilter } from '../core/stories'
import { ringLabel, topicOf } from '../core/meaning'
import { quickAct, QUICK_LABEL } from '../core/zones'
import { firstName, fmtDue, fmtShort, initials, plural } from '../lib/format'
import { useStore } from '../store'
import type { Person, Task } from '../types'
import { Sheet } from './kit'
import { Picker } from './Assign'
import { MediaSection, PhotoPick } from './Media'

export const STORY_ICONS: Record<string, LucideIcon> = {
  work: Briefcase, home: HomeIcon, doc: FileText, cart: ShoppingCart, book: BookOpen, car: Car,
  money: Wallet, phone: Phone, food: UtensilsCrossed, task: ListTodo,
  health: HeartPulse, trip: Plane, gift: Gift, slides: Presentation, store: StoreIcon, flag: Flag, people: Users, date: CalendarClock,
  film: Clapperboard, paint: Paintbrush, sport: Dumbbell, study: GraduationCap, factory: Factory, tech: Laptop, music: Music,
}
/** Яркие заливки внутри кольца: у каждой картинки свой градиент. */
const ICON_BG: Record<string, string> = {
  work: 'linear-gradient(135deg,#3D5AFE,#00B8FF)', home: 'linear-gradient(135deg,#FF8A00,#FF3D71)', doc: 'linear-gradient(135deg,#00C6FF,#0072FF)',
  cart: 'linear-gradient(135deg,#FF3CAC,#784BA0)', book: 'linear-gradient(135deg,#2B86C5,#784BA0)', car: 'linear-gradient(135deg,#36D1DC,#5B86E5)',
  health: 'linear-gradient(135deg,#FF5F6D,#FFB347)', trip: 'linear-gradient(135deg,#00C9A7,#0081CF)', gift: 'linear-gradient(135deg,#F857A6,#FF5858)',
  slides: 'linear-gradient(135deg,#8E2DE2,#4A00E0)', store: 'linear-gradient(135deg,#11998E,#38D97D)', flag: 'linear-gradient(135deg,#4B3FF0,#B23CFF)',
  people: 'linear-gradient(135deg,#4B3FF0,#FF3CAC)', date: 'linear-gradient(135deg,#FF9A44,#FC6076)',
  money: 'linear-gradient(135deg,#00B09B,#96C93D)', phone: 'linear-gradient(135deg,#43E97B,#38B2F9)', food: 'linear-gradient(135deg,#F7971E,#FF4E50)',
  task: 'linear-gradient(135deg,#5B6CFF,#8E7CFF)',
  film: 'linear-gradient(135deg,#232526,#B31217)', paint: 'linear-gradient(135deg,#FC466B,#3F5EFB)', sport: 'linear-gradient(135deg,#F7971E,#FFD200)',
  study: 'linear-gradient(135deg,#4776E6,#8E54E9)', factory: 'linear-gradient(135deg,#536976,#292E49)', tech: 'linear-gradient(135deg,#00C6FB,#005BEA)',
  music: 'linear-gradient(135deg,#DA22FF,#9733EE)',
}
export const faceBg = (color: string) => `linear-gradient(135deg, color-mix(in oklab, ${color} 70%, #FFF), ${color} 70%)`

type S = ReturnType<typeof useStore.getState>

const C = (r: number) => 2 * Math.PI * r

/** Что внутри кольца: своя картинка, лицо исполнителя или значок сферы. */
function face(it: LineItem, s: S): { icon?: string; person?: Person; photo?: string } {
  const r = it.ring
  const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const own = r.kind === 'goal' ? g?.icon : t?.icon
  if (t?.photo) return { photo: t.photo }
  if (own && STORY_ICONS[own]) return { icon: own }
  if (r.kind === 'memo') return { icon: topicOf(r.title) ?? 'date' }
  if (r.kind === 'goal') return { icon: topicOf(g?.title ?? r.title) ?? 'flag' }
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  if (p) return { person: p, photo: p.photo }
  // Своё дело: значок по смыслу («резина» → машина), иначе нейтральный значок дела, а не портфель сферы
  const topic = topicOf(`${r.title} ${t?.notes ?? ''}`)
  if (topic) return { icon: topic }
  const sp = s.spaces.find((x) => x.id === t?.spaceId)
  return { icon: sp?.type === 'family' || /дом|семь/i.test(sp?.name ?? '') ? 'home' : 'task' }
}

/**
 * Кольцо как в историях: яркая обводка — нужен ваш ход (сине-розовая) или застряло (жёлто-красная, с треугольником).
 * Спокойное дело — тонкое серое кольцо, на нём зелёная дуга прогресса. size — внешний диаметр.
 */
/** Цвет шкалы по состоянию: ваш ход — фиолетовый, застряло — оранжевый, идёт — зелёный. */
const GAUGE: Record<string, [string, string]> = { you: ['#7B2FF7', '#F107A3'], stuck: ['#FF9500', '#FF2D55'], none: ['#00C9A7', '#12B76A'] }

/**
 * Кольцо дела — шкала выполнения: дуга растёт от 0 до 100 % по мере того, как дело делается.
 * Цвет дуги — состояние (ваш ход, застряло, идёт), внизу на кольце — процент.
 */
export function StoryRing({ it, s, size = 84, chip = true }: { it: LineItem; s: S; size?: number; chip?: boolean }) {
  const r = it.ring
  const f = face(it, s)
  const Icon = f.icon ? STORY_ICONS[f.icon] : null
  const w = size >= 70 ? 3 : 2.5
  const rad = size / 2 - w / 2
  const inner = size - 2 * w - 8
  const pct = Math.max(0, Math.min(100, Math.round(r.pct)))
  const [c1, c2] = GAUGE[r.flag] ?? GAUGE.none
  const gid = `g${r.id.replace(/[^a-z0-9]/gi, '')}${size}`
  const len = C(rad)
  const arc = (len * pct) / 100
  return (
    <span className={`sring gauge f-${r.flag}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={r.flag === 'none' ? '#EEEEF2' : `${c2}24`} strokeWidth={w} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={`url(#${gid})`} strokeWidth={w} strokeLinecap="round"
          strokeDasharray={`${arc} ${len}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      </svg>
      <span className="sface" style={{ width: inner, height: inner, background: f.person ? faceBg(f.person.color) : ICON_BG[f.icon ?? 'work'] }}>
        {f.photo ? <img className="sphoto" src={f.photo} alt="" />
          : f.person ? <span className="sini" style={{ fontSize: Math.round(inner * 0.32) }}>{initials(f.person.name)}</span>
          : Icon ? <Icon size={Math.round(inner * 0.42)} color="#FFF" strokeWidth={2} /> : null}
      </span>
      {chip && <span className={`spct f-${r.flag}`} style={{ background: `linear-gradient(90deg, ${c1}, ${c2})` }}>{pct}%</span>}
      {r.flag === 'stuck' && (
        <span className="sbadge stuck">
          <svg width="10" height="10" viewBox="0 0 10 10"><path d="M5 1.2l3.8 7H1.2z" fill="#FFF" /></svg>
        </span>
      )}
    </span>
  )
}

/** Лицо человека: фото, если есть, иначе инициалы на цветном градиенте. */
export function Face({ p, size, className = '' }: { p: Person; size: number; className?: string }) {
  return (
    <span className={`face ${className}`} style={{ width: size, height: size, background: p.photo ? undefined : faceBg(p.color), fontSize: Math.round(size * 0.34) }}>
      {p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}
    </span>
  )
}

/** Лента колец: сразу дела, последнее — «+N Все дела». Новое дело — большой кнопкой микрофона внизу. */
export function StoryStrip({ rings, more, s, onOpen, onAll }: {
  rings: LineItem[]; more: number; s: S; onOpen: (i: number) => void; onAll: () => void
}) {
  return (
    <div className="strip" role="list" aria-label="Дела">
      {rings.map((it, i) => {
        const r = it.ring
        const state = r.flag === 'you' ? 'нужен ваш ход' : r.flag === 'stuck' ? 'застряло' : 'идёт'
        return (
          <button key={r.id} role="listitem" className={`scell ${r.flag !== 'none' ? 'hot' : ''}`} onClick={() => onOpen(i)} aria-label={`${r.title}: ${state}, ${r.pct}%`}>
            <StoryRing it={it} s={s} />
            <span className="slab">{ringLabel(r.title)}</span>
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
          {p && <span className="fav" style={{ background: p.color }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span>}
          С {withName(firstName(p?.name ?? ''))}
        </button>
        <button className="fbtn-x" onClick={onReset} aria-label="Показать все дела"><X size={16} strokeWidth={2.4} /></button>
      </span>
    )
  }
  if (f.kind === 'group') {
    const g = s.groups.find((x) => x.id === f.id)
    return (
      <span className="fbtn on">
        <button className="fbtn-main" onClick={onOpen} aria-label={`Фильтр: группа ${g?.name ?? ''}. Сменить`}>
          <span className="fav" style={{ background: g?.color }}>{g?.name.slice(0, 1).toUpperCase()}</span>
          {g?.name ?? 'Группа'}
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
            <span className="fp-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}<b>{x.n}</b></span>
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
      {s.groups.some((g) => g.memberIds.length) && (
        <div className="frows">
          {s.groups.filter((g) => g.memberIds.length).map((g) => {
            const on = f.kind === 'group' && f.id === g.id
            return <button key={g.id} className={`frow grp ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick({ kind: 'group', id: g.id })}><i style={{ background: g.color }} />{g.name}</button>
          })}
        </div>
      )}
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
  const [assign, setAssign] = useState(false)
  const [dates, setDates] = useState(false)
  const [edit, setEdit] = useState<string | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  if (!it) return null
  const r = it.ring
  const t = r.taskId && r.kind === 'task' ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const act = quickAct(it, s)
  const go = (d: number) => { setText(''); setPics(false); setDates(false); setEdit(null); onIndex((index + d + rings.length) % rings.length) }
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
              {q && <span className="tl-av" style={{ background: q.color }}>{q.photo ? <img src={q.photo} alt="" /> : initials(q.name)}</span>}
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
    else if (t) s.updateTask(t.id, { icon: key, photo: undefined })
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
            {edit !== null ? (
              <form onSubmit={(e) => { e.preventDefault(); const v = edit.trim(); if (v) { if (g) s.updateGoal(g.id, { title: v }); else if (t) s.updateTask(t.id, { title: v }, 'Название изменено') } setEdit(null) }}>
                <input className="inp stitle-inp" autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={(e) => e.currentTarget.form?.requestSubmit()} aria-label="Название" enterKeyHint="done" />
              </form>
            ) : (
              <h2><button className="stitle" onClick={() => r.kind !== 'memo' && setEdit(r.title)} aria-label={`${r.title}. Изменить название`}>{r.title}{r.kind !== 'memo' && <Pencil size={15} className="stitle-pen" />}</button></h2>
            )}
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

        {t && (
          <div className="sacts" role="group" aria-label="Действия">
            <button className="sact" onClick={() => setAssign(true)}>
              <span className="sact-i">{p ? <span className="sact-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span> : <UserPlus size={22} />}</span>
              {p ? firstName(p.name) : 'Поручить'}
            </button>
            <button className={`sact ${dates ? 'on' : ''}`} onClick={() => setDates((v) => !v)} aria-expanded={dates}>
              <span className="sact-i"><Clock size={22} /></span>{t.due ? fmtDue(t.due, t.hasTime, now) : 'Срок'}
            </button>
            {t.assigneeId ? (
              <button className="sact" onClick={() => s.remind(t.id)}><span className="sact-i"><Bell size={22} /></span>Напомнить</button>
            ) : t.status !== 'done' ? (
              <button className="sact" onClick={() => { s.setStatus(t.id, 'done'); s.say(`Готово: ${t.title}`); if (rings.length > 1) go(1); else onClose() }}><span className="sact-i ok"><Check size={22} strokeWidth={2.6} /></span>Готово</button>
            ) : null}
            <button className="sact" onClick={() => s.openTask(t.id)}><span className="sact-i"><Maximize2 size={20} /></span>Всё</button>
          </div>
        )}
        {t && dates && (
          <div className="sdates">
            {([['Сегодня', 0], ['Завтра', 1], ['Через 3 дня', 3], ['Через неделю', 7]] as const).map(([label, n]) => (
              <button key={label} className="pill" onClick={() => {
                const d = new Date(); d.setDate(d.getDate() + n)
                if (t.due && t.hasTime) { const o = new Date(t.due); d.setHours(o.getHours(), o.getMinutes(), 0, 0) } else d.setHours(12, 0, 0, 0)
                s.updateTask(t.id, { due: d.toISOString(), hasTime: !!t.hasTime }, `Срок: ${label.toLowerCase()}`)
                s.say(`Новый срок: ${fmtDue(d.toISOString(), !!t.hasTime)}`); setDates(false)
              }}>{label}</button>
            ))}
          </div>
        )}
        {assign && t && <Picker task={t} onClose={() => setAssign(false)} />}

        {timeline && <section><h3 className="slabel">Ход дела</h3>{timeline}</section>}

        {p && t && (
          <section>
            <h3 className="slabel">Переписка с {withName(firstName(p.name))}</h3>
            {chat.map((m) => <div key={m.id} className={`bub ${m.from === 'them' ? 'b-them' : 'b-me'}`}>{m.text}</div>)}
            <form className="schat" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { s.tell(t.id, text); setText('') } }}>
              <input className="inp schat-inp" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Написать ${firstName(p.name)}…`} aria-label={`Сообщение для ${p.name}`} enterKeyHint="send" />
              <button className="schat-send" type="submit" disabled={!text.trim()} aria-label="Отправить"><Send size={20} /></button>
            </form>
          </section>
        )}

        {t && <MediaSection task={t} />}

        {pics ? (
          <div className="spics" role="group" aria-label="Картинка в кольце">
            {t && <PhotoPick className="spic photo" label="Своё фото в кольце" onPick={(url) => { s.updateTask(t.id, { photo: url }, 'Фото в кольце'); setPics(false) }}><Camera size={20} /></PhotoPick>}
            {t?.photo && <button className="spic photo" aria-label="Убрать фото" onClick={() => { s.updateTask(t.id, { photo: undefined }); setPics(false) }}><X size={20} /></button>}
            {Object.entries(STORY_ICONS).map(([k, I]) => (
              <button key={k} className="spic" style={{ background: ICON_BG[k] }} onClick={() => pick(k)} aria-label={`Картинка: ${k}`}><I size={20} color="#FFF" /></button>
            ))}
          </div>
        ) : (r.kind !== 'memo' && <button className="link muted" onClick={() => setPics(true)}>Фото или значок в кольце</button>)}

        <div className="sfoot">
          {g && <button className="btn dark big" onClick={() => s.openGoal(g.id)}>Весь план</button>}
          {rings.length > 1 && <button className="btn line" onClick={() => go(1)} aria-label="Следующее дело">Дальше ›</button>}
        </div>
        {t && <DeleteTask t={t} s={s} onGone={() => { if (rings.length > 1) go(1); else onClose() }} />}
      </div>
    </Sheet>
  )
}

/** Удалить дело из листа истории: тихая ссылка, подтверждение одним нажатием, вернуть — в уведомлении. */
function DeleteTask({ t, s, onGone }: { t: Task; s: S; onGone: () => void }) {
  const [ask, setAsk] = useState(false)
  const p = t.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  if (!ask) return <button className="sdel" onClick={() => setAsk(true)}><Trash2 size={16} /> Удалить дело</button>
  return (
    <div className="sdel-ask" role="group" aria-label="Удалить дело?">
      <span>{p && t.status !== 'done' ? `Это дело делает ${firstName(p.name)}. Удалить? Если уже писали, подготовлю сообщение «отбой».` : 'Удалить дело? Вернуть можно в течение нескольких секунд.'}</span>
      <span className="row" style={{ gap: 8 }}>
        <button className="btn danger" onClick={() => { s.removeTask(t.id); onGone() }}>Удалить</button>
        <button className="btn line" onClick={() => setAsk(false)}>Отмена</button>
      </span>
    </div>
  )
}
