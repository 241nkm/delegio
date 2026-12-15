// «Дом» и «Работа» для напоминаний у места. Место запоминается одним нажатием: «Я сейчас дома».

import { useState } from 'react'
import { canLocate, locateNow, PLACE_NAME, PLACE_NEAR } from '../core/place'
import { useStore } from '../store'
import type { PlaceKey } from '../types'

/** Запомнить, что текущее место — дом или работа. */
export async function rememberPlace(key: PlaceKey) {
  const a = useStore.getState()
  try {
    const spot = await locateNow()
    const s = useStore.getState()
    s.setSettings({ places: { ...(s.settings.places ?? {}), [key]: spot } })
    s.say(`Запомнил: здесь ${key === 'home' ? 'ваш дом' : 'ваша работа'}. Дела «${PLACE_NEAR[key]}» получат знак, когда вы будете в 500 м отсюда`)
  } catch (e) {
    const denied = (e as GeolocationPositionError)?.code === 1
    a.say(denied ? 'Нет доступа к месту. Разрешите его для этого сайта в настройках браузера' : 'Не получилось определить место. Попробуйте ещё раз на улице или у окна')
  }
}

export function PlacesCard() {
  const places = useStore((s) => s.settings.places)
  const set = useStore((s) => s.setSettings)
  const [busy, setBusy] = useState<PlaceKey | null>(null)
  const go = async (k: PlaceKey) => { setBusy(k); await rememberPlace(k); setBusy(null) }
  return (
    <div className="card pad stack" style={{ gap: 12 }}>
      <h2 className="sec-h">Места</h2>
      <p className="small">Скажите «когда приду домой, купить хлеб», и я напомню, когда вы окажетесь рядом с домом. Для этого один раз отметьте места, находясь там.</p>
      {(['home', 'work'] as PlaceKey[]).map((k) => (
        <div className="row" key={k} style={{ justifyContent: 'space-between' }}>
          <span><b>{PLACE_NAME[k][0].toUpperCase() + PLACE_NAME[k].slice(1)}</b> <span className="small muted">· {places?.[k] ? 'отмечено' : 'не отмечено'}</span></span>
          <span className="row">
            <button className="btn line" disabled={!canLocate() || busy !== null} onClick={() => go(k)}>{busy === k ? 'Определяю…' : k === 'home' ? 'Я сейчас дома' : 'Я сейчас на работе'}</button>
            {places?.[k] && <button className="link muted" onClick={() => { const p = { ...places }; delete p[k]; set({ places: p }) }}>Забыть</button>}
          </span>
        </div>
      ))}
      <span className="tiny muted">Место хранится только на этом телефоне. Пока это сайт, напоминание у места срабатывает, когда приложение открыто. В приложении из App Store и Google Play оно будет срабатывать и в фоне.</span>
    </div>
  )
}
