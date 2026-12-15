// Настройка «Облачный ИИ на своём ключе»: человек сам получает бесплатный ключ у провайдера.
// Ключ хранится только в этом браузере и уходит только выбранному сервису.

import { useState } from 'react'
import { connectCloud, disconnectCloud, PROVIDERS, providerOf, setHeavyOnly, useCloud, type Provider } from '../ai/brain/cloud'
import { useBrain } from '../ai/brain/engine'

export function CloudCard() {
  const c = useCloud()
  const local = useBrain((s) => s.status === 'ready')
  const [provider, setProvider] = useState<Provider>('gemini')
  const [key, setKey] = useState('')
  const [model, setModel] = useState('')
  const [base, setBase] = useState('')
  const [more, setMore] = useState(false)
  const info = PROVIDERS.find((x) => x.id === provider)!
  const p = c.prefs
  const go = () => void connectCloud({ provider, key: key.replace(/\s+/g, '').replace(/^["'«]|["'»]$/g, ''), model: model || undefined, base }).then((ok) => { if (ok) setKey('') })

  return (
    <div className="card pad stack" style={{ gap: 12 }} aria-label="Облачный ИИ">
      <h2 className="sec-h">Облачный ИИ на своём ключе</h2>
      {p ? (
        <>
          <div className="note ai">
            Подключён: {providerOf(p)?.label}{p.model ? `, модель ${p.model}` : ''}. Сложные цели раскладываю и вопросы задаю через него, а если он недоступен, работаю на устройстве или по правилам.
          </div>
          <p className="small muted">
            Что уходит в {providerOf(p)?.label}: текст дела, которое я разбираю, ваши ответы на мои вопросы, ваш стиль («коротко» или «подробно») и какие специалисты есть среди ваших людей, без имён. Ключ хранится только в этом браузере.
          </p>
          {local && (
            <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start', gap: 10 }}>
              <input type="checkbox" checked={p.heavyOnly} onChange={(e) => setHeavyOnly(e.target.checked)} style={{ marginTop: 3 }} />
              <span className="small">Простые подсказки к делам считать на устройстве, а в облако отправлять только большие разборы</span>
            </label>
          )}
          <div className="row"><button className="btn line" onClick={disconnectCloud}>Отключить и забыть ключ</button></div>
        </>
      ) : (
        <>
          <p className="small">
            Модель на телефоне хороша для простых дел. Для больших целей («создать прибор», «открыть кафе») подключите сильный облачный ИИ. Ключ бесплатный и ваш личный: получаете его сами за пару минут, мы его не видим и не храним на сервере.
          </p>
          <div className="field">
            <span className="label">Провайдер</span>
            <div className="seg" role="group" aria-label="Провайдер">
              {PROVIDERS.map((x) => <button key={x.id} className={provider === x.id ? 'on' : ''} onClick={() => setProvider(x.id)}>{x.label}</button>)}
            </div>
            <span className="small muted">{info.about}</span>
          </div>
          <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
            {info.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          {info.url && <a className="btn line" href={info.url} target="_blank" rel="noreferrer" style={{ alignSelf: 'flex-start' }}>Получить ключ</a>}
          {provider === 'custom' && (
            <div className="field"><label htmlFor="c-base">Адрес API</label><input id="c-base" className="inp" value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://api.example.com/v1" autoComplete="off" /></div>
          )}
          {(provider === 'custom' || more) && (
            <div className="field"><label htmlFor="c-model">Модель</label><input id="c-model" className="inp" value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === 'custom' ? 'название модели' : info.model || 'подберу сам'} autoComplete="off" /></div>
          )}
          <div className="field">
            <label htmlFor="c-key">Ключ</label>
            {/* Не type=password: iPhone подставляет туда сохранённые пароли вместо ключа */}
            <input id="c-key" name="ai-api-key" className="inp" type="text" inputMode="text" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Вставьте ключ" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }} />
          </div>
          {c.error && <div className="note warn">{c.error}{c.detail && <span className="tiny" style={{ display: 'block', marginTop: 6, opacity: 0.8, wordBreak: 'break-word' }}>Ответ сервиса: {c.detail}</span>}</div>}
          <div className="row" style={{ alignItems: 'center' }}>
            <button className="btn accent" onClick={go} disabled={!key.trim() || c.checking || (provider === 'custom' && !model.trim())} aria-busy={c.checking}>{c.checking ? 'Проверяю ключ…' : 'Подключить'}</button>
            {provider !== 'custom' && <button className="link muted" onClick={() => setMore((v) => !v)}>{more ? 'Скрыть' : 'Своя модель'}</button>}
          </div>
          <span className="tiny muted">При подключении я отправлю один проверочный запрос. Бесплатные лимиты у провайдеров щедрые для личного пользования; если лимит кончится, на время переключусь на устройство.</span>
        </>
      )}
    </div>
  )
}
