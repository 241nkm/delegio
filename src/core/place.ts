// Напоминания у места: «когда приду домой — купить хлеб». Владелец один раз отмечает, где дом и работа
// («Я сейчас дома»). Пока приложение открыто, телефон сообщает, где вы, и дело получает знак «ваш ход»
// в радиусе 500 м от места. В закрытом сайте браузер место не отслеживает: в фоне это будет работать
// в приложении из App Store и Google Play (геозоны телефона).

import type { PlaceKey, Spot, Task } from '../types'

export const RADIUS_M = 500
export const PLACE_NAME: Record<PlaceKey, string> = { home: 'дом', work: 'работа' }
export const PLACE_NEAR: Record<PlaceKey, string> = { home: 'у дома', work: 'у работы' }

let places: Partial<Record<PlaceKey, Spot>> = {}
let here: (Spot & { at: number }) | null = null
let watch: number | null = null
let version = 0
const listeners = new Set<() => void>()
const bump = () => { version++; listeners.forEach((f) => f()) }

export const subscribePlace = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const placeVersion = () => version
export const canLocate = () => typeof navigator !== 'undefined' && !!navigator.geolocation

/** Расстояние между точками в метрах. */
export function distance(a: Spot, b: Spot): number {
  const R = 6371e3
  const rad = (x: number) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Вы сейчас рядом с местом. Свежесть положения — 15 минут. */
export function nearPlace(key: PlaceKey | undefined, now = Date.now()): boolean {
  const spot = key ? places[key] : undefined
  return !!spot && !!here && now - here.at < 15 * 60e3 && distance(here, spot) <= RADIUS_M
}

export const placeKnown = (key: PlaceKey) => !!places[key]

/**
 * Синхронизация с данными: какие места известны и нужно ли следить за положением.
 * Следим, только если есть открытое дело с местом и это место отмечено.
 */
export function syncPlaces(p: Partial<Record<PlaceKey, Spot>> | undefined, tasks: Task[]) {
  places = p ?? {}
  const need = tasks.some((t) => t.place && t.status !== 'done' && places[t.place])
  if (need && watch === null && canLocate()) {
    watch = navigator.geolocation.watchPosition(
      (pos) => { here = { lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() }; bump() },
      () => { /* нет доступа к месту: знак у места не появится, дело остаётся в списке */ },
      { enableHighAccuracy: false, maximumAge: 60e3, timeout: 30e3 },
    )
  } else if (!need && watch !== null) {
    navigator.geolocation.clearWatch(watch)
    watch = null
  }
}

/** Запомнить текущее место как дом или работу. */
export function locateNow(): Promise<Spot> {
  return new Promise((ok, fail) => {
    if (!canLocate()) { fail(new Error('none')); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        here = { ...spot, at: Date.now() }
        bump()
        ok(spot)
      },
      (e) => fail(e),
      { enableHighAccuracy: true, timeout: 20e3 },
    )
  })
}

/** Для тестов: задать положение вручную. */
export function setHere(spot: Spot | null) { here = spot ? { ...spot, at: Date.now() } : null; bump() }
