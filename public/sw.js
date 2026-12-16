// Офлайн-работа: приложение открывается без интернета. Страница берётся из сети, если она есть
// (так обновления приходят сразу), иначе из кэша. Файлы сборки с хешем в имени берутся из кэша.
// Чистим только свои старые кэши: в кэшах webllm/* лежит скачанная модель умного помощника.
const CACHE = 'assistant-v5'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './icon-192.png'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('assistant-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (req.mode === 'navigate') {
    // В кэш как главную кладём только саму главную: отдельные страницы (privacy.html) её не подменяют
    const home = /\/(index\.html)?$/.test(url.pathname)
    e.respondWith(fetch(req).then((res) => { if (home && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)) } return res }).catch(() => home ? caches.match('./') : caches.match(req)))
    return
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
    return res
  })))
})

// Уведомления с сервера: приходят, даже когда приложение закрыто.
self.addEventListener('push', (e) => {
  let note = { title: 'Delegio', body: '' }
  try { note = { ...note, ...e.data.json() } } catch { /* пустой пуш */ }
  e.waitUntil(self.registration.showNotification(note.title, { body: note.body, tag: note.tag, icon: './icon-192.png', badge: './icon-192.png', data: { url: note.url || './' } }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { c.postMessage({ type: 'sync' }); if ('focus' in c) return c.focus() }
    return self.clients.openWindow(e.notification.data?.url || './')
  }))
})
