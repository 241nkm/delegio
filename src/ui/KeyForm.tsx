// Получить бесплатный ключ как можно проще.
// Gemini: «Войти через Google» — ключ создаётся сам на аккаунте человека. OpenRouter: вход одним нажатием.
// Остальные: открыть страницу ключей, а когда человек вернётся, ключ сам подхватывается из буфера.

import { useEffect, useRef, useState } from 'react'
import { allKeys, connectCloud, looksLikeKey, PROVIDERS, ROLE_ABOUT, useCloud, type Provider } from '../ai/brain/cloud'
import { googleAutoKey, googleReady, keyFor, openrouterLogin, preloadGoogle } from '../ai/brain/autokey'

/** Бесплатные сервисы, которые предлагаем первыми. */
export const FREE: Provider[] = ['gemini', 'groq', 'openrouter', 'mistral']
/** Что показываем в выборе: бесплатные и DeepSeek (платный, но самый умный за копейки). */
const SHOWN: Provider[] = [...FREE, 'deepseek']

const clean = (k: string) => k.replace(/\s+/g, '').replace(/^["'«]|["'»]$/g, '')

export function KeyForm({ first, onConnected, all }: { first?: Provider; onConnected?: (p: Provider) => void; all?: boolean }) {
  const c = useCloud()
  const have = new Set(allKeys(c).map((p) => p.provider))
  const list = (all ? PROVIDERS.map((x) => x.id) : SHOWN).filter((id) => !have.has(id) || id === first)
  const [provider, setProvider] = useState<Provider>(first && list.includes(first) ? first : list[0] ?? 'gemini')
  const [key, setKey] = useState('')
  const [model, setModel] = useState('')
  const [base, setBase] = useState('')
  const [opened, setOpened] = useState(false)
  // Есть вход одним нажатием — ручные шаги спрятаны под ссылкой
  const [manual, setManual] = useState(false)
  // Браузер не дал прочитать буфер сам — подсвечиваем кнопку «Вставить ключ»
  const [pasteHint, setPasteHint] = useState(false)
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
  useEffect(() => { setKey(''); setOpened(false); setManual(false); setPasteHint(false); tried.current = '' }, [provider])
  const oneTap = (provider === 'gemini' && googleReady()) || provider === 'openrouter'
  // Скрипт входа Google заранее: окно входа должно открыться прямо по нажатию, иначе браузер его заблокирует
  useEffect(() => { if (provider === 'gemini' && googleReady()) preloadGoogle().catch(() => {}) }, [provider])
  // Человек ушёл за ключом и вернулся: пробуем сами взять скопированный ключ из буфера
  useEffect(() => {
    if (!opened || !canPaste) return
    const grab = () => {
      if (document.visibilityState !== 'visible' || useCloud.getState().checking) return
      navigator.clipboard.readText()
        .then((t) => { const k = clean(t); if (keyFor(provider, k)) { setPasteHint(false); setKey(k) } })
        .catch(() => setPasteHint(true))
    }
    window.addEventListener('focus', grab)
    document.addEventListener('visibilitychange', grab)
    return () => { window.removeEventListener('focus', grab); document.removeEventListener('visibilitychange', grab) }
  }, [opened, canPaste, provider])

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
        {list.map((id) => <button key={id} className={provider === id ? 'on' : ''} onClick={() => setProvider(id)}>{PROVIDERS.find((x) => x.id === id)!.label.replace('Google ', '')}{id === 'gemini' && !have.size ? ' ★' : ''}{id === 'deepseek' ? ' · 2 $' : ''}</button>)}
      </div>
      <p className="small" style={{ margin: 0 }}><b>{ROLE_ABOUT[provider] ?? info.about}.</b> {info.about}</p>
      {oneTap && (
        <div className="onetap stack" style={{ gap: 10 }}>
          {provider === 'gemini'
            ? <button className="btn big google" onClick={() => void googleAutoKey().then((ok) => { if (ok) onConnected?.('gemini') })} disabled={c.checking}><GoogleG /> Войти через Google</button>
            : <button className="btn big dark" onClick={() => void openrouterLogin()} disabled={c.checking}>Войти через OpenRouter</button>}
          <p className="small muted" style={{ margin: 0 }}>
            {provider === 'gemini'
              ? 'Ключ создастся сам на вашем аккаунте Google: бесплатно, без карты, около минуты. Google попросит доступ к Google Cloud, он нужен один раз, чтобы выпустить ключ. Сразу после этого я доступ отзываю.'
              : 'Можно войти через Google или почту. Ключ придёт сюда сам, копировать ничего не нужно. Бесплатно 50 запросов в день: хороший второй ИИ в команду.'}
          </p>
          {!manual && <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setManual(true)}>Получить ключ вручную</button>}
        </div>
      )}
      {(!oneTap || manual) && <ol className="ksteps">
        <li className={opened ? 'ok' : 'cur'}>
          <b>{info.steps[0]}</b>
          {info.url && <a className="btn accent big" href={info.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}>{provider === 'gemini' ? 'Открыть Google AI Studio' : `Открыть ${info.label}`}</a>}
        </li>
        <li className={opened ? 'cur' : ''}><b>{info.steps[1]}</b></li>
        <li className={opened ? 'cur' : ''}>
          <b>{info.steps[2]}</b>
          <span>{canPaste ? 'Вернитесь сюда, ключ подхвачу сам и проверю.' : 'Проверю сам, как только вставите.'}</span>
          {custom && <input id="c-base" className="inp" value={base} onChange={(e) => setBase(e.target.value)} placeholder="Адрес API: https://api.example.com/v1" autoComplete="off" />}
          {custom && <input id="c-model" className="inp" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Название модели" autoComplete="off" />}
          {canPaste && <button className={`btn dark big${pasteHint ? ' keyhint' : ''}`} onClick={paste} disabled={c.checking}>Вставить ключ</button>}
          {pasteHint && !key && <span className="tiny muted">Скопировали ключ? Нажмите «Вставить ключ», браузер разрешает вставку только по нажатию.</span>}
          {/* Не type=password: iPhone подставляет туда сохранённые пароли */}
          <input id="c-key" name="ai-api-key" className="inp" type="text" value={key} onChange={(e) => setKey(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setKey(clean(t)) } }}
            placeholder={canPaste ? 'или вставьте сюда' : 'Вставьте ключ'} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            style={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }} aria-label="Ключ" />
          {key && (custom || !looksLikeKey(key)) && !c.checking && <button className="btn line" onClick={() => { tried.current = ''; go(key) }}>Проверить</button>}
        </li>
      </ol>}
      {c.checking && <div className="note ai" aria-live="polite"><i className="dots" aria-hidden="true"><b /><b /><b /></i> {c.step ?? 'Проверяю ключ…'}</div>}
      {c.error && !c.checking && (
        <div className="note warn" aria-live="polite">{c.error}{c.detail && <span className="tiny" style={{ display: 'block', marginTop: 6, opacity: 0.8, wordBreak: 'break-word' }}>Ответ сервиса: {c.detail}</span>}
          {key && <button className="link" style={{ display: 'block', marginTop: 6 }} onClick={() => { tried.current = ''; go(key) }}>Попробовать ещё раз</button>}
        </div>
      )}
    </div>
  )
}

/** Значок Google для кнопки входа (по правилам Google кнопка с их логотипом). */
function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.5 0 20.1 0 24s1 7.5 2.6 10.7l7.8-6z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  )
}
