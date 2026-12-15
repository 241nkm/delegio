// Что умеет это устройство: есть ли WebGPU, встроенный ИИ браузера, сколько памяти.
// По этому выбираем модель, которую предложить. Ничего не скачивает.

import { MODELS, type ModelKey } from './models'

export interface DeviceInfo {
  /** Есть WebGPU и видеокарта ответила. */
  webgpu: boolean
  /** Видеокарта умеет половинную точность: подходит быстрый вариант модели. */
  f16: boolean
  /** Самый большой буфер видеокарты, МБ: грубая оценка, какую модель она потянет. */
  maxBufferMb: number
  /** Оперативная память, ГБ, если браузер говорит (Chrome округляет до 8). */
  ramGb?: number
  mobile: boolean
  /** Встроенный ИИ браузера (Chrome Prompt API) готов работать на русском. */
  builtin: 'available' | 'downloadable' | 'no'
  /** Какую модель советуем; null — WebGPU нет, работаем по правилам. */
  recommend: ModelKey | null
  /** Почему не получится, человеческими словами. */
  why?: string
}

type GpuAdapter = { features: Set<string>; limits: { maxBufferSize: number; maxStorageBufferBindingSize: number } }
type Nav = Navigator & {
  gpu?: { requestAdapter(o?: object): Promise<GpuAdapter | null> }
  deviceMemory?: number
  userAgentData?: { mobile?: boolean }
}

interface LM {
  availability(o: object): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
}

export const RU = { expectedInputs: [{ type: 'text', languages: ['ru'] }], expectedOutputs: [{ type: 'text', languages: ['ru'] }] }

export function builtinLM(): LM | undefined {
  return (globalThis as unknown as { LanguageModel?: LM }).LanguageModel
}

async function builtinState(): Promise<DeviceInfo['builtin']> {
  const lm = builtinLM()
  if (!lm) return 'no'
  try {
    const a = await lm.availability(RU)
    return a === 'available' ? 'available' : a === 'downloadable' || a === 'downloading' ? 'downloadable' : 'no'
  } catch {
    return 'no'
  }
}

/** Подбирает модель под устройство: телефону лёгкую, ноутбуку умную, мощному компьютеру максимум. */
export function pick(info: Pick<DeviceInfo, 'webgpu' | 'maxBufferMb' | 'ramGb' | 'mobile'>): ModelKey | null {
  if (!info.webgpu) return null
  const ram = info.ramGb ?? (info.mobile ? 4 : 8)
  if (info.mobile) return ram >= 8 && info.maxBufferMb >= 1024 ? 'smart' : 'lite'
  // «Профи» (5,5 ГБ) сами не советуем: браузер не говорит, сколько у видеокарты памяти. Его выбирают вручную.
  if (ram >= 8 && info.maxBufferMb >= 2048) return 'max'
  return ram >= 4 ? 'smart' : 'lite'
}

export async function detect(): Promise<DeviceInfo> {
  const nav = navigator as Nav
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent)
  const ramGb = nav.deviceMemory
  const builtin = await builtinState()
  let webgpu = false
  let f16 = false
  let maxBufferMb = 0
  let why: string | undefined
  if (!nav.gpu) {
    why = 'Этот браузер пока не умеет запускать ИИ на устройстве (нет WebGPU). Подойдут свежие Chrome, Edge или Safari на iOS 26.'
  } else {
    try {
      const ad = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (ad) {
        webgpu = true
        f16 = ad.features.has('shader-f16')
        maxBufferMb = Math.round(Math.min(ad.limits.maxBufferSize, ad.limits.maxStorageBufferBindingSize) / 2 ** 20)
      } else {
        why = 'Браузер не дал доступ к видеокарте. Обновите браузер или попробуйте Chrome.'
      }
    } catch {
      why = 'Браузер не дал доступ к видеокарте. Обновите браузер или попробуйте Chrome.'
    }
  }
  const recommend = pick({ webgpu, maxBufferMb, ramGb, mobile })
  return { webgpu, f16, maxBufferMb, ramGb, mobile, builtin, recommend, why }
}

export const MODEL_KEYS = MODELS.map((m) => m.key)
