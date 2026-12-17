// «Я»: силы ассистента (ключи ИИ уровнями), самостоятельность, вы и рабочий день, напоминания, Telegram-бот, данные.
// Сразу после «Сил ассистента»: «Семья и команда», «ИИ в фоне», «Вход и защита» (Family.tsx).
import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { Send } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { loadBackup } from '../../../src/lib/storage'
import { useStore } from '../../../src/store'
import type { Autonomy } from '../../../src/types'
import { askPermission } from '../reminders'
import { C, F, t } from '../theme'
import { Btn, Chip } from './kit'
import { Powers } from './Powers'
import { BgCard, FamilyCard, SecurityCard } from './Family'

const LEVELS: [Autonomy, string, string][] = [
  [0, 'Спроси меня', 'Ничего не готовлю к отправке без вашего «да»: показываю сообщение и жду.'],
  [1, 'Сделай и скажи', 'Поручения, которые вы назвали сами, и напоминания готовлю сразу и сообщаю вам. Свои предложения согласую.'],
  [2, 'Делай молча', 'Сам готовлю поручения по плану и напоминания, согласую переносы до одного дня. Всё видно в «Исполнено».'],
]

const hh = (n: number) => `${String(n).padStart(2, '0')}:00`

export function Me({ top, bottom }: { top: number; bottom: number }) {
  const settings = useStore((s) => s.settings)
  const counts = { tasks: useStore((s) => s.tasks.length), people: useStore((s) => s.people.length) }
  const s = useStore.getState()
  const [name, setName] = useState(settings.userName)
  const [city, setCity] = useState(settings.city ?? '')
  const [backup, setBackup] = useState(() => !!loadBackup())

  const wipe = () => Alert.alert('Удалить все дела и людей?', 'Начнёте с чистого листа: пропадут дела, проекты, люди и переписка.', [
    { text: 'Отмена', style: 'cancel' },
    {
      text: 'Удалить', style: 'destructive', onPress: () => Alert.alert('Точно удалить всё?', `Это ${counts.tasks} дел и ${counts.people} человек. Ключи ИИ и настройки останутся.`, [
        { text: 'Нет, оставить', style: 'cancel' },
        { text: 'Да, удалить всё', style: 'destructive', onPress: () => { s.clearAll(); setBackup(true); s.say('Начинаем с чистого листа. Передумали — «Вернуть удалённые дела» внизу экрана «Я»') } },
      ]),
    },
  ])

  const restore = () => Alert.alert('Вернуть удалённые дела?', 'Дела и люди вернутся такими, какими были до очистки. То, что вы добавили после неё, уйдёт в копию: его можно будет вернуть так же.', [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Вернуть', onPress: () => s.say(s.restoreBackup() ? 'Вернул дела, какими они были до очистки' : 'Копии нет') },
  ])

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
      <Text style={t.h1}>Я</Text>

      <Powers />
      <FamilyCard />
      <BgCard />
      <SecurityCard />

      <View style={st.card}>
        <Text style={t.h3}>Самостоятельность ассистента</Text>
        <View style={st.chips}>
          {LEVELS.map(([v, label]) => <Chip key={v} label={label} on={settings.aiAutonomy === v} onPress={() => s.setSettings({ aiAutonomy: v })} />)}
        </View>
        <Text style={t.small}>{LEVELS[settings.aiAutonomy]?.[2]}</Text>
      </View>

      <View style={st.card}>
        <Text style={t.h3}>Вы</Text>
        <Text style={st.lbl}>Как к вам обращаться</Text>
        <TextInput value={name} onChangeText={setName} onEndEditing={() => s.setSettings({ userName: name.trim() })} placeholder="Имя" placeholderTextColor={C.muted} style={st.in} />
        <Text style={st.lbl}>Ваш город</Text>
        <TextInput value={city} onChangeText={setCity} onEndEditing={() => s.setSettings({ city: city.trim() || undefined })} placeholder="Откуда обычно выезжаете" placeholderTextColor={C.muted} style={st.in} />
        <Text style={st.lbl}>Рабочий день · ассистент не тревожит вне его</Text>
        <View style={st.line}>
          <Step value={settings.workStart} min={0} max={settings.workEnd - 1} on={(n) => s.setSettings({ workStart: n })} />
          <Text style={t.small}>до</Text>
          <Step value={settings.workEnd} min={settings.workStart + 1} max={24} on={(n) => s.setSettings({ workEnd: n })} />
        </View>
      </View>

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

      <BotCard />

      <Text style={st.sec}>Данные</Text>
      <Text style={t.small}>Дела и люди хранятся на этом телефоне.</Text>
      {backup && (
        <View style={[st.card, { marginTop: 10 }]}>
          <Text style={t.h3}>Вернуть удалённые дела</Text>
          <Text style={t.small}>При очистке телефон сохраняет копию прежних дел и людей. Отсюда их можно вернуть.</Text>
          <Btn label="Вернуть удалённые дела" onPress={restore} style={{ marginTop: 6 }} />
        </View>
      )}
      <Pressable onPress={wipe} style={{ marginTop: 14, alignSelf: 'flex-start' }} hitSlop={8}>
        <Text style={st.danger}>Начать с чистого листа</Text>
      </Pressable>
      <Text style={[t.small, { marginTop: 24, textAlign: 'center' }]}>Версия {Constants.expoConfig?.version ?? ''} · тест</Text>
    </ScrollView>
  )
}

