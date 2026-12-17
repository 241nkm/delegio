// «Силы ассистента»: каждый ИИ — новая способность. Уровень растёт с каждым подключённым ключом.
// Подключение без возни: «Получить ключ» → страница сервиса → скопировали → вернулись, ключ подхватывается сам из буфера.
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import * as Linking from 'expo-linking'
import { Check, Lock, Sparkles } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { allKeys, connectCloud, disconnectCloud, PROVIDERS, ROLE_ABOUT, teamRoles, useCloud, type Provider } from '../../../src/ai/brain/cloud'
import { useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { Btn } from './kit'

/** Порядок открытия сил: бесплатные первыми, платный DeepSeek последним. */
const ORDER: Provider[] = ['gemini', 'groq', 'openrouter', 'mistral', 'deepseek']

const POWER: Record<string, { name: string; price: string }> = {
  gemini: { name: 'Главный мозг', price: 'бесплатно' },
  groq: { name: 'Мгновенный ответ', price: 'бесплатно' },
  openrouter: { name: 'Запасные модели', price: 'бесплатно' },
  mistral: { name: 'Вторая проверка', price: 'бесплатно' },
  deepseek: { name: 'Глубокие планы', price: 'от 2 $ на месяцы' },
}

const LEVEL = ['Понимает только простые фразы', 'Умный помощник', 'Умный и быстрый', 'Команда ИИ', 'Сильная команда', 'Полная сила']

/** Похоже ли на ключ этого сервиса (как keyFor в src/ai/brain/autokey.ts; тот модуль тянет браузерный вход Google). */
function keyFor(provider: string, text: string): boolean {
  const k = text.trim()
  if (!/^[A-Za-z0-9._-]{24,}$/.test(k)) return false
  switch (provider) {
    case 'groq': return /^gsk_/.test(k)
    case 'openrouter': return /^sk-or-/.test(k)
    case 'gemini': return /^AIza/.test(k)
    case 'deepseek': return /^sk-[a-f0-9]{20,}$/i.test(k)
    case 'mistral': return /^[A-Za-z0-9]{32}$/.test(k)
    default: return false
  }
}

/** Чей это ключ: сначала тот сервис, который открывали, потом любой узнаваемый. */
function whose(text: string, first: Provider | null): Provider | null {
  if (first && keyFor(first, text)) return first
  return ORDER.find((p) => keyFor(p, text)) ?? null
}

export function Powers({ compact }: { compact?: boolean }) {
  const c = useCloud()
  const keys = allKeys(c)
  const have = new Set(keys.map((k) => k.provider))
  const level = ORDER.filter((p) => have.has(p)).length
  const roles = keys.length ? teamRoles() : []
  const doesOf = (p: Provider) => roles.find((r) => r.p.provider === p)?.does
  const [open, setOpen] = useState<Provider | null>(keys.length ? null : 'gemini')
  const [waiting, setWaiting] = useState<Provider | null>(null)
  const [key, setKey] = useState('')
  const [fresh, setFresh] = useState<Provider | null>(null)
  const tried = useRef('')

  const unlock = async (p: Provider, k: string) => {
    if (c.checking) return
    const before = ORDER.filter((x) => allKeys(useCloud.getState()).some((y) => y.provider === x)).length
    const ok = await connectCloud({ provider: p, key: k.trim() })
    if (!ok) { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); return }
    setKey(''); setWaiting(null); setOpen(null); setFresh(p)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    useStore.getState().say(`Новая сила: ${POWER[p].name}. Уровень ${Math.min(5, before + 1)} из 5`)
    setTimeout(() => setFresh((x) => (x === p ? null : x)), 6000)
  }

  /** Вернулись в приложение со страницы ключа — смотрим буфер обмена. */
  const pick = async (manual = false) => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim()
    const p = text ? whose(text, waiting ?? open) : null
    if (p && !have.has(p) && (manual || text !== tried.current)) {
      tried.current = text
      setOpen(p)
      await unlock(p, text)
    } else if (manual) {
      Alert.alert('Ключа в буфере нет', 'Скопируйте ключ на странице сервиса (кнопка Copy рядом с ключом) и вернитесь сюда.')
    }
  }

  useEffect(() => {
    if (!waiting) return
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void pick() })
    return () => sub.remove()
  })

  const info = open ? PROVIDERS.find((x) => x.id === open) : undefined

  return (
    <View style={st.card}>
      <View style={st.head}>
        <View style={st.icon}><Sparkles size={20} color={C.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={t.h3}>Силы ассистента</Text>
          <Text style={t.small}>Уровень {level} из 5 · {LEVEL[level]}</Text>
        </View>
      </View>
      <View style={st.segs}>
        {ORDER.map((p, i) => <View key={p} style={[st.seg, i < level && st.segOn]} />)}
      </View>
      <Text style={[t.small, { marginTop: 4 }]}>
        {level === 0 ? 'Откройте первую силу: Gemini бесплатно и без карты, минута. С ней ассистент понимает любые фразы, сам раскладывает дела и строит планы.'
          : level < 5 ? 'Каждая новая сила делает ассистента быстрее и надёжнее: если у одного ИИ кончился лимит, его подменяет другой.'
            : 'Открыты все силы. Ассистент работает командой из пяти ИИ.'}
      </Text>

      {!compact && ORDER.map((p) => {
        const on = have.has(p)
        const isOpen = open === p && !on
        const label = PROVIDERS.find((x) => x.id === p)?.label ?? p
        return (
          <View key={p} style={[st.tile, fresh === p && st.tileNew]}>
            <Pressable style={st.tileRow} onPress={() => { if (!on) { setOpen(isOpen ? null : p); setKey('') } }}>
              <View style={[st.badge, on && st.badgeOn]}>{on ? <Check size={16} color={C.ink} /> : <Lock size={14} color={C.muted} />}</View>
              <View style={{ flex: 1 }}>
                <Text style={st.name}>{POWER[p].name}{fresh === p ? '  ✦ новая' : ''}</Text>
                <Text style={t.small}>{label} · {on ? (doesOf(p) ?? 'в команде') : POWER[p].price}</Text>
              </View>
              {on ? (
                <Pressable hitSlop={8} onPress={() => Alert.alert(`Отключить ${label}?`, 'Ключ удалится с этого телефона. Подключить снова можно в любой момент.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Отключить', style: 'destructive', onPress: () => disconnectCloud(p) }])}>
                  <Text style={st.off}>Отключить</Text>
                </Pressable>
              ) : <Text style={st.get}>{isOpen ? 'Скрыть' : 'Открыть'}</Text>}
            </Pressable>

            {isOpen && info && (
              <View style={st.unlock}>
                {!!ROLE_ABOUT[p] && <Text style={[t.small, { color: C.ink2, marginBottom: 4 }]}>{ROLE_ABOUT[p]}. {info.about}</Text>}
                {info.steps.map((x, i) => <Text key={i} style={st.step}>{i + 1}. {x}</Text>)}
                <Btn kind="dark" label={waiting === p ? `Открыть ${label} ещё раз` : `Получить ключ ${label}`} onPress={() => { tried.current = ''; setWaiting(p); void Linking.openURL(info.url) }} style={{ marginTop: 10 }} />
                {waiting === p && !c.checking && <Text style={[t.small, { marginTop: 8, color: C.ink2 }]}>Скопируйте ключ и вернитесь сюда: подхвачу сам. iPhone спросит разрешение на вставку, нажмите «Разрешить».</Text>}
                {c.checking && <View style={[st.tileRow, { marginTop: 8 }]}><ActivityIndicator color={C.ink} /><Text style={t.small}>{c.step}</Text></View>}
                {!!c.error && !c.checking && <Text style={[t.small, { color: C.ink, marginTop: 8 }]}>{c.error}</Text>}
                <TextInput value={key} onChangeText={setKey} placeholder="или вставьте ключ сюда" placeholderTextColor={C.muted} style={[st.in, { marginTop: 10 }]} autoCapitalize="none" autoCorrect={false} />
                {key.trim()
                  ? <Btn kind="dark" label="Подключить" disabled={c.checking} onPress={() => void unlock(p, key)} style={{ marginTop: 8 }} />
                  : <Btn label="Вставить из буфера" onPress={() => void pick(true)} style={{ marginTop: 8 }} />}
              </View>
            )}
          </View>
        )
      })}
    </View>
  )
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, marginTop: 16, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  segs: { flexDirection: 'row', gap: 4, marginTop: 8 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.line },
  segOn: { backgroundColor: C.lime },
  tile: { borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 10, marginTop: 4 },
  tileNew: { backgroundColor: C.lime2, borderRadius: 14, paddingHorizontal: 8, borderTopColor: 'transparent' },
  tileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  badgeOn: { backgroundColor: C.lime, borderColor: C.lime },
  name: { fontFamily: F.semibold, fontSize: 15, color: C.ink },
  off: { fontFamily: F.medium, fontSize: 13, color: C.muted },
  get: { fontFamily: F.medium, fontSize: 13, color: C.ink },
  unlock: { marginTop: 8, marginLeft: 40 },
  step: { fontFamily: F.regular, fontSize: 13, lineHeight: 18, color: C.ink, marginTop: 4 },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 12, height: 44, fontFamily: F.regular, fontSize: 15, color: C.ink },
})
