import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiArchive, FiEdit3, FiInbox, FiLoader, FiSearch, FiTrash2 } from 'react-icons/fi'
import { SiGmail } from 'react-icons/si'
import * as assistantApi from '../../api/assistant.js'
import { errorMessage } from '../../api/resumes.js'
import { confirm } from '../../lib/alerts.js'
import { cached, remember } from '../../lib/pageCache.js'
import { toast } from '../../lib/toast.js'
import { timeAgo } from '../jobs/labels.js'
import { CATEGORIES, shortDate } from './labels.js'
import ComposePanel from './ComposePanel.jsx'
import DraftsView from './DraftsView.jsx'
import ThreadPanel from './ThreadPanel.jsx'
import Loading from '../../components/Loading.jsx'

// A. Connection line: which Gmail, and whether replies can be sent from here.
function Connection({ gmail }) {
  if (!gmail) {
    return <p className="text-[13px] text-muted">Gmail isn’t connected. <Link to="/integrations" className="text-ink underline underline-offset-2">Connect it in Integrations</Link> to see your conversations with employers.</p>
  }
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
      <span className="inline-flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${gmail.status === 'connected' ? 'bg-online' : 'bg-amber-500'}`} /> {gmail.email}</span>
      {gmail.synced_at && <span>Read {timeAgo(gmail.synced_at)}, then every hour</span>}
      {!gmail.can_send && <Link to="/integrations" className="text-amber-700 underline underline-offset-2 dark:text-amber-400">Reconnect Gmail to send replies from here</Link>}
    </p>
  )
}

const ROW_ACTION = 'grid size-8 place-items-center rounded-md bg-surface text-muted shadow-sm ring-1 ring-line hover:text-ink focus-visible:outline-2 focus-visible:outline-ink/30'

