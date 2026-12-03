import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiArchive, FiChevronLeft, FiChevronRight, FiEye, FiLoader, FiMail, FiPlus, FiSearch, FiStar, FiTrash2 } from 'react-icons/fi'
import { SiGmail } from 'react-icons/si'
import * as appsApi from '../../api/applications.js'
import { errorMessage, listResumes } from '../../api/resumes.js'
import { confirm } from '../../lib/alerts.js'
import { cached, remember } from '../../lib/pageCache.js'
import { toast } from '../../lib/toast.js'
import ApplicationPanel from './ApplicationPanel.jsx'
import { METHODS, STATUSES, STATUS_OPTIONS, formatDate, gmailLink } from './labels.js'
import { timeAgo } from '../jobs/labels.js'
import Picker from './Picker.jsx'
import SourceMark from './SourceMark.jsx'
import Loading from '../../components/Loading.jsx'

// A. statistics, in pipeline order; each one filters the table.
const STATS = ['submitted', 'pending', 'under_review', 'assessment', 'interview', 'offer', 'declined', 'rejected']
const PAGE_SIZES = [10, 25, 50, 100]
const ICON_BTN = 'grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-ink/30'

// The search text, settled: updates 300 ms after typing stops.
function useDebounced(value, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return settled
}

function Stats({ counts, total, starred, filter, onFilter }) {
  const item = (key, label, n) => (
    <button
      key={key}
      type="button"
      onClick={() => onFilter(filter === key ? 'all' : key)}
      aria-pressed={filter === key}
      className={`min-w-[92px] flex-1 shrink-0 snap-start px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink/30 ${filter === key ? 'bg-hover' : 'hover:bg-hover/60'}`}
    >
      {/* key: the number drops in when it changes (e.g. starring a job) */}
      <span key={n} className={`block text-[20px] leading-tight font-semibold tabular-nums ${key === 'starred' ? 'drop-in' : ''}`}>{n}</span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[12px] whitespace-nowrap text-muted">
        {key === 'starred' ? <FiStar aria-hidden="true" className="text-[11px] text-amber-500" fill="currentColor" />
          : key !== 'all' && <span aria-hidden="true" className={`size-1.5 rounded-full ${STATUSES[key][1]}`} />}
        {label}
      </span>
    </button>
  )
  return (
    <div className="flex snap-x divide-x divide-line overflow-x-auto rounded-xl border border-line [scrollbar-width:none]">
      {item('all', 'Total', total)}
      {STATS.map((s) => item(s, STATUSES[s][0], counts[s] ?? 0))}
      {item('starred', 'Starred', starred)}
    </div>
  )
}

const dot = (cls) => <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${cls}`} />
const STATUS_CHOICES = Object.entries(STATUSES).map(([value, [label, cls]]) => ({ value, label, mark: dot(cls) }))
const SOURCE_CHOICES = [
  { value: '', label: 'All sources', mark: <span aria-hidden="true" className="size-4.5 shrink-0 rounded border border-dashed border-line" /> },
  ...Object.entries(METHODS).map(([value, label]) => ({ value, label, mark: <SourceMark method={value} /> })),
]
const SIZE_CHOICES = PAGE_SIZES.map((n) => ({ value: n, label: `${n} rows` }))

// Favourite: a star that drops in when it changes.
function Star({ on, onToggle, label }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      aria-label={on ? `Unstar ${label}` : `Star ${label}`}
      title={on ? 'Starred' : 'Star'}
      className={`grid size-7 place-items-center rounded-md hover:bg-hover focus-visible:outline-2 focus-visible:outline-ink/30 ${on ? 'text-amber-500' : 'text-subtle hover:text-muted'}`}
    >
      <FiStar key={String(on)} className="drop-in text-[15px]" fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

// Page numbers with gaps: 1 … 4 5 6 … 20.
function pageList(current, pages) {
  const near = new Set([1, pages, current - 1, current, current + 1].filter((p) => p >= 1 && p <= pages))
  const sorted = [...near].sort((a, b) => a - b)
  return sorted.flatMap((p, i) => (i && p - sorted[i - 1] > 1 ? ['gap' + p, p] : [p]))
}

function Pagination({ current, pages, total, from, to, perPage, onPage, onPerPage }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
      <div className="flex items-center gap-2 text-muted">
        <Picker value={perPage} options={SIZE_CHOICES} onChange={onPerPage} label="Rows per page" />
        <span className="tabular-nums">Showing {from}–{to} of {total}</span>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-1">
          <button type="button" onClick={() => onPage(current - 1)} disabled={current === 1} aria-label="Previous page" className={`${ICON_BTN} disabled:opacity-30`}><FiChevronLeft /></button>
          {pageList(current, pages).map((p) => typeof p === 'string'
            ? <span key={p} aria-hidden="true" className="w-6 text-center text-subtle">…</span>
            : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === current ? 'page' : undefined}
                className={`h-8 min-w-8 rounded-md px-2 tabular-nums focus-visible:outline-2 focus-visible:outline-ink/30 ${p === current ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:bg-hover hover:text-ink'}`}
              >
                {p}
              </button>
            ))}
          <button type="button" onClick={() => onPage(current + 1)} disabled={current === pages} aria-label="Next page" className={`${ICON_BTN} disabled:opacity-30`}><FiChevronRight /></button>
        </nav>
      )}
    </div>
  )
}

