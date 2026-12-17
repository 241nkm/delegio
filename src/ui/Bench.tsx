// Настройки → «Проверить скорость и качество ИИ»: замер на типовых делах, «было/стало» в цифрах.

import { useState } from 'react'
import { benchHistory, runBench, useBench, type BenchRun } from '../ai/brain/bench'
import { fmtShort } from '../lib/format'

const sec = (ms?: number) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1).replace('.', ',')} с`)
const num = (x?: number) => (x === undefined ? '—' : String(x).replace('.', ','))

function Row({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'nowrap' }}>
      <span className="small">{k}{hint && <span className="tiny muted" style={{ display: 'block' }}>{hint}</span>}</span>
      <b className="small" style={{ whiteSpace: 'nowrap' }}>{v}</b>
    </div>
  )
}

function Result({ r }: { r: BenchRun }) {
  const faster = r.oldFull && r.newFull ? Math.round(r.oldFull / r.newFull * 10) / 10 : undefined
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="tiny muted">{fmtShort(new Date(r.at).toISOString())} · {r.size} дел{r.by ? ` · ${r.by}` : ''}{r.errors ? ` · без ответа: ${r.errors}` : ''}</div>
      <Row k="Понять новое дело" v={sec(r.sense)} hint="как при вводе, медиана" />
      <Row k="Помощь по делу" v={sec(r.help)} hint={r.helpOk !== undefined ? `конкретная помощь в ${num(r.helpOk)} % ответов` : undefined} />
      <Row k="План: прежний способ" v={sec(r.oldFull)} hint={r.oldBad !== undefined ? `плохих шагов на план: ${num(r.oldBad)}` : 'одним большим ответом'} />
      <Row k="План: каркас на экране" v={sec(r.newFirst)} />
      <Row k="План: новый способ целиком" v={sec(r.newFull)} hint={[faster ? `быстрее в ${num(faster)} раза` : '', r.newBad !== undefined ? `плохих шагов: ${num(r.newBad)} → после переделки ${num(r.fixedBad)}` : ''].filter(Boolean).join(' · ') || undefined} />
      {r.judgeNew !== undefined && <Row k="Оценка второго ИИ вслепую" v={`${num(r.judgeOld)} → ${num(r.judgeNew)}`} hint="из 10: прежний план → новый" />}
    </div>
  )
}

export function Bench() {
  const b = useBench()
  const [hist, setHist] = useState(() => benchHistory())
  const [open, setOpen] = useState(false)
  const go = async (quick: boolean) => { await runBench(quick).catch(() => null); setHist(benchHistory()) }

  if (!open) return <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Проверить скорость и качество ИИ</button>
  return (
    <div className="note stack" style={{ gap: 10 }} aria-label="Проверка ИИ">
      <b className="small">Проверка ИИ на типовых делах</b>
      <p className="tiny muted" style={{ margin: 0 }}>
        Ассистент разберёт типовые дела и построит планы двумя способами: прежним и новым. Идёт на ваших ключах: быстрая проверка — около 30 запросов, полная — около 90.
        На DeepSeek это меньше цента; на бесплатных ключах лучше быструю.
      </p>
      {b.running
        ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="small blink">{b.step || 'Готовлю…'} · {b.done} из {b.total}</div>
            <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => useBench.setState({ stop: true })}>Остановить</button>
          </div>
        )
        : (
          <div className="row" style={{ gap: 10 }}>
            <button className="btn line" onClick={() => void go(true)}>Быстрая · 10 дел</button>
            <button className="btn line" onClick={() => void go(false)}>Полная · 25 дел</button>
          </div>
        )}
      {hist[0] && <Result r={hist[0]} />}
      {hist[1] && (
        <details>
          <summary className="tiny muted">Прошлые проверки · {hist.length - 1}</summary>
          <div className="stack" style={{ gap: 12, marginTop: 8 }}>{hist.slice(1).map((r) => <Result key={r.at} r={r} />)}</div>
        </details>
      )}
    </div>
  )
}
