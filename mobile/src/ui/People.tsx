// Люди: родные, друзья, сотрудники. Добавить одной строкой: имя, кем приходится и как писать.
import { Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useStore } from '../../../src/store'
import type { Channel, Person } from '../../../src/types'
import { C, F, t } from '../theme'
import { Avatar, Btn, Chip, Sheet } from './kit'

const CH: [Channel, string][] = [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['email', 'Почта']]

export function People({ top, bottom }: { top: number; bottom: number }) {
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const [edit, setEdit] = useState<Person | 'new' | null>(null)
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24, paddingHorizontal: 20 }}>
        <View style={st.top}>
          <Text style={t.h1}>Люди</Text>
          <Pressable style={st.add} onPress={() => setEdit('new')} accessibilityLabel="Добавить человека"><Plus size={20} color={C.ink} /></Pressable>
        </View>
        <Text style={[t.small, { marginBottom: 12 }]}>Кому вы поручаете дела. Ассистент готовит им сообщения в WhatsApp или Telegram, а вы отправляете одним нажатием.</Text>
        {people.length === 0 && <Btn kind="dark" big label="Добавить первого человека" onPress={() => setEdit('new')} />}
        {people.map((p) => {
          const n = tasks.filter((x) => x.assigneeId === p.id && x.status !== 'done').length
          return (
            <Pressable key={p.id} style={st.row} onPress={() => setEdit(p)}>
              <Avatar name={p.name} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={st.name}>{p.name}</Text>
                <Text style={t.small}>{[p.role, n ? `${n} в работе` : ''].filter(Boolean).join(' · ')}</Text>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>
      <PersonSheet value={edit} onClose={() => setEdit(null)} />
    </View>
  )
}

function PersonSheet({ value, onClose }: { value: Person | 'new' | null; onClose: () => void }) {
  const p = value && value !== 'new' ? value : null
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [contact, setContact] = useState('')
  const [channel, setChannel] = useState<Channel>('whatsapp')
  const [seen, setSeen] = useState<typeof value>(null)
  if (value !== seen) {
    setSeen(value)
    setName(p?.name ?? ''); setRole(p?.role ?? ''); setContact(p?.contact ?? ''); setChannel(p?.channel === 'app' ? 'whatsapp' : p?.channel ?? 'whatsapp')
  }
  const save = () => {
    if (!name.trim()) return
    const s = useStore.getState()
    const patch = { name: name.trim(), role: role.trim(), contact: contact.trim() || undefined, channel }
    if (p) s.updatePerson(p.id, patch)
    else s.addPerson(patch)
    onClose()
  }
  return (
    <Sheet open={!!value} onClose={onClose}>
      <Text style={[t.h2, { marginBottom: 14 }]}>{p ? p.name : 'Новый человек'}</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Имя" placeholderTextColor={C.muted} style={st.in} autoFocus={!p} />
      <TextInput value={role} onChangeText={setRole} placeholder="Кем приходится: жена, сын, бухгалтер" placeholderTextColor={C.muted} style={st.in} />
      <Text style={st.lbl}>Куда писать</Text>
      <View style={st.chips}>{CH.map(([id, label]) => <Chip key={id} label={label} on={channel === id} onPress={() => setChannel(id)} />)}</View>
      <TextInput value={contact} onChangeText={setContact} placeholder={channel === 'email' ? 'Почта' : channel === 'telegram' ? '@ник или телефон' : 'Телефон с кодом страны'}
        placeholderTextColor={C.muted} style={st.in} keyboardType={channel === 'email' ? 'email-address' : channel === 'whatsapp' ? 'phone-pad' : 'default'} autoCapitalize="none" />
      <Btn kind="dark" big label="Сохранить" onPress={save} disabled={!name.trim()} style={{ marginTop: 12 }} />
      {p && <Btn big label="Удалить" onPress={() => { useStore.getState().deletePerson(p.id); onClose() }} style={{ marginTop: 10 }} />}
    </Sheet>
  )
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  add: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  name: { fontFamily: F.semibold, fontSize: 16, color: C.ink },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 14, height: 50, fontFamily: F.regular, fontSize: 16, color: C.ink, marginBottom: 10 },
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
})
