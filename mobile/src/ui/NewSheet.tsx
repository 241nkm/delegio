// Новое дело: одна строка (голос или текст) → «Понял так» → Сам / Поручить / Разложить на карту → срок → записать.
import { ArrowRight, Calendar, Map, Mic, Square, User } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { addDays } from '../../../src/ai/dates'
import { parsePhrase, splitTimes, type ParseResult } from '../../../src/ai/parser'
import { senseOf } from '../../../src/ai/sense'
import { groupHit, membersOf } from '../../../src/core/groups'
import { PLACE_NEAR } from '../../../src/core/place'
import { fmtDate, fmtDue, fmtMoney, plural } from '../../../src/lib/format'
import { useStore, type State } from '../../../src/store'
import { C, F } from '../theme'
import { useVoice } from '../voice'
import { Avatar, Btn, Chip, Sheet } from './kit'

type Mode = 'self' | 'assign' | 'map'

function describe(r: ParseResult, s: State): { kind: string; text: string } {
  const name = (id?: string) => s.people.find((p) => p.id === id)?.name ?? ''
  switch (r.kind) {
    case 'plan': return { kind: 'Проект', text: 'задам пару вопросов и соберу карту' }
    case 'task': {
      const when = r.recur && r.times?.length ? `каждый день в ${r.times.join(', ')}` : r.due ? fmtDue(r.due.toISOString(), r.hasTime) : r.place ? `напомню ${PLACE_NEAR[r.place]}` : 'без срока'
      return { kind: r.assigneeId ? 'Поручение' : 'Дело', text: [r.assigneeId ? `поручу: ${name(r.assigneeId)}` : 'вам', when].join(' · ') }
    }
    case 'expense':
    case 'income': return { kind: r.kind === 'expense' ? 'Расход' : 'Доход', text: `${fmtMoney(r.amount, s.settings.currency)} · ${r.category.toLowerCase()}` }
    case 'memo': return { kind: 'Запомню срок', text: `${r.memo.title}, до ${fmtDate(r.memo.until.toISOString())}` }
    case 'person': return { kind: 'Новый человек', text: `${r.draft.name}, ${r.draft.role}` }
    case 'event': return { kind: 'В календарь', text: fmtDue(r.start.toISOString(), true) }
    case 'fact': return { kind: 'Запомню о человеке', text: name(r.personId) }
    case 'promise': return { kind: 'Обещание', text: name(r.personId) }
  }
}

