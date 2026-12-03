import { useEffect, useRef, useState } from 'react'
import { FiAlertTriangle, FiMapPin, FiVideo } from 'react-icons/fi'
import { HOUR, KINDS, addDays, dayKey, fmt, lanes, onDay, sameDay, startOfDay, timeLabel } from './lib.js'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// One event, tinted by its kind. Google's own events are hollow; clashes get a red ring.
function chipClass(e, clash) {
  return `cal-chip ${e.source === 'google' ? 'is-google' : ''} ${e.tentative ? 'is-tentative' : ''} ${clash ? 'is-clash' : ''} ${e.status === 'completed' ? 'is-done' : ''}`
}
const color = (e) => ({ '--c': KINDS[e.kind]?.[1] ?? KINDS.personal[1] })

// The current time, updated every minute (for the red "now" line).
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

// A. Month: six weeks; up to three events a day, then "+N more" (opens that day).
export function MonthView({ from, cursor, events, clash, onOpen, onNew, onDay: openDay }) {
  const today = useNow()
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i))
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="grid grid-cols-7 border-b border-line text-[12px] text-muted">
        {WEEKDAYS.map((d) => <div key={d} className="px-2.5 py-2">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 grid-rows-6">
        {days.map((day, i) => {
          const list = events.filter((e) => onDay(e, day)).sort((a, b) => b.all_day - a.all_day || a.start - b.start)
          const other = day.getMonth() !== cursor.getMonth()
          const isToday = sameDay(day, today)
          return (
            // Clicking the empty part of a day adds an event on it.
            <div key={dayKey(day)} onClick={(ev) => ev.target === ev.currentTarget && onNew(day)}
              className={`min-h-[112px] cursor-default p-1.5 ${i % 7 ? 'border-l border-line' : ''} ${i >= 7 ? 'border-t border-line' : ''} ${other ? 'bg-hover/40' : ''}`}>
              <button type="button" onClick={() => openDay(day)} aria-label={fmt(day, { weekday: 'long', month: 'long', day: 'numeric' })}
                className={`mb-1 grid size-6 place-items-center rounded-full text-[12px] tabular-nums ${isToday ? 'bg-red-600 font-semibold text-white' : other ? 'text-subtle hover:bg-hover' : 'hover:bg-hover'}`}>
                {day.getDate()}
              </button>
              <div className="space-y-0.5">
                {list.slice(0, 3).map((e) => (
                  <button key={e.id} type="button" onClick={() => onOpen(e)} style={color(e)} title={e.title}
                    className={`${chipClass(e, clash[e.id])} flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[11px] leading-4`}>
                    {!e.all_day && <span className="shrink-0 text-muted tabular-nums">{timeLabel(e.start)}</span>}
                    <span className="truncate">{e.title}</span>
                  </button>
                ))}
                {list.length > 3 && (
                  <button type="button" onClick={() => openDay(day)} className="px-1.5 text-[11px] text-muted hover:text-ink">+{list.length - 3} more</button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// A. Week and day: an hour grid with all-day events on top; empty time adds an event there.
export function TimeGrid({ days, events, clash, onOpen, onNew }) {
  const now = useNow()
  const scroller = useRef(null)
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 7 * HOUR }, []) // open at 7 AM
  const allDay = (day) => events.filter((e) => e.all_day && onDay(e, day))
  const hasAllDay = days.some((d) => allDay(d).length)
  const cols = { gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }

  function newAt(day, ev) {
    const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top
    const minutes = Math.min(23 * 60 + 30, Math.floor(y / HOUR * 2) * 30)
    onNew(day, minutes)
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="grid border-b border-line" style={cols}>
        <div />
        {days.map((d) => {
          const isToday = sameDay(d, now)
          return (
            <div key={dayKey(d)} className="border-l border-line px-2 py-2">
              <span className="block text-[12px] text-muted">{fmt(d, { weekday: 'short' })}</span>
              <span className={`mt-0.5 grid size-7 place-items-center rounded-full text-[15px] font-semibold tabular-nums ${isToday ? 'bg-red-600 text-white' : ''}`}>{d.getDate()}</span>
            </div>
          )
        })}
      </div>
      {hasAllDay && (
        <div className="grid border-b border-line" style={cols}>
          <div className="px-2 py-1.5 text-right text-[11px] text-subtle">All day</div>
          {days.map((d) => (
            <div key={dayKey(d)} className="space-y-0.5 border-l border-line p-1">
              {allDay(d).map((e) => (
                <button key={e.id} type="button" onClick={() => onOpen(e)} style={color(e)} className={`${chipClass(e)} block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px]`}>{e.title}</button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div ref={scroller} className="max-h-[calc(100vh-300px)] min-h-[420px] overflow-y-auto">
        <div className="relative grid" style={{ ...cols, height: 24 * HOUR }}>
          <div className="relative">
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-subtle tabular-nums" style={{ top: (h + 1) * HOUR }}>
                {timeLabel(new Date(2000, 0, 1, h + 1))}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const timed = lanes(events.filter((e) => !e.all_day && onDay(e, day)))
            const isToday = sameDay(day, now)
            return (
              <div key={dayKey(day)} onClick={(ev) => ev.target === ev.currentTarget && newAt(day, ev)} className="relative border-l border-line"
                style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR - 1}px, var(--color-line) ${HOUR - 1}px ${HOUR}px)` }}>
                {timed.map((e) => {
                  const top = Math.max(0, (e.start - startOfDay(day)) / 3_600_000) * HOUR
                  const bottom = Math.min(24, (e.end - startOfDay(day)) / 3_600_000) * HOUR
                  const height = Math.max(20, bottom - top - 2)
                  return (
                    <button key={e.id} type="button" onClick={() => onOpen(e)} style={{ ...color(e), top: top + 1, height, left: `calc(${(e.col / e.cols) * 100}% + 2px)`, width: `calc(${100 / e.cols}% - 4px)` }}
                      className={`${chipClass(e, clash[e.id])} absolute overflow-hidden rounded-md px-1.5 py-1 text-left text-[11px] leading-tight`}>
                      <span className="flex items-center gap-1 font-medium">
                        {clash[e.id] && <FiAlertTriangle className="shrink-0 text-red-600" aria-label="Clashes with another event" />}
                        <span className="truncate">{e.title}</span>
                      </span>
                      {height > 32 && <span className="block truncate text-muted tabular-nums">{timeLabel(e.start)} – {timeLabel(e.end)}</span>}
                      {height > 50 && e.company && e.source !== 'google' && <span className="block truncate text-muted">{[e.position, e.company].filter(Boolean).join(', ')}</span>}
                    </button>
                  )
                })}
                {isToday && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-red-600" style={{ top: ((now - startOfDay(now)) / 3_600_000) * HOUR }}>
                    <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-red-600" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// A. Agenda: the next 30 days as a list, grouped by day; empty days are left out.
export function AgendaView({ from, events, clash, onOpen }) {
  const today = useNow()
  const days = Array.from({ length: 30 }, (_, i) => addDays(from, i))
    .map((day) => ({ day, list: events.filter((e) => onDay(e, day)).sort((a, b) => b.all_day - a.all_day || a.start - b.start) }))
    .filter((d) => d.list.length)
  if (!days.length) {
    return <p className="rounded-xl border border-dashed border-line px-6 py-12 text-center text-[13px] text-muted">Nothing in the next 30 days. Add an event, or confirm an interview in Interview Scheduler.</p>
  }
  return (
    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
      {days.map(({ day, list }) => (
        <section key={dayKey(day)} className="grid grid-cols-[72px_1fr] sm:grid-cols-[120px_1fr]">
          <div className="px-4 py-3">
            <span className={`block text-[22px] leading-none font-semibold tabular-nums ${sameDay(day, today) ? 'text-red-600' : ''}`}>{day.getDate()}</span>
            <span className="mt-1 block text-[12px] text-muted">{fmt(day, { weekday: 'short', month: 'short' })}</span>
          </div>
          <ul className="divide-y divide-line border-l border-line">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => onOpen(e)} className="grid w-full items-start gap-0.5 px-4 py-2.5 sm:grid-cols-[92px_1fr] sm:gap-3 text-left hover:bg-hover/60">
                  <span className="text-[12px] text-muted tabular-nums">{e.all_day ? 'All day' : `${timeLabel(e.start)} – ${timeLabel(e.end)}`}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${e.source === 'google' ? 'border border-subtle' : ''}`} style={e.source === 'google' ? undefined : { background: KINDS[e.kind]?.[1] }} />
                      <span className={`truncate text-[13px] font-medium ${e.status === 'completed' ? 'text-muted' : ''}`}>{e.title}</span>
                      {clash[e.id] && <span className="shrink-0 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">Clash</span>}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12px] text-muted">
                      <span>{KINDS[e.kind]?.[0]}</span>
                      {e.position && <span className="truncate">{e.position}</span>}
                      {e.meeting_link && <span className="inline-flex items-center gap-1"><FiVideo className="text-[11px]" /> Online</span>}
                      {e.location && <span className="inline-flex min-w-0 items-center gap-1"><FiMapPin className="shrink-0 text-[11px]" /> <span className="truncate">{e.location}</span></span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
