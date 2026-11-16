import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { enterItems } from '../lib/entrance.js'
import { FiArrowUpRight, FiBriefcase, FiCalendar, FiCheck, FiEdit3, FiLoader, FiMail, FiMapPin, FiVideo } from 'react-icons/fi'
import api from '../api/client.js'
import { BarList, Columns, Funnel } from './analytics/Charts.jsx'
import SourceMark from './applications/SourceMark.jsx'
import { METHODS, STATUSES } from './applications/labels.js'
import { KINDS } from './calendar/lib.js'
import { inZone } from './interviews/labels.js'
import { timeAgo } from './jobs/labels.js'

// Things waiting on the user, in the order the server sends them (most urgent first).
const ATTENTION = {
  invites: [FiCalendar, (n) => `${n} interview invitation${n > 1 ? 's' : ''} to answer`, 'Pick a time and send the reply', 'bg-blue-600'],
  drafts: [FiEdit3, (n) => `${n} ${n > 1 ? 'replies' : 'reply'} ready to approve`, 'Written by AI, sent only when you approve', 'bg-blue-600'],
  needs_reply: [FiMail, (n) => `${n} employer${n > 1 ? 's' : ''} waiting for your reply`, 'Open Gmail Assistant', 'bg-amber-500'],
  new_apps: [FiBriefcase, (n) => `${n} new application update${n > 1 ? 's' : ''}`, 'From your Gmail', 'bg-red-600'],
}

const SETUP = [
  ['resume', 'Upload your resume', 'PDF or DOCX', '/resume'],
  ['profile', 'Fill in your professional profile', 'Skills, experience, preferences', '/profile'],
  ['gmail', 'Connect Gmail', 'Applications and employer replies', '/integrations'],
  ['calendar', 'Connect Google Calendar', 'Free times and interview events', '/integrations'],
  ['ai_settings', 'Check your AI settings', 'Tone, automations, default resume', '/ai-settings'],
]

const PIPELINE = ['submitted', 'pending', 'under_review', 'assessment', 'interview', 'offer', 'declined', 'rejected']

function greeting(now) {
  const h = now.getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

// Each block drops in a little after the one before, once the numbers are in (with the drop-in class).
const delay = (i) => ({ animationDelay: `${i * 70}ms` })

// "TAMAHOME BUENDIA" → "Tamahome"; mixed-case names are left as typed.
const firstName = (name) => {
  const first = name.trim().split(/\s+/)[0] ?? ''
  return first === first.toUpperCase() ? first.charAt(0) + first.slice(1).toLowerCase() : first
}

function Block({ title, to, linkLabel, children, i, className = '' }) {
  return (
    <section className={`drop-in ${className}`} style={delay(i)}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-[14px] font-medium">{title}</h3>
        {to && <Link to={to} className="inline-flex items-center gap-0.5 text-[12px] text-muted hover:text-ink">{linkLabel} <FiArrowUpRight /></Link>}
      </div>
      {children}
    </section>
  )
}

const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '—')
const fmtDay = (date, opts) => new Date(`${date}T00:00:00`).toLocaleDateString('en-PH', opts)

const Empty =({ children }) => <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-muted">{children}</p>

