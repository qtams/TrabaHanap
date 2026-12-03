export const STATUSES = {
  invited: ['Needs a reply', 'bg-blue-600'],
  confirmed: ['Confirmed', 'bg-emerald-600'],
  completed: ['Completed', 'bg-zinc-400'],
  cancelled: ['Cancelled', 'bg-red-500'],
}

export const TYPES = { video: 'Video call', phone: 'Phone call', onsite: 'In person', assessment: 'Assessment', other: 'Other' }

export const TIMEZONES = ['Asia/Manila', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Dubai', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC']

// A time shown in the interview's own time zone. part: 'date' | 'time' | 'full' | 'day' | 'month'.
export function inZone(iso, tz = 'Asia/Manila', part = 'full') {
  if (!iso) return ''
  const opts = {
    date: { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
    time: { hour: 'numeric', minute: '2-digit' },
    full: { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
    day: { day: 'numeric' },
    month: { month: 'short' },
  }[part]
  return new Date(iso).toLocaleString('en-PH', { ...opts, timeZone: tz })
}

// For <input type="datetime-local">: "2026-11-20T14:00" in the interview's time zone.
export function localInput(iso, tz = 'Asia/Manila') {
  if (!iso) return ''
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

export const isPast = (iso) => iso && new Date(iso) < new Date()

// Label and dot for an interview. An invitation I've already answered is waiting on them, not on me.
export function statusOf(i) {
  if (i.status === 'invited' && i.thread?.last_from_me) return ['Awaiting their answer', 'bg-amber-500']
  return STATUSES[i.status]
}
