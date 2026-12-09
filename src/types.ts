export type Face = 'work' | 'home'
export type Channel = 'whatsapp' | 'telegram' | 'app' | 'email'
export type Autonomy = 0 | 1 | 2
export type Recur = 'daily' | 'weekdays' | 'weekly' | 'monthly' | null
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done'

export interface TaskHistory {
  at: string
  text: string
}

export interface Task {
  id: string
  title: string
  notes?: string
  face: Face
  status: TaskStatus
  priority: 1 | 2 | 3 // 1 — высокий
  due?: string // ISO
  hasTime?: boolean
  durationMin?: number
  assigneeId?: string | null // null/undefined — я сам
  goalId?: string
  recur?: Recur
  createdAt: string
  doneAt?: string
  source: 'manual' | 'ai' | 'messenger' | 'inbox'
  needsDecision?: string // текст вопроса к руководителю
  aiDone?: boolean // выполнено ассистентом самостоятельно
  checkNote?: string // результат проверки ИИ
  proposedDue?: string // исполнитель просит перенести
  history: TaskHistory[]
}

export interface Person {
  id: string
  name: string
  role: string
  face: Face
  channel: Channel
  contact?: string
  autonomy: Autonomy
  facts: string[] // CRM-память
  birthday?: string // MM-DD
  promises: string[] // что я обещал этому человеку
  color: string
}

export interface Message {
  id: string
  personId: string
  at: string
  from: 'me' | 'them' | 'assistant'
  text: string
  taskId?: string
}

export interface Txn {
  id: string
  face: Face
  type: 'expense' | 'income'
  amount: number
  category: string
  note: string
  at: string
}

export interface Goal {
  id: string
  face: Face
  title: string
  deadline?: string
  why?: string
}

export interface CalEvent {
  id: string
  face: Face
  title: string
  start: string
  end: string
  withIds?: string[]
}

export interface InboxItem {
  id: string
  at: string
  source: 'email' | 'whatsapp' | 'telegram' | 'voice' | 'note'
  from: string
  text: string
  processed?: boolean
}

export interface Settings {
  userName: string
  assistantName: string
  currency: string
  aiAutonomy: Autonomy
  workStart: number // час
  workEnd: number
  onboarded: boolean
}

export interface AiAction {
  id: string
  at: string
  face: Face
  text: string
}
