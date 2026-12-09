import { ChevronLeft, ChevronRight, Sparkles, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { addDays } from '../ai/dates'
import { breakdownGoal } from '../ai/parser'
import { Avatar, Empty, Section, TaskList, sortTasks } from '../components/common'
import { dayDiff, fmtDue, fmtMoney, fmtTime, isOverdue, reliability, useStore } from '../store'
import { uid } from '../seed'

export function Money() {
  const s = useStore()
  const cur = s.settings.currency
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [cat, setCat] = useState('Прочее')
  const today = new Date()
  const tx = s.txns.filter((t) => { const d = new Date(t.at); return t.face === s.ui.face && d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear() })
  const inc = tx.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0)
  const exp = tx.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0)
  const cats = new Map<string, number>()
  for (const t of tx.filter((t) => t.type === 'expense')) cats.set(t.category, (cats.get(t.category) ?? 0) + t.amount)
  const top = [...cats.entries()].sort((a, b) => b[1] - a[1])
  const max = top[0]?.[1] ?? 1
  const allCats = [...new Set(['Продукты', 'Кафе и доставка', 'Транспорт', 'Жильё и связь', 'Дети', 'Здоровье', 'Маркетинг', 'Зарплаты', 'Офис и сервисы', 'Налоги', 'Поступления', 'Прочее', ...s.txns.map((t) => t.category)])]
  return (
    <>
      <div className="head">
        <div><h1>Деньги</h1><div className="sub">{s.ui.face === 'work' ? 'Рабочие' : 'Домашние'} доходы и расходы за {new Date().toLocaleDateString('ru-RU', { month: 'long' })}. Быстрее всего записать фразой: «Потратил 3500 на такси».</div></div>
      </div>
      <div className="kpis" style={{ marginBottom: 22 }}>
        <div className="card kpi"><span className="lbl">Доходы</span><div className="v" style={{ color: 'var(--ok)' }}>{fmtMoney(inc, cur)}</div></div>
        <div className="card kpi"><span className="lbl">Расходы</span><div className="v">{fmtMoney(exp, cur)}</div></div>
        <div className="card kpi"><span className="lbl">Остаток</span><div className="v" style={{ color: inc - exp < 0 ? 'var(--bad)' : 'var(--ink)' }}>{fmtMoney(inc - exp, cur)}</div></div>
      </div>
      <div className="grid2">
        <div className="col">
          <Section title="Записать">
            <form className="card pad sec" onSubmit={(e) => {
              e.preventDefault()
              const n = Number(amount.replace(/\s/g, '').replace(',', '.'))
              if (!n || n <= 0) { s.say('Введите сумму'); return }
              s.addTxn({ type, amount: n, category: type === 'income' && cat === 'Прочее' ? 'Поступления' : cat, note: note.trim() || cat, face: s.ui.face })
              setAmount(''); setNote(''); s.say('Записал')
            }}>
              <div className="seg" style={{ alignSelf: 'flex-start' }}>
                <button type="button" className={type === 'expense' ? 'on' : ''} onClick={() => setType('expense')}>Расход</button>
                <button type="button" className={type === 'income' ? 'on' : ''} onClick={() => setType('income')}>Доход</button>
              </div>
              <div className="fgrid">
                <div className="field"><label htmlFor="m-a">Сумма, {cur}</label><input id="m-a" className="inp" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></div>
                <div className="field"><label htmlFor="m-c">Категория</label><select id="m-c" className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>{allCats.map((c) => <option key={c}>{c}</option>)}</select></div>
              </div>
              <div className="field"><label htmlFor="m-n">На что</label><input id="m-n" className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Комментарий" /></div>
              <button className="btn" style={{ alignSelf: 'flex-start' }}>Записать</button>
              <div className="hint">Чеки по фото и выписки банка подключим на следующем этапе.</div>
            </form>
          </Section>
          <Section title="Операции">
            {tx.length ? (
              <div className="card list">
                {[...tx].sort((a, b) => b.at.localeCompare(a.at)).map((t) => (
                  <div key={t.id} className="trow" style={{ alignItems: 'center' }}>
                    <div className="tmain" style={{ cursor: 'default' }}>
                      <div className="ttitle">{t.note}</div>
                      <div className="hint">{t.category} · {fmtDue(t.at)}</div>
                    </div>
                    <b style={{ fontVariantNumeric: 'tabular-nums', color: t.type === 'income' ? 'var(--ok)' : 'var(--ink)', whiteSpace: 'nowrap' }}>{t.type === 'income' ? '+' : '−'}{fmtMoney(t.amount, cur)}</b>
                    <button className="icon-btn" aria-label="Удалить операцию" onClick={() => s.deleteTxn(t.id)}><X size={16} /></button>
                  </div>
                ))}
              </div>
            ) : <Empty>В этом месяце операций пока нет.</Empty>}
          </Section>
        </div>
        <Section title="Куда уходят деньги">
          {top.length ? (
            <div className="card" style={{ padding: '8px 0' }}>
              {top.map(([c, v]) => (
                <div className="bar-row" key={c}><span>{c}</span><div className="meter"><i style={{ width: (v / max) * 100 + '%' }} /></div><span className="n">{fmtMoney(v, cur)}</span></div>
              ))}
            </div>
          ) : <Empty>Появится после первых расходов.</Empty>}
        </Section>
      </div>
    </>
  )
}