export function NewSheet({ open, voice, onClose, onMap }: { open: boolean; voice: boolean; onClose: () => void; onMap: (raw: string) => void }) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode | null>(null)
  const [who, setWho] = useState<string[]>([])
  const [days, setDays] = useState<number | null | undefined>(undefined) // undefined — не выбрано, null — без срока
  const input = useRef<React.ComponentRef<typeof TextInput>>(null)
  const state = useStore()
  const v = useVoice((said) => setText(said))

  useEffect(() => {
    if (!open) return
    setText(''); setMode(null); setWho([]); setDays(undefined)
    if (voice) void v.start()
    else setTimeout(() => input.current?.focus(), 350)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const raw = text.trim()
  const r = useMemo(() => (raw.length < 3 ? null : parsePhrase(raw, { people: state.people, spaces: state.spaces, spaceId: state.ui.spaceId })), [raw, state.people, state.spaces, state.ui.spaceId])
  const title = r?.kind === 'task' || r?.kind === 'plan' ? r.title : ''
  const sense = useMemo(() => (title ? senseOf(title, { people: state.people, tasks: state.tasks, spaceId: state.ui.spaceId }) : null), [title, state.people, state.tasks, state.ui.spaceId])
  const grp = useMemo(() => groupHit(text, state.groups), [text, state.groups])
  const said = r ? describe(r, state) : null
  const isTask = r?.kind === 'task' && !grp
  const project = r?.kind === 'plan' || sense?.scale === 'project'
  const rec: Mode = project ? 'map' : sense?.fit.length && sense.delegate ? 'assign' : 'self'
  const chosen: Mode = mode ?? (r?.kind === 'task' && r.assigneeId ? 'assign' : rec)

  const close = () => { v.stop(); onClose() }

  const submit = () => {
    if (!raw) return
    v.stop()
    const s = useStore.getState()
    if (grp) { s.sendToGroup(grp.group.id, grp.rest); onClose(); return }
    if (r && (chosen === 'map' && (isTask || r.kind === 'plan'))) { onClose(); onMap(raw); return }
    const base = parsePhrase(raw, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId })
    const list: ParseResult[] = []
    if (base.kind === 'task') {
      const due = base.due ?? (days != null ? (() => { const d = addDays(new Date(), days); d.setHours(0, 0, 0, 0); return d })() : undefined)
      const people = chosen === 'assign' ? (who.length ? who : base.assigneeId ? [base.assigneeId] : []) : []
      if (people.length > 1) for (const id of people) list.push(...splitTimes({ ...base, due, assigneeId: id }))
      else list.push(...splitTimes({ ...base, due, assigneeId: chosen === 'self' ? undefined : people[0] }))
    } else list.push(base)
    for (const x of list) s.apply(x, raw)
    onClose()
  }

  const mic = (
    <Pressable onPress={() => (v.listening ? v.stop() : void v.start())} style={[st.mic, v.listening && { backgroundColor: C.ink }]} accessibilityLabel={v.listening ? 'Остановить запись' : 'Сказать голосом'}>
      {v.listening ? <Square size={16} color={C.lime} fill={C.lime} /> : <Mic size={20} color={C.ink} />}
    </Pressable>
  )

  return (
    <Sheet open={open} onClose={close}>
      <View style={st.input}>
        <TextInput
          ref={input} value={text} onChangeText={setText} placeholder={v.listening ? 'Слушаю…' : 'Что сделать, кому и когда?'} placeholderTextColor={C.muted}
          multiline style={st.inputT} returnKeyType="done" blurOnSubmit onSubmitEditing={submit}
        />
        {mic}
      </View>
      {!!v.error && <Text style={st.err}>{v.error}</Text>}

      {grp && (
        <Text style={st.und}>Всей группе «{grp.group.name}»: {membersOf(grp.group, state.people).length} {plural(membersOf(grp.group, state.people).length, ['человек', 'человека', 'человек'])}</Text>
      )}
      {said && !grp && (
        <View style={st.undRow}>
          <View style={st.kind}><Text style={st.kindT}>{said.kind}</Text></View>
          <Text style={st.und} numberOfLines={2}>{said.text}</Text>
        </View>
      )}

      {(isTask || r?.kind === 'plan') && (
        <>
          <Text style={st.lbl}>{sense?.note ?? (sense?.scale === 'quick' ? 'Быстрое дело' : 'Как поступим?')}</Text>
          <View style={{ gap: 10 }}>
            {isTask && (
              <Opt icon={<User size={20} color={C.ink} />} title="Сделаю сам" hint="Напомню вовремя, отмечу прогресс" on={chosen === 'self'} rec={rec === 'self'} onPress={() => setMode('self')} />
            )}
            {isTask && (
              <Opt icon={<ArrowRight size={20} color={C.ink} />} title="Поручить" hint={sense?.fit[0] ? `Подходит: ${sense.fit[0].person.name}. ${sense.fit[0].why}` : 'Одному или нескольким: каждому своё сообщение'} on={chosen === 'assign'} rec={rec === 'assign'} onPress={() => setMode('assign')} />
            )}
            <Opt icon={<Map size={20} color={C.ink} />} title="Разложить на карту" hint="Этапы со сроками: каждый этап сам или поручить" on={chosen === 'map'} rec={rec === 'map'} onPress={() => setMode('map')} />
          </View>

          {chosen === 'assign' && isTask && (
            <View style={{ marginTop: 12 }}>
              {state.people.length === 0 && <Text style={st.note}>В «Людях» пока никого. Добавьте человека, и ассистент подготовит ему сообщение.</Text>}
              {state.people.map((p) => {
                const on = who.includes(p.id) || (!who.length && r?.kind === 'task' && r.assigneeId === p.id)
                return (
                  <Pressable key={p.id} style={st.pp} onPress={() => setWho((w) => (on ? w.filter((x) => x !== p.id) : [...w.filter((x) => x !== (r?.kind === 'task' ? r.assigneeId : '')), p.id]))}>
                    <Avatar name={p.name} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={st.ppN}>{p.name}</Text>
                      <Text style={st.ppR}>{p.role}</Text>
                    </View>
                    <View style={[st.sel, on && st.selOn]} />
                  </Pressable>
                )
              })}
            </View>
          )}

          {isTask && chosen !== 'map' && r?.kind === 'task' && !r.due && !r.place && sense?.deadline && (
            <>
              <Text style={st.lbl}>Срок</Text>
              <View style={st.chips}>
                {sense.when.map((w) => (
                  <Chip key={w.label} label={w.label} on={days === w.days} onPress={() => setDays(days === w.days ? undefined : w.days)} icon={days === w.days ? <Calendar size={16} color={C.lime} /> : undefined} />
                ))}
                <Chip label="Без срока" on={days === null} onPress={() => setDays(days === null ? undefined : null)} />
              </View>
            </>
          )}
        </>
      )}

      <Btn big kind="dark" label={chosen === 'map' && (isTask || r?.kind === 'plan') ? 'Разложить' : 'Записать'} onPress={submit} disabled={!raw} style={{ marginTop: 18 }} />
    </Sheet>
  )
}

