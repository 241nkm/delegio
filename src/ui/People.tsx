// «Люди»: динамика владельца и тех, кому он поручает. Одна строка — один человек:
// кольцо (доля дел в срок за 8 недель), чем занят сейчас, линия и тренд. Профиль открывается справа.

import * as say from '../ai/compose'
import { PersonLink } from './PersonLink'
import { GREETINGS } from '../ai/compose'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SKILL_HINTS } from '../ai/roles'
import { isOverdue, riskOf, sortTasks } from '../core/metrics'
import { handoff, isPending, phoneDigits, telegramNick } from '../core/channels'
import { inviteLink } from '../core/telegram'
import { insightOf, nowOf, pulseOf, tasksOf, toneOf, trendMark, type Pulse } from '../core/pulse'
import { dayDiff, firstName, fmtDue, fmtTime, initials } from '../lib/format'
import { channelName, messageState, useStore } from '../store'
import type { Autonomy, Channel, Person, Task } from '../types'
import { GroupStrip } from './Groups'
import { AddPerson } from './PersonIntake'
import { Camera } from 'lucide-react'
import { PhotoPick } from './Media'
import { faceBg } from './Story'
import { RoleWheel } from './PersonIntake'
import { buildStories } from '../core/stories'
import { Ring, ringLabel, SendButtons, Sheet, Spark, useNow } from './kit'
import { attention, peopleSummary, type Attn } from '../core/attention'
import { ChatCount, Mark, runAnswer } from './focus'

function taskState(t: Task, tasks: Task[], now: Date): { text: string; cls: string } {
  if (t.decision) return { text: t.decision.kind === 'accept' ? 'ждёт приёмки' : t.decision.kind === 'draft' ? 'ждёт вашего «да»' : t.decision.kind === 'reschedule' ? 'просит перенос' : 'есть вопрос', cls: 'tone-mid' }
  if (isOverdue(t, now)) return { text: 'просрочено', cls: 'bad' }
  if (riskOf(t, tasks, now)) return { text: 'риск', cls: 'bad' }
  if (t.announced === false) return { text: 'ещё не начато', cls: 'muted' }
  return { text: t.due ? fmtDue(t.due, t.hasTime, now) : 'без срока', cls: t.due ? 'ok' : 'muted' }
}

