// «К отправке»: сообщения, которые ассистент подготовил людям. Нажали «Отправить» — открылся мессенджер с готовым текстом.
import { Send } from 'lucide-react-native'
import { useMemo } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { outboxOf } from '../../../src/core/channels'
import { fmtTime } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { Avatar, Btn } from './kit'
import { useNow } from './useNow'

export function Outbox({ top, bottom }: { top: number; bottom: number }) {
  const messages = useStore((s) => s.messages)
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const now = useNow()
  const list = useMemo(() => outboxOf(messages, people, now), [messages, people, now])
  const s = useStore.getState()
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24, paddingHorizontal: 20 }}>
      <Text style={t.h1}>К отправке</Text>
      <Text style={[t.small, { marginTop: 4, marginBottom: 14 }]}>Ассистент пишет людям от вашего имени, а отправляете вы: так сообщение уходит с вашего номера, как от человека.</Text>
      {list.length === 0 && <Text style={t.body}>Всё отправлено.</Text>}
      {list.map(({ message: m, person: p }) => {
        const task = tasks.find((x) => x.id === m.taskId)
        return (
          <View key={m.id} style={st.card}>
            <View style={st.head}>
              <Avatar name={p.name} />
              <View style={{ flex: 1 }}>
                <Text style={st.who}>{p.name}</Text>
                <Text style={t.small} numberOfLines={1}>{[task?.title, fmtTime(m.at)].filter(Boolean).join(' · ')}</Text>
              </View>
            </View>
            <Text style={[t.body, { marginTop: 10 }]} selectable>{m.text}</Text>
            <View style={st.acts}>
              <Btn kind="lime" label="Отправить" icon={<Send size={16} color={C.ink} />} onPress={() => s.handOff(m.id)} />
              <Btn label="Уже сказал сам" onPress={() => s.handOff(m.id, 'said')} />
              <View style={{ flex: 1 }} />
              <Btn label="Не надо" onPress={() => s.skipMessage(m.id)} />
            </View>
          </View>
        )
      })}
    </ScrollView>
  )
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  who: { fontFamily: F.semibold, fontSize: 15, color: C.ink },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'center' },
})