function Step({ value, min, max, on }: { value: number; min: number; max: number; on: (n: number) => void }) {
  return (
    <View style={st.step}>
      <Pressable hitSlop={6} disabled={value <= min} onPress={() => on(value - 1)} style={st.stepB}><Text style={st.stepT}>−</Text></Pressable>
      <Text style={st.stepV}>{hh(value)}</Text>
      <Pressable hitSlop={6} disabled={value >= max} onPress={() => on(value + 1)} style={st.stepB}><Text style={st.stepT}>+</Text></Pressable>
    </View>
  )
}

/** Свой Telegram-бот: пересланные боту сообщения становятся делами, людям с ботом поручения уходят сами. */
function BotCard() {
  const bot = useStore((x) => x.settings.tgBot)
  const on = useStore((x) => !!x.settings.tgToken)
  const owner = useStore((x) => !!x.settings.tgOwnerChat)
  const linked = useStore((x) => x.people.filter((p) => p.tgChat).length)
  const a = useStore.getState
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const connect = async () => {
    setBusy(true)
    const e = await a().connectBot(token)
    setBusy(false)
    setErr(e ?? '')
    if (!e) setToken('')
  }
  return (
    <View style={st.card}>
      <View style={st.line}>
        <View style={st.ki}><Send size={18} color={C.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={t.h3}>Telegram-бот</Text>
          <Text style={t.small}>{on ? `@${bot} подключён · людей с ботом: ${linked}` : 'Поручения уходят людям сами, ответы приходят в кольца дел. Бесплатно, 2 минуты.'}</Text>
        </View>
      </View>
      {on ? (
        <>
          {owner
            ? <Text style={t.small}>Ваш Telegram подключён: пересылайте боту сообщения из любого чата, они станут делами.</Text>
            : <Pressable onPress={() => { const url = a().ownerBotLink(); if (url) void Linking.openURL(url) }}><Text style={st.link}>Подключить свой Telegram: пересланное боту станет делом</Text></Pressable>}
          <Pressable hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: 6 }} onPress={() => Alert.alert('Отключить бота?', 'Сообщения людям снова будете отправлять вручную.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Отключить', style: 'destructive', onPress: () => a().disconnectBot() }])}>
            <Text style={st.off}>Отключить</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={st.stepTxt}>1. Откройте в Telegram @BotFather и отправьте ему /newbot.</Text>
          <Text style={st.stepTxt}>2. Придумайте боту имя. BotFather пришлёт ключ вида 1234567890:AAH…</Text>
          <Text style={st.stepTxt}>3. Вставьте ключ сюда.</Text>
          <Pressable onPress={() => void Linking.openURL('https://t.me/BotFather')}><Text style={st.link}>Открыть @BotFather</Text></Pressable>
          <TextInput value={token} onChangeText={(v) => { setToken(v); setErr('') }} placeholder="Ключ бота" placeholderTextColor={C.muted} style={[st.in, { marginTop: 8 }]} autoCapitalize="none" autoCorrect={false} />
          {busy ? <ActivityIndicator color={C.ink} style={{ marginTop: 8 }} /> : <Btn kind="dark" label="Подключить бота" disabled={!token.trim()} onPress={() => void connect()} style={{ marginTop: 8 }} />}
          {!!err && <Text style={[t.small, { color: C.ink }]}>{err}</Text>}
        </>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 10, marginBottom: 6 },
  sec: { fontFamily: F.semibold, fontSize: 15, color: C.ink, marginTop: 26, marginBottom: 4 },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 14, height: 48, fontFamily: F.regular, fontSize: 16, color: C.ink },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, marginTop: 16, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  ki: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  off: { fontFamily: F.medium, fontSize: 13, color: C.muted },
  link: { fontFamily: F.medium, fontSize: 14, color: C.ink, textDecorationLine: 'underline', marginTop: 6 },
  danger: { fontFamily: F.medium, fontSize: 14, color: C.muted, textDecorationLine: 'underline' },
  stepTxt: { fontFamily: F.regular, fontSize: 13, lineHeight: 18, color: C.ink, marginTop: 4 },
  step: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 14, height: 44 },
  stepB: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepT: { fontFamily: F.medium, fontSize: 20, color: C.ink },
  stepV: { fontFamily: F.semibold, fontSize: 15, color: C.ink, minWidth: 52, textAlign: 'center' },
})
