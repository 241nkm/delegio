// Чат с исполнителем по одному делу, как src/ui/DealChat.tsx на сайте.
// Сверху закреплено решение, которое ждёт вас; строки ассистента — серым по центру.
// Через Telegram-бота сообщение уходит само, без бота открывается мессенджер с готовым текстом.
// Вложения (фото, файлы, голосовые) пока только на сайте.
import { Mic, Send, Square } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { decideOf } from '../../../src/core/attention'
import { firstName } from '../../../src/lib/format'
import { channelName, useStore } from '../../../src/store'
import type { Message } from '../../../src/types'
import { C, F } from '../theme'
import { useVoice } from '../voice'
import { Mark, QBtn, runAnswer } from './focus'
import { Avatar, Sheet } from './kit'

const SYSTEM = /напомнил|доставлено|отправлено через|прочитал|в работе|готово|принят|отбой|перен[её]с|взял/i
type Row = { kind: 'msg'; at: string; m: Message } | { kind: 'sys'; at: string; text: string }

const hm = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
function dayLabel(iso: string, now: Date) {
  const d = new Date(iso); const a = new Date(now); a.setHours(0, 0, 0, 0)
  const diff = Math.round((a.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5)
  return diff === 0 ? 'Сегодня' : diff === 1 ? 'Вчера' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export function DealChat({ onOpenTask }: { onOpenTask: (taskId: string) => void }) {
  const s = useStore()
  const taskId = s.ui.chatTaskId ?? null
  const t = taskId ? s.tasks.find((x) => x.id === taskId) : undefined
  const p = t ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const [text, setText] = useState('')
  const [theirs, setTheirs] = useState(false)
  const [busy, setBusy] = useState(false)
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const v = useVoice((said) => setText(said))
  const close = () => { v.stop(); s.openChat(null) }
  const now = new Date()

  const rows = useMemo<Row[]>(() => {
    if (!t) return []
    const msgs: Row[] = s.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').map((m) => ({ kind: 'msg', at: m.at, m }))
    const sys: Row[] = (t.history ?? []).filter((h) => SYSTEM.test(h.text) && !/^Сообщение для/.test(h.text) && !/^[^:]{1,40}: «/.test(h.text)).map((h) => ({ kind: 'sys', at: h.at, text: h.text }))
    return [...msgs, ...sys].sort((a, b) => a.at.localeCompare(b.at))
  }, [t, s.messages])

  useEffect(() => { setText(''); setTheirs(false) }, [taskId])
  useEffect(() => { setTimeout(() => list.current?.scrollToEnd({ animated: false }), 50) }, [rows.length, taskId])
  // Новые ответы, пока чат открыт, сразу прочитаны
  useEffect(() => {
    if (taskId && rows.some((r) => r.kind === 'msg' && r.m.from === 'them' && !r.m.seen)) s.openChat(taskId)
  }, [rows, taskId]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = p ? p.callName || firstName(p.name) : ''
  const fa = t ? decideOf(t, s, now) : null
  const open = (x: { taskId?: string }) => { if (x.taskId) { close(); setTimeout(() => onOpenTask(x.taskId!), 350) } }

  const send = async () => {
    if (busy || !t || !text.trim()) return
    v.stop()
    setBusy(true)
    try {
      if (theirs) { await s.addTheirs(t.id, text, []); setText(''); setTheirs(false); return }
      const res = await s.sendInChat(t.id, text, [])
      setText('')
      if (res.via === 'manual' && res.message) s.handOff(res.message.id)
    } finally { setBusy(false) }
  }

  let lastDay = ''
  return (
    <Sheet open={!!t && !!p} onClose={close} scroll={false} full>
      {t && p && (
        <View style={{ flex: 1 }}>
          <View style={st.h}>
            <Avatar name={p.name} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={st.hN} numberOfLines={1}>{p.name}</Text>
              <Text style={st.hS} numberOfLines={1}>{t.title} · {p.tgChat && s.settings.tgToken ? 'Telegram-бот' : channelName(p.channel)}</Text>
            </View>
            <View style={{ marginRight: 34 }}><QBtn label="Дело" onPress={() => open({ taskId: t.id })} /></View>
          </View>
          {fa?.mark && (
            <View style={st.pin}>
              <Text style={st.pinT}><Text style={{ color: C.muted }}>Ждёт вас · </Text><Mark>{fa.mark}</Mark></Text>
              {fa.answers?.[0] && <QBtn main label={fa.answers[0].label} onPress={() => runAnswer(fa, fa.answers![0], open)} />}
            </View>
          )}
          <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 10 }} keyboardShouldPersistTaps="handled">
            {!rows.length && <Text style={st.empty}>Здесь будет переписка с {name} по этому делу.</Text>}
            {rows.map((r, i) => {
              const day = dayLabel(r.at, now)
              const sep = day !== lastDay ? <Text key={'d' + i} style={st.day}>{day}</Text> : null
              lastDay = day
              if (r.kind === 'sys') return <View key={'s' + i}>{sep}<Text style={st.sys}>{r.text} · {hm(r.at)}</Text></View>
              const m = r.m
              const out = m.from === 'assistant'
              const state = out ? (m.sending ? 'отправляется' : m.via === 'bot' ? 'ушло через бота' : m.handed ? 'отправили вы' : 'не отправлено') : m.via === 'bot' ? 'Telegram' : 'записано вами'
              const draft = out && !m.handed && m.via !== 'bot' && !m.sending
              return (
                <View key={m.id}>
                  {sep}
                  <Pressable onPress={draft ? () => s.handOff(m.id) : undefined} style={[st.msg, out ? st.out : st.in, draft && st.draft]}>
                    {!!m.text && <Text style={[st.b, out && !draft && { color: '#fff' }]}>{m.text}</Text>}
                    {!!m.media?.length && <Text style={[st.src, out && !draft && { color: '#B8B8BE' }]}>Вложений: {m.media.length} (смотрите на сайте)</Text>}
                    <Text style={[st.src, out && !draft && { color: '#B8B8BE' }]}>{hm(m.at)} · {state}{draft ? ' · нажмите, чтобы отправить' : ''}</Text>
                  </Pressable>
                </View>
              )
            })}
          </ScrollView>
          <Pressable onPress={() => setTheirs((x) => !x)} style={{ paddingVertical: 6 }}>
            <Text style={st.toggle}>{theirs ? 'Писать от себя' : `Записать ответ ${name}`}</Text>
          </Pressable>
          <View style={st.in2}>
            <TextInput value={text} onChangeText={setText} placeholder={v.listening ? 'Слушаю…' : theirs ? `Что ответил(а) ${name}` : `Сообщение ${name}…`} placeholderTextColor={C.muted}
              style={st.inp} multiline returnKeyType="send" blurOnSubmit onSubmitEditing={() => void send()} />
            {text.trim() ? (
              <Pressable onPress={() => void send()} disabled={busy} style={[st.ib, { backgroundColor: C.ink }]} accessibilityLabel="Отправить"><Send size={18} color={C.lime} /></Pressable>
            ) : (
              <Pressable onPress={() => (v.listening ? v.stop() : void v.start())} style={[st.ib, v.listening && { backgroundColor: C.ink }]} accessibilityLabel="Сказать голосом">
                {v.listening ? <Square size={14} color={C.lime} fill={C.lime} /> : <Mic size={18} color={C.ink} />}
              </Pressable>
            )}
          </View>
        </View>
      )}
    </Sheet>
  )
}

const st = StyleSheet.create({
  h: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  hN: { fontFamily: F.semibold, fontSize: 16, color: C.ink },
  hS: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  pin: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  pinT: { flex: 1, fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.ink },
  empty: { fontFamily: F.regular, fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 30 },
  day: { fontFamily: F.medium, fontSize: 12, color: C.muted, textAlign: 'center', marginVertical: 10 },
  sys: { fontFamily: F.regular, fontSize: 12, color: C.muted, textAlign: 'center', marginVertical: 4, paddingHorizontal: 20 },
  msg: { maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, marginVertical: 3 },
  out: { alignSelf: 'flex-end', backgroundColor: C.ink },
  in: { alignSelf: 'flex-start', backgroundColor: C.soft },
  draft: { backgroundColor: C.bg, borderWidth: 1.5, borderColor: C.ink, borderStyle: 'dashed' },
  b: { fontFamily: F.regular, fontSize: 15, lineHeight: 21, color: C.ink },
  src: { fontFamily: F.regular, fontSize: 11, color: C.muted, marginTop: 3 },
  toggle: { fontFamily: F.medium, fontSize: 13, color: C.ink2 },
  in2: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 22, paddingLeft: 14, paddingRight: 5, paddingVertical: 5 },
  inp: { flex: 1, fontFamily: F.regular, fontSize: 16, color: C.ink, maxHeight: 110, paddingTop: 8, paddingBottom: 8 },
  ib: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
})
