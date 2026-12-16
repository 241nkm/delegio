// Напоминания на телефоне: локальные уведомления приходят, даже когда приложение закрыто.
// Своё дело со временем — в срок; поручение — когда исполнитель прислал «готово» (знак появится в кольце);
// память о сроках — утром в первый день напоминания. iOS держит до 64 запланированных, берём 60 ближайших.
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { useStore, type State } from '../../src/store'

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export async function askPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false
  const cur = await Notifications.getPermissionsAsync()
  if (cur.granted) return true
  const r = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })
  return r.granted
}

interface Plan { id: string; at: number; title: string; body: string; data: Record<string, string> }

function plans(s: State, now = Date.now()): Plan[] {
  const out: Plan[] = []
  for (const t of s.tasks) {
    if (t.status === 'done' || !t.due || t.assigneeId || t.by === 'assistant') continue
    const due = new Date(t.due)
    const at = t.hasTime ? due.getTime() : new Date(due.getFullYear(), due.getMonth(), due.getDate(), s.settings.workStart ?? 9, 0).getTime()
    if (at > now) out.push({ id: 't:' + t.id, at, title: t.title, body: t.hasTime ? 'Пора' : 'Срок сегодня', data: { taskId: t.id } })
  }
  for (const m of s.memos) {
    const until = new Date(m.until)
    const start = new Date(until.getTime() - m.leadDays * 864e5)
    const at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 10, 0).getTime()
    if (at > now) out.push({ id: 'm:' + m.id, at, title: m.title, body: `Срок через ${m.leadDays} дн. Пора продлить`, data: { memoId: m.id } })
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 60)
}

let last = ''
let timer: ReturnType<typeof setTimeout> | null = null

async function sync() {
  const s = useStore.getState()
  if (!s.settings.notify) { if (last) { await Notifications.cancelAllScheduledNotificationsAsync(); last = '' } return }
  const list = plans(s)
  const key = JSON.stringify(list.map((p) => [p.id, p.at, p.title]))
  if (key === last) return
  last = key
  await Notifications.cancelAllScheduledNotificationsAsync()
  for (const p of list) {
    await Notifications.scheduleNotificationAsync({
      identifier: p.id,
      content: { title: p.title, body: p.body, data: p.data, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(p.at) },
    })
  }
}

/** Следит за делами и держит расписание уведомлений в порядке. */
export function watchReminders(onOpen: (target: { taskId?: string; memoId?: string }) => void): () => void {
  if (Platform.OS === 'web') return () => {}
  const kick = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void sync().catch(() => {}) }, 1500) }
  kick()
  const unsub = useStore.subscribe((st, prev) => { if (st.tasks !== prev.tasks || st.memos !== prev.memos || st.settings !== prev.settings) kick() })
  const sub = Notifications.addNotificationResponseReceivedListener((r) => onOpen(r.notification.request.content.data as { taskId?: string; memoId?: string }))
  return () => { unsub(); sub.remove() }
}
