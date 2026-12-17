// Второй план: всё, что не нужно каждый день. Все дела, календарь, деньги, входящие, итоги недели и настройки.
// Открывается из меню под кружком владельца, чтобы главный экран оставался лёгким.

import { useMemo, useRef, useState } from 'react'
import { AccountCard } from './AccountCard'
import { BgCard, SecurityCard } from './Security'
import { notifyState } from '../core/notify'
import { isOverdue, sortTasks } from '../core/metrics'
import { pulseOf } from '../core/pulse'
import { dayDiff, firstName, fmtDue, fmtMoney, fmtTime, plural } from '../lib/format'
import { loadBackup } from '../lib/storage'
import { channelName, exportData, useStore, type MoreView } from '../store'
import type { Autonomy, SpaceType, Task } from '../types'
import { Check, StageMark, Tag, useNow } from './kit'
import { PlacesCard } from './Places'
import { stageOf } from '../core/delegation'
import { BrainCard } from './BrainCard'
import { CloudCard } from './CloudCard'
import { Chats } from './Chats'
import { Plans } from './Plans'
import { usePlan, planState } from '../core/plan'

export const MORE: [Exclude<MoreView, 'menu'>, string][] = [
  ['tasks', 'Все дела'],
  ['outbox', 'Сообщения'],
  ['calendar', 'Календарь'],
  ['money', 'Деньги'],
  ['inbox', 'Входящие'],
  ['week', 'Итоги недели'],
  ['profile', 'Что я о вас знаю'],
  ['plans', 'Тариф'],
  ['settings', 'Настройки'],
]

function Head({ title, lead }: { title: string; lead?: string }) {
  const close = useStore((s) => s.openMore)
  return (
    <>
      <button className="back" onClick={() => close(null)}>← Назад</button>
      <div style={{ marginBottom: 6 }}>
        <h1 className="page-h">{title}</h1>
        {lead && <p className="page-p">{lead}</p>}
      </div>
    </>
  )
}

// ───── Все дела ─────

type Filter = 'mine' | 'theirs' | 'ai' | 'done'
const FILTERS: [Filter, string][] = [['mine', 'Мои'], ['theirs', 'Поручения'], ['ai', 'Сделал ассистент'], ['done', 'Готово']]

function bucket(t: Task, now: Date): string {
  if (!t.due) return 'Без срока'
  const d = dayDiff(t.due, now)
  if (isOverdue(t, now)) return 'Просрочено'
  return d <= 0 ? 'Сегодня' : d === 1 ? 'Завтра' : d <= 7 ? 'На этой неделе' : 'Позже'
}
const ORDER = ['Просрочено', 'Сегодня', 'Завтра', 'На этой неделе', 'Позже', 'Без срока']

