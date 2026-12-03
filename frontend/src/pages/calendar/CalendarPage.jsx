import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiChevronLeft, FiChevronRight, FiLoader, FiPlus } from 'react-icons/fi'
import * as calendarApi from '../../api/calendar.js'
import { errorMessage } from '../../api/resumes.js'
import { toast } from '../../lib/toast.js'
import EventPanel from './EventPanel.jsx'
import { KINDS, addDays, clashes, prepare, range, startOfDay, step } from './lib.js'
import { AgendaView, MonthView, TimeGrid } from './Views.jsx'
import Loading from '../../components/Loading.jsx'

const VIEWS = [['month', 'Month', 'm'], ['week', 'Week', 'w'], ['day', 'Day', 'd'], ['agenda', 'Agenda', 'a']]

// The last view used, per browser (a convenience; falls back to month, or agenda on phones).
const firstView = () => (window.matchMedia('(max-width: 639px)').matches ? 'agenda' : 'month')

function savedView() {
  try {
    return VIEWS.some(([v]) => v === localStorage.getItem('calendar.view')) ? localStorage.getItem('calendar.view') : firstView()
  } catch {
    return firstView()
  }
}

export default function CalendarPage() {
  const [view, setViewState] = useState(savedView)
  const [cursor, setCursor] = useState(() => startOfDay(new Date()))
  const [feed, setFeed] = useState(null) // { events, google, key }
  const [hidden, setHidden] = useState([]) // kinds switched off in the legend
  const [open, setOpen] = useState(null) // { event } | { at: { day, minutes } }

  const { from, to, title } = range(view, cursor)
  const key = `${from.toISOString()}|${to.toISOString()}`

  const setView = useCallback((v) => {
    setViewState(v)
    try { localStorage.setItem('calendar.view', v) } catch { /* private mode: not remembered */ }
  }, [])

  const load = useCallback(() => calendarApi.getCalendar(from, to).then(
    (r) => setFeed({ ...r, key }),
    (err) => { toast.error(errorMessage(err)); setFeed({ events: [], google: null, key }) },
  ), [key]) // eslint-disable-line react-hooks/exhaustive-deps -- from / to are derived from key
  useEffect(() => { load() }, [load])

  // Keyboard: ← → move, T today, M W D A switch views (not while typing or with a panel open).
  useEffect(() => {
    const onKey = (e) => {
      if (open || e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test(e.target.tagName)) return
      if (e.key === 'ArrowLeft') setCursor((c) => step(view, c, -1))
      else if (e.key === 'ArrowRight') setCursor((c) => step(view, c, 1))
      else if (e.key.toLowerCase() === 't') setCursor(startOfDay(new Date()))
      else {
        const v = VIEWS.find(([, , k]) => k === e.key.toLowerCase())
        if (v) setView(v[0])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, view, setView])

  const all = useMemo(() => prepare(feed?.events ?? []), [feed])
  const clash = useMemo(() => clashes(all), [all])
  const events = all.filter((e) => !hidden.includes(e.kind))
  const kindsHere = Object.keys(KINDS).filter((k) => all.some((e) => e.kind === k))
  const loading = feed?.key !== key
  const google = feed?.google

  const views = { onOpen: (e) => setOpen({ event: e }), clash }
  const newAt = (day, minutes) => setOpen({ at: { day, minutes } })
  const openDay = (day) => { setCursor(day); setView('day') }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Calendar</h2>
          <p className="mt-1 text-[13px] text-muted">
            {google
              ? <>Your interviews and career events, with {google.name || google.email} from Google Calendar.</>
              : <>Your interviews and career events. <Link to="/integrations" className="text-ink underline underline-offset-2">Connect Google Calendar</Link> to see your other events and spot clashes.</>}
          </p>
          {google?.error && <p className="mt-0.5 text-[12px] text-amber-700 dark:text-amber-400">Google Calendar couldn’t be read: {google.error} Showing TrabaHanap events only.</p>}
        </div>
        <button type="button" onClick={() => newAt(view === 'day' ? cursor : startOfDay(new Date()))} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85">
          <FiPlus /> New event
        </button>
      </div>

      {/* Toolbar: where you are, and how you look at it. */}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setCursor(startOfDay(new Date()))} title="Today (T)" className="rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover">Today</button>
        <div className="flex">
          <button type="button" onClick={() => setCursor((c) => step(view, c, -1))} aria-label="Previous" title="Previous (←)" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"><FiChevronLeft /></button>
          <button type="button" onClick={() => setCursor((c) => step(view, c, 1))} aria-label="Next" title="Next (→)" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"><FiChevronRight /></button>
        </div>
        <h3 key={title} className="drop-in text-[17px] font-semibold tracking-tight tabular-nums" aria-live="polite">{title}</h3>
        {loading && feed && <FiLoader className="animate-spin text-muted" aria-label="Loading" />}
        <div role="tablist" aria-label="View" className="ml-auto inline-flex rounded-lg border border-line p-0.5">
          {VIEWS.map(([v, label, k]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} title={`${label} (${k.toUpperCase()})`}
              className={`rounded-md px-3 py-1 text-[13px] ${view === v ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:text-ink'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* B. Legend: what each colour is; click to hide or show that kind. */}
      {kindsHere.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {kindsHere.map((k) => {
            const off = hidden.includes(k)
            return (
              <button key={k} type="button" aria-pressed={!off} onClick={() => setHidden((h) => (off ? h.filter((x) => x !== k) : [...h, k]))}
                className={`inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[12px] ${off ? 'text-subtle line-through' : 'hover:bg-hover'}`}>
                <span aria-hidden="true" className={`size-2 rounded-full ${k === 'google' ? 'border border-subtle' : ''}`} style={k === 'google' ? undefined : { background: KINDS[k][1] }} />
                {KINDS[k][0]}
              </button>
            )
          })}
          {Object.keys(clash).length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-[12px] font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {Object.keys(clash).length} events clash
            </span>
          )}
        </div>
      )}

      {feed === null ? (
        <Loading>Loading calendar…</Loading>
      ) : (
        <div key={`${view}-${title}`} className="drop-in">
          {view === 'month' && <MonthView {...views} from={from} cursor={cursor} events={events} onNew={(day) => newAt(day)} onDay={openDay} />}
          {view === 'week' && <TimeGrid {...views} days={Array.from({ length: 7 }, (_, i) => addDays(from, i))} events={events} onNew={newAt} />}
          {view === 'day' && <TimeGrid {...views} days={[from]} events={events} onNew={newAt} />}
          {view === 'agenda' && <AgendaView {...views} from={from} events={events} />}
        </div>
      )}

      {open && (
        <EventPanel
          key={open.event?.id ?? 'new'}
          event={open.event ?? null}
          at={open.at}
          clashWith={open.event ? clash[open.event.id] : null}
          google={google}
          onClose={() => setOpen(null)}
          onSaved={() => { setOpen(null); load() }}
          onDeleted={() => { setOpen(null); load() }}
        />
      )}
    </div>
  )
}
