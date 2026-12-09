import { Bot } from 'lucide-react'
import { Empty, Section, TaskList, sortTasks } from '../components/common'
import { autoplan, dayDiff, fmtDue, fmtTime, isOverdue, riskOf, useStore } from '../store'

function greeting() {
  const h = new Date().getHours()
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'
}

function plural(n: number, f: [string, string, string]) {
  const a = n % 10, b = n % 100
  return f[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 1 : 2]
}

export function Today() {
  const s = useStore()
  const face = s.ui.face
  const tasks = s.tasks.filter((t) => t.face === face)
  const open = tasks.filter((t) => t.status !== 'done')
  const decisions = open.filter((t) => t.needsDecision)
  const mineToday = open.filter((t) => !t.assigneeId && t.due && dayDiff(t.due) <= 0).sort(sortTasks)
  const delegated = open.filter((t) => t.assigneeId).sort(sortTasks)
  const risky = delegated.filter((t) => riskOf(t, s.tasks))
  const overdue = open.filter(isOverdue)
  const { slots, overflow } = autoplan(s, face)
  const log = s.aiLog.filter((a) => a.face === face && dayDiff(a.at) >= -1).slice(0, 6)
  const doneToday = tasks.filter((t) => t.status === 'done' && t.doneAt && dayDiff(t.doneAt) === 0).length
  const bdays = s.people.filter((p) => {
    if (!p.birthday) return false
    const [m, d] = p.birthday.split('-').map(Number)
    const now = new Date()
    const next = new Date(now.getFullYear(), m - 1, d)
    const diff = dayDiff(next.toISOString())
    return diff >= 0 && diff <= 7
  })

  return (
    <>
      <div className="head">
        <div>
          <h1>{greeting()}{s.settings.userName ? ', ' + s.settings.userName : ''}</h1>
          <div className="sub">{new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
      </div>
      <div className="grid2">
        <div className="col">
          <div className="brief">
            <span className="lbl" style={{ color: '#9aa0b4' }}>Брифинг от ассистента</span>
            <p>
              Сегодня у вас <b>{mineToday.length} {plural(mineToday.length, ['дело', 'дела', 'дел'])}</b>
              {slots.filter((x) => x.kind === 'event').length > 0 && <> и <b>{slots.filter((x) => x.kind === 'event').length} {plural(slots.filter((x) => x.kind === 'event').length, ['встреча', 'встречи', 'встреч'])}</b></>}.
              {' '}{decisions.length > 0 ? <>Ждут вашего решения: <b>{decisions.length}</b>. </> : 'Решений от вас сейчас не требуется. '}
              {overdue.length > 0 && <>Просрочено: <b>{overdue.length}</b>. </>}
              {risky.length > 0 && <>Под риском срыва {risky.length} {plural(risky.length, ['поручение', 'поручения', 'поручений'])}: {risky.slice(0, 2).map((t) => '«' + t.title + '»').join(', ')}. </>}
              {doneToday > 0 && <>Уже закрыто сегодня: <b>{doneToday}</b>. </>}
              {bdays.map((p) => <span key={p.id}>Скоро день рождения: <b>{p.name}</b>. </span>)}
              {overflow.length > 0 && <>В рабочий день не помещается {overflow.length} {plural(overflow.length, ['дело', 'дела', 'дел'])}, предлагаю перенести или делегировать.</>}
            </p>
          </div>

          <Section title={`Нужно ваше решение · ${decisions.length}`}>
            {decisions.length ? (
              <div className="card list">
                {decisions.map((t) => (
                  <div key={t.id} className="decision">
                    <div className="q">{t.needsDecision}</div>
                    <div className="note">«{t.title}»{t.checkNote ? ' · ' + t.checkNote : ''}</div>
                    <div className="row-btns" style={{ marginTop: 10 }}>
                      <button className="btn sm" onClick={() => s.decide(t.id, true)}>{t.proposedDue ? 'Согласовать' : t.status === 'review' ? 'Принять' : 'Да'}</button>
                      <button className="btn sm ghost" onClick={() => s.decide(t.id, false)}>{t.proposedDue ? 'Отказать' : t.status === 'review' ? 'На доработку' : 'Нет'}</button>
                      <button className="btn sm ghost" onClick={() => s.openTask(t.id)}>Открыть</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : <Empty>Всё решено. Ассистент позовёт, когда понадобитесь.</Empty>}
          </Section>

          <Section title="Мои дела на сегодня">
            <TaskList tasks={mineToday} empty="На сегодня ваших дел нет. Скажите ассистенту, что нужно сделать." />
          </Section>

          <Section title="Поручения в работе" right={<button className="btn sm ghost" onClick={() => s.go('tasks')}>Все дела</button>}>
            <TaskList tasks={delegated.slice(0, 6)} empty="Пока никому ничего не поручено. Попробуйте: «Поручи Ивану…»" />
          </Section>
        </div>

        <div className="col">
          <Section title="План дня (составил ассистент)">
            {slots.length ? (
              <div className="card list">
                {slots.map((x) => (
                  <button key={x.kind + x.id} className={'slot' + (x.kind === 'event' ? ' ev' : '')} onClick={() => x.kind === 'task' && s.openTask(x.id)}>
                    <span className="tm">{fmtTime(x.start.toISOString())}–{fmtTime(x.end.toISOString())}</span>
                    <span className="nm">{x.title}{!x.fixed && <span className="hint"> · подобрано</span>}</span>
                  </button>
                ))}
              </div>
            ) : <Empty>День свободен.</Empty>}
            {overflow.length > 0 && <div className="hint">Не поместилось: {overflow.map((t) => t.title).join('; ')}</div>}
          </Section>

          <Section title="Ассистент сделал сам">
            {log.length ? (
              <div className="card list">
                {log.map((a) => (
                  <div key={a.id} className="trow">
                    <Bot size={18} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                    <div className="tmain" style={{ cursor: 'default' }}>
                      <div style={{ fontSize: 14 }}>{a.text}</div>
                      <div className="hint">{fmtDue(a.at)}, {fmtTime(a.at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : <Empty>Здесь появится всё, что ассистент сделал без вашего участия.</Empty>}
          </Section>
        </div>
      </div>
    </>
  )
}
