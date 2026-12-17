// «Силы ассистента»: каждый ИИ — новая способность, уровень растёт с каждым подключённым ключом (как в iPhone-приложении).
// Подключение без возни: «Получить ключ» → страница сервиса → скопировали → вернулись на вкладку, ключ подхватывается сам из буфера.

import { Check, Lock, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { allKeys, connectCloud, disconnectCloud, PROVIDERS, teamRoles, useCloud, type Provider } from '../ai/brain/cloud'
import { keyFor } from '../ai/brain/autokey'
import { useStore } from '../store'
import { KeyForm } from './KeyForm'

/** Порядок открытия сил: бесплатные первыми, платный DeepSeek последним. */
export const ORDER: Provider[] = ['gemini', 'groq', 'openrouter', 'mistral', 'deepseek']
export const POWER: Record<string, { name: string; price: string }> = {
  gemini: { name: 'Главный мозг', price: 'бесплатно' },
  groq: { name: 'Мгновенный ответ', price: 'бесплатно' },
  openrouter: { name: 'Запасные модели', price: 'бесплатно' },
  mistral: { name: 'Вторая проверка', price: 'бесплатно' },
  deepseek: { name: 'Глубокие планы', price: 'от 2 $ на месяцы' },
}
const LEVEL = ['Понимает только простые фразы', 'Умный помощник', 'Умный и быстрый', 'Команда ИИ', 'Сильная команда', 'Полная сила']

const whose = (text: string, first: Provider | null): Provider | null =>
  first && keyFor(first, text) ? first : ORDER.find((p) => keyFor(p, text)) ?? null

export function Powers() {
  const c = useCloud()
  const keys = allKeys(c)
  const have = new Set(keys.map((k) => k.provider))
  const level = ORDER.filter((p) => have.has(p)).length
  const roles = keys.length ? teamRoles() : []
  const [open, setOpen] = useState<Provider | null>(keys.length ? null : 'gemini')
  const [fresh, setFresh] = useState<Provider | null>(null)
  const tried = useRef('')

  const celebrate = (p: Provider) => {
    const n = ORDER.filter((x) => allKeys(useCloud.getState()).some((y) => y.provider === x)).length
    setOpen(null); setFresh(p)
    useStore.getState().say(`Новая сила: ${POWER[p]?.name ?? p}. Уровень ${Math.min(5, n)} из 5`)
    try { navigator.vibrate?.(30) } catch { /* */ }
    setTimeout(() => setFresh((x) => (x === p ? null : x)), 6000)
  }
  // Вернулись на вкладку со страницы ключа — смотрим буфер обмена (браузер может спросить разрешение)
  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== 'visible' || !open || useCloud.getState().checking) return
      const text = (await navigator.clipboard?.readText?.().catch(() => '') ?? '').trim()
      const p = text ? whose(text, open) : null
      if (!p || have.has(p) || text === tried.current) return
      tried.current = text
      if (await connectCloud({ provider: p, key: text })) celebrate(p)
    }
    document.addEventListener('visibilitychange', look)
    window.addEventListener('focus', look)
    return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('focus', look) }
  })

  return (
    <div className="stack" style={{ gap: 10 }} id="powers">
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'center', gap: 12 }}>
        <span className="pw-ic"><Sparkles size={20} /></span>
        <span className="grow"><h2 className="sec-h" style={{ margin: 0 }}>Силы ассистента</h2><span className="small muted">Уровень {level} из 5 · {LEVEL[level]}</span></span>
      </div>
      <div className="pw-segs" aria-hidden="true">{ORDER.map((p, i) => <i key={p} className={i < level ? 'on' : ''} />)}</div>
      <p className="small" style={{ margin: 0 }}>
        {level === 0 ? 'Откройте первую силу: Gemini бесплатно и без карты, минута. С ней ассистент понимает любые фразы, сам раскладывает дела и строит планы.'
          : level < 5 ? 'Каждая новая сила делает ассистента быстрее и надёжнее: если у одного ИИ кончился лимит, его подменяет другой.'
            : 'Открыты все силы. Ассистент работает командой из пяти ИИ.'}
      </p>
      {ORDER.map((p) => {
        const on = have.has(p)
        const isOpen = open === p && !on
        const label = PROVIDERS.find((x) => x.id === p)?.label ?? p
        return (
          <div key={p} className={`pw-tile${fresh === p ? ' new' : ''}`}>
            <button className="pw-row" onClick={() => { if (!on) { tried.current = ''; setOpen(isOpen ? null : p) } }} aria-expanded={isOpen}>
              <span className={`pw-badge${on ? ' on' : ''}`}>{on ? <Check size={16} /> : <Lock size={14} />}</span>
              <span className="grow"><b>{POWER[p].name}{fresh === p ? ' ✦ новая' : ''}</b>
                <span className="small muted" style={{ display: 'block' }}>{label} · {on ? (roles.find((r) => r.p.provider === p)?.does ?? 'в команде') : POWER[p].price}</span></span>
              {on ? <span className="link muted" role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); if (confirm(`Отключить ${label}? Ключ удалится из этого браузера.`)) disconnectCloud(p) }}>Отключить</span>
                : <span className="link">{isOpen ? 'Скрыть' : 'Открыть'}</span>}
            </button>
            {isOpen && (
              <div className="pw-unlock">
                <KeyForm first={p} onConnected={(x) => celebrate(x)} />
                <span className="tiny muted">Скопировали ключ на странице сервиса и вернулись на эту вкладку — подхвачу сам.</span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
