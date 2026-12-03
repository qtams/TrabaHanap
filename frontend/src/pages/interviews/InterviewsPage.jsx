import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiCalendar, FiClock, FiLoader, FiMapPin, FiPhone, FiPlus, FiSearch, FiVideo } from 'react-icons/fi'
import * as api from '../../api/interviews.js'
import { errorMessage } from '../../api/resumes.js'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import InterviewPanel from './InterviewPanel.jsx'
import { TYPES, statusOf, inZone, isPast } from './labels.js'
import Loading from '../../components/Loading.jsx'

// A. Overview; each number filters the list.
const STATS = [['total', 'Total'], ['upcoming', 'Upcoming'], ['completed', 'Completed'], ['rescheduled', 'Rescheduled'], ['cancelled', 'Cancelled']]
const MATCH = {
  total: () => true,
  upcoming: (i) => ['invited', 'confirmed'].includes(i.status) && (!i.starts_at || !isPast(i.starts_at)),
  completed: (i) => i.status === 'completed',
  rescheduled: (i) => i.rescheduled > 0,
  cancelled: (i) => i.status === 'cancelled',
}
const TYPE_ICON = { video: FiVideo, phone: FiPhone, onsite: FiMapPin, assessment: FiClock, other: FiClock }

// Needs a reply first, then what's coming (soonest first), then the past (latest first).
function order(list) {
  const rank = (i) => (i.status === 'invited' && !i.thread?.last_from_me ? 0 : ['invited', 'confirmed'].includes(i.status) && !isPast(i.starts_at) ? 1 : 2)
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? -1 : 1) * (new Date(a.starts_at ?? 8.64e15) - new Date(b.starts_at ?? 8.64e15)))
}

