// «Я»: имя, ключи ИИ (Gemini, DeepSeek, Groq, OpenRouter, Mistral — командой, как на сайте), напоминания, данные на телефоне.
import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { Check, KeyRound } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { allKeys, connectCloud, disconnectCloud, PROVIDERS, providerOf, ROLE_ABOUT, teamRoles, useCloud, type Provider } from '../../../src/ai/brain/cloud'
import { useStore } from '../../../src/store'
import { askPermission } from '../reminders'
import { C, F, t } from '../theme'
import { Btn, Chip } from './kit'

export function Me({ top, bottom }: { top: number; bottom: number }) {
  const settings = useStore((s) => s.settings)
  const s = useStore.getState()
  const [name, setName] = useState(settings.userName)
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
      <Text style={t.h1}>Я</Text>

      <Text style={st.lbl}>Как к вам обращаться</Text>
      <TextInput value={name} onChangeText={setName} onEndEditing={() => s.setSettings({ userName: name.trim() })} placeholder="Имя" placeholderTextColor={C.muted} style={st.in} />

      <KeyCard />

      <View style={st.card}>
        <View style={st.line}>
          <View style={{ flex: 1 }}>
            <Text style={t.h3}>Напоминания</Text>
            <Text style={t.small}>Своё дело — в срок, память о сроках — заранее. Приходят, даже когда приложение закрыто.</Text>
          </View>
          <Switch value={!!settings.notify} trackColor={{ true: C.ink, false: C.line }} thumbColor="#fff"
            onValueChange={async (on) => {
              if (!on) { s.setSettings({ notify: false }); return }
              const ok = await askPermission()
              s.setSettings({ notify: ok })
              if (!ok) Alert.alert('Уведомления выключены', 'Разрешите их в Настройках iPhone → Уведомления.')
            }} />
        </View>
      </View>

      <Text style={st.lbl}>Данные</Text>
      <Text style={t.small}>Дела и люди хранятся на этом телефоне.</Text>
      <View style={{ gap: 10, marginTop: 10 }}>
        <Btn label="Посмотреть на примере" onPress={() => Alert.alert('Загрузить пример?', 'Ваши записи сохранятся в копии.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Загрузить', onPress: () => s.resetDemo() }])} />
        <Btn label="Начать с чистого листа" onPress={() => Alert.alert('Очистить всё?', 'Копия записей сохранится, её можно вернуть.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Очистить', style: 'destructive', onPress: () => s.clearAll() }])} />
        <Btn label="Вернуть копию" onPress={() => { if (!s.restoreBackup()) Alert.alert('Копии нет') }} />
      </View>
      <Text style={[t.small, { marginTop: 24, textAlign: 'center' }]}>Версия {Constants.expoConfig?.version ?? ''} · тест</Text>
    </ScrollView>
  )
}

function KeyCard() {
  const c = useCloud()
  const [key, setKey] = useState('')
  const keys = allKeys(c)
  const [pick, setPick] = useState<Provider | null>(null)
  const have = new Set(keys.map((k) => k.provider))
  const list = PROVIDERS.filter((x) => x.id !== 'custom')
  const adding = pick ?? (keys.length ? null : 'gemini')
  const info = adding ? list.find((x) => x.id === adding) : undefined
  const roles = keys.length ? teamRoles() : []
  const connect = async () => {
    if (!adding || !key.trim()) return
    const ok = await connectCloud({ provider: adding, key: key.trim() })
    if (ok) { setKey(''); setPick(null) }
  }
  return (
    <View style={st.card}>
      <View style={st.line}>
        <View style={st.ki}><KeyRound size={20} color={C.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={t.h3}>Умный ассистент</Text>
          <Text style={t.small}>{keys.length ? `Подключено ИИ: ${keys.length}. Работают командой: если у одного кончился лимит, подменяет другой.` : 'Подключите свой ключ ИИ: Gemini бесплатно и без карты, 2 минуты. Без ключа ассистент понимает только простые фразы.'}</Text>
        </View>
      </View>

      {roles.map(({ p, does }) => (
        <View key={p.provider} style={st.krow}>
          <Check size={18} color={C.ink} />
          <View style={{ flex: 1 }}>
            <Text style={st.kname}>{providerOf(p)?.label ?? p.provider}</Text>
            <Text style={t.small}>{does}</Text>
          </View>
          <Pressable hitSlop={8} onPress={() => Alert.alert(`Отключить ${providerOf(p)?.label ?? p.provider}?`, 'Ключ удалится с этого телефона.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Отключить', style: 'destructive', onPress: () => disconnectCloud(p.provider) }])}>
            <Text style={st.off}>Отключить</Text>
          </Pressable>
        </View>
      ))}

      <Text style={[t.small, { marginTop: 10 }]}>{keys.length ? 'Добавить ещё ИИ в команду:' : 'Какой ИИ подключить:'}</Text>
      <View style={st.chips}>
        {list.map((x) => (
          <Chip key={x.id} label={`${x.label}${have.has(x.id) ? ' ✓' : ''}`} on={adding === x.id} onPress={() => { setPick(adding === x.id && keys.length ? null : x.id); setKey('') }} />
        ))}
      </View>

      {info && (
        <View style={{ marginTop: 8 }}>
          <Text style={t.small}>{info.about}</Text>
          {!!ROLE_ABOUT[info.id] && <Text style={[t.small, { color: C.ink2, marginTop: 4 }]}>В команде: {ROLE_ABOUT[info.id]}</Text>}
          {info.steps.map((x, i) => <Text key={i} style={[t.small, { color: C.ink, marginTop: 6 }]}>{i + 1}. {x}</Text>)}
          <Pressable onPress={() => void Linking.openURL(info.url)}>
            <Text style={st.link}>Открыть страницу ключей {info.label}</Text>
          </Pressable>
          <TextInput value={key} onChangeText={setKey} placeholder={`Ключ ${info.label}`} placeholderTextColor={C.muted} style={[st.in, { marginTop: 10 }]} autoCapitalize="none" autoCorrect={false} />
          {c.checking && <View style={[st.line, { marginTop: 6 }]}><ActivityIndicator color={C.ink} /><Text style={t.small}>{c.step}</Text></View>}
          {!!c.error && !c.checking && <Text style={[t.small, { color: C.ink, marginTop: 6 }]}>{c.error}</Text>}
          <Btn kind="dark" label={`Подключить ${info.label}`} disabled={!key.trim() || c.checking} onPress={() => void connect()} style={{ marginTop: 10 }} />
        </View>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 20, marginBottom: 8 },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 14, height: 50, fontFamily: F.regular, fontSize: 16, color: C.ink },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, marginTop: 16, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ki: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  krow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line },
  kname: { fontFamily: F.semibold, fontSize: 15, color: C.ink },
  off: { fontFamily: F.medium, fontSize: 13, color: C.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  link: { fontFamily: F.medium, fontSize: 14, color: C.ink, textDecorationLine: 'underline', marginTop: 8 },
})