function Opt({ icon, title, hint, on, rec, onPress }: { icon: React.ReactNode; title: string; hint: string; on: boolean; rec: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[st.opt, on && st.optOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <View style={[st.oi, on && { backgroundColor: C.lime }]}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={st.optT}>{title}</Text>
        <Text style={st.optH} numberOfLines={2}>{hint}</Text>
      </View>
      {rec && <View style={st.tag}><Text style={st.tagT}>совет</Text></View>}
    </Pressable>
  )
}

const st = StyleSheet.create({
  input: { borderWidth: 1.5, borderColor: C.ink, borderRadius: 20, paddingLeft: 16, paddingRight: 8, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputT: { flex: 1, fontFamily: F.regular, fontSize: 17, lineHeight: 23, color: C.ink, minHeight: 44, paddingTop: 10, paddingBottom: 10 },
  mic: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  err: { fontFamily: F.regular, fontSize: 13, color: C.ink2, marginTop: 8 },
  undRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  kind: { backgroundColor: C.soft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  kindT: { fontFamily: F.semibold, fontSize: 13, color: C.ink },
  und: { flex: 1, fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 2 },
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 16, marginBottom: 8 },
  opt: { borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 14, flexDirection: 'row', gap: 12, alignItems: 'center' },
  optOn: { borderWidth: 1.5, borderColor: C.ink },
  oi: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  optT: { fontFamily: F.semibold, fontSize: 16, color: C.ink },
  optH: { fontFamily: F.regular, fontSize: 13, lineHeight: 17, color: C.muted, marginTop: 2 },
  tag: { alignSelf: 'flex-start', backgroundColor: C.ink, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  tagT: { fontFamily: F.semibold, fontSize: 11, color: C.lime },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  note: { fontFamily: F.regular, fontSize: 13, lineHeight: 18, color: C.muted },
  pp: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  ppN: { fontFamily: F.semibold, fontSize: 15, color: C.ink },
  ppR: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  sel: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: '#D2D2D7' },
  selOn: { backgroundColor: C.ink, borderColor: C.ink },
})
