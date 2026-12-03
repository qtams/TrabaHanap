import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiDownload, FiFileText, FiLoader, FiRefreshCw, FiX, FiZap } from 'react-icons/fi'
import * as analyticsApi from '../../api/analytics.js'
import { errorMessage } from '../../api/resumes.js'
import { toast } from '../../lib/toast.js'
import Picker from '../applications/Picker.jsx'
import SourceMark from '../applications/SourceMark.jsx'
import { METHODS, STATUSES } from '../applications/labels.js'
import { timeAgo } from '../jobs/labels.js'
import { BarList, Columns, Funnel } from './Charts.jsx'
import { exportCsv, exportPdf } from './exportReport.js'
import Loading from '../../components/Loading.jsx'

const NO_FILTERS = { from: '', to: '', company: '', methods: [] }
const LEVELS = { entry: 'Entry level', junior: 'Junior', mid: 'Mid level', senior: 'Senior', lead: 'Lead / manager', unknown: 'Not stated' }
const INPUT = 'h-8 rounded-md border border-line bg-surface px-2.5 text-[13px] outline-none focus:border-subtle'
const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'

const pct = (n) => (n === null || n === undefined ? '—' : `${Math.round(n * 100)}%`)
const short = (d, opts) => new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', opts)

// A titled block of the page. note: a quiet line on the right (e.g. what the numbers come from).
function Section({ title, note, action, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-line p-5 ${className}`}>
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[14px] font-medium">{title}</h3>
        {note && <p className="text-[12px] text-subtle">{note}</p>}
        {action}
      </header>
      {children}
    </section>
  )
}

// The headline numbers, in one strip.
function Tiles({ items }) {
  return (
    <div className="grid grid-cols-2 divide-line overflow-hidden rounded-xl border border-line sm:grid-cols-3 lg:grid-cols-6 [&>*]:border-line max-sm:[&>*:nth-child(odd)]:border-r max-sm:[&>*:nth-child(n+3)]:border-t sm:max-lg:[&>*:not(:nth-child(3n))]:border-r sm:max-lg:[&>*:nth-child(n+4)]:border-t lg:[&>*:not(:last-child)]:border-r">
      {items.map(([label, value, sub]) => (
        <div key={label} className="px-4 py-3.5">
          <span key={value} className="drop-in block text-[22px] leading-tight font-semibold tabular-nums">{value}</span>
          <span className="mt-0.5 block text-[12px] text-muted">{label}</span>
          {sub && <span className="block text-[11px] text-subtle">{sub}</span>}
        </div>
      ))}
    </div>
  )
}

const dot = (cls) => <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${cls}`} />

export default function AnalyticsPage() {
  const [filters, setFilters] = useState(NO_FILTERS)
  const [data, setData] = useState(null) // the latest answer; data.key: the filters it is for
  const [period, setPeriod] = useState('week') // week | month
  const [thinking, setThinking] = useState(false)
  const [exporting, setExporting] = useState(false)

  const query = useMemo(() => Object.fromEntries(Object.entries(filters).filter(([, v]) => (Array.isArray(v) ? v.length : v))), [filters])
  const key = JSON.stringify(query)
  useEffect(() => {
    let live = true
    analyticsApi.getAnalytics(query).then(
      (d) => live && setData({ ...d, key }),
      (err) => { if (live) { toast.error(errorMessage(err)); setData((d) => d && { ...d, key }) } },
    )
    return () => { live = false }
  }, [query, key])
  const loading = data?.key !== key

  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }))
  const filtered = Object.keys(query).length > 0

  async function insights() {
    setThinking(true)
    try {
      const ins = await analyticsApi.getInsights()
      setData((d) => ({ ...d, insights: ins }))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setThinking(false)
    }
  }

  async function pdf() {
    setExporting(true)
    try {
      await exportPdf(data, filters)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  if (!data) {
    return <Loading>Loading your numbers…</Loading>
  }

  const a = data.applications
  const iv = data.interviews
  const m = data.matching
  const series = period === 'week'
    ? a.weekly.map((w) => ({ label: short(w.start, { month: 'short', day: 'numeric' }), long: `Week of ${short(w.start, { month: 'long', day: 'numeric', year: 'numeric' })}`, n: w.n }))
    : a.monthly.map((x) => ({ label: short(`${x.month}-01`, { month: 'short' }), long: short(`${x.month}-01`, { month: 'long', year: 'numeric' }), n: x.n }))
  const perPeriod = series.length ? (series.reduce((s, p) => s + p.n, 0) / series.length).toFixed(1).replace('.0', '') : 0
  const methodChoices = [{ value: '', label: 'All platforms', mark: <span aria-hidden="true" className="size-4.5 shrink-0 rounded border border-dashed border-line" /> },
    ...data.options.methods.map((v) => ({ value: v, label: METHODS[v] ?? v, mark: <SourceMark method={v} /> }))]

  return (
    <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Analytics</h2>
          <p className="mt-1 text-[13px] text-muted">How your job search is going: applications, replies, interviews and job matches.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => exportCsv(data.rows)} disabled={!data.rows.length} className={BTN}><FiDownload /> Export CSV</button>
          <button type="button" onClick={pdf} disabled={exporting} className={BTN}>{exporting ? <FiLoader className="animate-spin" /> : <FiFileText />} Export PDF</button>
        </div>
      </div>

      {/* F. Filters: applications and interviews follow them; job matches don't. */}
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap sm:items-center">
        <label className="flex flex-col gap-1 text-[12px] text-muted sm:flex-row sm:items-center sm:gap-1.5">Applied from
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from')(e.target.value)} className={`${INPUT} w-full sm:w-auto`} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted sm:flex-row sm:items-center sm:gap-1.5">to
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to')(e.target.value)} className={`${INPUT} w-full sm:w-auto`} />
        </label>
        <select value={filters.company} onChange={(e) => set('company')(e.target.value)} aria-label="Company" className={`${INPUT} col-span-2 sm:max-w-52`}>
          <option value="">All companies</option>
          {data.options.companies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <Picker multiple value={filters.methods} options={methodChoices} onChange={set('methods')} label="Platforms" />
        {filtered && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink"><FiX /> Clear filters</button>}
        {loading && <FiLoader className="animate-spin text-muted" aria-label="Updating" />}
      </div>

      <Tiles items={[
        ['Applications', a.total, filtered ? 'in this filter' : null],
        ['Got a reply', pct(a.total ? a.responses / a.total : null), `${a.responses} of ${a.total}`],
        ['Interviews', iv.total, `${iv.upcoming} upcoming`],
        ['Interview conversion', pct(iv.conversion_rate), `${iv.reached} reached an interview`],
        ['Offers', iv.offers],
        ['Average match', m.average_score ?? '—', m.checked ? `from ${m.checked} job checks` : 'no job checks yet'],
      ]} />

      {/* E. Claude's read of the numbers. */}
      <Section
        title="Career insights"
        note={data.insights ? `Written by Claude ${timeAgo(data.insights.written_at)}, from all your applications` : null}
        action={
          <button type="button" onClick={insights} disabled={thinking} className={data.insights ? BTN : 'inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-50'}>
            {thinking ? <FiLoader className="animate-spin" /> : data.insights ? <FiRefreshCw /> : <FiZap />} {thinking ? 'Reading your numbers…' : data.insights ? 'Refresh' : 'Get insights'}
          </button>
        }
      >
        {data.insights ? (
          <div key={data.insights.written_at} className="drop-in grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="space-y-4">
              <p className="text-[14px] leading-relaxed">{data.insights.summary}</p>
              <ul className="space-y-3">
                {data.insights.insights.map((x) => (
                  <li key={x.title} className="border-l-2 border-series pl-3">
                    <p className="text-[13px] font-medium">{x.title}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{x.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg bg-hover/60 p-4">
              <h4 className="text-[13px] font-medium">What to do next</h4>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
                {data.insights.next_steps.map((s) => <li key={s}>{s}</li>)}
              </ol>
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-muted">Claude reads your numbers (which positions and platforms get replies, the skills your best matches share) and suggests where to focus. It uses only your own data.</p>
        )}
      </Section>

      {/* A. Applications over time, and where they went. */}
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Section
          title={`Applications per ${period}`}
          action={
            <div role="tablist" aria-label="Period" className="inline-flex rounded-lg border border-line p-0.5">
              {['week', 'month'].map((p) => (
                <button key={p} type="button" role="tab" aria-selected={period === p} onClick={() => setPeriod(p)}
                  className={`rounded-md px-2.5 py-0.5 text-[12px] ${period === p ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:text-ink'}`}>
                  {p === 'week' ? 'Weekly' : 'Monthly'}
                </button>
              ))}
            </div>
          }
        >
          <p className="-mt-2 mb-4 text-[12px] text-muted">Average {perPeriod} a {period} over the last {series.length} {period}s</p>
          <Columns key={period} points={series} />
        </Section>
        <Section title="By job platform" note="replies in grey">
          <BarList rows={a.by_platform.map((p) => ({ key: p.method, label: METHODS[p.method] ?? p.method, mark: <SourceMark method={p.method} />, n: p.n, note: `${p.responses} replied` }))} empty="No applications in this filter." />
        </Section>
      </div>

      {/* B. Status, and C. how far applications get. */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Application status">
          <BarList max={Math.max(1, ...Object.values(data.statuses))}
            rows={Object.entries(data.statuses).filter(([s, n]) => n || !['declined', 'assessment'].includes(s)).map(([s, n]) => ({ key: s, label: STATUSES[s][0], mark: dot(STATUSES[s][1]), n }))} />
        </Section>
        <Section title="Interviews" note={`${iv.invitations} invitations from Gmail · ${iv.completed} completed`}>
          <Funnel steps={[
            { label: 'Applied', n: a.total },
            { label: 'Got a reply', n: a.responses },
            { label: 'Interview', n: iv.reached },
            { label: 'Offer', n: iv.offers },
          ]} />
          <p className="mt-4 text-[12px] text-muted">
            Interview conversion: <span className="font-medium text-ink">{pct(iv.conversion_rate)}</span> of applications reached an interview.{' '}
            <Link to="/interviews" className="underline underline-offset-2 hover:text-ink">Interview Scheduler</Link>
          </p>
        </Section>
      </div>

      <Section title="By position" note="Same position names are grouped, whatever the letter case">
        {a.by_position.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead className="text-[12px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-2 pr-3 font-normal">Position</th>
                  <th className="w-[38%] px-3 py-2 font-normal">Applications</th>
                  <th className="px-3 py-2 text-right font-normal">Reply rate</th>
                  <th className="py-2 pl-3 text-right font-normal">Interviews</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {a.by_position.slice(0, 12).map((p) => (
                  <tr key={p.position}>
                    <td className="max-w-64 truncate py-2 pr-3" title={p.position}>{p.position}</td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2">
                        <span className="h-2 flex-1 rounded-full bg-hover"><span className="block h-full rounded-full bg-series" style={{ width: `max(4px, ${(p.n / a.by_position[0].n) * 100}%)` }} /></span>
                        <span className="w-6 text-right tabular-nums">{p.n}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{Math.round((p.responses / p.n) * 100)}%</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{p.interviews}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {a.by_position.length > 12 && <p className="mt-2 text-[12px] text-subtle">And {a.by_position.length - 12} more positions (all in Export CSV).</p>}
          </div>
        ) : <p className="py-6 text-center text-[13px] text-muted">No applications in this filter.</p>}
      </Section>

      {/* D. Job matching, from AI Job Finder (not affected by the filters). */}
      <Section title="Job matching" note="From AI Job Finder. Filters don’t apply here.">
        {m.checked || m.searched ? (
          <div className="grid gap-8 lg:grid-cols-3">
            <div>
              <h4 className="text-[12px] text-muted">Best matches</h4>
              {m.top.length ? (
                <ul className="mt-2 space-y-2">
                  {m.top.map((j) => (
                    <li key={j.job_id} className="flex items-center gap-3 text-[13px]">
                      <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-[13px] font-semibold tabular-nums ${j.score >= 75 ? 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300' : j.score >= 50 ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-hover text-muted'}`}>{j.score}</span>
                      <span className="min-w-0"><span className="block truncate font-medium">{j.title}</span><span className="block truncate text-[12px] text-muted">{j.company}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-[13px] text-muted">Check how well a job fits you in <Link to="/job-finder" className="underline underline-offset-2">AI Job Finder</Link> to see scores here.</p>}
            </div>
            <div>
              <h4 className="mb-3 text-[12px] text-muted">Skills most often missing</h4>
              <BarList rows={m.missing_skills.map((s) => ({ key: s.skill, label: s.skill, n: s.n }))} empty="None yet: run a few job checks." />
            </div>
            <div>
              <h4 className="mb-3 text-[12px] text-muted">Jobs found, by experience level</h4>
              <BarList rows={m.levels.map((l) => ({ key: l.level, label: LEVELS[l.level] ?? l.level, n: l.n }))} empty="Search in AI Job Finder to see this." />
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-muted">Search for jobs and check how well they fit you in <Link to="/job-finder" className="text-ink underline underline-offset-2">AI Job Finder</Link>. Your match scores and missing skills show up here.</p>
        )}
      </Section>
    </div>
  )
}
