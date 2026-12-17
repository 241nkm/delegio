// Настройки: ИИ на своих ключах. Можно подключить несколько бесплатных сервисов — они работают командой.
// Ключи хранятся только в этом браузере и уходят только своему сервису.

import { useState } from 'react'
import { allKeys, setHeavyOnly, useCloud } from '../ai/brain/cloud'
import { useBrain } from '../ai/brain/engine'
import { FAIL_TEXT, redrawMissing, useGlyphStats } from '../ai/brain/draw'
import { fmtShort } from '../lib/format'
import { KeyForm } from './KeyForm'
import { Bench } from './Bench'
import { Powers } from './Powers'

export function CloudCard() {
  const c = useCloud()
  const local = useBrain((s) => s.status === 'ready')
  const [adding, setAdding] = useState(false)
  const keys = allKeys(c)
  const p = c.prefs
  const gs = useGlyphStats()

  return (
    <div className="card pad stack" style={{ gap: 12 }} aria-label="Облачный ИИ">
      <Powers />
      {keys.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="note row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }} aria-label="Значки">
            <span className="small">Значки: нарисовано {gs.drawn}, не вышло {gs.failed}{gs.last ? <span className="tiny muted" style={{ display: 'block' }}>Последняя причина: {FAIL_TEXT[gs.last.reason]} · {fmtShort(gs.last.at)}{gs.last.model ? ` · ${gs.last.model}` : ''}</span> : null}</span>
            <button className="link" onClick={() => redrawMissing()}>Нарисовать заново</button>
          </div>
          <Bench />
          <p className="tiny muted" style={{ margin: 0 }}>Что уходит в сервисы: текст дела, ваши ответы на мои вопросы, ваш стиль («коротко» или «подробно») и какие специалисты есть среди ваших людей, без имён.</p>
          {local && p && (
            <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start', gap: 10 }}>
              <input type="checkbox" checked={p.heavyOnly} onChange={(e) => setHeavyOnly(e.target.checked)} style={{ marginTop: 3 }} />
              <span className="small">Простые подсказки к делам считать на устройстве, а в облако отправлять только большие разборы</span>
            </label>
          )}
        </div>
      )}
      {keys.length > 0 && (adding
        ? <KeyForm all onConnected={() => setAdding(false)} />
        : <button className="link muted" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setAdding(true)}>Другой сервис по ключу</button>)}
    </div>
  )
}
