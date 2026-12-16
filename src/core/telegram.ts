// Telegram-бот без сервера: приложение само обращается к Bot API из браузера.
// Бот принадлежит владельцу (создаётся у @BotFather), ключ бота хранится только на этом устройстве.
// Пока приложение открыто, оно отправляет поручения и забирает ответы. Ответы, пришедшие при закрытом
// приложении, Telegram хранит до суток: они подтянутся при следующем открытии.

export interface TgUpdate {
  update_id: number
  message?: { text?: string; chat: { id: number; type: string }; from?: { first_name?: string; username?: string } }
}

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
