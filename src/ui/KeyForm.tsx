// Получить и вставить бесплатный ключ: выбор сервиса, три шага, вставка из буфера, проверка сразу.

import { useEffect, useRef, useState } from 'react'
import { allKeys, connectCloud, looksLikeKey, PROVIDERS, ROLE_ABOUT, useCloud, type Provider } from '../ai/brain/cloud'

/** Бесплатные сервисы, которые предлагаем первыми. */
export const FREE: Provider[] = ['gemini', 'groq', 'openrouter', 'mistral']

// Пробелы, невидимые символы из буфера телефона и кавычки вокруг ключа
const clean = (k: string) => k.replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]+/g, '').replace(/^["'«“]+|["'»”]+$/g, '')

export function KeyForm({ first, onConnected, all }: { first?: Provider; onConnected?: (p: Provider) => void; all?: boolean }) {
  const c = useCloud()
  const have = new Set(allKeys(c).map((p) => p.provider))
  const list = (all ? PROVIDERS.map((x) => x.id) : FREE).filter((id) => !have.has(id) || id === first)
  const [provider, setProvider] = useState<Provider>(first && list.includes(first) ? first : list[0] ?? 'gemini')
  const [key, setKey] = useState('')
  const [model, setModel] = useState('')
  const [base, setBase] = useState('')
  const [opened, setOpened] = useState(false)
  const [canPaste] = useState(() => typeof navigator !== 'undefined' && !!navigator.clipboard?.readText)
  const tried = useRef('')
  const info = PROVIDERS.find((x) => x.id === provider)!
  const custom = provider === 'custom'

  const go = (raw: string) => {
    const k = clean(raw)
    if (!k || tried.current === k || c.checking || (custom && (!model.trim() || !base.trim()))) return
    tried.current = k
    void connectCloud({ provider, key: k, model: model || undefined, base }).then((ok) => { if (ok) { setKey(''); onConnected?.(provider) } })
  }
  // Вставили целый ключ — проверяем сразу, без кнопки
  useEffect(() => { if (!custom && looksLikeKey(key)) go(key) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setKey(''); setOpened(false); tried.current = '' }, [provider])

  const paste = async () => {
    try {
      const t = clean(await navigator.clipboard.readText())
      if (t) { setKey(t); if (!looksLikeKey(t)) go(t) }
    } catch { document.getElementById('c-key')?.focus() }
  }
  if (!list.length) return null

  return (
    <div className="keyform stack" style={{ gap: 14 }}>
      <div className="seg wrap" role="group" aria-label="Сервис">
        {list.map((id) => <button key={id} className={provider === id ? 'on' : ''} onClick={() => setProvider(id)}>{PROVIDERS.find((x) => x.id === id)!.label.replace('Google ', '')}{id === 'gemini' && !have.size ? ' ★' : ''}</button>)}
      </div>
      <p className="small" style={{ margin: 0 }}><b>{ROLE_ABOUT[provider] ?? info.about}.</b> {info.about}</p>
      <ol className="ksteps">
        <li className={opened ? 'ok' : 'cur'}>
          <b>{info.steps[0]}</b>
          {info.url && <a className="btn accent big" href={info.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}>{provider === 'gemini' ? 'Открыть Google AI Studio' : `Открыть ${info.label}`}</a>}
        </li>
        <li className={opened ? 'cur' : ''}><b>{info.steps[1]}</b></li>
        <li className={opened ? 'cur' : ''}>
          <b>{info.steps[2]}</b>
          <span>Проверю сам, как только вставите.</span>
          {custom && <input id="c-base" className="inp" value={base} onChange={(e) => setBase(e.target.value)} placeholder="Адрес API: https://api.example.com/v1" autoComplete="off" />}
          {custom && <input id="c-model" className="inp" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Название модели" autoComplete="off" />}
          {canPaste && <button className="btn dark big" onClick={paste} disabled={c.checking}>Вставить ключ</button>}
          {/* Не type=password: iPhone подставляет туда сохранённые пароли */}
          <input id="c-key" name="ai-api-key" className="inp" type="text" value={key} onChange={(e) => setKey(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setKey(clean(t)) } }}
            placeholder={canPaste ? 'или вставьте сюда' : 'Вставьте ключ'} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            style={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }} aria-label="Ключ" />
          {key && (custom || !looksLikeKey(key)) && !c.checking && <button className="btn line" onClick={() => { tried.current = ''; go(key) }}>Проверить</button>}
        </li>
      </ol>
      {c.checking && <div className="note ai" aria-live="polite"><i className="dots" aria-hidden="true"><b /><b /><b /></i> {c.step ?? 'Проверяю ключ…'}</div>}
      {c.error && !c.checking && (
        <div className="note warn" aria-live="polite">{c.error}{c.detail && <span className="tiny" style={{ display: 'block', marginTop: 6, opacity: 0.8, wordBreak: 'break-word' }}>Ответ сервиса: {c.detail}</span>}
          {key && <button className="link" style={{ display: 'block', marginTop: 6 }} onClick={() => { tried.current = ''; go(key) }}>Попробовать ещё раз</button>}
        </div>
      )}
    </div>
  )
}
