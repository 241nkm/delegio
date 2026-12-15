// Бесплатные открытые модели, которые работают прямо в браузере (WebGPU, библиотека WebLLM).
// Скачиваются один раз и дальше живут в кэше браузера. Тексты пользователя никуда не уходят:
// из сети приходят только файлы самой модели.

export type ModelKey = 'lite' | 'smart' | 'max' | 'pro'

export interface BrainModel {
  key: ModelKey
  /** Как показываем человеку. */
  label: string
  /** Для чего подходит. */
  fits: string
  /** Примерный размер загрузки, ГБ. */
  sizeGb: number
  /** Сколько видеопамяти нужно, МБ (по каталогу WebLLM, вариант f16). */
  vramMb: number
  /** Вариант для видеокарт с половинной точностью (быстрее и меньше). */
  f16: string
  /** Запасной вариант для видеокарт без shader-f16. */
  f32: string
}

/** Qwen 3.5 (Alibaba, открытая лицензия Apache 2.0): хорошо понимает русский, есть в каталоге WebLLM. */
export const MODELS: BrainModel[] = [
  { key: 'lite', label: 'Лёгкая', fits: 'для телефона', sizeGb: 0.6, vramMb: 1630, f16: 'Qwen3.5-0.8B-q4f16_1-MLC', f32: 'Qwen3.5-0.8B-q4f32_1-MLC' },
  { key: 'smart', label: 'Умная', fits: 'для нового телефона или ноутбука', sizeGb: 1.3, vramMb: 2250, f16: 'Qwen3.5-2B-q4f16_1-MLC', f32: 'Qwen3.5-2B-q4f32_1-MLC' },
  { key: 'max', label: 'Максимум', fits: 'для мощного телефона или ноутбука', sizeGb: 2.5, vramMb: 3870, f16: 'Qwen3.5-4B-q4f16_1-MLC', f32: 'Qwen3.5-4B-q4f32_1-MLC' },
  { key: 'pro', label: 'Профи', fits: 'для компьютера с видеокартой от 8 ГБ', sizeGb: 5.5, vramMb: 6430, f16: 'Qwen3.5-9B-q4f16_1-MLC', f32: 'Qwen3.5-9B-q4f32_1-MLC' },
]

export const modelByKey = (k: ModelKey): BrainModel => MODELS.find((m) => m.key === k) ?? MODELS[0]

export const modelId = (m: BrainModel, f16: boolean): string => (f16 ? m.f16 : m.f32)

export const fmtGb = (gb: number): string => (gb < 1 ? `${Math.round(gb * 1000 / 50) * 50} МБ` : `${gb.toFixed(1).replace('.', ',')} ГБ`)