export default function ApplicationsPage() {
  const [list, setList] = useState(() => cached('applications:false')) // { applications, counts, archived_count }
  const [archived, setArchived] = useState(false)
  const [filter, setFilter] = useState('all') // status
  const [sources, setSources] = useState([]) // methods to show (empty: all): jobstreet, indeed, remotive, …
  const [query, setQuery] = useState('')
  const search = useDebounced(query)
  const [perPage, setPerPage] = useState(25)
  // The page belongs to the current filters: any change of them goes back to page 1.
  const filters = [filter, sources.join(','), search, archived, perPage].join('|')
  const [paging, setPaging] = useState({ filters, page: 1 })
  const page = paging.filters === filters ? paging.page : 1
  const setPage = (p) => setPaging({ filters, page: p })
  const [resumes, setResumes] = useState([])
  const [open, setOpen] = useState(null) // { app } | { creating: true }
  const [sync, setSync] = useState(null) // { done, total } while reading emails
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(() => appsApi.listApplications({ archived }).then(remember(`applications:${archived}`)).then(setList, (err) => { toast.error(errorMessage(err)); setList({ applications: [], counts: {}, archived_count: 0 }) }), [archived])
  useEffect(() => { load() }, [load])
  useEffect(() => { listResumes().then((r) => setResumes(r.filter((x) => x.data || x.file_name)), () => {}) }, [])

  // New job emails in Gmail not read yet (free to count): the number on Sync Gmail.
  const [pending, setPending] = useState(0)
  const countPending = useCallback(() => appsApi.syncStatus().then((s) => setPending(s.pending), () => setPending(0)), [])
  useEffect(() => { countPending() }, [countPending])

  // From the bell: ?open=<id> opens that application.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    const id = params.get('open')
    if (!id) return
    appsApi.getApplication(id).then((app) => setOpen({ app }), () => {})
    setParams({}, { replace: true })
  }, [params, setParams])

  async function openApp(app) {
    try {
      const full = await appsApi.getApplication(app.id) // opening marks it seen
      setOpen({ app: full })
      setList((l) => l && { ...l, applications: l.applications.map((x) => (x.id === app.id ? { ...x, seen_at: full.seen_at } : x)) })
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function act(app, fn, done) {
    setBusyId(app.id)
    try {
      await fn()
      if (done) toast.success(done)
      await load()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const changeStatus = (app, status) => act(app, () => appsApi.updateApplication(app.id, { status }), `Status changed to ${STATUS_OPTIONS[status]}.`)
  // Flips right away; the save happens in the background.
  async function toggleStar(app) {
    const starred = !app.starred
    setList((l) => ({ ...l, applications: l.applications.map((x) => (x.id === app.id ? { ...x, starred } : x)) }))
    try {
      await appsApi.updateApplication(app.id, { starred })
    } catch (err) {
      toast.error(errorMessage(err))
      load()
    }
  }
  const toggleArchive = (app) => act(app, () => appsApi.updateApplication(app.id, { archived: !app.archived_at }), app.archived_at ? 'Moved back to applications.' : 'Archived.')
  async function remove(app) {
    const ok = await confirm({ title: 'Delete this application?', text: `${app.position} at ${app.company}, with its timeline, notes and documents. This can’t be undone.`, confirmText: 'Delete', tone: 'danger' })
    if (ok) act(app, () => appsApi.deleteApplication(app.id), 'Application deleted.')
  }

  // Gmail: count the new job emails (free), ask, then read them in batches with the AI.
  async function syncGmail() {
    let status
    try {
      setSync({ done: 0, total: 0 })
      status = await appsApi.syncStatus()
    } catch (err) {
      setSync(null)
      return toast.error(errorMessage(err))
    }
    if (!status.pending) {
      setSync(null)
      return toast.info('No new job emails since the last sync.')
    }
    const ok = await confirm({
      title: `Read ${status.pending} new job ${status.pending === 1 ? 'email' : 'emails'}?`,
      text: 'From JobStreet, Indeed and employers. Each email is read once by the AI (a few seconds each); emails already read are never read again. Job alerts and “job closed” emails are skipped.',
      confirmText: 'Read emails',
    })
    if (!ok) return setSync(null)

    let done = 0
    let created = 0
    let updated = 0
    try {
      for (;;) {
        setSync({ done, total: status.pending })
        const res = await appsApi.syncGmail()
        done += res.read
        created += res.created
        updated += res.updated
        await load() // the table fills in as it goes
        if (!res.remaining || !res.read) break
      }
      toast.success(`Gmail synced: ${created} new, ${updated} updated ${created + updated === 1 ? 'application' : 'applications'}.`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSync(null)
      countPending()
    }
  }

  const changed = (app) => {
    setOpen((o) => (o ? { app } : o))
    load()
  }

  const q = search.trim().toLowerCase()
  const shown = (list?.applications ?? []).filter((a) =>
    (filter === 'all' || a.status === filter || (filter === 'starred' && a.starred)) && (!sources.length || sources.includes(a.method)) && (!q || `${a.company} ${a.position} ${a.location ?? ''}`.toLowerCase().includes(q)))
  const pages = Math.max(1, Math.ceil(shown.length / perPage))
  const current = Math.min(page, pages)
  const rows = shown.slice((current - 1) * perPage, current * perPage)
  const total = Object.values(list?.counts ?? {}).reduce((s, n) => s + n, 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Applications</h2>
          <p className="mt-1 text-[13px] text-muted">Every job you applied for. Applications and replies from JobStreet, Indeed and employers come in from your Gmail.</p>
          {list?.gmail?.last_synced_at && (
            <p className="mt-0.5 text-[12px] text-subtle">New emails are read automatically every hour. Last synced {timeAgo(list.gmail.last_synced_at)}.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={syncGmail} disabled={!!sync} title={pending ? `${pending} new job emails in Gmail` : 'Check Gmail for new job emails'}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-70">
            {sync ? <FiLoader className="animate-spin" /> : <SiGmail className="text-[#EA4335]" />}
            {sync ? (sync.total ? `Reading emails ${Math.min(sync.done + 1, sync.total)} of ${sync.total}…` : 'Checking Gmail…') : 'Sync Gmail'}
            {!sync && pending > 0 && <span key={pending} className="drop-in -mr-1 rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white tabular-nums">{pending}</span>}
          </button>
          <button type="button" onClick={() => setOpen({ creating: true })} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85">
            <FiPlus /> Add application
          </button>
        </div>
      </div>

      {!archived && <Stats counts={list?.counts ?? {}} total={total} starred={(list?.applications ?? []).filter((a) => a.starred).length} filter={filter} onFilter={setFilter} />}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-xs">
          <span className="sr-only">Search applications</span>
          <FiSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px] text-subtle" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search company, position or place" className="w-full rounded-md border border-line bg-surface py-1.5 pr-3 pl-8 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
        </label>
        <Picker multiple value={sources} options={SOURCE_CHOICES} onChange={setSources} label="Sources" />
        <button type="button" onClick={() => { setArchived(!archived); setFilter('all') }} className="ml-auto text-[13px] text-muted underline-offset-4 hover:text-ink hover:underline">
          {archived ? 'Back to applications' : `Archived (${list?.archived_count ?? 0})`}
        </button>
      </div>

      {/* B. The table */}
      {list === null ? (
        <Loading>Loading applications…</Loading>
      ) : rows.length ? (
        <div className="space-y-3">
          {/* Phones: one row per application; tap opens it (archive, delete, Gmail are in the panel). */}
          <ul key={`m-${filter}-${sources.join()}-${archived}-${current}`} className="drop-in divide-y divide-line rounded-xl border border-line lg:hidden">
            {rows.map((a) => (
              <li key={a.id} className={`flex items-start gap-1 py-3 pr-3 pl-1.5 ${a.seen_at ? '' : 'bg-red-50/50 dark:bg-red-950/20'}`}>
                <Star on={a.starred} onToggle={() => toggleStar(a)} label={`${a.position} at ${a.company}`} />
                <button type="button" onClick={() => openApp(a)} className="min-w-0 flex-1 pt-1 text-left">
                  <span className="flex items-center gap-2 text-[13px] font-medium">
                    {!a.seen_at && <span className="shrink-0 rounded bg-red-600 px-1.5 py-px text-[10px] font-semibold text-white">New</span>}
                    <span className="truncate">{a.company}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted">{a.position}</span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-subtle">
                    <SourceMark method={a.method} /> {formatDate(a.applied_at) ?? 'No date'}
                  </span>
                </button>
                <div className="shrink-0 pt-0.5">
                  <Picker compact value={a.status} options={STATUS_CHOICES} onChange={(s) => changeStatus(a, s)} disabled={busyId === a.id} label={`Status of ${a.position} at ${a.company}`} />
                </div>
              </li>
            ))}
          </ul>
          <div key={`${filter}-${sources.join()}-${archived}-${current}`} className="drop-in hidden overflow-x-auto rounded-xl border border-line lg:block">
            <table className="w-full min-w-[1200px] text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted">
                <tr>
                  <th className="w-10 py-2.5 pl-3 font-normal"><span className="sr-only">Starred</span></th>
                  <th className="min-w-56 px-3 py-2.5 font-normal">Company</th>
                  <th className="min-w-64 px-3 py-2.5 font-normal">Position</th>
                  <th className="min-w-48 px-3 py-2.5 font-normal">Location</th>
                  <th className="min-w-40 px-3 py-2.5 font-normal">Salary</th>
                  <th className="px-3 py-2.5 font-normal">Applied</th>
                  <th className="px-3 py-2.5 font-normal">Source</th>
                  <th className="px-3 py-2.5 font-normal">Status</th>
                  <th className="px-3 py-2.5 text-right font-normal">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((a) => (
                  <tr key={a.id} onClick={() => openApp(a)} className={`cursor-pointer hover:bg-hover/60 ${a.seen_at ? "" : "bg-red-50/50 dark:bg-red-950/20"}`}>
                    <td className="py-2.5 pl-3" onClick={(e) => e.stopPropagation()}>
                      <Star on={a.starred} onToggle={() => toggleStar(a)} label={`${a.position} at ${a.company}`} />
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      {/* New from Gmail, not opened yet: red, so it stands out. */}
                      {!a.seen_at && <span className="mr-2 inline-block rounded bg-red-600 px-1.5 py-px align-[1px] text-[10px] font-semibold text-white">New</span>}
                      {a.company}
                    </td>
                    <td className="max-w-80 px-3 py-2.5">
                      {a.posting_url ? (
                        <a href={a.posting_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="Open the job details" className="underline decoration-line underline-offset-4 hover:decoration-ink">
                          {a.position}
                        </a>
                      ) : a.position}
                    </td>
                    <td className="max-w-56 px-3 py-2.5 text-muted">{a.location || '—'}</td>
                    <td className="max-w-48 px-3 py-2.5 text-muted">{a.salary_text || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted">{formatDate(a.applied_at) ?? '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 text-muted"><SourceMark method={a.method} /> {METHODS[a.method] ?? 'Other'}</span>
                    </td>
                    <td className="px-2 py-1.5">
                      <Picker compact value={a.status} options={STATUS_CHOICES} onChange={(s) => changeStatus(a, s)} disabled={busyId === a.id} label={`Status of ${a.position} at ${a.company}`} />
                    </td>
                    <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-0.5">
                        <button type="button" onClick={() => openApp(a)} title="View and edit" aria-label={`View ${a.position} at ${a.company}`} className={ICON_BTN}><FiEye /></button>
                        {a.email_id ? (
                          <a href={gmailLink(a.email_id)} target="_blank" rel="noreferrer" title="Open the email in Gmail" aria-label="Open the email in Gmail" className={ICON_BTN}><FiMail /></a>
                        ) : (
                          <span title="Added by hand: no email" className={`${ICON_BTN} cursor-default opacity-30 hover:bg-transparent`}><FiMail /></span>
                        )}
                        <button type="button" onClick={() => toggleArchive(a)} disabled={busyId === a.id} title={a.archived_at ? 'Unarchive' : 'Archive'} aria-label={a.archived_at ? 'Unarchive' : 'Archive'} className={ICON_BTN}><FiArchive /></button>
                        <button type="button" onClick={() => remove(a)} disabled={busyId === a.id} title="Delete" aria-label="Delete" className={`${ICON_BTN} hover:text-red-700 dark:hover:text-red-400`}><FiTrash2 /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            current={current}
            pages={pages}
            total={shown.length}
            from={(current - 1) * perPage + 1}
            to={Math.min(current * perPage, shown.length)}
            perPage={perPage}
            onPage={setPage}
            onPerPage={setPerPage}
          />
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line px-4 py-12 text-center text-[13px] text-muted">
          {list.applications.length ? 'No applications match these filters.' : archived ? 'No archived applications.' : (
            <>
              <p>No applications yet.</p>
              <p className="mt-1">Press <b className="font-medium text-ink">Sync Gmail</b> to bring in your applications, or add one yourself. Gmail not connected? <Link to="/integrations" className="underline underline-offset-2 hover:text-ink">Connect it in Integrations</Link>.</p>
            </>
          )}
        </div>
      )}

      {open && (
        <ApplicationPanel
          key={open.app?.id ?? 'new'}
          app={open.app ?? null}
          resumes={resumes}
          onClose={() => setOpen(null)}
          onChanged={changed}
          onDeleted={() => { setOpen(null); load() }}
        />
      )}
    </div>
  )
}
