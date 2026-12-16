// Первое знакомство: имя и с чего начать. Затем просим разрешить напоминания.
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { useStore } from '../../../src/store'
import { askPermission } from '../reminders'
import { C, F, t } from '../theme'
import { Btn } from './kit'

export function Onboarding({ top, bottom }: { top: number; bottom: number }) {
  const [name, setName] = useState('')
  const start = async (demo: boolean) => {
    const s = useStore.getState()
    if (!demo) s.clearAll()
    s.setSettings({ userName: name.trim(), onboarded: true })
    const ok = await askPermission().catch(() => false)
    useStore.getState().setSettings({ notify: ok })
  }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[st.wrap, { paddingTop: top + 40, paddingBottom: bottom + 20 }]}>
      <Svg width={72} height={72}>
        <Circle cx={36} cy={36} r={32} stroke={C.line} strokeWidth={5} fill="none" />
        <Circle cx={36} cy={36} r={32} stroke={C.lime} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${2 * Math.PI * 32 * 0.7} 999`} transform="rotate(-90 36 36)" />
      </Svg>
      <Text style={[t.h1, { fontSize: 32, marginTop: 24 }]}>Все дела{'\n'}в кольцах</Text>
      <Text style={[t.body, { color: C.ink2, marginTop: 12 }]}>Скажите дело голосом: что, кому и когда. Пока всё идёт хорошо, кольцо просто заполняется. Нужен ваш ход — появится знак: нажмите и решите.</Text>
      <View style={{ flex: 1 }} />
      <Text style={st.lbl}>Как к вам обращаться?</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Имя" placeholderTextColor={C.muted} style={st.in} autoComplete="given-name" returnKeyType="go" onSubmitEditing={() => void start(false)} />
      <Btn kind="dark" big label="Начать" onPress={() => void start(false)} style={{ marginTop: 12 }} />
      <Btn big label="Сначала посмотреть на примере" onPress={() => void start(true)} style={{ marginTop: 10 }} />
    </KeyboardAvoidingView>
  )
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 24 },
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginBottom: 8 },
  in: { borderWidth: 1.5, borderColor: C.ink, borderRadius: 18, paddingHorizontal: 16, height: 54, fontFamily: F.regular, fontSize: 17, color: C.ink },
})
