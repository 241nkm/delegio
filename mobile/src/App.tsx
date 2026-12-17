// Корень приложения: шрифты, экраны, листы, фоновая работа ассистента и напоминания.
import { Onest_400Regular, Onest_500Medium, Onest_600SemiBold, Onest_700Bold, useFonts } from '@expo-google-fonts/onest'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useState } from 'react'
import { AppState, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { watchGlyphs } from '../../src/ai/brain/draw'
import { watchTasks } from '../../src/ai/brain/enhance'
import { prepareDue } from '../../src/ai/brain/enhance'
import { outboxOf } from '../../src/core/channels'
import { initials } from '../../src/lib/format'
import { useStore } from '../../src/store'
import { startServerSync, syncNow } from '../../src/core/server'
import { watchReminders } from './reminders'
import { C } from './theme'
import { DealChat } from './ui/DealChat'
import { Flow } from './ui/Flow'
import { Home } from './ui/Home'
import { Toast } from './ui/kit'
import { Me } from './ui/Me'
import { Nav, type Tab } from './ui/Nav'
import { NewSheet } from './ui/NewSheet'
import { Onboarding } from './ui/Onboarding'
import { Outbox } from './ui/Outbox'
import { People } from './ui/People'
import { TaskSheet, type Target } from './ui/TaskSheet'

let started = false

function Main() {
  const ins = useSafeAreaInsets()
  const onboarded = useStore((s) => s.settings.onboarded)
  const userName = useStore((s) => s.settings.userName)
  const messages = useStore((s) => s.messages)
  const people = useStore((s) => s.people)
  const [tab, setTab] = useState<Tab>('home')
  const [input, setInput] = useState<null | 'voice' | 'text'>(null)
  const [target, setTarget] = useState<Target>(null)
  const [map, setMap] = useState<string | null>(null)
  const outbox = useMemo(() => outboxOf(messages, people).length, [messages, people])

  // Фоновая работа ассистента: напоминания исполнителям, шаги плана, ответы бота, подготовка по ключу ИИ
  useEffect(() => {
    // Связь с родными и командой через сервер: поручения, ответы, общий чат шага, ИИ в фоне
    if (!started) { started = true; watchTasks(); watchGlyphs(); startServerSync() }
    const app = AppState.addEventListener('change', (st) => { if (st === 'active') void syncNow() })
    const a = useStore.getState
    const beat = () => { a().tick(); void a().pollBot(); prepareDue() }
    beat()
    const id = setInterval(beat, 5000)
    const stop = watchReminders((x) => { setTab('home'); setTarget(x) })
    return () => { clearInterval(id); stop(); app.remove() }
  }, [])

  if (!onboarded) return <Onboarding top={ins.top} bottom={ins.bottom} onDone={(next) => { if (next === 'login') setTab('me'); else setTimeout(() => setInput(next), 350) }} />
  const pad = { top: ins.top, bottom: ins.bottom + 90 }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {tab === 'home' && <Home {...pad} onNew={() => setInput('text')} onPowers={() => setTab('me')} onOpen={(r) => setTarget(r.goalId && !r.taskId ? { goalId: r.goalId } : r.goalId ? { goalId: r.goalId } : r)} />}
      {tab === 'people' && <People {...pad} />}
      {tab === 'outbox' && <Outbox {...pad} />}
      {tab === 'me' && <Me {...pad} />}
      <Nav tab={tab} onTab={setTab} onMic={() => setInput('voice')} onNew={() => setInput('text')} bottom={ins.bottom} outbox={outbox} initial={userName ? initials(userName) : 'Я'} />
      <Toast bottom={ins.bottom + 96} />
      <NewSheet open={!!input} voice={input === 'voice'} onClose={() => setInput(null)} onMap={(raw) => setTimeout(() => setMap(raw), 400)} />
      <TaskSheet target={target} onClose={() => setTarget(null)} onOpen={(x) => { setTarget(null); setTimeout(() => setTarget(x), 350) }} />
      <DealChat onOpenTask={(id) => setTarget({ taskId: id })} />
      <Flow raw={map} onPowers={() => { setMap(null); setTab('me') }} onClose={() => setMap(null)} onDone={(goalId) => { setMap(null); setTimeout(() => setTarget({ goalId }), 400) }} />
    </View>
  )
}

export default function App() {
  const [fonts] = useFonts({ Onest_400Regular, Onest_500Medium, Onest_600SemiBold, Onest_700Bold })
  if (!fonts) return <View style={{ flex: 1, backgroundColor: C.bg }} />
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Main />
    </SafeAreaProvider>
  )
}
