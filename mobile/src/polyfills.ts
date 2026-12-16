// Мост между общим кодом веб-версии и телефоном. Подключается первым, до хранилища.
// localStorage — на SQLite (синхронный, данные остаются между запусками), window.open — системные ссылки.
import * as Linking from 'expo-linking'
import * as Clipboard from 'expo-clipboard'
import { Platform, Share } from 'react-native'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any

if (Platform.OS !== 'web') {
  require('expo-sqlite/localStorage/install')
  const w = (g.window ??= g)
  const open = (url: string) => { void Linking.openURL(url).catch(() => {}) ; return null }
  w.open = open
  if (!w.location || typeof w.location !== 'object') {
    w.location = {
      origin: 'https://241nkm.github.io', pathname: '/delegio/', search: '', hash: '',
      set href(url: string) { open(url) },
      get href() { return 'https://241nkm.github.io/delegio/' },
    }
  }
  w.addEventListener ??= () => {}
  w.removeEventListener ??= () => {}
  const nav = (g.navigator ??= {})
  if (typeof nav.userAgent !== 'string') nav.userAgent = `Delegio ${Platform.OS}`
  if (nav.onLine === undefined) nav.onLine = true
  // «Скопировать» и «Поделиться» из общего кода — системными средствами телефона
  nav.clipboard ??= { writeText: (text: string) => Clipboard.setStringAsync(text).then(() => undefined) }
  nav.share ??= ({ text }: { text?: string }) => Share.share({ message: text ?? '' }).then((r) => { if (r.action !== Share.sharedAction) throw new Error('dismissed') })
  g.matchMedia ??= () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
}