function Row({ id, person, pulse, open, onToggle, wait, marked }: { id: string; person: Person | null; pulse: Pulse; open: boolean; onToggle: () => void; wait?: Attn; marked?: boolean }) {
  const now = useNow()
  const tasks = useStore((s) => s.tasks)
  const owner = useStore((s) => s.settings.userName)
  const a = useStore.getState
  const tone = toneOf(pulse.pct)
  const tr = trendMark(pulse.trend)
  const current = nowOf(person?.id ?? null, tasks)
  const list = useMemo(() => tasksOf(person?.id ?? null, tasks).filter((t) => t.status !== 'done').sort(sortTasks), [person?.id, tasks])
  const all = useStore()
  // Что обсудить с человеком: его дела, проекты с его шагами и дела, где он «с кем»; сначала то, что ждёт решения
  const talk = useMemo(() => (person && open ? buildStories(all, now, { kind: 'person', id: person.id }).rings : []), [person, open, all.tasks, all.goals, all.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [open])
  return (
    <div className="card" style={{ marginBottom: 6 }} ref={ref} id={`person-${id}`}>
      <button className="prow" onClick={onToggle} aria-expanded={open}>
        <Ring pct={pulse.pct} tone={tone} label={ringLabel(person?.name ?? null, owner)} size={48} />
        <span className="who">
          <b>{person ? person.name : 'Вы'}{person?.role ? <span style={{ display: 'inline', fontWeight: 400 }}> · {person.role}</span> : null}</b>
          <span>Сейчас: {current ? current.title : 'свободно'}</span>
        </span>
        <Spark points={pulse.points} tone={tone} />
        <span className="val">
          <b>{pulse.pct === null ? '—' : `${pulse.pct}%`}</b>
          <span className={`tone-${tr.tone}`}>{tr.arrow} {tr.text}</span>
        </span>
      </button>
      {wait && (
        <div className="pwait">
          <span className="grow small">{marked ? <Mark>{waitText(wait)}</Mark> : <b>{waitText(wait)}</b>}</span>
          {wait.answers?.[0] && <button className="qbtn" onClick={() => runAnswer(wait, wait.answers![0])}>{wait.answers[0].label}</button>}
          {person && <ChatCount personId={person.id} />}
        </div>
      )}
      {open && (
        <div className="pmore in">
          {person ? (
            <div className="talk">
              <span className="slabel" style={{ margin: '2px 0 0' }}>Обсудить · {talk.length}</span>
              {!talk.length && <span className="small muted">Открытых общих дел нет.</span>}
              {talk.slice(0, 6).map((it) => (
                <button key={it.ring.id} className="crow" onClick={() => (it.ring.goalId && it.ring.kind === 'goal' ? a().openGoal(it.ring.goalId) : it.ring.taskId ? a().openTask(it.ring.taskId) : undefined)}>
                  <span className="grow"><span className="crow-t">{it.ring.title}</span>
                    <span className={`crow-s ${it.ring.flag === 'you' ? 'talk-why' : it.ring.flag === 'stuck' ? 'talk-why stuck' : ''}`}>{it.ring.why || it.ring.sub}</span></span>
                </button>
              ))}
              {talk.length > 6 && <span className="tiny muted">И ещё {talk.length - 6}</span>}
            </div>
          ) : list.slice(0, 5).map((t) => {
            const st = taskState(t, tasks, now)
            return <button className="t" key={t.id} onClick={() => a().openTask(t.id)}><span>{t.title}</span><span className={st.cls}>{st.text}</span></button>
          })}
          <div className="note" style={{ marginTop: 4 }}>{insightOf(pulse, person, tasks, now)}</div>
          {person && (
            <div className="row" style={{ marginTop: 4 }}>
              {talk.length > 0 && <button className="qbtn" onClick={() => a().talkTo(person.id)}>Показать на главном</button>}
              <button className={talk.length ? 'qbtn2' : 'qbtn'} onClick={() => a().prefill(`${person.name.split(' ')[0]}, `)}>Поручить</button>
              <button className="btn line" onClick={() => a().openPerson(person.id)}>Профиль</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function People() {
  const now = useNow()
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const focus = useStore((s) => s.ui.focusPersonId)
  const a = useStore.getState
  const rows = useMemo(
    () => people.map((p) => ({ p, pulse: pulseOf(p.id, tasks, now) })).sort((x, y) => (x.pulse.pct ?? 101) - (y.pulse.pct ?? 101)),
    [people, tasks, now],
  )
  const me = useMemo(() => pulseOf(null, tasks, now), [tasks, now])
  const all = useStore()
  const att = useMemo(() => attention(all, now), [all.tasks, all.goals, all.people, all.messages, all.memos, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const sum = useMemo(() => peopleSummary(all, now), [att]) // eslint-disable-line react-hooks/exhaustive-deps
  const waitOf = (id: string) => att.decide.find((x) => x.personId === id)
  const firstWait = rows.find(({ p }) => waitOf(p.id))?.p.id
  const toggle = (id: string) => useStore.setState((s) => ({ ui: { ...s.ui, focusPersonId: s.ui.focusPersonId === id ? null : id } }))

  return (
    <section className="in" aria-label="Люди" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <h1 className="page-h">Люди</h1>
      {people.length > 0 && <p className="hsum-t" style={{ margin: '0 2px 8px' }}>{sum.mark && <><Mark>{sum.mark}</Mark>{sum.rest ? ', ' : '.'}</>}{sum.mark ? lowerFirst(sum.rest) : sum.rest}</p>}
      <GroupStrip />
      <p className="page-p" style={{ marginBottom: 12 }}>Процент — доля дел, сделанных вовремя, за 8 недель.</p>
      <Row id="me" person={null} pulse={me} open={focus === 'me'} onToggle={() => toggle('me')} />
      {rows.map(({ p, pulse }) => <Row key={p.id} id={p.id} person={p} pulse={pulse} open={focus === p.id} onToggle={() => toggle(p.id)} wait={waitOf(p.id)} marked={p.id === firstWait} />)}
      <div className="row" style={{ marginTop: 8 }}>
        {'contacts' in navigator && (
          <button className="qbtn" onClick={async () => {
            try {
              const nav = navigator as unknown as { contacts: { select(props: string[], o: { multiple: boolean }): Promise<{ name?: string[]; tel?: string[] }[]> } }
              const picked = await nav.contacts.select(['name', 'tel'], { multiple: true })
              let added = 0
              for (const c of picked) { if (!c.name?.[0]) continue; if (!a().roomForPerson()) break; a().addPerson({ name: c.name[0], contact: c.tel?.[0] }); added++ }
              if (added && added === picked.length) a().say(`Добавил: ${added}`)
            } catch { a().say('Контакты недоступны. Добавьте человека вручную') }
          }}>Из контактов телефона</button>
        )}
        <AddPerson />
      </div>
    </section>
  )
}

/** Крупная линия за 8 недель с подписью под указателем и таблицей чисел. */
function PulseChart({ pulse }: { pulse: Pulse }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const W = 400
  const H = 120
  const padX = 14
  // Справа оставлено поле для подписей шкалы, чтобы они не садились на последнюю точку
  const padR = 40
  const top = 12
  const bottom = 22
  const n = pulse.points.length
  const x = (i: number) => padX + (i * (W - padX - padR)) / (n - 1)
  const y = (v: number) => top + (1 - v / 100) * (H - top - bottom)
  const tone = toneOf(pulse.pct)
  const stroke = tone === 'ok' ? 'var(--ok)' : tone === 'mid' ? 'var(--accent)' : tone === 'bad' ? 'var(--bad2)' : '#C9CBD3'
  const pts = pulse.points.map((v, i) => (v === null ? null : { i, v })).filter((v): v is { i: number; v: number } => !!v)
  const weekLabel = (i: number) => (i === n - 1 ? 'сейчас' : `${n - 1 - i} нед. назад`)
  if (pts.length < 2) return <div className="note">Линия появится, когда наберётся две-три недели дел со сроком.</div>
  return (
    <div>
      <div style={{ position: 'relative' }} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Доля дел в срок по неделям: ${pulse.points.map((v) => (v === null ? 'нет данных' : v + '%')).join(', ')}`}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const px = ((e.clientX - r.left) / r.width) * W
            const near = pts.reduce((b, c) => (Math.abs(x(c.i) - px) < Math.abs(x(b.i) - px) ? c : b), pts[0])
            setHover(near.i)
          }}>
          {[0, 50, 100].map((g) => (
            <g key={g}>
              <line x1={padX} x2={W - padR + 8} y1={y(g)} y2={y(g)} stroke="var(--line)" strokeWidth="1" />
              <text x={W - 2} y={y(g) + 3.5} textAnchor="end" fontSize="10" fill="var(--muted)">{g}%</text>
            </g>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={H - bottom} stroke="#C9CBD3" strokeWidth="1" />}
          <polyline points={pts.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {pts.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={hover === p.i || p.i === n - 1 ? 4.5 : 3} fill={stroke} stroke="var(--bg)" strokeWidth="2" />)}
          <text x={padX} y={H - 6} fontSize="11" fill="var(--muted)">{n - 1} нед. назад</text>
          <text x={W - padR + 8} y={H - 6} fontSize="11" fill="var(--muted)" textAnchor="end">сейчас</text>
        </svg>
        {hover !== null && pulse.points[hover] !== null && (
          <div style={{ position: 'absolute', left: `${(x(hover) / W) * 100}%`, top: 0, transform: `translateX(${hover > n / 2 ? '-100%' : '0'})`, background: 'var(--ink)', color: '#FFF', borderRadius: 8, padding: '4px 8px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
            {weekLabel(hover)}: {pulse.points[hover]}%
          </div>
        )}
      </div>
      <button className="link muted" onClick={() => setTable((v) => !v)} aria-expanded={table}>{table ? 'Скрыть числа' : 'Показать числами'}</button>
      {table && (
        <table className="small num" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            {pulse.points.map((v, i) => (
              <tr key={i} style={{ borderTop: '1px solid var(--line2)' }}><td style={{ padding: '4px 0', color: 'var(--muted)' }}>{weekLabel(i)}</td><td style={{ textAlign: 'right' }}>{v === null ? 'нет данных' : `${v}%`}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

const CHANNELS: Channel[] = ['whatsapp', 'telegram', 'app', 'email']
const LEVELS: [Autonomy, string, string][] = [
  [0, 'Спроси меня', 'Ассистент показывает сообщение и ждёт вашего «да».'],
  [1, 'Сделай и скажи', 'Сам готовит поручения и напоминания и сообщает вам.'],
  [2, 'Делай молча', 'Сам согласует мелкие переносы и готовит ответы. Всё видно в «Сделано за вас».'],
]

function ListEdit({ label, items, onChange, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [v, setV] = useState('')
  return (
    <div className="field">
      <span className="label">{label}</span>
      {items.map((f, i) => (
        <div className="listrow" key={i}><span className="t">{f}</span><button className="x" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`Удалить: ${f}`}>×</button></div>
      ))}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onChange([...items, v.trim()]); setV('') } }}>
        <input className="inp grow" style={{ flex: '1 1 180px' }} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={label} />
        <button className="btn line" type="submit" disabled={!v.trim()}>Добавить</button>
      </form>
    </div>
  )
}

export function PersonSheet({ person }: { person: Person }) {
  const now = useNow()
  const tasks = useStore((s) => s.tasks)
  const spaces = useStore((s) => s.spaces)
  const messages = useStore((s) => s.messages)
  const settings = useStore((s) => s.settings)
  const a = useStore.getState
  const pulse = useMemo(() => pulseOf(person.id, tasks, now), [person.id, tasks, now])
  const [reply, setReply] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [skill, setSkill] = useState('')
  const [hints, setHints] = useState(false)
  const chat = messages.filter((m) => m.personId === person.id).slice(-12)
  const via = handoff(person, '').via
  // Подсказка, каких данных не хватает, чтобы сообщение открывалось сразу в нужном чате
  const bot = useStore((x) => (x.settings.tgToken ? x.settings.tgBot : undefined))
  const owner = useStore((x) => x.settings.userName)
  const invite = async () => {
    if (!bot) return
    const text = `${say.open(person, '', true).trim().replace(/,$/, '!')} Дела и напоминания${owner.trim() ? ` от меня (${firstName(owner)})` : ''} теперь будут приходить через бота в Telegram. ${person.formal ? 'Откройте' : 'Открой'} ссылку и ${person.formal ? 'нажмите' : 'нажми'} «Запустить»: ${inviteLink(bot, person.id)}`
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text })
      else { await navigator.clipboard.writeText(text); a().say('Приглашение скопировано: отправьте его человеку в любом мессенджере') }
    } catch { /* человек закрыл окно «Поделиться» */ }
  }
  const contactHint = person.channel === 'whatsapp' && !phoneDigits(person.contact) ? 'Впишите номер с кодом страны (+7…), и WhatsApp будет открываться сразу в чате с этим человеком. Без номера он спросит, кому отправить.'
    : person.channel === 'telegram' && !telegramNick(person.contact) && !phoneDigits(person.contact) ? 'Впишите @ник или номер с кодом страны, и Telegram будет открываться сразу в чате. Без них я скопирую текст, а чат вы откроете сами.'
    : person.channel === 'email' && !/@/.test(person.contact ?? '') ? 'Впишите адрес почты, и письмо будет открываться уже с адресатом.'
    : person.channel === 'app' ? 'У этого человека пока нет приложения Delegio: текст сообщения я скопирую, а отправите вы там, где удобно.' : ''
  const set = (patch: Partial<Person>) => a().updatePerson(person.id, patch)
  const custom = person.skills.filter((s) => !SKILL_HINTS.includes(s))
  const level = Math.min(person.autonomy, settings.aiAutonomy)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (person.name === 'Новый человек') nameRef.current?.select() }, [person.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet title="Профиль" onClose={() => a().openPerson(null)}>
      <div className="row" style={{ gap: 14, flexWrap: 'nowrap' }}>
        <PhotoPick className="pphoto" label={person.photo ? 'Сменить фото' : 'Добавить фото'} onPick={(url) => set({ photo: url })}>
          {person.photo ? <img src={person.photo} alt="" /> : <span className="pphoto-ini" style={{ background: faceBg(person.color) }}>{initials(person.name)}</span>}
          <span className="pphoto-cam"><Camera size={14} /></span>
        </PhotoPick>
        <div className="grow">
          <input ref={nameRef} className="title-inp" value={person.name} onChange={(e) => set({ name: e.target.value })} aria-label="Имя" placeholder="Имя" />
          <div className="small muted">{pulse.pct === null
            ? (pulse.active ? `В работе ${pulse.active}` : pulse.planned ? `В планах ${pulse.planned}: поручения ещё не отправлены` : 'Поручений со сроком ещё не было')
            : `Вовремя ${pulse.pct}% за 8 недель · в работе ${pulse.active}${pulse.planned ? ` · в планах ${pulse.planned}` : ''}${pulse.overdueNow ? ` · просрочено ${pulse.overdueNow}` : ''}`}</div>
        </div>
      </div>
      <button className="btn big ik-save" onClick={() => { a().openPerson(null); a().prefill(`${firstName(person.name)}, `) }}>Поручить дело</button>
      <div className="note">{insightOf(pulse, person, tasks, now)}</div>
      <PulseChart pulse={pulse} />

      <div className="two">
        <div className="field">
          <label htmlFor="p-role">Кто это для вас</label>
          <RoleWheel id="p-role" value={person.role} onChange={(role) => set({ role })} />
        </div>
        <div className="field">
          <label htmlFor="p-space">Где</label>
          <select id="p-space" className="inp" value={person.spaceId} onChange={(e) => set({ spaceId: e.target.value })}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      <div className="field">
        <span className="label">Чем может помочь{!hints && <button className="link" style={{ padding: '0 0 0 8px', fontSize: 13 }} onClick={() => setHints(true)}>подсказать</button>}</span>
        <div className="pills">
          {(hints ? [...SKILL_HINTS, ...custom] : person.skills).map((s) => {
            const on = person.skills.includes(s)
            return <button key={s} className={`pill ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ skills: on ? person.skills.filter((x) => x !== s) : [...person.skills, s] })}>{s}</button>
          })}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const v = skill.trim().toLowerCase(); if (v && !person.skills.includes(v)) set({ skills: [...person.skills, v] }); setSkill('') }}>
          <input className="inp grow" style={{ flex: '1 1 180px' }} value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="Свой навык: переводы, фотография…" aria-label="Свой навык" />
          <button className="btn line" type="submit" disabled={!skill.trim()}>Добавить</button>
        </form>
      </div>

      <div className="two">
        <div className="field">
          <label htmlFor="p-ch">Как связаться</label>
          <select id="p-ch" className="inp" value={person.channel} onChange={(e) => set({ channel: e.target.value as Channel })}>
            {CHANNELS.map((c) => <option key={c} value={c}>{channelName(c)[0].toUpperCase() + channelName(c).slice(1)}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-contact">Номер или ник</label>
          <input id="p-contact" className="inp" value={person.contact ?? ''} onChange={(e) => set({ contact: e.target.value })} placeholder="+7… или @ник" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="p-login">Логин в приложении</label>
        <input id="p-login" className="inp" value={person.login ?? ''} onChange={(e) => set({ login: e.target.value.replace(/^@/, '').trim() || undefined })} placeholder="ник, который он сам придумал" autoCapitalize="off" autoCorrect="off" />
        <PersonLink login={person.login} name={person.name} />
      </div>
      <div className="field">
        <span className="label">Обращение</span>
        <div className="seg" role="group" aria-label="Обращение">
          <button className={person.formal ? 'on' : ''} onClick={() => set({ formal: true })}>На «вы»</button>
          <button className={!person.formal ? 'on' : ''} onClick={() => set({ formal: false })}>На «ты»</button>
        </div>
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="p-call">Как называть в сообщениях</label>
          <input id="p-call" className="inp" value={person.callName ?? ''} onChange={(e) => set({ callName: e.target.value })} placeholder={firstName(person.name) || 'Катюша, Ахмет-бей, мам'} />
        </div>
        <div className="field">
          <label htmlFor="p-hi">Приветствие</label>
          <select id="p-hi" className="inp" value={GREETINGS.some((g) => g.value === (person.greeting ?? 'auto')) ? (person.greeting ?? 'auto') : 'own'}
            onChange={(e) => set({ greeting: e.target.value === 'own' ? (person.greeting && !GREETINGS.some((g) => g.value === person.greeting) ? person.greeting : 'Доброго дня') : e.target.value })}>
            {GREETINGS.map((g) => <option key={g.value || 'none'} value={g.value}>{g.label}</option>)}
            <option value="own">Своё…</option>
          </select>
        </div>
      </div>
      {person.greeting !== undefined && !GREETINGS.some((g) => g.value === person.greeting) && (
        <div className="field">
          <label htmlFor="p-hi-own">Своё приветствие</label>
          <input id="p-hi-own" className="inp" value={person.greeting} onChange={(e) => set({ greeting: e.target.value })} placeholder="Ассаляму алейкум, Здорово, Хэй" />
        </div>
      )}
      <div className="note ai" style={{ marginTop: -4 }}>
        <span className="tiny muted">Так начнётся сообщение: </span>{say.open(person, 'просьба: …', true, now)}
        <span className="tiny muted" style={{ display: 'block', marginTop: 4 }}>Здороваюсь только в начале разговора. Если вы писали недавно, сразу по делу.</span>
      </div>
      <div className="field">
        <span className="label">Самостоятельность ассистента с этим человеком</span>
        <div className="seg" role="group" aria-label="Самостоятельность ассистента">
          {LEVELS.map(([v, name]) => <button key={v} className={person.autonomy === v ? 'on' : ''} onClick={() => set({ autonomy: v })}>{name}</button>)}
        </div>
        <span className="tiny muted">{LEVELS[person.autonomy][2]}{level < person.autonomy ? ` Сейчас действует «${LEVELS[level][1]}»: так стоит в общих настройках.` : ''}</span>
      </div>
      {bot && (person.tgChat ? (
        <div className="note" style={{ marginTop: -4 }}>Подключён к вашему боту в Telegram: поручения и напоминания уходят сами, ответы приходят в кольца дел.</div>
      ) : (
        <div className="note ai" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: -4 }}>
          <span style={{ flex: '1 1 220px' }}>Отправьте ссылку-приглашение: человек откроет бота, нажмёт «Запустить», и дела начнут приходить ему сами.</span>
          <button className="btn line" style={{ background: 'var(--card)' }} onClick={invite}>Пригласить в бота</button>
        </div>
      ))}
      {contactHint && !person.tgChat && <span className="tiny muted" style={{ marginTop: -8 }}>{contactHint}</span>}
      {person.consent.status === 'stopped' && (
        <div className="note warn">
          {firstName(person.name)} просит не писать по делам: сообщения для него я не готовлю.{' '}
          <button className="link" style={{ padding: 0 }} onClick={() => set({ consent: { status: 'none' } })}>Снова готовить сообщения</button>
        </div>
      )}

      <ListEdit label="Что я о нём помню" items={person.facts} onChange={(facts) => set({ facts })} placeholder="Живёт в Москве, отвечает по вечерам…" />
      <ListEdit label="Вы обещали" items={person.promises} onChange={(promises) => set({ promises })} placeholder="Обсудить ставку в январе" />
      <div className="field">
        <label htmlFor="p-bd">День рождения (месяц и день)</label>
        <input id="p-bd" className="inp" style={{ maxWidth: 180 }} type="text" inputMode="numeric" placeholder="ДД.ММ" defaultValue={person.birthday ? person.birthday.split('-').reverse().join('.') : ''}
          onBlur={(e) => { const m = e.target.value.match(/^(\d{1,2})[.\-/ ](\d{1,2})$/); set({ birthday: m ? `${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : e.target.value.trim() ? person.birthday : undefined }) }} />
      </div>

      <div className="field">
        <span className="label">Переписка</span>
        <span className="tiny muted">Мессенджеры к ассистенту ещё не подключены: я готовлю текст и открываю {via} с этим текстом, а отправляете вы. Ответ человека запишите ниже, и я разберу его сам.</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {chat.map((m) => {
            const pending = isPending(m, now)
            return (
              <div key={m.id} className={`msg ${m.from === 'assistant' ? 'out' : ''} ${m.state === 'cancelled' ? 'strike' : ''}`}>
                {m.text}
                <small>{dayDiff(m.at, now) === 0 ? fmtTime(m.at) : fmtDue(m.at, false, now)}{messageState(m, now) && m.state !== 'cancelled' ? ` · ${messageState(m, now)}` : ''}</small>
                {pending && <div style={{ marginTop: 6 }}><SendButtons message={m} person={person} small /></div>}
              </div>
            )
          })}
          {!chat.length && <span className="small muted">Сообщений пока нет.</span>}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) { a().incoming(person.id, reply); setReply('') } }}>
          <input className="inp grow" style={{ flex: '1 1 180px' }} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Что ответил ${person.name.split(' ')[0]}: «готово», «можно до пятницы?»`} aria-label="Ответ человека" />
          <button className="btn line" type="submit" disabled={!reply.trim()}>Записать ответ</button>
        </form>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="btn dark" onClick={() => { a().openPerson(null); a().prefill(`${person.name.split(' ')[0]}, `) }}>Поручить дело</button>
        {confirm ? (
          <span className="row"><button className="btn danger" onClick={() => a().deletePerson(person.id)}>Удалить навсегда</button><button className="btn line" onClick={() => setConfirm(false)}>Отмена</button></span>
        ) : (
          <button className="link muted" onClick={() => setConfirm(true)}>Удалить человека</button>
        )}
      </div>
    </Sheet>
  )
}

const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/** «ждёт, примете ли отчёт · до 18:00» — что человек ждёт от вас. */
function waitText(a: Attn): string {
  const what = a.kind === 'accept' ? 'ждёт, примете ли работу' : a.kind === 'reschedule' ? 'просит перенос' : a.kind === 'question' ? 'ждёт ответа на вопрос' : a.kind === 'draft' ? 'поручение не отправлено' : 'ждёт вашего слова'
  const due = /до .+\?$/.exec(a.mark ?? '')?.[0].replace('?', '')
  return due ? `${what} · ${due}` : what
}
