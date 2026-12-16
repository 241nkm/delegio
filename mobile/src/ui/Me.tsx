// «Я»: имя, ключ ИИ (бесплатный Gemini на своём ключе), напоминания, данные на телефоне.
import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { Check, KeyRound } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { connectCloud, disconnectCloud, providerByKey, providerOf, useCloud } from '../../../src/ai/brain/cloud'
import { useStore } from '../../../src/store'
import { askPermission } from '../reminders'
import { C, F, t } from '../theme'
import { Btn } from './kit'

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
  const info = providerOf(c.prefs)
  return (
    <View style={st.card}>
      <View style={st.line}>
        <View style={st.ki}><KeyRound size={20} color={C.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={t.h3}>Умный ассистент</Text>
          <Text style={t.small}>{c.prefs ? `Подключён: ${info?.label ?? c.prefs.provider}` : 'Бесплатный ключ Google Gemini: без карты, 2 минуты. Без ключа ассистент понимает только простые фразы.'}</Text>
        </View>
        {c.prefs && <Check size={20} color={C.ink} />}
      </View>
      {!c.prefs ? (
        <>
          <Pressable onPress={() => void Linking.openURL('https://aistudio.google.com/apikey')}>
            <Text style={st.link}>1. Открыть страницу ключей Google и нажать «Create API key»</Text>
          </Pressable>
          <Text style={[t.small, { marginTop: 6 }]}>2. Скопировать ключ и вставить сюда:</Text>
          <TextInput value={key} onChangeText={setKey} placeholder="Ключ" placeholderTextColor={C.muted} style={[st.in, { marginTop: 8 }]} autoCapitalize="none" autoCorrect={false} />
          {c.checking && <View style={st.line}><ActivityIndicator color={C.ink} /><Text style={t.small}>{c.step}</Text></View>}
          {!!c.error && !c.checking && <Text style={[t.small, { color: C.ink }]}>{c.error}</Text>}
          <Btn kind="dark" label="Подключить" disabled={!key.trim() || c.checking} onPress={() => void connectCloud({ provider: providerByKey(key), key })} style={{ marginTop: 6 }} />
        </>
      ) : (
        <Btn label="Отключить ключ" onPress={() => disconnectCloud()} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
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
  link: { fontFamily: F.medium, fontSize: 14, color: C.ink, textDecorationLine: 'underline', marginTop: 8 },
})