// B. One conversation: needs-reply bar on the left edge, who, subject, the AI's summary, and when.
// Archive / delete appear on hover (always on touch screens), over the date column.
function Row({ t, archived, onOpen, onArchive, onDelete }) {
  const [catLabel, dot] = CATEGORIES[t.category] ?? CATEGORIES.other
  const unseen = !t.seen_at // their new message, not opened yet
  return (
    <li className="group relative">
      <div className="absolute top-1/2 right-4 z-10 hidden -translate-y-1/2 gap-1 transition-opacity sm:flex sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 motion-reduce:transition-none">
        <button type="button" onClick={() => onArchive(t)} title={archived ? 'Move to inbox' : 'Archive'} aria-label={`${archived ? 'Move to inbox' : 'Archive'}: ${t.subject}`} className={ROW_ACTION}>
          {archived ? <FiInbox /> : <FiArchive />}
        </button>
        <button type="button" onClick={() => onDelete(t)} title="Delete" aria-label={`Delete: ${t.subject}`} className={`${ROW_ACTION} hover:text-red-700 dark:hover:text-red-400`}>
          <FiTrash2 />
        </button>
      </div>
      <button type="button" onClick={() => onOpen(t)} className={`relative grid w-full grid-cols-[1fr_auto] gap-x-3 px-4 py-3.5 text-left sm:gap-x-4 sm:px-5 hover:bg-hover/60 focus-visible:bg-hover/60 focus-visible:outline-none ${unseen ? 'bg-blue-50/40 dark:bg-blue-950/15' : ''}`}>
        {t.needs_reply && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-blue-600" />}
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            {unseen ? <span className="size-2 shrink-0 rounded-full bg-blue-600" title="New" aria-label="New" /> : <span className={`size-1.5 shrink-0 rounded-full ${dot}`} title={catLabel} aria-hidden="true" />}
            <span className={`truncate text-[13px] ${unseen ? 'font-semibold text-ink' : 'font-medium'}`}>{t.sender_name || t.sender_email || t.company}</span>
            {t.company && t.sender_name && <span className="truncate text-[12px] text-muted">{t.company}</span>}
          </span>
          <span className={`mt-0.5 block truncate text-[13px] ${unseen ? 'font-medium' : ''}`}>{t.subject}</span>
          <span className="mt-0.5 block truncate text-[12px] text-muted">
            {t.last_from_me && <span className="text-ink/70">You replied: </span>}{t.summary}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1 text-[12px] transition-opacity sm:group-focus-within:opacity-0 sm:group-hover:opacity-0 motion-reduce:transition-none">
          <span className={unseen ? 'font-medium text-ink' : 'text-muted'}>{shortDate(t.last_message_at)}</span>
          {t.needs_reply ? <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">Reply</span>
            : t.last_from_me ? <span className="rounded bg-hover px-1.5 py-0.5 text-muted">Sent</span>
            : unseen ? <span className="rounded bg-blue-600 px-1.5 py-0.5 font-medium text-white">New</span> : null}
          {t.deadline && <span className="text-amber-700 dark:text-amber-400">by {t.deadline}</span>}
        </span>
      </button>
    </li>
  )
}

export default function AssistantPage() {
  const [inbox, setInbox] = useState(() => cached('inbox:false')) // { threads, counts, needs_reply, gmail }
  const [category, setCategory] = useState('all')
  const [onlyReply, setOnlyReply] = useState(false)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(null)
  const [sync, setSync] = useState(null) // { done, total }
  const [composing, setComposing] = useState(false)

  const [params, setParams] = useSearchParams()
  const [view, setView] = useState(params.get('view') === 'drafts' ? 'drafts' : 'inbox') // inbox | drafts | archived
  const archived = view === 'archived'
  const [pending, setPending] = useState(0) // new emails in Gmail not read yet (free to count)
  const countPending = useCallback(() => assistantApi.syncStatus().then((s) => setPending(s.pending), () => setPending(0)), [])
  useEffect(() => { countPending() }, [countPending])

  // From the bell: ?thread=<id> opens that conversation.
  useEffect(() => {
    const id = params.get('thread')
    if (!id) return
    assistantApi.getThread(id).then(setOpen, () => {})
    setParams({}, { replace: true })
  }, [params, setParams])
  const switchView = (v) => {
    if (v === view) return
    if ((v === 'archived') !== archived) setInbox(null) // the list changes: reload it
    setView(v)
    setOnlyReply(false)
  }
  const load = useCallback(() => assistantApi.getInbox({ archived }).then(remember(`inbox:${archived}`)).then(setInbox, (err) => { toast.error(errorMessage(err)); setInbox({ threads: [], counts: {}, needs_reply: 0, archived_count: 0, gmail: null }) }), [archived])
  useEffect(() => { load() }, [load])

  // Archive / delete: gone from the list at once, with Undo in the toast (no "are you sure" dialogs).
  async function move(t, change, undoChange, message) {
    setInbox((i) => ({ ...i, threads: i.threads.filter((x) => x.id !== t.id) }))
    setOpen((o) => (o?.id === t.id ? null : o))
    try {
      await assistantApi.updateThread(t.id, change)
      load()
      toast(({ closeToast }) => (
        <span className="flex items-center justify-between gap-4 text-[13px]">
          {message}
          <button type="button" className="font-medium underline underline-offset-2"
            onClick={async () => { closeToast(); await assistantApi.updateThread(t.id, undoChange).catch(() => {}); load() }}>
            Undo
          </button>
        </span>
      ), { autoClose: 6000 })
    } catch (err) {
      toast.error(errorMessage(err))
      load()
    }
  }
  const archive = (t) => (archived
    ? move(t, { archived: false }, { archived: true }, 'Moved to inbox.')
    : move(t, { archived: true }, { archived: false }, 'Archived. It comes back if they reply.'))
  const remove = (t) => move(t, { deleted: true }, { deleted: false }, 'Deleted from TrabaHanap (still in Gmail).')

  async function openThread(t) {
    try {
      const full = await assistantApi.getThread(t.id) // opening marks it seen
      setOpen(full)
      setInbox((i) => i && { ...i, threads: i.threads.map((x) => (x.id === t.id ? { ...x, seen_at: full.seen_at } : x)) })
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  // Free count first, ask, then read in batches (the AI reads each new message once).
  async function syncNow() {
    let status
    try {
      setSync({ done: 0, total: 0 })
      status = await assistantApi.syncStatus()
    } catch (err) {
      setSync(null)
      return toast.error(errorMessage(err))
    }
    if (!status.pending) {
      setSync(null)
      return toast.info('No new messages from employers.')
    }
    const ok = await confirm({
      title: `Read ${status.pending} ${status.pending === 1 ? 'conversation' : 'conversations'}?`,
      text: 'The AI reads each new message once, and writes reply drafts for the ones that need an answer. Nothing is sent without you.',
      confirmText: 'Read emails',
    })
    if (!ok) return setSync(null)
    let done = 0
    let interviews = 0
    try {
      for (;;) {
        setSync({ done, total: status.pending })
        const res = await assistantApi.syncInbox()
        done += res.read
        interviews += res.interviews ?? 0
        await load()
        if (!res.remaining || !res.read) break
      }
      toast.success(interviews ? `Inbox up to date. ${interviews} interview${interviews > 1 ? 's' : ''} added to Interview Scheduler and Calendar.` : 'Inbox up to date.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSync(null)
      countPending()
    }
  }

  const changed = (t) => setInbox((i) => i && { ...i, threads: i.threads.map((x) => (x.id === t.id ? { ...x, ...t } : x)), needs_reply: i.threads.filter((x) => (x.id === t.id ? t.needs_reply : x.needs_reply)).length })

  const q = query.trim().toLowerCase()
  const threads = (inbox?.threads ?? []).filter((t) => (category === 'all' || t.category === category) && (!onlyReply || t.needs_reply)
    && (!q || `${t.sender_name} ${t.company} ${t.position} ${t.subject}`.toLowerCase().includes(q)))
  const total = Object.values(inbox?.counts ?? {}).reduce((s, n) => s + n, 0)
  const tab = (key, label, n) => (
    <button key={key} type="button" onClick={() => setCategory(key)} aria-pressed={category === key}
      className={`-mb-px shrink-0 border-b-2 pb-2.5 text-[13px] whitespace-nowrap ${category === key ? 'border-ink font-medium' : 'border-transparent text-muted hover:text-ink'}`}>
      {label} <span className="tabular-nums text-subtle">{n}</span>
    </button>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">Gmail Assistant</h2>
          <p className="text-[13px] text-muted">Your conversations with employers and recruiters. The AI reads them, flags what needs your reply and writes a draft for you to approve.</p>
          {inbox && <Connection gmail={inbox.gmail} />}
        </div>
        {inbox?.gmail && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={syncNow} disabled={!!sync} title={pending ? `${pending} new in Gmail` : 'Check Gmail for new messages'}
              className="relative inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-70">
              {sync ? <FiLoader className="animate-spin" /> : <SiGmail className="text-[#EA4335]" />}
              {sync ? (sync.total ? `Reading ${Math.min(sync.done + 1, sync.total)} of ${sync.total}…` : 'Checking Gmail…') : 'Sync Gmail'}
              {!sync && pending > 0 && (
                <span key={pending} className="drop-in -mr-1 rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white tabular-nums">{pending}</span>
              )}
            </button>
            <button type="button" onClick={() => setComposing(true)} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85">
              <FiEdit3 /> New email
            </button>
          </div>
        )}
      </div>

      {/* Views: the inbox, replies waiting for approval, and archived conversations. */}
      <div role="tablist" aria-label="View" className="inline-flex rounded-lg border border-line p-0.5 text-[13px]">
        {[['inbox', 'Inbox', inbox?.needs_reply], ['drafts', 'Drafts to approve', inbox?.drafts_count], ['archived', 'Archived', inbox?.archived_count]].map(([key, label, n]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => switchView(key)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${view === key ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:text-ink'}`}>
            {label}
            {n > 0 && <span className={`rounded px-1.5 text-[11px] tabular-nums ${view === key ? 'bg-on-ink/20' : key === 'drafts' ? 'bg-blue-600 text-white' : 'bg-hover'}`}>{n}</span>}
          </button>
        ))}
      </div>

      {view === 'drafts' ? (
        <DraftsView canSend={!!inbox?.gmail?.can_send} onOpen={openThread} onChanged={load} />
      ) : (<>
      <nav className="flex gap-5 overflow-x-auto border-b border-line" aria-label="Categories">
        {tab('all', 'All emails', total)}
        {Object.entries(CATEGORIES).map(([k, [label]]) => tab(k, label, inbox?.counts?.[k] ?? 0))}
      </nav>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-xs">
          <span className="sr-only">Search conversations</span>
          <FiSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px] text-subtle" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, company or subject" className="w-full rounded-md border border-line bg-surface py-1.5 pr-3 pl-8 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
        </label>
        {!archived && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={onlyReply} onChange={(e) => setOnlyReply(e.target.checked)} className="size-4 accent-current" />
            Only ones that need my reply
          </label>
        )}
      </div>
      {archived && <p className="-mt-3 text-[12px] text-muted">Archived conversations come back to the inbox when the employer writes again.</p>}

      {inbox === null ? (
        <Loading>Loading conversations…</Loading>
      ) : threads.length ? (
        <ul key={`${category}-${onlyReply}-${archived}`} className="drop-in divide-y divide-line overflow-hidden rounded-xl border border-line">
          {threads.map((t) => <Row key={t.id} t={t} archived={archived} onOpen={openThread} onArchive={archive} onDelete={remove} />)}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-4 py-12 text-center text-[13px] text-muted">
          {archived ? 'Nothing archived.' : inbox.threads.length ? 'No conversations here.' : inbox.gmail ? 'No conversations yet. Press “Check for new emails” to read your Gmail.' : 'Connect Gmail to get started.'}
        </p>
      )}
      </>)}

      {composing && <ComposePanel canSend={!!inbox?.gmail?.can_send} onClose={() => setComposing(false)} onSent={() => { setComposing(false); load() }} />}
      {open && <ThreadPanel key={open.id} thread={open} archived={archived} onArchive={archive} onDelete={remove} canSend={!!inbox?.gmail?.can_send} onClose={() => setOpen(null)} onChanged={changed} />}
    </div>
  )
}
