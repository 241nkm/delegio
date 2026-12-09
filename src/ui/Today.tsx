// Экран «Сегодня»: одно дело сейчас, решения, которые ждут владельца, пульс людей и то, что ассистент сделал сам.

import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { handoff, isPending } from '../core/channels'
import { buildFeed, type FeedAction, type FeedCard } from '../core/feed'
import { autoplan } from '../core/metrics'
import { dayRing, notSent, pulseOf, toneOf, trendMark } from '../core/pulse'
import { dayDiff, firstName, fmtDue, fmtTime, plural } from '../lib/format'
import { useStore, type State } from '../store'
import type { Data, Task } from '../types'
import { Check, Ring, ringLabel, Tag, useNow } from './kit'

function greeting(now: Date, name: string): string {
  const h = now.getHours()
  const hello = h >= 5 && h < 12 ? 'Доброе утро' : h >= 12 && h < 18 ? 'Добрый день' : h >= 18 && h < 23 ? 'Добрый вечер' : 'Доброй ночи'
  return name ? `${hello}, ${firstName(name)}.` : `${hello}.`
}

interface Focus {
  label: string
  title: string
  ctx: string
  task?: Task
  /** Остальное на сегодня: время (или прочерк) и дело либо встреча. */
  rest: { time: string; title: string; task?: Task }[]
}

function focusOf(d: Data, now: Date): Focus | null {
  const { slots, overflow } = autoplan(d.tasks, d.events, d.settings, null, now)
  const t = now.getTime()
  const upcoming = slots.filter((x) => x.end.getTime() > t)
  const task = (id: string) => d.tasks.find((x) => x.id === id)
  const goal = (x?: Task) => d.goals.find((g) => g.id === x?.goalId)
  const ctxOf = (x?: Task): string => {
    if (!x) return ''
    if (x.notes) return x.notes
    const g = goal(x)
    if (g) return `Проект: ${g.title}`
    const withWho = (x.withIds ?? []).map((id) => d.people.find((p) => p.id === id)?.name).filter(Boolean)
    if (withWho.length) return `С кем: ${withWho.join(', ')}`
    return x.durationMin ? `Около ${x.durationMin} минут` : ''
  }
  const first = upcoming[0]
  if (first) {
    const running = first.start.getTime() <= t
    const x = first.kind === 'task' ? task(first.id) : undefined
    return {
      label: `${running ? 'Сейчас' : 'Дальше'} · ${fmtTime(first.start.toISOString())}`,
      title: first.title, task: x, ctx: first.kind === 'event' ? `Встреча до ${fmtTime(first.end.toISOString())}` : ctxOf(x),
      rest: [...upcoming.slice(1).map((s) => ({ time: fmtTime(s.start.toISOString()), title: s.title, task: s.kind === 'task' ? task(s.id) : undefined })), ...overflow.map((o) => ({ time: '—', title: o.title, task: o }))],
    }
  }
  if (overflow.length) {
    const x = overflow[0]
    return { label: dayDiff(x.due!, now) < 0 ? 'Просрочено' : 'Осталось на сегодня', title: x.title, task: x, ctx: ctxOf(x), rest: overflow.slice(1).map((o) => ({ time: '—', title: o.title, task: o })) }
  }
  const next = d.tasks
    .filter((x) => !x.assigneeId && x.by !== 'assistant' && x.status !== 'done' && x.due && dayDiff(x.due, now) > 0)
    .sort((a, b) => new Date(a.due!).getTime() - new Date(b.due!).getTime())[0]
  if (next) return { label: `Ближайшее · ${fmtDue(next.due!, next.hasTime, now)}`, title: next.title, task: next, ctx: ctxOf(next), rest: [] }
  return null
}

function logTime(iso: string, now: Date): string {
  const diff = dayDiff(iso, now)
  return diff === 0 ? fmtTime(iso) : diff === -1 ? 'вчера' : fmtDue(iso, false, now)
}

