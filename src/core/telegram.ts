// Telegram-бот без сервера: приложение само обращается к Bot API из браузера.
// Бот принадлежит владельцу (создаётся у @BotFather), ключ бота хранится только на этом устройстве.
// Пока приложение открыто, оно отправляет поручения и забирает ответы. Ответы, пришедшие при закрытом
// приложении, Telegram хранит до суток: они подтянутся при следующем открытии.

export interface TgUpdate {
  update_id: number
  message?: {
    text?: string
    caption?: string
    chat: { id: number; type: string }
    from?: { first_name?: string; username?: string }
    photo?: TgFileRef[]
    document?: TgFileRef & { file_name?: string; mime_type?: string }
    video?: TgFileRef & { duration?: number; mime_type?: string }
    voice?: TgFileRef & { duration?: number; mime_type?: string }
  }
}

export interface TgFileRef { file_id: string; file_size?: number }

interface TgReply<T> { ok: boolean; result?: T; description?: string }

/** Запрос к Bot API. Простым GET, чтобы браузер не делал предварительную проверку. */
export async function tg<T>(token: string, method: string, params: Record<string, string | number> = {}): Promise<T> {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) q.set(k, String(v))
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}?${q}`)
  const body = (await res.json()) as TgReply<T>
  if (!body.ok) throw new Error(body.description ?? 'Telegram не ответил')
  return body.result as T
}

export const tokenLooksRight = (token: string): boolean => /^\d{5,}:[\w-]{30,}$/.test(token.trim())

/** Кнопки быстрых ответов под сообщением бота: исполнителю не нужно ничего печатать. */
const KEYBOARD = JSON.stringify({ keyboard: [[{ text: 'Взял в работу' }, { text: 'Половина готова' }], [{ text: 'Готово' }, { text: 'Не успеваю' }], [{ text: 'Вопрос' }]], resize_keyboard: true })

export function tgSend(token: string, chat: number, text: string): Promise<unknown> {
  return tg(token, 'sendMessage', { chat_id: chat, text, reply_markup: KEYBOARD })
}

export function tgUpdates(token: string, offset: number): Promise<TgUpdate[]> {
  return tg<TgUpdate[]>(token, 'getUpdates', { offset, timeout: 0, allowed_updates: '["message"]' })
}

/** Ссылка-приглашение: человек открывает бота и нажимает «Запустить», так бот узнаёт его чат. */
export const inviteLink = (bot: string, personId: string): string => `https://t.me/${bot}?start=${personId}`

/** Файл исполнителю через бота. Простой POST с FormData — без своих заголовков, чтобы браузер не делал предзапрос. */
export async function tgSendFile(token: string, chat: number, blob: Blob, kind: 'image' | 'video' | 'file' | 'audio', name: string, caption = ''): Promise<void> {
  const [method, field] = kind === 'image' ? ['sendPhoto', 'photo'] : kind === 'video' ? ['sendVideo', 'video'] : kind === 'audio' ? ['sendVoice', 'voice'] : ['sendDocument', 'document']
  const f = new FormData()
  f.append('chat_id', String(chat))
  f.append(field, blob, name)
  if (caption) f.append('caption', caption.slice(0, 1000))
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: f })
  const body = (await res.json()) as TgReply<unknown>
  if (!body.ok) throw new Error(body.description ?? 'Telegram не принял файл')
}

/** Бот получает файлы до 20 МБ. Скачать присланное исполнителем. */
export async function tgFile(token: string, fileId: string): Promise<Blob> {
  const f = await tg<{ file_path?: string }>(token, 'getFile', { file_id: fileId })
  if (!f.file_path) throw new Error('no-path')
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`)
  if (!res.ok) throw new Error('download')
  return res.blob()
}

/** Что прислано файлом: самое большое фото, документ, видео или голосовое. */
export function tgMediaOf(m: NonNullable<TgUpdate['message']>): { id: string; kind: 'image' | 'video' | 'file' | 'audio'; name: string; size?: number; duration?: number } | null {
  if (m.photo?.length) { const p = m.photo[m.photo.length - 1]; return { id: p.file_id, kind: 'image', name: 'Фото.jpg', size: p.file_size } }
  if (m.video) return { id: m.video.file_id, kind: 'video', name: 'Видео.mp4', size: m.video.file_size, duration: m.video.duration }
  if (m.voice) return { id: m.voice.file_id, kind: 'audio', name: 'Голосовое.ogg', size: m.voice.file_size, duration: m.voice.duration }
  if (m.document) return { id: m.document.file_id, kind: 'file', name: m.document.file_name ?? 'Файл', size: m.document.file_size }
  return null
}
