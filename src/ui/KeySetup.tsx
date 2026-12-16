// «Мозг ассистента»: бесплатный ключ за минуту. Без ключа ассистент работает по правилам и почти
// ничего не понимает, поэтому этот экран встречает каждого, пока ключ не подключён.
// Ключ личный: получает сам человек, хранится только в этом браузере, мы его не видим.

import { useState } from 'react'
import { allKeys, PROVIDERS, useCloud } from '../ai/brain/cloud'
import { useStore } from '../store'
import { FREE, KeyForm } from './KeyForm'
import { cameFromOpenrouter, googleReady } from '../ai/brain/autokey'

const SKIP = 'delegio:keyskip'
export const keySkipped = () => { try { return !!localStorage.getItem(SKIP) } catch { return false } }
export const setKeySkipped = (v: boolean) => { try { if (v) localStorage.setItem(SKIP, new Date().toISOString()); else localStorage.removeItem(SKIP) } catch { /* приватный режим */ } }

const TRY = [
  'Хочу посмотреть фильм ужасов с рейтингом не меньше 8',
  'Построить завод стеклопакетов полного цикла',
  'Хочу прочитать интересную книгу про бизнес',
]

export function KeySetup({ onDone }: { onDone: () => void }) {
  const c = useCloud()
  const keys = allKeys(c)
  const [more, setMore] = useState(false)
  const tryIt = (text: string) => { onDone(); useStore.getState().prefill(text) }
  const left = FREE.filter((id) => !keys.some((k) => k.provider === id))

  if (keys.length && !more) {
    return (
      <main className="onb keys in" aria-label="Ассистент подключён">
        <div className="brain-ok" aria-hidden="true">✓</div>
        <h1>{keys.length > 1 ? `Команда из ${keys.length} ИИ готова` : 'Ассистент проснулся'}</h1>
        <p className="lead" style={{ marginTop: 0 }}>Теперь я понимаю дела по смыслу: сам подбираю фильмы и книги, раскладываю большие проекты как специалист отрасли, честно говорю про сроки и делаю за вас всё, что можно сделать за компьютером.</p>
        <p className="small muted" style={{ margin: 0 }}>Попробуйте прямо сейчас, нажмите на любое:</p>
        <div className="stack" style={{ gap: 10 }}>
          {TRY.map((t) => <button key={t} className="btn line big try" onClick={() => tryIt(t)}>{t}</button>)}
        </div>
        {left.length > 0 && (
          <div className="note" style={{ margin: 0 }}>
            <b>Хотите сильнее?</b> Добавьте ещё бесплатный ключ ({left.map((id) => PROVIDERS.find((x) => x.id === id)!.label.replace('Google ', '')).join(', ')}). Вместе они работают как команда: быстрый понимает дело, сильный строит план, второй проверяет. Кончится лимит у одного — подменит другой.
            <button className="btn line" style={{ display: 'block', marginTop: 10 }} onClick={() => setMore(true)}>Добавить ещё ключ</button>
          </div>
        )}
        <button className="link muted" onClick={onDone} style={{ alignSelf: 'center' }}>Записать своё дело</button>
      </main>
    )
  }

  return (
    <main className="onb keys in" aria-label="Подключить ассистента">
      <h1>{more ? 'Ещё один ИИ в команду' : 'Включим мозг ассистента'}</h1>
      {!more && <p className="lead" style={{ marginTop: 0 }}>{googleReady() ? 'Нужен бесплатный ключ ИИ. Войдите через Google, и я сам создам его на вашем аккаунте: минута, без карты, копировать ничего не нужно. Ключ хранится только на этом устройстве, мы его не видим.' : 'Нужен бесплатный ключ ИИ. Это минута, без карты. Ключ ваш личный: хранится только на этом устройстве, мы его не видим. Советую начать с Google Gemini.'}</p>}
      <KeyForm first={more ? left[0] : cameFromOpenrouter ? 'openrouter' : 'gemini'} onConnected={() => setMore(false)} />
      {more
        ? <button className="link muted" onClick={() => setMore(false)} style={{ alignSelf: 'center' }}>Готово, хватит</button>
        : <button className="link muted" onClick={() => { setKeySkipped(true); onDone() }} style={{ alignSelf: 'center' }}>Позже: пока без ИИ, только записи и напоминания</button>}
      <p className="tiny muted" style={{ margin: 0 }}>Бесплатных лимитов хватает на сотни дел в день. Ключи можно добавить или отключить в Настройках.</p>
    </main>
  )
}