export default function Dashboard() {
  const [d, setD] = useState(null)
  const [now] = useState(() => new Date()) // the time the page opened
  useEffect(() => { api.get('/dashboard').then((r) => setD(r.data), () => setD(false)) }, [])

  // Once the skeleton is gone and the numbers are in: every element fades up on its own (lib/entrance.js).
  const { revealed } = useOutletContext() ?? {}
  const root = useRef(null)
  const ready = revealed && !!d
  useLayoutEffect(() => { if (ready && root.current) enterItems(root.current) }, [ready])

  if (d === null) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading your dashboard…</p>
  if (d === false) return <p className="text-[13px] text-muted">The dashboard couldn’t load. Is the API running?</p>

  const s = d.stats
  const setupDone = SETUP.filter(([k]) => d.setup[k]).length
  const todo = d.attention.reduce((n, a) => n + a.n, 0)
  const total = PIPELINE.reduce((n, k) => n + (d.statuses[k] ?? 0), 0)
  const trend = s.this_week - s.last_week
  const f = d.funnel
  const last30 = d.daily.reduce((n, x) => n + x.n, 0)
  const busiest = d.daily.reduce((b, x) => (x.n > b.n ? x : b), { n: 0 })

  const stats = [
    ['Applications', s.applications, s.this_week ? `${s.this_week} this week${trend ? ` (${trend > 0 ? '+' : ''}${trend} vs last week)` : ''}` : 'none this week yet', '/applications'],
    ['Upcoming interviews', s.interviews, s.interviews ? 'in Interview Scheduler' : 'none yet', '/interviews'],
    ['New employer replies', s.replies, s.replies ? 'not opened yet' : 'all read', '/gmail-assistant'],
    ['Saved jobs', s.saved_jobs, 'in AI Job Finder', '/job-finder'],
  ]

  return (
    <div ref={root} data-aos-items className="space-y-9">
      <div className="drop-in" style={delay(0)}>
        <h2 className="text-xl font-semibold tracking-tight">{greeting(now)}, {firstName(d.name)}</h2>
        <p className="mt-1 text-[13px] text-muted">
          {now.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}
          {' · '}{todo ? `${todo} thing${todo > 1 ? 's' : ''} need${todo > 1 ? '' : 's'} you today.` : 'You’re all caught up.'}
        </p>
      </div>

      {/* What needs the user now */}
      {d.attention.length > 0 && (
        <ul className="drop-in grid gap-2 sm:grid-cols-2" style={delay(1)}>
          {d.attention.map((a) => {
            const [Icon, text, hint, dot] = ATTENTION[a.key]
            return (
              <li key={a.key}>
                <Link to={a.link} className="group flex items-center gap-3 rounded-xl border border-line px-4 py-3 hover:bg-hover/60">
                  <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-hover text-ink">
                    <Icon className="text-[14px]" />
                    <span aria-hidden="true" className={`absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-surface ${dot}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{text(a.n)}</span>
                    <span className="block truncate text-[12px] text-muted">{hint}</span>
                  </span>
                  <FiArrowUpRight className="text-subtle transition-colors group-hover:text-ink" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {/* Setup, as one row of steps (gone once all are done) */}
      {setupDone < SETUP.length && (
        <section className="drop-in rounded-xl border border-line" style={delay(1)} aria-label="Get started">
          <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
            <h3 className="text-[13px] font-medium">Get started</h3>
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-hover" aria-hidden="true">
              <span className="block h-full rounded-full bg-ink" style={{ width: `${(setupDone / SETUP.length) * 100}%` }} />
            </span>
            <span className="text-[12px] text-subtle">{setupDone} of {SETUP.length} done</span>
          </div>
          <ol className="grid divide-line sm:grid-cols-5 sm:divide-x max-sm:divide-y">
            {SETUP.map(([k, label, hint, to]) => (
              <li key={k}>
                <Link to={to} className={`flex h-full gap-2.5 px-4 py-3 hover:bg-hover/60 ${d.setup[k] ? 'text-muted' : ''}`}>
                  {d.setup[k]
                    ? <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-ink text-on-ink"><FiCheck className="text-[10px]" aria-label="Done" /></span>
                    : <span className="mt-0.5 size-4 shrink-0 rounded-full border border-subtle" />}
                  <span className="min-w-0">
                    <span className={`block text-[13px] leading-snug ${d.setup[k] ? 'line-through decoration-subtle' : 'font-medium'}`}>{label}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-subtle">{hint}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="drop-in grid grid-cols-2 overflow-hidden rounded-xl border border-line lg:grid-cols-4" style={delay(2)}>
        {stats.map(([label, n, sub, to], i) => (
          <Link key={label} to={to}
            className={`group p-5 transition-colors hover:bg-hover/60 ${i % 2 ? 'border-l border-line' : ''} ${i > 1 ? 'border-t border-line lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}>
            <div className="flex items-center justify-between text-[13px] text-muted">
              {label}
              <FiArrowUpRight className="opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{n}</p>
            <p className="mt-0.5 truncate text-[12px] text-subtle">{sub}</p>
          </Link>
        ))}
      </section>

      {/* The last 30 days, and how far applications get */}
      <div className="grid gap-9 lg:grid-cols-5">
        <Block title="Last 30 days" to="/analytics" linkLabel="Analytics" i={3} className="lg:col-span-3">
          <div className="rounded-xl border border-line p-4">
            <p className="mb-4 text-[12px] text-muted">
              <span className="text-[20px] font-semibold text-ink tabular-nums">{last30}</span> applications
              {busiest.n > 0 && <> · busiest day {fmtDay(busiest.date, { weekday: 'short', month: 'short', day: 'numeric' })} ({busiest.n})</>}
            </p>
            <Columns points={d.daily.map((x) => ({ label: fmtDay(x.date, { day: 'numeric' }), long: fmtDay(x.date, { weekday: 'short', month: 'short', day: 'numeric' }), n: x.n }))} height={140} />
          </div>
        </Block>
        <Block title="How far they get" i={4} className="lg:col-span-2">
          <div className="rounded-xl border border-line p-4">
            <p className="mb-4 text-[12px] text-muted">
              <span className="text-[20px] font-semibold text-ink tabular-nums">{pct(f.replied, f.applied)}</span> got a reply from the employer
            </p>
            <Funnel steps={[{ label: 'Applied', n: f.applied }, { label: 'Got a reply', n: f.replied }, { label: 'Interview', n: f.interview }, { label: 'Offer', n: f.offer }]} />
          </div>
        </Block>
      </div>

      <div className="grid gap-9 lg:grid-cols-5">
        <div className="space-y-9 lg:col-span-3">
          <Block title="Upcoming interviews" to="/interviews" linkLabel="Interview Scheduler" i={3}>
            {d.upcoming.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {d.upcoming.map((iv) => (
                  <li key={iv.id}>
                    <Link to={`/interviews?open=${iv.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-hover/60">
                      <span className={`grid w-12 shrink-0 place-items-center rounded-lg border py-1.5 ${iv.status === 'invited' ? 'border-blue-200 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30' : 'border-line'}`}>
                        <span className="text-[11px] text-muted">{iv.starts_at ? inZone(iv.starts_at, iv.timezone, 'month') : '—'}</span>
                        <span className="text-[17px] leading-tight font-semibold tabular-nums">{iv.starts_at ? inZone(iv.starts_at, iv.timezone, 'day') : '?'}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{iv.position || 'Interview'}</span>
                        <span className="block truncate text-[12px] text-muted">{iv.company}</span>
                      </span>
                      <span className="shrink-0 text-right text-[12px]">
                        {iv.starts_at
                          ? <span className="inline-flex items-center gap-1 text-muted">{iv.type === 'onsite' ? <FiMapPin /> : <FiVideo />} {inZone(iv.starts_at, iv.timezone, 'time')}</span>
                          : <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">Pick a time</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty>No interviews yet. When an employer invites you, it shows up here.</Empty>}
          </Block>

          <Block title="Next 7 days" to="/calendar" linkLabel="Calendar" i={4}>
            {d.events.length ? (
              <ul className="space-y-1.5">
                {d.events.map((e) => (
                  <li key={e.id}>
                    <Link to="/calendar" className="cal-chip flex items-center gap-3 rounded-md px-3 py-2 text-[13px]" style={{ '--c': KINDS[e.kind]?.[1] }}>
                      <span className="w-28 shrink-0 text-[12px] text-muted tabular-nums">
                        {new Date(e.starts_at).toLocaleString('en-PH', e.all_day ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{e.title}</span>
                      <span className="hidden shrink-0 text-[12px] text-muted sm:block">{KINDS[e.kind]?.[0]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty>Nothing in your calendar this week. Add deadlines and follow-up reminders in <Link to="/calendar" className="text-ink underline underline-offset-2">Calendar</Link>.</Empty>}
          </Block>

          <Block title="Latest from employers" to="/gmail-assistant" linkLabel="Gmail Assistant" i={5}>
            {d.messages.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {d.messages.map((t) => (
                  <li key={t.id}>
                    <Link to={`/gmail-assistant?thread=${t.id}`} className="block px-4 py-2.5 hover:bg-hover/60">
                      <span className="flex items-center gap-2">
                        {!t.seen_at && <span className="size-1.5 shrink-0 rounded-full bg-blue-600" aria-label="New" />}
                        <span className={`truncate text-[13px] ${t.seen_at ? 'font-medium' : 'font-semibold'}`}>{t.sender_name || t.company || t.sender_email}</span>
                        {t.needs_reply && <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">Reply</span>}
                        <span className="ml-auto shrink-0 text-[12px] text-subtle">{timeAgo(t.last_message_at)}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[12px] text-muted">{t.last_from_me && 'You replied: '}{t.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty>Employer emails show up here once Gmail Assistant reads them.</Empty>}
          </Block>
        </div>

        <div className="space-y-9 lg:col-span-2">
          <Block title="Where your applications stand" to="/analytics" linkLabel="Analytics" i={5}>
            {total ? (
              <div className="rounded-xl border border-line p-4">
                {/* One bar split by status (2px gaps between parts), the counts below. */}
                <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={PIPELINE.filter((k) => d.statuses[k]).map((k) => `${STATUSES[k][0]} ${d.statuses[k]}`).join(', ')}>
                  {PIPELINE.filter((k) => d.statuses[k]).map((k) => <span key={k} className={STATUSES[k][1]} style={{ width: `${(d.statuses[k] / total) * 100}%` }} />)}
                </div>
                <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                  {PIPELINE.filter((k) => d.statuses[k]).map((k) => (
                    <li key={k} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className={`size-2 rounded-full ${STATUSES[k][1]}`} />
                      <span className="text-muted">{STATUSES[k][0]}</span>
                      <span className="ml-auto font-medium tabular-nums">{d.statuses[k]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <Empty>No applications yet. <Link to="/job-finder" className="text-ink underline underline-offset-2">Find a job</Link> or sync Gmail in Applications.</Empty>}
          </Block>

          <Block title="Recent activity" to="/applications" linkLabel="Applications" i={6}>
            {d.recent.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {d.recent.map((a) => (
                  <li key={a.id}>
                    <Link to={`/applications?open=${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover/60">
                      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${STATUSES[a.status]?.[1]}`} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {!a.seen_at && <span className="rounded bg-red-600 px-1 text-[10px] font-semibold text-white">New</span>}
                          <span className="truncate text-[13px] font-medium">{a.company}</span>
                        </span>
                        <span className="block truncate text-[12px] text-muted">{a.position} · {STATUSES[a.status]?.[0]}</span>
                      </span>
                      <span className="shrink-0 text-[12px] text-subtle">{timeAgo(a.updated_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty>Your latest applications show up here.</Empty>}
          </Block>
        </div>
      </div>

      {/* Where replies come from, and what employers said last */}
      <div className="grid gap-9 lg:grid-cols-3">
        <Block title="By platform" to="/analytics" linkLabel="Analytics" i={8}>
          <div className="rounded-xl border border-line p-4">
            <BarList rows={d.platforms.map((p) => ({ key: p.method, label: METHODS[p.method] ?? p.method, mark: <SourceMark method={p.method} />, n: p.n, note: `${pct(p.replied, p.n)} replied` }))} empty="No applications yet." />
          </div>
        </Block>
        <Block title="Top positions" to="/analytics" linkLabel="Analytics" i={9}>
          <div className="rounded-xl border border-line p-4">
            <BarList rows={d.positions.map((p) => ({ key: p.position, label: p.position, n: p.n, note: `${pct(p.replied, p.n)} replied` }))} empty="No applications yet." />
          </div>
        </Block>
        {/* Job matches and what the AI has cost, stacked in the third column */}
        <div className="space-y-9">
        <Block title="Job matches" to="/job-finder" linkLabel="AI Job Finder" i={10}>
          <div className="flex items-center gap-4 rounded-xl border border-line p-4">
            <span className="text-[28px] leading-none font-semibold tabular-nums">{d.matching.average ?? '—'}</span>
            <span className="min-w-0 text-[12px] text-muted">
              {d.matching.checked
                ? <>average fit from {d.matching.checked} job check{d.matching.checked > 1 ? 's' : ''}. Best: <span className="text-ink">{d.matching.best.title}</span> ({d.matching.best.score})</>
                : 'Check how well jobs fit you in AI Job Finder to see your average fit here.'}
            </span>
          </div>
        </Block>
        <Block title="AI this month" to="/ai-settings" linkLabel="AI Settings" i={11}>
          <div className="flex items-center gap-4 rounded-xl border border-line p-4">
            <span className="text-[28px] leading-none font-semibold tabular-nums">₱{d.ai.php.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span className="text-[12px] text-muted">estimated cost of {d.ai.calls} AI action{d.ai.calls === 1 ? '' : 's'}: reading emails, writing replies and resumes.</span>
          </div>
        </Block>
        </div>
      </div>
    </div>
  )
}
