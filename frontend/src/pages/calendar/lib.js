// Event kinds: label and colour (the 2px stripe and the light tint behind each event).
export const KINDS = {
  interview: ['Job interview', '#2563eb'],
  hr_interview: ['HR interview', '#0d9488'],
  assessment: ['Technical assessment', '#7c3aed'],
  recruiter_meeting: ['Recruiter meeting', '#db2777'],
  follow_up: ['Follow-up reminder', '#d97706'],
  deadline: ['Application deadline', '#dc2626'],
  personal: ['Personal', '#059669'],
  google: ['Google Calendar', '#a3a3a3'],
}

export const REMINDERS = [['', 'No reminder'], ['0', 'When it starts'], ['10', '10 minutes before'], ['30', '30 minutes before'], ['60', '1 hour before'], ['1440', '1 day before']]

export const HOUR = 48 // px per hour in week and day views

// ---- Dates (the browser's local time) ----
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
export const startOfWeek = (d) => addDays(startOfDay(d), -d.getDay()) // weeks start on Sunday
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const timeKey = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
export const fromKeys = (day, time = '00:00') => new Date(`${day}T${time}:00`)

export const fmt = (d, opts) => d.toLocaleString('en-PH', opts)
export const timeLabel = (d) => fmt(d, { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined }).replace(':00', '').replace(' ', '').toLowerCase()

// The days a view shows, and its title.
export function range(view, cursor) {
  if (view === 'month') {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const from = startOfWeek(first)
    return { from, to: addDays(from, 42), title: fmt(cursor, { month: 'long', year: 'numeric' }) }
  }
  if (view === 'week') {
    const from = startOfWeek(cursor)
    const to = addDays(from, 7)
    const last = addDays(to, -1)
    const title = from.getMonth() === last.getMonth()
      ? `${fmt(from, { month: 'long' })} ${from.getDate()}–${last.getDate()}, ${last.getFullYear()}`
      : `${fmt(from, { month: 'short', day: 'numeric' })} – ${fmt(last, { month: 'short', day: 'numeric', year: 'numeric' })}`
    return { from, to, title }
  }
  if (view === 'day') {
    const from = startOfDay(cursor)
    return { from, to: addDays(from, 1), title: fmt(from, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) }
  }
  const from = startOfDay(cursor) // agenda: the next 30 days
  return { from, to: addDays(from, 30), title: `${fmt(from, { month: 'short', day: 'numeric' })} – ${fmt(addDays(from, 29), { month: 'short', day: 'numeric', year: 'numeric' })}` }
}

// Move the cursor one view forward (1) or back (-1).
export function step(view, cursor, dir) {
  if (view === 'month') return new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1)
  return addDays(cursor, dir * ({ week: 7, day: 1, agenda: 30 }[view]))
}

// Events with Date objects. All-day events end at the start of the day after their last day.
export function prepare(events) {
  return events.map((e) => {
    const start = new Date(e.starts_at)
    let end = new Date(e.ends_at)
    if (e.all_day && end - startOfDay(end) !== 0) end = addDays(startOfDay(end), 1) // own all-day events end at 23:59:59
    return { ...e, start, end }
  })
}

// Does the event fall on this day?
export const onDay = (e, day) => e.start < addDays(day, 1) && e.end > day

// C/D. Clashes: timed, busy events that overlap. { id: [titles it clashes with] }
export function clashes(events) {
  const timed = events.filter((e) => !e.all_day && e.busy !== false && e.status !== 'completed').sort((a, b) => a.start - b.start)
  const out = {}
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j].start < timed[i].end; j++) {
      ;(out[timed[i].id] ??= []).push(timed[j].title)
      ;(out[timed[j].id] ??= []).push(timed[i].title)
    }
  }
  return out
}

// Week / day columns: side-by-side lanes for overlapping events. Adds col and cols to each.
export function lanes(events) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end)
  const out = []
  let group = []
  let groupEnd = 0
  const flush = () => {
    const ends = []
    for (const e of group) {
      let col = ends.findIndex((end) => end <= e.start)
      if (col === -1) col = ends.length
      ends[col] = e.end
      out.push({ ...e, col })
    }
    const cols = ends.length
    for (let k = out.length - group.length; k < out.length; k++) out[k].cols = cols
    group = []
  }
  for (const e of sorted) {
    if (group.length && e.start >= groupEnd) flush()
    group.push(e)
    groupEnd = Math.max(groupEnd, +e.end)
  }
  if (group.length) flush()
  return out
}
