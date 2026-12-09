import { Mail, MessageCircle, Plus, Send } from 'lucide-react'
import { useState } from 'react'
import { Avatar, Empty, Section, TaskList, sortTasks } from '../components/common'
import { channelName, dayDiff, fmtDue, fmtTime, isOverdue, reliability, useStore } from '../store'

export function Tasks() {
  const s = useStore()
  const [f, setF] = useState<'all' | 'mine' | 'delegated' | 'overdue' | 'done'>('all')
  const [q, setQ] = useState('')
  const all = s.tasks.filter((t) => t.face === s.ui.face && (!q || t.title.toLowerCase().includes(q.toLowerCase())))
  const open = all.filter((t) => t.status !== 'done')
  const pick = { all: open, mine: open.filter((t) => !t.assigneeId), delegated: open.filter((t) => t.assigneeId), overdue: open.filter(isOverdue), done: all.filter((t) => t.status === 'done') }[f]
  const list = [...pick].sort(f === 'done' ? (a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') : sortTasks)
  const groups: [string, typeof list][] = f === 'done' ? [['Выполнено', list]] : [
    ['Просрочено', list.filter(isOverdue)],
    ['Сегодня', list.filter((t) => !isOverdue(t) && t.due && dayDiff(t.due) === 0)],
    ['Завтра', list.filter((t) => t.due && dayDiff(t.due) === 1)],
    ['На неделе', list.filter((t) => t.due && dayDiff(t.due) > 1 && dayDiff(t.due) <= 7)],
    ['Позже', list.filter((t) => t.due && dayDiff(t.due) > 7)],
    ['Без срока', list.filter((t) => !t.due)],
  ]
  const tabs: [typeof f, string, number][] = [['all', 'Все', open.length], ['mine', 'Мои', open.filter((t) => !t.assigneeId).length], ['delegated', 'Поручил', open.filter((t) => t.assigneeId).length], ['overdue', 'Просрочено', open.filter(isOverdue).length], ['done', 'Выполнено', all.length - open.length]]
  return (
    <>
      <div className="head">
        <div><h1>Дела</h1><div className="sub">Всё, что делаете вы и что поручили другим. Новое дело проще всего создать фразой в строке сверху.</div></div>
        <button className="btn" onClick={() => { const t = s.addTask({ title: 'Новое дело' }); s.openTask(t.id) }}><Plus size={17} />Новое дело</button>
      </div>
      <div className="sec" style={{ marginBottom: 18 }}>
        <div className="filters">{tabs.map(([k, l, n]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l} · {n}</button>)}</div>
        <input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по делам" aria-label="Поиск по делам" style={{ maxWidth: 360 }} />
      </div>
      <div className="col">
        {groups.filter(([, l]) => l.length).map(([name, l]) => <Section key={name} title={`${name} · ${l.length}`}><TaskList tasks={l} empty="" /></Section>)}
        {!list.length && <Empty>Здесь пусто.</Empty>}
      </div>
    </>
  )
}

export function People() {
  const s = useStore()
  const [name, setName] = useState('')
  const people = s.people.filter((p) => p.face === s.ui.face)
  return (
    <>
      <div className="head">
        <div><h1>Люди</h1><div className="sub">Ассистент помнит о каждом: что поручено, насколько надёжен, что вы обещали и как с ним лучше общаться.</div></div>
        <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) { s.addPerson({ name: name.trim() }); setName(''); s.say('Добавил. Откройте карточку, чтобы выбрать мессенджер') } }}>
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя нового человека" aria-label="Имя нового человека" />
          <button className="btn"><Plus size={17} />Добавить</button>
        </form>
      </div>
      {people.length ? (
        <div className="card list">
          {people.map((p) => {
            const r = reliability(p.id, s.tasks)
            const act = s.tasks.filter((t) => t.assigneeId === p.id && t.status !== 'done')
            const od = act.filter(isOverdue).length
            return (
              <button key={p.id} className="trow" style={{ alignItems: 'center' }} onClick={() => s.openPerson(p.id)}>
                <Avatar p={p} />
                <div className="tmain">
                  <div className="ttitle">{p.name}</div>
                  <div className="hint">{p.role || 'Без роли'} · {channelName(p.channel)}</div>
                </div>
                <div className="chips" style={{ justifyContent: 'flex-end' }}>
                  <span className="chip">{act.length} в работе</span>
                  {od > 0 && <span className="chip bad">{od} просрочено</span>}
                  {p.promises.length > 0 && <span className="chip warn">вы обещали: {p.promises.length}</span>}
                  <span className={'chip ' + (r.score === null ? '' : r.score < 70 ? 'bad' : 'ok')}>надёжность {r.score === null ? '—' : r.score + '%'}</span>
                </div>
              </button>
            )
          })}
        </div>
      ) : <Empty>В этом пространстве пока никого нет. Добавьте человека, и ему можно будет поручать дела словом.</Empty>}
    </>
  )
}

const SRC = { email: Mail, whatsapp: MessageCircle, telegram: Send, voice: MessageCircle, note: Mail }

export function Inbox() {
  const s = useStore()
  const items = s.inbox.filter((x) => !x.processed)
  return (
    <>
      <div className="head">
        <div><h1>Входящие</h1><div className="sub">Письма и сообщения, из которых ассистент предлагает сделать дела. После подключения почты и мессенджеров они будут попадать сюда сами, сейчас это примеры.</div></div>
      </div>
      {items.length ? (
        <div className="card list">
          {items.map((it) => {
            const Icon = SRC[it.source]
            return (
              <div key={it.id} className="decision">
                <div className="sec-h"><span className="q"><Icon size={15} style={{ verticalAlign: -2, marginRight: 6 }} aria-hidden="true" />{it.from}</span><span className="hint">{fmtDue(it.at)}, {fmtTime(it.at)}</span></div>
                <div className="note">{it.text}</div>
                <div className="row-btns" style={{ marginTop: 10 }}>
                  <button className="btn sm" onClick={() => s.inboxToTask(it.id)}>Сделать делом</button>
                  <button className="btn sm ghost" onClick={() => s.inboxDismiss(it.id)}>В архив</button>
                </div>
              </div>
            )
          })}
        </div>
      ) : <Empty>Входящие разобраны.</Empty>}
    </>
  )
}