export function Goals() {
  const s = useStore()
  const [title, setTitle] = useState('')
  const [deadline, setDeadline] = useState('')
  const goals = s.goals.filter((g) => g.face === s.ui.face)
  return (
    <>
      <div className="head">
        <div><h1>Цели</h1><div className="sub">Назовите цель, ассистент разобьёт её на шаги со сроками и будет следить за движением.</div></div>
      </div>
      <form className="card pad" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 22 }} onSubmit={(e) => { e.preventDefault(); if (title.trim()) { s.addGoal(title.trim(), s.ui.face, deadline ? new Date(deadline).toISOString() : undefined, true); setTitle(''); setDeadline(''); s.say('Создал цель и разбил на шаги') } }}>
        <input className="inp" style={{ flex: '2 1 240px' }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: открыть второй филиал" aria-label="Новая цель" />
        <input className="inp" style={{ flex: '1 1 150px' }} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="Срок цели" />
        <button className="btn"><Sparkles size={16} />Разбить на шаги</button>
      </form>
      <div className="col">
        {goals.map((g) => {
          const steps = s.tasks.filter((t) => t.goalId === g.id)
          const done = steps.filter((t) => t.status === 'done').length
          const pct = steps.length ? Math.round((done / steps.length) * 100) : 0
          const late = steps.filter(isOverdue).length
          return (
            <section key={g.id} className="sec">
              <div className="card pad">
                <div className="sec-h">
                  <h3 style={{ fontSize: 17 }}>{g.title}</h3>
                  <button className="icon-btn" aria-label="Удалить цель" onClick={() => s.deleteGoal(g.id)}><Trash2 size={17} /></button>
                </div>
                {g.why && <div className="hint" style={{ marginTop: 4 }}>Зачем: {g.why}</div>}
                <div className="meter" style={{ margin: '12px 0 8px' }}><i style={{ width: pct + '%' }} /></div>
                <div className="chips">
                  <span className="chip acc">{pct}% · {done} из {steps.length}</span>
                  {g.deadline && <span className="chip">до {fmtDue(g.deadline)}</span>}
                  {late > 0 ? <span className="chip bad">отстаём: {late}</span> : steps.length > 0 && <span className="chip ok">идём по плану</span>}
                </div>
              </div>
              <TaskList tasks={[...steps].sort(sortTasks)} empty="У цели нет шагов." />
              <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => { const t = s.addTask({ title: breakdownGoal(g.title)[0] ?? 'Новый шаг', goalId: g.id, face: g.face, source: 'ai' }); s.openTask(t.id) }}>Добавить шаг</button>
            </section>
          )
        })}
        {!goals.length && <Empty>Целей пока нет.</Empty>}
      </div>
    </>
  )
}

const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

export function Calendar() {
  const s = useStore()
  const [off, setOff] = useState(0)
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState('')
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const monday = addDays(today, -((today.getDay() + 6) % 7) + off * 7)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const same = (iso: string, d: Date) => new Date(iso).toDateString() === d.toDateString()
  return (
    <>
      <div className="head">
        <div><h1>Календарь</h1><div className="sub">Встречи и дела со сроком на неделе. Синхронизацию с Google и Outlook подключим, когда появятся ключи.</div></div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="icon-btn card" aria-label="Предыдущая неделя" onClick={() => setOff(off - 1)}><ChevronLeft size={18} /></button>
          <button className="btn ghost sm" onClick={() => setOff(0)}>Сегодня</button>
          <button className="icon-btn card" aria-label="Следующая неделя" onClick={() => setOff(off + 1)}><ChevronRight size={18} /></button>
        </div>
      </div>
      <form className="card pad" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }} onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim() || !when) { s.say('Укажите название и время'); return }
        const st = new Date(when)
        useStore.setState((x) => ({ events: [...x.events, { id: uid(), face: x.ui.face, title: title.trim(), start: st.toISOString(), end: new Date(st.getTime() + 3600000).toISOString() }] }))
        setTitle(''); setWhen(''); s.say('Поставил в календарь')
      }}>
        <input className="inp" style={{ flex: '2 1 220px' }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Новая встреча" aria-label="Название встречи" />
        <input className="inp" style={{ flex: '1 1 190px' }} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Время встречи" />
        <button className="btn">Добавить</button>
      </form>
      <div className="week">
        {days.map((d, i) => {
          const ev = s.events.filter((e) => e.face === s.ui.face && same(e.start, d)).sort((a, b) => a.start.localeCompare(b.start))
          const ts = s.tasks.filter((t) => t.face === s.ui.face && t.due && same(t.due, d)).sort(sortTasks)
          return (
            <div key={i} className={'day' + (d.getTime() === today.getTime() ? ' today' : '')}>
              <div><span className="dn">{WD[i]}</span> <span className="dd">{d.getDate()}</span></div>
              {ev.map((e) => <button key={e.id} className="pill ev" title="Нажмите, чтобы удалить" onClick={() => { if (confirmDelete(e.title)) s.deleteEvent(e.id) }}>{fmtTime(e.start)} {e.title}</button>)}
              {ts.map((t) => <button key={t.id} className={'pill' + (t.status === 'done' ? ' dn2' : '')} onClick={() => s.openTask(t.id)}>{t.hasTime ? fmtTime(t.due!) + ' ' : ''}{t.title}</button>)}
              {!ev.length && !ts.length && <span className="hint">свободно</span>}
            </div>
          )
        })}
      </div>
    </>
  )
}

