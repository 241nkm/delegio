// Настройки: ИИ на своих ключах. Можно подключить несколько бесплатных сервисов — они работают командой.
// Ключи хранятся только в этом браузере и уходят только своему сервису.

import { useState } from 'react'
import { allKeys, disconnectCloud, providerOf, setHeavyOnly, teamRoles, useCloud } from '../ai/brain/cloud'
import { useBrain } from '../ai/brain/engine'
import { FAIL_TEXT, redrawMissing, useGlyphStats } from '../ai/brain/draw'
import { fmtShort } from '../lib/format'
import { KeyForm } from './KeyForm'
import { Bench } from './Bench'

export function CloudCard() {
  const c = useCloud()
  const local = useBrain((s) => s.status === 'ready')
  const [adding, setAdding] = useState(false)
  const keys = allKeys(c)
  const roles = teamRoles()
  const p = c.prefs
  const gs = useGlyphStats()

  return (
    <div className="card pad stack" style={{ gap: 12 }} aria-label="Облачный ИИ">
      <h2 className="sec-h">ИИ на ваших ключах</h2>
      <p className="small" style={{ margin: 0 }}>
        Ключи бесплатные и ваши личные: получаете сами за минуту, мы их не видим. Можно подключить несколько: они работают как команда.
        Быстрый понимает новое дело, сильный задаёт вопросы и строит план, второй проверяет план за первым. Если у одного кончился бесплатный лимит, запрос сам уходит другому.
      </p>
      {keys.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {roles.map(({ p: k, does }) => (
            <div key={k.provider} className="note ai row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'nowrap', gap: 10 }}>
              <span><b>{providerOf(k)?.label}</b>{k.model ? <span className="tiny muted"> · {k.model}</span> : null}<span className="small" style={{ display: 'block' }}>Сейчас: {does}</span></span>
              <button className="link muted" onClick={() => disconnectCloud(k.provider)} aria-label={`Отключить ${providerOf(k)?.label}`}>Отключить</button>
            </div>
          ))}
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
      {keys.length === 0 || adding
        ? <KeyForm all onConnected={() => setAdding(false)} />
        : <div className="row"><button className="btn line" onClick={() => setAdding(true)}>+ Добавить ещё ключ</button></div>}
    </div>
  )
}
