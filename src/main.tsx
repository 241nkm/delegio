import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/onest'
import './index.css'
import App from './App.tsx'
import { boot } from './ai/brain/engine'
import { watchTasks } from './ai/brain/enhance'
import { watchGlyphs } from './ai/brain/draw'
import { catchInviteFromUrl, startServerSync } from './core/server'
import { finishOpenrouter } from './ai/brain/autokey'

// Открыли по ссылке-приглашению: запоминаем её до первого экрана, чтобы знакомство сразу предложило ник
catchInviteFromUrl()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Умный помощник: если он был включён, поднимаем модель из кэша, когда первый экран уже открыт
watchTasks()
// Значок под каждое дело рисует ИИ (Gemini лучше всех из подключаемых)
watchGlyphs()
boot()
// Вернулись со входа OpenRouter: меняем код на ключ
void finishOpenrouter()
// Связь приложений через сервер: поручения людям с аккаунтом, их отметки, пуши
startServerSync()

// Офлайн и установка на экран телефона: только в собранной версии, чтобы не мешать разработке
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}) })
}
