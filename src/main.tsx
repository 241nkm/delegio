import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/onest'
import './index.css'
import App from './App.tsx'
import { Guest } from './ui/Guest'
import { boot } from './ai/brain/engine'
import { watchTasks } from './ai/brain/enhance'
import { warmCloud } from './ai/brain/cloud'
import { watchGlyphs } from './ai/brain/draw'
import { catchInviteFromUrl, startServerSync } from './core/server'
import { finishOpenrouter } from './ai/brain/autokey'

// Открыли по ссылке-приглашению: запоминаем её до первого экрана, чтобы знакомство сразу предложило ник
catchInviteFromUrl()
// Личная ссылка участника без приложения: только его страница, без записей этого браузера
const guest = /^#\/s\/([\w-]{10,64})/.exec(location.hash)?.[1]
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {guest ? <Guest token={guest} /> : <App />}
  </StrictMode>,
)
if (!guest) start()

function start() {
  // Умный помощник: если он был включён, поднимаем модель из кэша, когда первый экран уже открыт
  watchTasks()
  // Соединение с ИИ открываем сразу при запуске: первый ответ приходит на 0,2–0,6 с быстрее
  setTimeout(() => warmCloud(), 1500)
  // Значок под каждое дело рисует ИИ (Gemini лучше всех из подключаемых)
  watchGlyphs()
  boot()
  // Вернулись со входа OpenRouter: меняем код на ключ
  void finishOpenrouter()
  // Связь приложений через сервер: поручения людям с аккаунтом, их отметки, пуши
  startServerSync()
}

// Офлайн и установка на экран телефона: только в собранной версии, чтобы не мешать разработке
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}) })
}
