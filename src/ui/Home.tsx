// Главный экран «Дела»: у каждого дела одно кольцо. Пока всё идёт своим чередом, знаков нет.
// Жёлтый треугольник — застряло у исполнителя. Синяя ладонь — нужен ваш ход. Нажатие открывает решение.

import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { buildFeed, type FeedAction, type FeedCard } from '../core/feed'
import { canNotify, notifyState } from '../core/notify'
import { buildRings, doneToday, type RingInfo } from '../core/rings'
import { plural } from '../lib/format'
import { useStore } from '../store'
import { Tag, TaskRing, useNow } from './kit'

type Filter = 'all' | 'mine' | 'theirs'
const FILTERS: [Filter, string][] = [['all', 'Все'], ['mine', 'Мои'], ['theirs', 'У людей']]

function Tile({ r, onOpen }: { r: RingInfo; onOpen: (r: RingInfo) => void }) {
  const state = r.pct >= 100 ? 'готово' : r.flag === 'you' ? 'нужен ваш ход' : r.flag === 'stuck' ? 'застряло' : `идёт, ${r.pct}%`
  return (
    <button className={`rtile f-${r.flag}`} onClick={() => onOpen(r)} aria-label={`${r.title}: ${state}${r.why ? '. ' + r.why : ''}. ${r.sub}`}>
      <TaskRing pct={r.pct} flag={r.flag} />
      <span className="rt">{r.title}</span>
      <span className="rs">{r.sub}</span>
      {r.why && <span className="rw">{r.why}</span>}
    </button>
  )
}

export function Home() {
  const now = useNow()
  const s = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const [showDone, setShowDone] = useState(false)
  const [asked, setAsked] = useState(false)

  const all = useMemo(() => buildRings(s, now), [s.tasks, s.goals, s.people, s.messages, s.memos, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(() => doneToday(s, now), [s.tasks, s.people, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Редкие сообщения не про дела: обновление, просьба человека не писать, входящее без дела
  const extra = useMemo(() => buildFeed(s, now).filter((c) => /^(update$|note:|inbox:)/.test(c.id)), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const rings = all.filter((r) => filter === 'all' || (filter === 'mine' ? r.mine : !r.mine))
  const you = rings.filter((r) => r.flag === 'you')
  const stuck = rings.filter((r) => r.flag === 'stuck')
  const fine = rings.filter((r) => r.flag === 'none')
  const nYou = all.filter((r) => r.flag === 'you').length
  const nStuck = all.filter((r) => r.flag === 'stuck').length
  const nFine = all.length - nYou - nStuck

  const open = (r: RingInfo) => {
    if (r.memoId) s.openMemo(r.memoId)
    else if (r.goalId && (r.flag === 'none' || !r.taskId)) s.openGoal(r.goalId)
    else if (r.taskId) s.openTask(r.taskId)
  }
  const run = (_c: FeedCard, a: FeedAction) => {
    const res = a.run(useStore.getState())
    if (typeof res === 'string') useStore.getState().say(res)
  }

  const lead = !all.length
    ? 'Пока дел нет. Напишите или скажите первое дело в строке внизу: кому и когда.'
    : [
        nYou ? `${nYou} ${plural(nYou, ['ждёт', 'ждут', 'ждут'])} вашего хода` : '',
        nStuck ? `${nStuck} ${plural(nStuck, ['застряло', 'застряли', 'застряли'])}` : '',
        nFine ? (nYou || nStuck ? `${plural(nFine, ['остальное', 'остальные', 'остальные'])} ${nFine} ${plural(nFine, ['идёт', 'идут', 'идут'])} своим чередом` : `Все ${nFine} ${plural(nFine, ['дело идёт', 'дела идут', 'дел идут'])} своим чередом. От вас ничего не нужно`) : '',
      ].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.'

  const askNotify = canNotify() && notifyState() === 'default' && !s.settings.notify && !asked && all.length > 0
  const group = (title: string, cls: string, list: RingInfo[]) =>
    list.length > 0 && (
      <section aria-label={title}>
        <h2 className={`sec-h ${cls}`} style={{ marginBottom: 10 }}>{title} · {list.length}</h2>
        <div className="rgrid">{list.map((r) => <Tile key={r.id} r={r} onOpen={open} />)}</div>
      </section>
    )

  return (
    <div className="screen">
      <div>
        <h1 className="hello">Дела</h1>
        <p className="lead">{lead}</p>
        {all.length > 0 && (
          <div className="row" style={{ marginTop: 12, gap: 6 }} role="tablist" aria-label="Чьи дела показать">
            {FILTERS.map(([id, label]) => <button key={id} role="tab" aria-selected={filter === id} className={`pill ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}</button>)}
          </div>
        )}
      </div>

      {askNotify && (
        <div className="note" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 240px' }}>Могу оповещать, когда в каком-то кольце появится знак или подойдёт время дела.</span>
          <button className="btn line" onClick={async () => { setAsked(true); const res = await Notification.requestPermission(); s.setSettings({ notify: res === 'granted' }); if (res === 'granted') s.say('Оповещения включены') }}>Включить оповещения</button>
          <button className="link muted" onClick={() => setAsked(true)}>Не сейчас</button>
        </div>
      )}

      {group('Ваш ход', 'h-you', you)}
      {group('Застряло', 'h-stuck', stuck)}
      {group('Идёт своим чередом', '', fine)}
      {all.length > 0 && !rings.length && <p className="small muted">{filter === 'mine' ? 'Своих дел сейчас нет.' : 'У людей сейчас нет ваших дел.'}</p>}

      {extra.length > 0 && (
        <div className="stack">
          {extra.map((c) => (
            <div className="card dec in" key={c.id}>
              <div className="txt">
                <div className="head"><Tag tone={c.tone}>{c.tag}</Tag><span className="ttl">{c.title}</span></div>
                {c.body && <div className="body">{c.body}</div>}
              </div>
              <div className="acts">{c.actions.map((a) => <button key={a.label} className={`btn ${a.primary ? 'dark' : 'line'}`} onClick={() => run(c, a)}>{a.label}</button>)}</div>
            </div>
          ))}
        </div>
      )}

      {done.length > 0 && (
        <section aria-label="Сделано сегодня">
          <button className="later-head" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            <span><b>Сделано сегодня · {done.length}</b></span>
            <ChevronDown size={18} style={{ transform: showDone ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: '0 0 auto' }} />
          </button>
          {showDone && <div className="rgrid" style={{ marginTop: 10 }}>{done.map((r) => <Tile key={r.id} r={r} onOpen={open} />)}</div>}
        </section>
      )}
    </div>
  )
}