function Tasks() {
  const now = useNow()
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const goals = useStore((s) => s.goals)
  const messages = useStore((s) => s.messages)
  const a = useStore.getState
  const [f, setF] = useState<Filter>('mine')
  const list = useMemo(() => {
    const pick = (t: Task) => (f === 'done' ? t.status === 'done' && t.by !== 'assistant' : f === 'ai' ? t.by === 'assistant' : t.status !== 'done' && (f === 'mine' ? !t.assigneeId : !!t.assigneeId))
    const out = tasks.filter(pick)
    return f === 'done' || f === 'ai' ? out.sort((x, y) => new Date(y.doneAt ?? y.createdAt).getTime() - new Date(x.doneAt ?? x.createdAt).getTime()).slice(0, 60) : out.sort(sortTasks)
  }, [tasks, f])
  const groups = f === 'done' || f === 'ai' ? [{ name: '', items: list }] : ORDER.map((name) => ({ name, items: list.filter((t) => bucket(t, now) === name) })).filter((g) => g.items.length)
  return (
    <section className="in stack" aria-label="Все дела">
      <Head title="Все дела" lead="Полный список. На главном экране я показываю только то, что важно сейчас." />
      <div className="seg" role="group" aria-label="Какие дела показать">
        {FILTERS.map(([id, label]) => <button key={id} className={f === id ? 'on' : ''} onClick={() => setF(id)}>{label}</button>)}
      </div>
      {groups.map((g) => (
        <div key={g.name}>
          {g.name && <h2 className={`sec-h ${g.name === 'Просрочено' ? 'bad' : ''}`} style={{ margin: '12px 0 4px' }}>{g.name} · {g.items.length}</h2>}
          <div className="card" style={{ padding: '2px 16px' }}>
            {g.items.map((t) => {
              const p = people.find((x) => x.id === t.assigneeId)
              const goal = goals.find((x) => x.id === t.goalId)
              return (
                <div className="dayrow" key={t.id} style={{ padding: '10px 0' }}>
                  {p ? <StageMark info={stageOf(t, { people, messages }, now)!} label={t.title} onClick={() => a().openTask(t.id)} />
                    : <Check on={t.status === 'done'} ai={t.by === 'assistant'} label={t.title} onClick={t.by === 'assistant' ? undefined : () => a().setStatus(t.id, t.status === 'done' ? 'todo' : 'done')} />}
                  <button className="ttl" onClick={() => a().openTask(t.id)}>
                    <span className={t.status === 'done' && t.by !== 'assistant' ? 'strike' : ''}>{t.title}</span>
                    <span className="tiny muted" style={{ display: 'block' }}>
                      {[p ? firstName(p.name) : '', goal ? goal.title : '', t.decision ? 'ждёт вашего решения' : ''].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  {t.due && t.status !== 'done' && <span className={`small num ${isOverdue(t, now) ? 'bad' : 'muted'}`} style={{ whiteSpace: 'nowrap' }}>{fmtDue(t.due, t.hasTime, now)}</span>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {!list.length && <div className="card empty">{f === 'mine' ? 'Своих дел нет. Скажите дело в строке внизу.' : f === 'theirs' ? 'Поручений нет. Скажите, например: «Ахмет, подготовь КП до пятницы».' : f === 'ai' ? 'Здесь появится то, что я подготовлю сам: списки, черновики писем, подготовленный поиск.' : 'Закрытых дел пока нет.'}</div>}
    </section>
  )
}

// ───── Календарь ─────

function Calendar() {
  const now = useNow()
  const events = useStore((s) => s.events)
  const tasks = useStore((s) => s.tasks)
  const a = useStore.getState
  const days = useMemo(() => {
    const out: { key: string; iso: string; items: { id: string; time: string; title: string; kind: 'event' | 'task'; end?: string }[] }[] = []
    for (let i = 0; i < 21; i++) {
      const d = new Date(now)
      d.setDate(d.getDate() + i)
      d.setHours(12, 0, 0, 0)
      const iso = d.toISOString()
      const items = [
        ...events.filter((e) => dayDiff(e.start, d) === 0).map((e) => ({ id: e.id, time: e.start, title: e.title, kind: 'event' as const, end: e.end })),
        ...tasks.filter((t) => t.hasTime && t.due && t.status !== 'done' && !t.assigneeId && dayDiff(t.due, d) === 0).map((t) => ({ id: t.id, time: t.due!, title: t.title, kind: 'task' as const })),
      ].sort((x, y) => new Date(x.time).getTime() - new Date(y.time).getTime())
      if (items.length || i === 0) out.push({ key: iso, iso, items })
    }
    return out
  }, [events, tasks, now])
  return (
    <section className="in stack" aria-label="Календарь">
      <Head title="Календарь" lead="Встречи и дела со временем на три недели. Новую встречу скажите в строке внизу." />
      {days.map((d) => (
        <div key={d.key}>
          <h2 className="sec-h" style={{ margin: '10px 0 4px' }}>{fmtDue(d.iso, false, now)}</h2>
          <div className="card" style={{ padding: '2px 16px' }}>
            {d.items.map((it) => (
              <div className="dayrow" key={it.id} style={{ padding: '10px 0' }}>
                <time>{fmtTime(it.time)}</time>
                {it.kind === 'task'
                  ? <button className="ttl" onClick={() => a().openTask(it.id)}>{it.title}</button>
                  : <span className="ttl">{it.title}<span className="tiny muted"> · до {fmtTime(it.end!)}</span></span>}
                {it.kind === 'event' ? <button className="x" onClick={() => a().deleteEvent(it.id)} aria-label={`Удалить встречу: ${it.title}`}>×</button> : <Tag>дело</Tag>}
              </div>
            ))}
            {!d.items.length && <div className="small muted" style={{ padding: '12px 0' }}>Встреч и дел со временем нет.</div>}
          </div>
        </div>
      ))}
      <p className="tiny muted">Синхронизация с Google Календарём и Outlook появится после подключения: сейчас календарь живёт на этом устройстве.</p>
    </section>
  )
}

// ───── Деньги ─────

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

function Money() {
  const now = useNow()
  const txns = useStore((s) => s.txns)
  const spaces = useStore((s) => s.spaces)
  const cur = useStore((s) => s.settings.currency)
  const a = useStore.getState
  const [shift, setShift] = useState(0)
  const [space, setSpace] = useState<string>('all')
  const month = new Date(now.getFullYear(), now.getMonth() + shift, 1)
  const list = useMemo(
    () => txns.filter((t) => { const d = new Date(t.at); return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth() && (space === 'all' || t.spaceId === space) }).sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime()),
    [txns, month.getTime(), space], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const income = list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const expense = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const cats = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of list) if (t.type === 'expense') m.set(t.category, (m.get(t.category) ?? 0) + t.amount)
    return [...m.entries()].sort((x, y) => y[1] - x[1])
  }, [list])
  const max = cats[0]?.[1] ?? 1
  return (
    <section className="in stack" aria-label="Деньги">
      <Head title="Деньги" lead="Доходы и расходы. Запись добавляется фразой: «Потратил 2500 на продукты»." />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <button className="btn line" onClick={() => setShift((n) => n - 1)} aria-label="Предыдущий месяц">‹</button>
          <b style={{ minWidth: 130, textAlign: 'center' }}>{MONTHS[month.getMonth()]} {month.getFullYear()}</b>
          <button className="btn line" onClick={() => setShift((n) => n + 1)} disabled={shift >= 0} aria-label="Следующий месяц">›</button>
        </div>
        <div className="seg" role="group" aria-label="Пространство">
          <button className={space === 'all' ? 'on' : ''} onClick={() => setSpace('all')}>Всё</button>
          {spaces.map((s) => <button key={s.id} className={space === s.id ? 'on' : ''} onClick={() => setSpace(s.id)}>{s.name}</button>)}
        </div>
      </div>
      <div className="card split">
        <div><div className="v">{fmtMoney(income, cur)}</div><div className="k">доходы</div></div>
        <div><div className="v">{fmtMoney(expense, cur)}</div><div className="k">расходы</div></div>
        <div style={{ borderRight: 0 }}><div className="v">{fmtMoney(income - expense, cur)}</div><div className="k">остаток за месяц</div></div>
      </div>
      {cats.length > 0 && (
        <div className="card pad stack" style={{ gap: 12 }}>
          <h2 className="sec-h">На что ушли деньги</h2>
          {cats.map(([name, sum]) => (
            <div key={name} className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
              <span className="small" style={{ flex: '0 0 132px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
              <span style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--line)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${Math.max(2, (sum / max) * 100)}%`, background: 'var(--accent)', borderRadius: 4 }} /></span>
              <span className="small num" style={{ flex: '0 0 auto', minWidth: 84, textAlign: 'right' }}>{fmtMoney(sum, cur)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="card" style={{ padding: '2px 16px' }}>
        {list.map((t) => (
          <div className="dayrow" key={t.id} style={{ padding: '10px 0' }}>
            <time style={{ width: 56 }}>{fmtDue(t.at, false, now)}</time>
            <span className="ttl">{t.note}<span className="tiny muted" style={{ display: 'block' }}>{t.category}</span></span>
            <span className={`num ${t.type === 'income' ? 'ok' : ''}`} style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{t.type === 'income' ? '+' : '−'}{fmtMoney(t.amount, cur)}</span>
            <button className="x" onClick={() => a().deleteTxn(t.id)} aria-label={`Удалить запись: ${t.note}`}>×</button>
          </div>
        ))}
        {!list.length && <div className="small muted" style={{ padding: '14px 0' }}>За этот месяц записей нет.</div>}
      </div>
      <p className="tiny muted">Чеки по фото и банковские выписки появятся с подключением ИИ и банка. Пока записи вносятся фразой или голосом.</p>
    </section>
  )
}

// ───── Входящие ─────

function Inbox() {
  const now = useNow()
  const inbox = useStore((s) => s.inbox)
  const a = useStore.getState
  const open = inbox.filter((i) => !i.processed)
  return (
    <section className="in stack" aria-label="Входящие">
      <Head title="Входящие" lead="Сообщения, которые я не смог привязать к делу. Из любого можно сделать дело." />
      {open.map((it) => (
        <div className="card dec" key={it.id}>
          <div className="txt">
            <div className="head"><span className="ttl">{it.from}</span><span className="tiny muted">{channelName(it.source)} · {fmtDue(it.at, true, now)}</span></div>
            <div className="body">{it.text}</div>
          </div>
          <div className="acts">
            <button className="btn dark" onClick={() => a().inboxToTask(it.id)}>Сделать делом</button>
            <button className="btn line" onClick={() => a().inboxDismiss(it.id)}>Убрать</button>
          </div>
        </div>
      ))}
      {!open.length && <div className="card empty">Всё разобрано. Почта и мессенджеры пока не подключены: сюда попадает то, что вы записали как ответ человека, а я не понял, к какому делу он относится.</div>}
    </section>
  )
}

// ───── Итоги недели ─────

function Week() {
  const now = useNow()
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const from = now.getTime() - 7 * 864e5
  const done = tasks.filter((t) => t.status === 'done' && t.doneAt && new Date(t.doneAt).getTime() > from)
  const ai = done.filter((t) => t.by === 'assistant').length
  const team = done.filter((t) => t.assigneeId && t.by !== 'assistant').length
  const me = done.length - ai - team
  const overdue = tasks.filter((t) => isOverdue(t, now) && t.by !== 'assistant').length
  const ranked = people.map((p) => ({ p, pulse: pulseOf(p.id, tasks, now) })).filter((x) => x.pulse.pct !== null).sort((x, y) => y.pulse.pct! - x.pulse.pct!)
  const best = ranked[0]
  const worst = ranked.length > 1 ? ranked[ranked.length - 1] : undefined
  const mine = pulseOf(null, tasks, now)
  return (
    <section className="in stack" aria-label="Итоги недели">
      <Head title="Итоги недели" lead="Что сделано за семь дней и на что обратить внимание." />
      <div className="card split">
        <div><div className="v">{done.length}</div><div className="k">{plural(done.length, ['дело закрыто', 'дела закрыто', 'дел закрыто'])}</div></div>
        <div><div className="v">{me}</div><div className="k"><i className="dot" style={{ background: 'var(--ink)' }} />вы</div></div>
        <div><div className="v">{team}</div><div className="k"><i className="dot" style={{ background: 'var(--amber)' }} />команда</div></div>
        <div style={{ borderRight: 0 }}><div className="v">{ai}</div><div className="k"><i className="dot" style={{ background: 'var(--accent)' }} />ассистент</div></div>
      </div>
      <div className="card pad stack">
        {mine.pct !== null && <div>Вы закрываете вовремя <b>{mine.pct}%</b> своих дел{mine.trend !== null && Math.abs(mine.trend) >= 5 ? `: за месяц ${mine.trend > 0 ? 'плюс' : 'минус'} ${Math.abs(mine.trend)} п.п.` : '.'}</div>}
        {best && <div>Надёжнее всех: <button className="link" style={{ padding: 0 }} onClick={() => a().focusPerson(best.p.id)}>{best.p.name}</button>, {best.pulse.pct}% в срок.</div>}
        {worst && worst.pulse.pct! < 80 && <div>Нужно внимание: <button className="link" style={{ padding: 0 }} onClick={() => a().focusPerson(worst.p.id)}>{worst.p.name}</button>, {worst.pulse.pct}% в срок.</div>}
        <div className={overdue ? 'bad' : 'ok'}>{overdue ? `Сейчас просрочено: ${overdue}. Закройте или перенесите, чтобы планы оставались честными.` : 'Просроченных дел нет.'}</div>
        {!done.length && <div className="muted">За неделю ничего не закрыто: итоги появятся, когда пойдут дела.</div>}
      </div>
      {done.length > 0 && (
        <>
          <h2 className="sec-h" style={{ marginTop: 10 }}>Закрыто за неделю</h2>
          <div className="card" style={{ padding: '2px 16px' }}>
            {done.sort((x, y) => new Date(y.doneAt!).getTime() - new Date(x.doneAt!).getTime()).slice(0, 15).map((t) => (
              <div className="dayrow" key={t.id} style={{ padding: '9px 0' }}>
                <time style={{ width: 56 }}>{fmtDue(t.doneAt!, false, now)}</time>
                <button className="ttl" onClick={() => a().openTask(t.id)}>{t.title}</button>
                <span className="tiny muted">{t.by === 'assistant' ? 'ассистент' : people.find((p) => p.id === t.assigneeId)?.name.split(' ')[0] ?? 'вы'}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

// ───── Настройки ─────

const LEVELS: [Autonomy, string, string][] = [
  [0, 'Спроси меня', 'Ничего не готовлю к отправке без вашего «да»: показываю сообщение и жду.'],
  [1, 'Сделай и скажи', 'Сообщения о поручениях, которые вы назвали сами, и напоминания готовлю сразу и сообщаю вам. Свои предложения согласую.'],
  [2, 'Делай молча', 'Сам готовлю поручения по плану и напоминания, согласую переносы до одного дня. Всё записываю в «Сделано за вас».'],
]

/** Подключение Telegram-бота владельца: три шага, ключ вставляет сам владелец. */
function BotCard() {
  const bot = useStore((x) => x.settings.tgBot)
  const on = useStore((x) => !!x.settings.tgToken)
  const linked = useStore((x) => x.people.filter((p) => p.tgChat).length)
  const plan = usePlan()
  const a = useStore.getState
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState(false)
  const connect = async () => {
    setBusy(true)
    const e = await a().connectBot(token)
    setBusy(false)
    setErr(e ?? '')
    if (!e) setToken('')
  }
  return (
    <div className="card pad stack" style={{ gap: 12 }}>
      <h2 className="sec-h">Telegram-бот</h2>
      {on ? (
        <>
          {!planState(plan).pro && <div className="note warn">Чтобы бот писал людям сам, нужен Pro. Тексты готовлю, отправляете вы. <button className="link" onClick={() => a().openMore('plans')}>Тариф</button></div>}
          <p className="small"><b>@{bot}</b> подключён. Людей с ботом: {linked}. Им поручения и напоминания уходят сами, а ответы «готово», «взял в работу» и «не успеваю» сразу меняют кольцо дела.</p>
          <OwnerBot />
          <p className="small muted">Чтобы подключить человека, откройте его карточку в «Людях» и отправьте ему ссылку-приглашение. Бот работает, пока приложение открыто: ответы, пришедшие при закрытом приложении, подтянутся при следующем открытии (Telegram хранит их сутки).</p>
          {confirm ? (
            <span className="row"><button className="btn danger" onClick={() => { a().disconnectBot(); setConfirm(false) }}>Отключить бота</button><button className="btn line" onClick={() => setConfirm(false)}>Отмена</button></span>
          ) : (
            <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setConfirm(true)}>Отключить</button>
          )}
        </>
      ) : (
        <>
          <p className="small">Со своим ботом поручения и напоминания уходят людям сами, а их ответы приходят прямо в кольца дел. Это бесплатно и занимает две минуты.</p>
          <ol className="small" style={{ paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li>Откройте в Telegram <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> и отправьте ему команду /newbot.</li>
            <li>Придумайте боту имя. BotFather пришлёт ключ вида 1234567890:AAH…</li>
            <li>Вставьте ключ сюда.</li>
          </ol>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void connect() }}>
            <input className="inp grow" style={{ flex: '1 1 220px' }} value={token} onChange={(e) => { setToken(e.target.value); setErr('') }} placeholder="Ключ бота" aria-label="Ключ бота от BotFather" autoComplete="off" spellCheck={false} />
            <button className="btn dark" type="submit" disabled={!token.trim() || busy}>{busy ? 'Проверяю…' : 'Подключить'}</button>
          </form>
          {err && <span className="small bad">{err}</span>}
          <span className="tiny muted">Ключ хранится только в этом браузере и никуда, кроме Telegram, не передаётся.</span>
        </>
      )}
    </div>
  )
}

/** Свой чат с ботом: пересланное сообщение становится делом. */
function OwnerBot() {
  const me = useStore((x) => !!x.settings.tgOwnerChat)
  if (me) return <p className="small">Ваш Telegram подключён: пишите или пересылайте боту сообщения, и они станут делами.</p>
  const open = () => { const url = useStore.getState().ownerBotLink(); if (url) window.open(url, '_blank', 'noopener') }
  return <p className="small">Пересылайте дела из любого чата: <button className="link" onClick={open}>подключить свой Telegram</button>. «Принести поделку к 20-му» станет делом со сроком.</p>
}

/** Оповещения браузера о новых знаках в кольцах. */
function NotifyCard() {
  const on = useStore((x) => !!x.settings.notify)
  const set = useStore.getState().setSettings
  const [state, setState] = useState(notifyState())
  if (state === 'none') return null
  const enable = async () => {
    const res = await Notification.requestPermission()
    setState(res)
    set({ notify: res === 'granted' })
  }
  return (
    <div className="card pad stack" style={{ gap: 10 }}>
      <h2 className="sec-h">Оповещения</h2>
      <p className="small">{state === 'denied' ? 'Оповещения запрещены в настройках браузера для этого сайта. Разрешите их там, и я смогу предупреждать о знаках в кольцах.' : on && state === 'granted' ? 'Включены. Предупрежу, когда дело застрянет, когда понадобится ваш ход и за 15 минут до дела со временем. Работает, пока приложение открыто в браузере.' : 'Могу предупреждать, когда дело застряло, когда нужен ваш ход и за 15 минут до дела со временем.'}</p>
      {state !== 'denied' && (on && state === 'granted'
        ? <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => set({ notify: false })}>Выключить</button>
        : <div><button className="btn line" onClick={() => void enable()}>Включить оповещения</button></div>)}
    </div>
  )
}

function Settings() {
  const s = useStore((x) => x.settings)
  const spaces = useStore((x) => x.spaces)
  const a = useStore.getState
  const file = useRef<HTMLInputElement>(null)
  const [confirm, setConfirm] = useState<1 | 2 | null>(null)
  const [hasBackup, setHasBackup] = useState(() => !!loadBackup())
  const [newSpace, setNewSpace] = useState('')
  const [type, setType] = useState<SpaceType>('company')
  const set = a().setSettings
  const hours = (v: number, on: (n: number) => void, label: string) => (
    <select className="inp" value={v} onChange={(e) => on(Number(e.target.value))} aria-label={label}>
      {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, '0')}:00</option>)}
    </select>
  )
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `delegio-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <section className="in stack" aria-label="Настройки" style={{ gap: 14 }}>
      <Head title="Настройки" />
      <div className="card pad stack" style={{ gap: 14 }}>
        <h2 className="sec-h">Вы</h2>
        <div className="two">
          <div className="field"><label htmlFor="s-name">Как к вам обращаться</label><input id="s-name" className="inp" value={s.userName} onChange={(e) => set({ userName: e.target.value })} placeholder="Имя" autoComplete="given-name" /></div>
          <div className="field"><label htmlFor="s-city">Ваш город</label><input id="s-city" className="inp" value={s.city ?? ''} onChange={(e) => set({ city: e.target.value || undefined })} placeholder="Откуда обычно выезжаете" /></div>
        </div>
        <div className="two">
          <div className="field"><label htmlFor="s-cur">Валюта</label><input id="s-cur" className="inp" value={s.currency} onChange={(e) => set({ currency: e.target.value.slice(0, 4) })} /></div>
          <div className="field"><span className="label">Рабочий день</span><div className="row" style={{ flexWrap: 'nowrap' }}>{hours(s.workStart, (n) => set({ workStart: n }), 'Начало рабочего дня')}<span className="muted">до</span>{hours(s.workEnd, (n) => set({ workEnd: n }), 'Конец рабочего дня')}</div></div>
        </div>
      </div>
      <AccountCard />
      <SecurityCard />
      <PlacesCard />

      <BrainCard />
      <CloudCard />
      <BgCard />
      <BotCard />
      <NotifyCard />

      <div className="card pad stack" style={{ gap: 14 }}>
        <h2 className="sec-h">Ассистент</h2>
        <div className="field">
          <span className="label">Самостоятельность</span>
          <div className="seg" role="group" aria-label="Самостоятельность ассистента">
            {LEVELS.map(([v, name]) => <button key={v} className={s.aiAutonomy === v ? 'on' : ''} onClick={() => set({ aiAutonomy: v })}>{name}</button>)}
          </div>
          <span className="small muted">{LEVELS[s.aiAutonomy][2]} У каждого человека можно задать уровень ниже общего.</span>
        </div>
        <div className="note">Тем, кто подключён к вашему Telegram-боту, я пишу сам. Остальным пишете вы: я готовлю текст и открываю WhatsApp, Telegram или почту с этим текстом, остаётся нажать «Отправить».</div>
      </div>

      <div className="card pad stack" style={{ gap: 10 }}>
        <h2 className="sec-h">Что умеет эта версия</h2>
        <p className="small">Я работаю на вашем устройстве, без внешнего ИИ и без платы за запросы. Умный помощник выше тоже работает прямо на устройстве. Строка разбирает фразы по правилам: кому, когда, что. Кольца показывают ход каждого дела, знаки в них считаются по срокам и ответам людей. Telegram-бот отправляет поручения и принимает ответы, пока приложение открыто.</p>
        <p className="small">Через сервер (Настройки → Семья и команда) поручения уходят прямо в приложение родных и сотрудников, а уведомления приходят и при закрытом приложении. Чего пока нет: WhatsApp без вашего нажатия «Отправить» и разбора сложных целей по существу. Большую цель раскладываю по встроенной базе типовых планов.</p>
      </div>

      <div className="card pad stack" style={{ gap: 10 }}>
        <h2 className="sec-h">Пространства</h2>
        {spaces.map((sp) => (
          <div className="row" key={sp.id} style={{ flexWrap: 'nowrap' }}>
            <input className="inp grow" value={sp.name} onChange={(e) => a().updateSpace(sp.id, { name: e.target.value })} aria-label="Название пространства" />
            <span className="small muted" style={{ flex: '0 0 auto', width: 76 }}>{sp.type === 'company' ? 'работа' : sp.type === 'family' ? 'семья' : 'личное'}</span>
          </div>
        ))}
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (newSpace.trim()) { a().addSpace(newSpace.trim(), type); setNewSpace('') } }}>
          <input className="inp grow" style={{ flex: '1 1 160px' }} value={newSpace} onChange={(e) => setNewSpace(e.target.value)} placeholder="Ещё одно: второй бизнес, дача…" aria-label="Новое пространство" />
          <select className="inp" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value as SpaceType)} aria-label="Вид пространства">
            <option value="company">работа</option><option value="family">семья</option><option value="personal">личное</option>
          </select>
          <button className="btn line" type="submit" disabled={!newSpace.trim()}>Добавить</button>
        </form>
      </div>

      <div className="card pad stack" style={{ gap: 10 }}>
        <h2 className="sec-h">Данные</h2>
        <p className="small muted">Все записи хранятся в этом браузере на вашем устройстве. Сохраните копию, чтобы перенести их или не потерять.</p>
        <div className="row">
          <button className="btn line" onClick={download}>Сохранить копию</button>
          <button className="btn line" onClick={() => file.current?.click()}>Загрузить копию</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try { a().say(a().importData(JSON.parse(await f.text())) ? 'Записи загружены' : 'Не получилось прочитать файл: это не копия Delegio') } catch { a().say('Не получилось прочитать файл') }
          }} />
        </div>
        {hasBackup && (
          <div className="row" style={{ alignItems: 'center' }}>
            <button className="btn line" onClick={() => { a().say(a().restoreBackup() ? 'Вернул удалённые дела' : 'Копии нет'); setHasBackup(!!loadBackup()) }}>Вернуть удалённые дела</button>
            <span className="tiny muted grow">Вернёт всё, что было до последней очистки или загрузки копии. Нынешние записи при этом заменятся.</span>
          </div>
        )}
        {confirm === 1 ? (
          <div className="note warn" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 220px' }}>Убрать все дела, людей и проекты и начать с чистого листа?</span>
            <button className="btn dark" onClick={() => setConfirm(2)}>Да, убрать</button>
            <button className="btn line" onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        ) : confirm === 2 ? (
          <div className="note warn" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 220px' }}><b>Точно?</b> Это {a().tasks.length} {plural(a().tasks.length, ['дело', 'дела', 'дел'])} и {a().people.length} {plural(a().people.length, ['человек', 'человека', 'человек'])}. Удалённое можно будет вернуть кнопкой «Вернуть удалённые дела» здесь же, пока вы не очистите заново.</span>
            <button className="btn danger" onClick={() => { a().clearAll(); setConfirm(null); setHasBackup(true); a().say('Начинаем с чистого листа') }}>Точно, начать заново</button>
            <button className="btn line" onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        ) : (
          <div className="row">
            <button className="link muted" onClick={() => setConfirm(1)}>Начать с чистого листа</button>
          </div>
        )}
      </div>
    </section>
  )
}

export function More({ view }: { view: MoreView }) {
  if (view === 'tasks') return <Tasks />
  if (view === 'outbox') return <Chats />
  if (view === 'calendar') return <Calendar />
  if (view === 'money') return <Money />
  if (view === 'inbox') return <Inbox />
  if (view === 'week') return <Week />
  if (view === 'plans') return <Plans />
  if (view === 'profile') return <ProfileView />
  return <Settings />
}

/** «Что я о вас знаю»: факты, которые вы сами сказали, и ваши выборы. Любую строку можно поправить или удалить. */
function ProfileView() {
  const facts = useStore((s) => s.profile ?? [])
  const [draft, setDraft] = useState('')
  const set = (profile: typeof facts) => useStore.setState({ profile })
  const edit = (id: string, text: string) => set(facts.map((f) => (f.id === id ? { ...f, text: text.slice(0, 80), from: 'edited' as const, at: new Date().toISOString() } : f)))
  return (
    <section className="in" aria-label="Что я о вас знаю">
      <Head title="Что я о вас знаю" lead="Хранится только на этом устройстве. Уходит только в ваш ИИ, когда я разбираю дела и строю планы. В интернет-поиск не уходит." />
      {!facts.length && <p className="small muted">Пока ничего. Скажите, например: «купить зимние шины на Камри» — я запомню машину.</p>}
      <ul className="prof-list">
        {[...facts].reverse().map((f) => (
          <li key={f.id}>
            <input className="inp grow" defaultValue={f.text} aria-label="Факт" onBlur={(e) => { const v = e.target.value.trim(); if (!v) set(facts.filter((x) => x.id !== f.id)); else if (v !== f.text) edit(f.id, v) }} />
            <button className="qbtn2" onClick={() => set(facts.filter((x) => x.id !== f.id))}>Удалить</button>
          </li>
        ))}
      </ul>
      <form className="row" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const v = draft.trim(); if (!v) return; set([...facts, { id: Math.random().toString(36).slice(2), text: v.slice(0, 80), kind: 'fact', at: new Date().toISOString(), from: 'edited' }]); setDraft('') }}>
        <input className="inp grow" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Например: «Живём в Казани»" aria-label="Новый факт" />
        <button className="qbtn" type="submit" disabled={!draft.trim()}>Добавить</button>
      </form>
      {facts.length > 0 && <button className="link muted" style={{ marginTop: 14 }} onClick={() => set([])}>Очистить всё</button>}
    </section>
  )
}