export function Today() {
  const now = useNow()
  const s = useStore()
  const [showRest, setShowRest] = useState(false)
  const [allCards, setAllCards] = useState(false)
  const [showHints, setShowHints] = useState(false)
  const [allLog, setAllLog] = useState(false)
  const [resolved, setResolved] = useState<{ id: string; text: string }[]>([])

  const focus = useMemo(() => focusOf(s, now), [s.tasks, s.events, s.settings, s.goals, s.people, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const feed = useMemo(() => buildFeed(s, now), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const ring = dayRing(s.tasks, now)
  // Слежу только за тем, что уже отправлено исполнителю: шаги плана, до которых очередь не дошла, не в счёт
  const watching = s.tasks.filter((t) => t.assigneeId && t.status !== 'done' && !notSent(t)).length

  const tiles = useMemo(() => {
    const people = s.people
      .map((p) => ({ id: p.id, name: firstName(p.name), full: p.name, pulse: pulseOf(p.id, s.tasks, now) }))
      .filter((x) => x.pulse.pct !== null || x.pulse.active > 0)
      .sort((a, b) => (a.pulse.pct ?? 101) - (b.pulse.pct ?? 101))
    return [{ id: 'me', name: 'Вы', full: null as string | null, pulse: pulseOf(null, s.tasks, now) }, ...people].slice(0, 12)
  }, [s.people, s.tasks, now])

  const run = (card: FeedCard, a: FeedAction) => {
    const before = useStore.getState().ui.toast
    const res = a.run(useStore.getState())
    const st: State = useStore.getState()
    const after = st.ui.toast
    const fresh = after && after !== before ? after : null
    if (buildFeed(st, new Date()).some((c) => c.id === card.id)) return
    const text = typeof res === 'string' ? res : fresh?.text
    // Итог остаётся строкой на месте карточки; всплывающая подсказка нужна, только если в ней есть действие
    if (fresh && !fresh.action) useStore.setState((x) => ({ ui: { ...x.ui, toast: null } }))
    if (text) setResolved((r) => [{ id: card.id, text }, ...r.filter((x) => x.id !== card.id)].slice(0, 4))
  }

  const done = (t: Task) => {
    s.setStatus(t.id, 'done')
    s.say(`Готово: «${t.title}»`, { label: 'Вернуть', run: () => useStore.getState().setStatus(t.id, 'todo') })
  }

  // Решения ждут ответа владельца; подсказки ассистент держит в одной строке, чтобы экран оставался лёгким
  const decisions = feed.filter((c) => !c.hint)
  const hints = feed.filter((c) => c.hint)
  const n = decisions.length
  const waits = `${n} ${plural(n, ['решение ждёт', 'решения ждут', 'решений ждут'])} вас.`
  const lead = [
    focus ? (n ? `Одно дело сейчас и ${waits}` : 'Одно дело сейчас, решений от вас не жду.') : n ? waits[0].toUpperCase() + waits.slice(1) : 'Срочного нет.',
    watching ? `За ${watching} ${plural(watching, ['поручением', 'поручениями', 'поручениями'])} слежу сам.` : '',
  ].filter(Boolean).join(' ')

  const cards = allCards ? decisions : decisions.slice(0, 3)
  const hintsOpen = showHints || !n
  const card = (c: FeedCard) => (
    <div className="card dec in" key={c.id}>
      <div className="txt">
        <div className="head"><Tag tone={c.tone}>{c.tag}</Tag><span className="ttl">{c.title}</span></div>
        {c.body && <div className="body">{c.body}</div>}
      </div>
      <div className="acts">
        {c.actions.map((a) => <button key={a.label} className={`btn ${a.primary ? 'dark' : 'line'}`} onClick={() => run(c, a)}>{a.label}</button>)}
      </div>
    </div>
  )
  const log = allLog ? s.aiLog.slice(0, 20) : s.aiLog.slice(0, 4)

  return (
    <div className="screen">
      <div>
        <h1 className="hello">{greeting(now, s.settings.userName)}</h1>
        <p className="lead">{lead}</p>
      </div>

      <section aria-label="Сейчас">
        {focus ? (
          <div className="now">
            <div className="txt">
              <div className="k">{focus.label}</div>
              <div className="t">{focus.title}</div>
              {focus.ctx && <div className="c">{focus.ctx}</div>}
            </div>
            <div className="row">
              {focus.task ? (
                <>
                  <button className="btn white" onClick={() => s.openTask(focus.task!.id)}>Открыть</button>
                  <button className="btn ondark" onClick={() => done(focus.task!)}>Готово</button>
                </>
              ) : (
                <button className="btn white" onClick={() => s.openMore('calendar')}>Календарь</button>
              )}
            </div>
          </div>
        ) : (
          <div className="now">
            <div className="txt">
              <div className="k">Сейчас</div>
              <div className="t">На сегодня дел нет</div>
              <div className="c">Скажите цель или дело в строке внизу: разложу на шаги и часть возьму на себя.</div>
            </div>
          </div>
        )}
        {(focus?.rest.length || ring.total > 0) && (
          <div className="later">
            <button className="later-head" onClick={() => setShowRest((v) => !v)} aria-expanded={showRest} disabled={!focus?.rest.length} style={{ opacity: 1 }}>
              <span>
                {ring.total > 0 && <>Сегодня сделано <b>{ring.done} из {ring.total}</b></>}
                {focus?.rest.length ? <>{ring.total > 0 ? ' · ' : ''}потом ещё {focus.rest.length}: {focus.rest[0].title}</> : null}
              </span>
              {!!focus?.rest.length && <ChevronDown size={18} style={{ transform: showRest ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: '0 0 auto' }} />}
            </button>
            {showRest && focus?.rest.map((r, i) => (
              <div className="dayrow in" key={i}>
                <time>{r.time}</time>
                {r.task ? <button className="ttl" onClick={() => s.openTask(r.task!.id)}>{r.title}</button> : <span className="ttl">{r.title}</span>}
                {r.task && <Check on={false} onClick={() => done(r.task!)} label={`Готово: ${r.title}`} />}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Ждут решения">
        <h2 className="sec-h" style={{ marginBottom: 10 }}>{n ? `Ждут вашего решения · ${n}` : 'Ждут вашего решения'}</h2>
        <div className="stack">
          {resolved.filter((r) => !feed.some((c) => c.id === r.id)).map((r) => <div className="done-line in" key={r.id}>✓ {r.text}</div>)}
          {cards.map(card)}
          {!n && !resolved.length && <p className="small muted" style={{ padding: '2px 4px' }}>Ничего не ждёт вашего ответа. Когда понадобится решение, я приду с готовым предложением.</p>}
          {n > 3 && (
            <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setAllCards((v) => !v)}>{allCards ? 'Свернуть' : `Ещё ${n - 3}`}</button>
          )}
          {hints.length > 0 && (
            <>
              <button className="later-head hints" onClick={() => setShowHints((v) => !v)} aria-expanded={hintsOpen} disabled={!n} style={{ opacity: 1 }}>
                <span><b>Подсказки · {hints.length}</b>{!hintsOpen && <> {hints.slice(0, 3).map((c) => c.title.replace(/[.!…]+$/, '')).join('; ')}</>}</span>
                {n > 0 && <ChevronDown size={18} style={{ transform: hintsOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: '0 0 auto' }} />}
              </button>
              {hintsOpen && hints.map(card)}
            </>
          )}
        </div>
      </section>

      <section aria-label="Пульс">
        <div className="sec-head">
          <h2 className="sec-h">Пульс · вовремя за 8 недель</h2>
          <button className="link" onClick={() => s.setTab('people')}>Все люди</button>
        </div>
        <div className="pulse">
          {tiles.map((p) => {
            const tone = toneOf(p.pulse.pct)
            const tr = trendMark(p.pulse.trend)
            return (
              <button className="tile" key={p.id} onClick={() => s.focusPerson(p.id)} aria-label={`${p.full ?? 'Вы'}: ${p.pulse.pct === null ? 'данных пока нет' : `вовремя ${p.pulse.pct}%, ${tr.text}`}`}>
                <span style={{ display: 'block', width: 56, margin: '0 auto 8px' }}><Ring pct={p.pulse.pct} tone={tone} label={ringLabel(p.full, s.settings.userName)} /></span>
                <span className="nm">{p.name}</span>
                <span className="pc">{p.pulse.pct === null ? <span className="muted" style={{ fontWeight: 500 }}>пока нет дел</span> : <>{p.pulse.pct}% <span className={`tone-${tr.tone}`}>{tr.arrow}</span></>}</span>
              </button>
            )
          })}
        </div>
        {tiles.length === 1 && <p className="small muted" style={{ marginTop: 8 }}>Добавьте людей, которым поручаете: скажите в строке внизу, например, «Рустам — мой брат, работает инженером».</p>}
      </section>

      <section aria-label="Сделано за вас">
        <h2 className="sec-h" style={{ marginBottom: 6 }}>Сделано за вас</h2>
        {log.map((l) => {
          const m = l.messageId ? s.messages.find((x) => x.id === l.messageId) : undefined
          return (
            <div className="logrow" key={l.id}>
              <time>{logTime(l.at, now)}</time>
              <span className={`t ${l.undone ? 'strike' : ''}`}>{l.text}</span>
              {m && isPending(m, now) && <button className="link" style={{ padding: 0, flex: '0 0 auto' }} onClick={() => s.handOff(m.id)}>{handoff(s.people.find((p) => p.id === m.personId) ?? { channel: 'app' }, m.text).label}</button>}
            </div>
          )
        })}
        {!s.aiLog.length && <p className="small muted" style={{ padding: '6px 0' }}>Пока пусто. Всё, что я сделаю или подготовлю сам, появится здесь.</p>}
        {s.aiLog.length > 4 && <button className="link" onClick={() => setAllLog((v) => !v)}>{allLog ? 'Свернуть' : `Ещё ${Math.min(s.aiLog.length, 20) - 4}`}</button>}
      </section>
    </div>
  )
}
