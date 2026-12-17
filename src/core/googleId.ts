// Вход через Google для аккаунта (не путать с autokey.ts, где Google даёт ключ Gemini).
// Кнопка Google сама показывает выбор аккаунта и отдаёт подписанный id_token; сервер проверяет его подпись.

import { GOOGLE_CLIENT_ID } from '../ai/brain/autokey'

interface GoogleId {
  initialize(c: { client_id: string; callback: (r: { credential?: string }) => void; auto_select?: boolean; ux_mode?: 'popup' | 'redirect'; use_fedcm_for_prompt?: boolean }): void
  renderButton(el: HTMLElement, o: { theme?: string; size?: string; text?: string; shape?: string; width?: number; locale?: string }): void
}
const gid = () => (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id

let loading: Promise<void> | null = null
function load(): Promise<void> {
  if (gid()) return Promise.resolve()
  if (loading) return loading
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { loading = null; reject(new Error('Не удалось загрузить вход Google. Проверьте интернет.')) }
    document.head.appendChild(s)
  })
  return loading
}

/** Нарисовать кнопку «Войти через Google» в элементе; onToken получает id_token после выбора аккаунта. */
export async function mountGoogleButton(el: HTMLElement, onToken: (idToken: string) => void, text: 'signin_with' | 'continue_with' = 'continue_with'): Promise<void> {
  await load()
  const g = gid()
  if (!g) throw new Error('Вход Google недоступен в этом браузере')
  g.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => { if (r.credential) onToken(r.credential) }, ux_mode: 'popup' })
  g.renderButton(el, { theme: 'outline', size: 'large', text, shape: 'pill', width: Math.min(320, el.clientWidth || 320), locale: 'ru' })
}
