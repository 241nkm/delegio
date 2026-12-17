// «Я» → «Семья и команда», «ИИ в фоне», «Вход и защита» — как на сайте (src/ui/AccountCard.tsx, Security.tsx).
// Поручения людям с аккаунтом уходят прямо в их приложение через сервер; ИИ в фоне работает при закрытом приложении.
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { allKeys, useCloud } from '../../../src/ai/brain/cloud'
import {
  acceptInvite, bgDisable, bgEnable, bgStatus, declineInvite, devices, dropDevices, ensurePerson, inviteByNick, inviteLinkUrl,
  loginCode, loginWithCode, logout, register, syncNow, useServer, type BgStatus, type Device,
} from '../../../src/core/server'
import { useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { Btn, Chip } from './kit'

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось')
const clean = (v: string) => v.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_.]/g, '')
const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000)
  return m < 2 ? 'сейчас' : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : `${Math.round(m / 1440)} дн назад`
}

export function FamilyCard() {
  const acc = useServer((s) => s.account)
  const contacts = useServer((s) => s.contacts)
  const online = useServer((s) => s.online)
  const userName = useStore((s) => s.settings.userName)
  const [mode, setMode] = useState<'new' | 'login'>('new')
  const [nick, setNick] = useState('')
  const [code, setCode] = useState('')
  const [other, setOther] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr(errText(e)) } finally { setBusy(false) } }

  if (!acc) {
    return (
      <View style={st.card}>
        <Text style={t.h3}>Семья и команда</Text>
        <Text style={t.small}>Придумайте ник. По нику родные и сотрудники найдут вас, а поручения будут приходить прямо в их приложение, без пересылки в мессенджер.</Text>
        <View style={st.chips}>
          <Chip label="Новый ник" on={mode === 'new'} onPress={() => setMode('new')} />
          <Chip label="Уже есть ник" on={mode === 'login'} onPress={() => setMode('login')} />
        </View>
        <TextInput value={nick} onChangeText={(v) => setNick(clean(v))} placeholder="например, papa.ahmet" placeholderTextColor={C.muted} style={st.in} autoCapitalize="none" autoCorrect={false} />
        {mode === 'login' && <TextInput value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="Код с другого устройства, 6 цифр" placeholderTextColor={C.muted} style={st.in} keyboardType="number-pad" />}
        {!!err && <Text style={st.err}>{err}</Text>}
        <Btn kind="dark" label={busy ? 'Минуту…' : mode === 'new' ? 'Создать' : 'Войти'} disabled={busy || nick.length < 3 || (mode === 'login' && code.length !== 6)}
          onPress={() => void run(() => (mode === 'new' ? register(nick, userName) : loginWithCode(nick, code)))} style={{ marginTop: 8 }} />
      </View>
    )
  }

  const incoming = Object.values(contacts).filter((c) => c.status === 'pending_in')
  const linked = Object.values(contacts).filter((c) => c.status === 'accepted')
  return (
    <View style={st.card}>
      <Text style={t.h3}>Семья и команда</Text>
      <Text style={t.small}>Ваш ник: <Text style={{ color: C.ink, fontFamily: F.semibold }}>@{acc.user.nick}</Text>{online ? '' : ' · нет связи, всё уйдёт позже'}</Text>
      <Btn kind="dark" label="Пригласить ссылкой" disabled={busy} style={{ marginTop: 10 }} onPress={() => void run(async () => {
        const url = await inviteLinkUrl()
        await Share.share({ message: `Давай вести дела вместе. Открой ссылку и придумай ник: ${url}` })
      })} />
      <View style={st.row}>
        <TextInput value={other} onChangeText={(v) => setOther(clean(v))} placeholder="или ник человека" placeholderTextColor={C.muted} style={[st.in, { flex: 1, marginTop: 0 }]} autoCapitalize="none" autoCorrect={false} />
        <Btn label="Пригласить" disabled={busy || other.length < 3} onPress={() => void run(async () => {
          const r = await inviteByNick(other)
          useStore.getState().say(r === 'accepted' ? 'Вы на связи' : 'Приглашение отправлено: человек примет его у себя в «Я»')
          setOther('')
        })} />
      </View>
      {incoming.map((c) => (
        <View key={c.id} style={st.row}>
          <Text style={[t.body, { flex: 1 }]}>{c.name || '@' + c.nick} зовёт вас</Text>
          <Btn kind="dark" label="Принять" disabled={busy} onPress={() => void run(async () => { await acceptInvite(c.nick); ensurePerson(c.nick, c.name) })} />
          <Btn label="Нет" disabled={busy} onPress={() => void run(() => declineInvite(c.nick))} />
        </View>
      ))}
      {linked.length > 0 && <Text style={[t.small, { marginTop: 8 }]}>На связи: {linked.map((c) => c.name || '@' + c.nick).join(', ')}. Поручения им уходят прямо в приложение.</Text>}
      {!!shown && <Text style={[t.body, { marginTop: 8 }]}>Код для другого устройства: <Text style={{ fontFamily: F.bold, letterSpacing: 2 }}>{shown}</Text> (10 минут)</Text>}
      {!!err && <Text style={st.err}>{err}</Text>}
      <View style={st.row}>
        <Btn label="Код для другого устройства" disabled={busy} onPress={() => void run(async () => setShown((await loginCode()).code))} />
        <Btn label="Обновить" disabled={busy} onPress={() => void run(() => syncNow())} />
      </View>
      <Pressable onPress={() => Alert.alert('Выйти из аккаунта?', 'Дела останутся на телефоне. Войти снова можно по нику и коду.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: () => void logout() }])} style={{ marginTop: 10 }}>
        <Text style={st.muted}>Выйти</Text>
      </Pressable>
    </View>
  )
}

/** «ИИ в фоне»: один переключатель с предупреждением. Выключили — ключи сразу удаляются с сервера. */
export function BgCard() {
  const on = useStore((s) => !!s.settings.bg)
  const acc = useServer((s) => s.account)
  const prefs = useCloud((s) => s.prefs)
  const team = useCloud((s) => s.team)
  const keys = allKeys({ ...useCloud.getState(), prefs, team })
  const [busy, setBusy] = useState(false)
  const [st2, setSt] = useState<BgStatus | null>(null)
  useEffect(() => { if (on && acc) void bgStatus().then(setSt).catch(() => {}) }, [on, acc])
  const blocked = !acc ? 'Сначала придумайте ник в «Семья и команда».' : !keys.length ? 'Сначала откройте хотя бы одну силу ассистента выше.' : ''
  const enable = () => Alert.alert('Включить ИИ в фоне?', 'Ваши ключи ИИ будут храниться на нашем сервере в зашифрованном виде. Пока приложение закрыто, ассистент готовит новые дела, отвечает на вопросы людей в общих делах и в 8:00 присылает сводку дня. Не больше 60 обращений к ИИ в день. Выключите — ключи сразу удалятся.', [
    { text: 'Не сейчас', style: 'cancel' },
    { text: 'Включить', onPress: async () => {
      setBusy(true)
      try { await bgEnable(keys.map((k) => ({ provider: k.provider, key: k.key, model: k.model, base: k.base || undefined }))); useStore.getState().say('ИИ работает в фоне: даже когда приложение закрыто') } catch (e) { Alert.alert('Не получилось', errText(e)) } finally { setBusy(false) }
    } },
  ])
  const disable = async () => {
    setBusy(true)
    try { await bgDisable(); setSt(null); useStore.getState().say('ИИ в фоне выключен, ключи удалены с сервера') } catch (e) { Alert.alert('Не получилось', errText(e)) } finally { setBusy(false) }
  }
  return (
    <View style={st.card}>
      <View style={st.row}>
        <View style={{ flex: 1 }}>
          <Text style={t.h3}>ИИ в фоне</Text>
          <Text style={t.small}>{on ? `Включено · ИИ работает в фоновом режиме${st2 ? ` · сегодня ${st2.callsToday} из 60` : ''}` : 'Ассистент работает, даже когда приложение закрыто'}</Text>
        </View>
        {busy ? <ActivityIndicator color={C.ink} /> : <Switch value={on} disabled={!on && !!blocked} trackColor={{ true: C.ink, false: C.line }} thumbColor="#fff" onValueChange={(v) => (v ? enable() : void disable())} />}
      </View>
      {!on && !!blocked && <Text style={[t.small, { marginTop: 6 }]}>{blocked}</Text>}
      {!!st2?.error && <Text style={st.err}>Последняя ошибка ИИ: {st2.error}</Text>}
    </View>
  )
}

/** «Вход и защита»: где вы вошли, выйти на одном или на всех других устройствах. */
export function SecurityCard() {
  const acc = useServer((s) => s.account)
  const [list, setList] = useState<Device[] | null>(null)
  const load = () => void devices().then(setList).catch(() => setList([]))
  useEffect(() => { if (acc) load() }, [acc]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!acc) return null
  const others = (list ?? []).filter((d) => !d.current)
  return (
    <View style={st.card}>
      <Text style={t.h3}>Вход и защита</Text>
      <Text style={t.small}>Ник — только имя для связи. О каждом новом входе придёт уведомление. Если вход не ваш — «Выйти на всех других».</Text>
      {(list ?? []).map((d) => (
        <View key={d.id} style={st.row}>
          <Text style={[t.body, { flex: 1 }]} numberOfLines={1}>{d.name || 'Устройство'}{d.current ? ' · это устройство' : ` · ${ago(d.lastSeen)}`}</Text>
          {!d.current && <Pressable hitSlop={6} onPress={() => void dropDevices(d.id).then(load)}><Text style={st.muted}>Выйти</Text></Pressable>}
        </View>
      ))}
      {others.length > 0 && <Btn label="Выйти на всех других" style={{ marginTop: 10 }} onPress={() => Alert.alert('Выйти на всех других устройствах?', 'Там понадобится войти заново.', [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Выйти на всех', style: 'destructive', onPress: () => void dropDevices().then((r) => { useStore.getState().say(`Вышли на устройствах: ${r.removed}`); load() }) },
      ])} />}
    </View>
  )
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 20, padding: 16, marginTop: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, height: 46, fontFamily: F.regular, fontSize: 15, color: C.ink, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  err: { fontFamily: F.regular, fontSize: 13, color: C.ink, marginTop: 8 },
  muted: { fontFamily: F.medium, fontSize: 14, color: C.muted },
})