function confirmDelete(title: string) {
  return window.confirm(`Удалить встречу «${title}»?`)
}

export function Summary() {
  const s = useStore()
  const [days, setDays] = useState(7)
  const face = s.ui.face
  const inRange = (iso?: string) => !!iso && dayDiff(iso) > -days && dayDiff(iso) <= 0
  const tasks = s.tasks.filter((t) => t.face === face)
  const done = tasks.filter((t) => t.status === 'done' && inRange(t.doneAt))
  const onTime = done.filter((t) => !t.due || dayDiff(t.doneAt!) <= dayDiff(t.due))
  const created = tasks.filter((t) => inRange(t.createdAt))
  const overdue = tasks.filter(isOverdue)
  const byMe = done.filter((t) => !t.assigneeId).length
  const people = s.people.filter((p) => p.face === face).map((p) => ({ p, r: reliability(p.id, s.tasks), d: done.filter((t) => t.assigneeId === p.id).length })).sort((a, b) => (b.r.score ?? -1) - (a.r.score ?? -1))
  const ai = s.aiLog.filter((a) => a.face === face && inRange(a.at)).length
  const best = people.find((x) => x.r.score !== null)
  const worst = [...people].reverse().find((x) => x.r.score !== null && x.r.score < 70)
  return (
    <>
      <div className="head">
        <div><h1>Итоги</h1><div className="sub">Что сделано, кто как справляется и где теряется время.</div></div>
        <div className="seg">
          <button className={days === 1 ? 'on' : ''} onClick={() => setDays(1)}>День</button>
          <button className={days === 7 ? 'on' : ''} onClick={() => setDays(7)}>Неделя</button>
          <button className={days === 30 ? 'on' : ''} onClick={() => setDays(30)}>Месяц</button>
        </div>
      </div>
      <div className="kpis" style={{ marginBottom: 22 }}>
        <div className="card kpi"><span className="lbl">Выполнено</span><div className="v">{done.length}</div><div className="d">из них вами: {byMe}</div></div>
        <div className="card kpi"><span className="lbl">В срок</span><div className="v">{done.length ? Math.round((onTime.length / done.length) * 100) : 0}%</div><div className="d">{onTime.length} из {done.length}</div></div>
        <div className="card kpi"><span className="lbl">Новых дел</span><div className="v">{created.length}</div><div className="d">создано за период</div></div>
        <div className="card kpi"><span className="lbl">Просрочено сейчас</span><div className="v" style={{ color: overdue.length ? 'var(--bad)' : 'var(--ink)' }}>{overdue.length}</div><div className="d">требуют внимания</div></div>
        <div className="card kpi"><span className="lbl">Ассистент сам</span><div className="v">{ai}</div><div className="d">действий без вас</div></div>
      </div>
      <div className="grid2">
        <Section title="Команда">
          {people.length ? (
            <div className="card list">
              {people.map(({ p, r, d }) => (
                <button key={p.id} className="trow" style={{ alignItems: 'center' }} onClick={() => s.openPerson(p.id)}>
                  <Avatar p={p} />
                  <div className="tmain">
                    <div className="ttitle">{p.name}</div>
                    <div className="meter" style={{ marginTop: 7 }}><i style={{ width: (r.score ?? 0) + '%', background: r.score !== null && r.score < 70 ? 'var(--bad)' : 'var(--ok)' }} /></div>
                  </div>
                  <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><b>{r.score === null ? '—' : r.score + '%'}</b><div className="hint">закрыто: {d}</div></div>
                </button>
              ))}
            </div>
          ) : <Empty>Добавьте людей, чтобы видеть их результаты.</Empty>}
        </Section>
        <Section title="Выводы ассистента">
          <div className="card pad sec" style={{ gap: 12 }}>
            {best && <div><b>{best.p.name}</b> держит сроки лучше всех: {best.r.score}%. Можно доверять больше и поднять уровень самостоятельности ассистента.</div>}
            {worst && <div><b>{worst.p.name}</b> срывает {100 - worst.r.score!}% сроков. Рекомендую ставить промежуточные контрольные точки и напоминание за день.</div>}
            {overdue.length > 0 && <div>Просроченных дел: {overdue.length}. Самое старое: «{[...overdue].sort(sortTasks)[0].title}».</div>}
            {done.length === 0 && <div>За этот период ещё ничего не закрыто.</div>}
            {!worst && !overdue.length && done.length > 0 && <div>Период прошёл ровно, просрочек нет.</div>}
          </div>
        </Section>
      </div>
    </>
  )
}