function Row({ i, onOpen }) {
  const [label, dot] = statusOf(i)
  const Icon = TYPE_ICON[i.type] ?? FiClock
  const free = (i.options ?? []).filter((o) => !isPast(o.starts_at))
  const past = i.status === 'completed' || i.status === 'cancelled'
  const badges = (
    <>
      <span className="inline-flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${dot}`} /> {label}</span>
      {i.thread?.draft && <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">Reply ready</span>}
      {i.rescheduled > 0 && <span className="text-amber-700 dark:text-amber-400">Rescheduled</span>}
    </>
  )
  return (
    <li>
      <button type="button" onClick={() => onOpen(i)} className={`flex w-full items-center gap-3 px-4 py-3.5 text-left sm:gap-4 sm:px-5 hover:bg-hover/60 focus-visible:bg-hover/60 focus-visible:outline-none ${past ? 'text-muted' : ''}`}>
        {/* The day, like a calendar page; "?" while no time is set. */}
        <span className={`grid w-12 shrink-0 place-items-center rounded-lg border py-1.5 ${i.status === 'invited' && !i.thread?.last_from_me ? 'border-blue-200 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30' : 'border-line'}`}>
          <span className="text-[11px] text-muted">{i.starts_at ? inZone(i.starts_at, i.timezone, 'month') : '—'}</span>
          <span className="text-[17px] leading-tight font-semibold tabular-nums">{i.starts_at ? inZone(i.starts_at, i.timezone, 'day') : '?'}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[13px] font-medium ${past ? '' : 'text-ink'}`}>{i.position || 'Interview'}</span>
          <span className="block truncate text-[12px] text-muted">{[i.company, i.interviewer && `with ${i.interviewer}`].filter(Boolean).join(' · ')}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            <Icon aria-hidden="true" className="text-[11px]" />
            {i.starts_at ? `${inZone(i.starts_at, i.timezone, 'time')} · ${TYPES[i.type]}` : free.length ? `${free.length} time${free.length > 1 ? 's' : ''} offered · pick one` : TYPES[i.type]}
            {i.calendar_event_id && <FiCalendar title="In your calendar" className="ml-1 text-emerald-600" />}
          </span>
          {/* Phones: the status sits under the details, so the title keeps the width. */}
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] sm:hidden">{badges}</span>
        </span>
        <span className="hidden shrink-0 flex-col items-end gap-1 text-[12px] sm:flex">{badges}</span>
      </button>
    </li>
  )
}

export default function InterviewsPage() {
  const [data, setData] = useState(null) // { interviews, stats, unscanned, calendar, can_send }
  const [filter, setFilter] = useState('upcoming')
  const [open, setOpen] = useState(null) // an interview, or { creating: true }
  const [scanning, setScanning] = useState(null) // { found } while reading conversations
  const [params, setParams] = useSearchParams()

  const load = useCallback(() => api.listInterviews().then(setData, (err) => { toast.error(errorMessage(err)); setData({ interviews: [], stats: {}, unscanned: 0 }) }), [])
  useEffect(() => { load() }, [load])

  // ?open=<id> opens that interview (links from elsewhere).
  useEffect(() => {
    const id = params.get('open')
    if (!id) return
    api.getInterview(id).then(setOpen, () => {})
    setParams({}, { replace: true })
  }, [params, setParams])

  // C. Interview conversations from before the scheduler: read them in batches (cheap model).
  async function scan() {
    const ok = await confirm({ title: `Find interviews in ${data.unscanned} conversations?`, text: 'The AI reads the interview emails in Gmail Assistant for dates, times and links. It costs a fraction of a cent each.', confirmText: 'Find interviews' })
    if (!ok) return
    let found = 0
    setScanning({ found })
    try {
      for (let left = data.unscanned; left > 0;) {
        const r = await api.scanInterviews()
        found += r.found
        setScanning({ found })
        if (!r.read) break
        left = r.remaining
      }
      toast.success(found ? `Found ${found} interview${found > 1 ? 's' : ''}.` : 'No interview times found in those emails.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setScanning(null)
      load()
    }
  }

  const changed = (u) => setData((d) => d && { ...d, interviews: d.interviews.some((x) => x.id === u.id) ? d.interviews.map((x) => (x.id === u.id ? u : x)) : [...d.interviews, u] })
  const close = () => { setOpen(null); load() }

  const shown = order((data?.interviews ?? []).filter(MATCH[filter]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Interview Scheduler</h2>
          <p className="mt-1 text-[13px] text-muted">Interview invitations from your Gmail, checked against your calendar. Replies are written for you and sent only when you approve.</p>
          {data && !data.calendar && (
            <p className="mt-0.5 text-[12px] text-subtle"><Link to="/integrations" className="text-ink underline underline-offset-2">Connect Google Calendar</Link> to check your free times and add interviews to it.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {data?.unscanned > 0 && (
            <button type="button" onClick={scan} disabled={!!scanning} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-70">
              {scanning ? <FiLoader className="animate-spin" /> : <FiSearch />}
              {scanning ? `Reading emails… ${scanning.found} found` : 'Find interviews in Gmail'}
              {!scanning && <span key={data.unscanned} className="drop-in -mr-1 rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white tabular-nums">{data.unscanned}</span>}
            </button>
          )}
          <button type="button" onClick={() => setOpen({ creating: true })} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85">
            <FiPlus /> Add interview
          </button>
        </div>
      </div>

      <div className="flex snap-x divide-x divide-line overflow-x-auto rounded-xl border border-line [scrollbar-width:none] sm:overflow-hidden">
        {STATS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
            className={`min-w-[104px] flex-1 shrink-0 snap-start px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink/30 ${filter === key ? 'bg-hover' : 'hover:bg-hover/60'}`}>
            <span key={data?.stats?.[key]} className="drop-in block text-[20px] leading-tight font-semibold tabular-nums">{data?.stats?.[key] ?? 0}</span>
            <span className="mt-0.5 block text-[12px] text-muted">{label}</span>
          </button>
        ))}
      </div>

      {data === null ? (
        <Loading>Loading interviews…</Loading>
      ) : shown.length ? (
        <ul key={filter} className="drop-in divide-y divide-line overflow-hidden rounded-xl border border-line">
          {shown.map((i) => <Row key={i.id} i={i} onOpen={setOpen} />)}
        </ul>
      ) : (
        <div className="drop-in rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <p className="text-[14px] font-medium">{filter === 'upcoming' ? 'No upcoming interviews' : 'Nothing here yet'}</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">
            When an employer invites you to an interview, it shows up here after Gmail Assistant reads the email. You can also add one by hand.
          </p>
        </div>
      )}

      {open && (
        <InterviewPanel
          key={open.id ?? 'new'}
          interview={open.creating ? null : open}
          calendar={!!data?.calendar}
          canSend={!!data?.can_send}
          onClose={close}
          onChanged={changed}
          onDeleted={(i) => { setData((d) => ({ ...d, interviews: d.interviews.filter((x) => x.id !== i.id) })); setOpen(null); load() }}
        />
      )}
    </div>
  )
}
