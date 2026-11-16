import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiCheck, FiLoader, FiLock, FiX } from 'react-icons/fi'
import * as settingsApi from '../../api/aiSettings.js'
import { errorMessage, listResumes } from '../../api/resumes.js'
import { useAuth } from '../../auth/context.js'
import { toast } from '../../lib/toast.js'
import { CATEGORIES } from '../assistant/labels.js'

// D/E. Automations that really run, each with what it does.
const AUTOMATIONS = [
  ['gmail_sync', 'Hourly Gmail check', 'Reads new job emails every hour into Applications and Gmail Assistant (after your first sync by hand).'],
  ['auto_drafts', 'Write reply drafts', 'When an employer asks you something, a reply is written ahead for you. You still approve and send it.'],
  ['interview_detection', 'Detect interview invitations', 'Pulls the dates, times and links from interview emails into Interview Scheduler.'],
  ['notifications', 'Bell notifications', 'New employer replies and application updates in the bell at the top.'],
]

const SUMMARY = [['short', 'Short', '2–3 sentences'], ['balanced', 'Balanced', 'skills and experience'], ['achievements', 'Achievement-first', 'leads with results']]
const TONES = [['formal', 'Formal'], ['warm', 'Warm'], ['direct', 'Direct']]
const LENGTHS = [['short', 'Short', '~150 words'], ['standard', 'Standard', '~250 words'], ['long', 'Long', '~350 words']]

// F. Fixed rules, not settings: they are in every prompt and in the code.
const RULES = [
  'Never invents experience, skills, numbers, employers or dates. Missing facts are left as [brackets] for you to fill in.',
  'Never sends an email or an application without you pressing Send.',
  'Never accepts a job offer or turns one down for you.',
  'Never names a salary or negotiates pay unless you write it yourself.',
  'Never adds personal details beyond your name, email and phone (no ID numbers, address or bank details).',
  'Keeps a record of every AI action, below.',
]

// What each logged AI call did, in plain words. "analyze" is an email when the email model ran it.
const ACTIONS = {
  extract: 'Read a resume file', profileFromResume: 'Built your profile from a resume', writeSummary: 'Wrote a professional summary',
  tailor: 'Tailored a resume to a job', writeResume: 'Wrote a resume', compatibility: 'Checked how well a job fits you',
  compareResume: 'Compared a resume with a job', coverLetter: 'Wrote a cover letter', reply: 'Wrote an email reply',
  application: 'Wrote an application email', interview: 'Read interview details', prep: 'Wrote interview preparation notes',
  insights: 'Wrote career insights',
}
const actionLabel = (l) => (l.action === 'analyze'
  ? (l.model?.includes('haiku') ? 'Read an employer email' : 'Analyzed a resume or job')
  : ACTIONS[l.action] ?? l.action.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()))
const MODEL_NAMES = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' }
const modelName = (m) => MODEL_NAMES[m] ?? m ?? 'Not recorded'
// Costs come in US$ (Claude's prices); shown in pesos at the server's rate.
const money = (usd, rate) => {
  const php = usd * rate
  return php > 0 && php < 0.01 ? '<₱0.01' : `₱${php.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n))

function Section({ title, description, children }) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-line pt-7 lg:grid-cols-[16rem_1fr]">
      <div>
        <h3 className="text-[14px] font-medium">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

function Switch({ on, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} disabled={disabled}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/40 disabled:opacity-40 ${on ? 'bg-ink' : 'bg-line'}`}>
      <span className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-surface shadow-sm transition-transform motion-reduce:transition-none ${on ? 'translate-x-4' : ''}`} />
    </button>
  )
}

// A row of choices; the picked one is filled. options: [[value, label, hint?]]
function Choice({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, l, hint]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`rounded-md border px-3 py-1.5 text-left text-[13px] ${value === v ? 'border-ink bg-hover font-medium' : 'border-line text-muted hover:text-ink'}`}>
          {l}{hint && <span className="ml-1.5 text-[12px] font-normal text-subtle">{hint}</span>}
        </button>
      ))}
    </div>
  )
}

function Activity({ rate }) {
  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => { settingsApi.getActivity().then(setPage, () => setPage({ data: [], last_page: 1, current_page: 1 })) }, [])

  async function more() {
    setLoading(true)
    try {
      const next = await settingsApi.getActivity(page.current_page + 1)
      setPage({ ...next, data: [...page.data, ...next.data] })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  if (!page) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading…</p>
  if (!page.data.length) return <p className="text-[13px] text-muted">No AI actions yet.</p>
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[620px] text-left text-[13px]">
          <thead className="border-b border-line text-[12px] text-muted">
            <tr>
              <th className="px-4 py-2.5 font-normal">What the AI did</th>
              <th className="px-3 py-2.5 font-normal">When</th>
              <th className="px-3 py-2.5 font-normal">Model</th>
              <th className="px-3 py-2.5 text-right font-normal">Tokens</th>
              <th className="px-4 py-2.5 text-right font-normal">Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {page.data.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2">
                  <span className="flex items-center gap-2">
                    {l.ok ? <FiCheck className="shrink-0 text-online" aria-label="Done" /> : <FiX className="shrink-0 text-red-600" aria-label="Failed" />}
                    <span className="truncate">{actionLabel(l)}</span>
                  </span>
                  {!l.ok && l.message && <span className="mt-0.5 block truncate pl-6 text-[12px] text-red-700 dark:text-red-400" title={l.message}>{l.message}</span>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-muted">{new Date(l.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                <td className="px-3 py-2 whitespace-nowrap text-muted">{modelName(l.model)}</td>
                <td className="px-3 py-2 text-right text-muted tabular-nums">{l.input_tokens ? tokens(l.input_tokens + l.output_tokens) : '—'}</td>
                <td className="px-4 py-2 text-right tabular-nums">{money(l.cost, rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page.current_page < page.last_page && (
        <button type="button" onClick={more} disabled={loading} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink">
          {loading && <FiLoader className="animate-spin" />} Show more ({page.total - page.data.length} older)
        </button>
      )}
    </div>
  )
}

export default function AiSettingsPage() {
  const [state, setState] = useState(null)
  const [resumes, setResumes] = useState([])
  const [saving, setSaving] = useState(null) // the key being saved
  const { setUser } = useAuth()

  useEffect(() => {
    settingsApi.getAiSettings().then(setState, (err) => toast.error(errorMessage(err)))
    listResumes().then((r) => setResumes(r.filter((x) => x.file_name || x.data)), () => {})
  }, [])

  // Save one change at once (shown right away; put back if the server refuses).
  async function save(key, changes, optimistic) {
    const before = state
    setState(optimistic)
    setSaving(key)
    try {
      const next = await settingsApi.saveAiSettings(changes)
      setState(next)
      setUser((u) => u && { ...u, ai_settings: next.settings }) // the resume pickers read the default from here
    } catch (err) {
      setState(before)
      toast.error(errorMessage(err))
    } finally {
      setSaving(null)
    }
  }
  const set = (group, field, value) => save(`${group}.${field}`, { [group]: { [field]: value } },
    { ...state, settings: { ...state.settings, [group]: { ...state.settings[group], [field]: value } } })

  if (!state) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading settings…</p>

  const { automations, writing, email } = state.settings
  const month = state.usage.month
  const excluded = email.excluded_categories
  const rate = state.usd_to_php

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">AI Settings</h2>
        <p className="mt-1 text-[13px] text-muted">What the AI does on its own, how it writes for you, and what it has cost. Changes save as you make them.</p>
      </div>

      {/* A. Usage and costs */}
      <Section title="Usage this month" description={`Estimated from Claude’s US$ prices at ₱${rate} per dollar. Last month: ${money(state.usage.last_month.cost, rate)}.`}>
        <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-xl border border-line">
          {[['Estimated cost', money(month.cost, rate)], ['AI actions', month.calls], ['Tokens', tokens(month.input_tokens + month.output_tokens)]].map(([l, v]) => (
            <div key={l} className="px-4 py-3.5">
              <span className="block text-[22px] leading-tight font-semibold tabular-nums">{v}</span>
              <span className="mt-0.5 block text-[12px] text-muted">{l}</span>
            </div>
          ))}
        </div>
        {month.models.length > 0 && (
          <ul className="mt-3 space-y-1 text-[12px] text-muted">
            {month.models.map((m) => (
              <li key={m.model ?? 'none'} className="flex justify-between gap-4">
                <span>{modelName(m.model)}{m.model === state.models.email ? ' · reads emails' : m.model === state.models.main ? ' · writes and analyzes' : ''}</span>
                <span className="tabular-nums">{m.calls} actions · {money(m.cost, rate)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-subtle">Claude’s connection and API status are on <Link to="/integrations" className="underline underline-offset-2 hover:text-ink">Integrations</Link>.</p>
      </Section>

      {/* D/E. Automations */}
      <Section title="Automations" description="What runs without you clicking. Turning one off stops it; you can still do it by hand.">
        <ul className="divide-y divide-line rounded-xl border border-line">
          {AUTOMATIONS.map(([key, label, about]) => (
            <li key={key} className="flex items-start justify-between gap-6 px-4 py-3.5">
              <span>
                <span className="block text-[13px] font-medium">{label}</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{about}</span>
              </span>
              <span className="flex items-center gap-2 pt-0.5">
                {saving === `automations.${key}` && <FiLoader className="animate-spin text-[12px] text-muted" />}
                <Switch on={automations[key]} onChange={(v) => set('automations', key, v)} label={label} />
              </span>
            </li>
          ))}
          <li className="flex items-start justify-between gap-6 px-4 py-3.5">
            <span>
              <span className="block text-[13px] font-medium">Add confirmed interviews to Google Calendar</span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                {state.calendar ? `When you confirm an interview, it goes to ${state.calendar.name} with reminders.` : <>Needs Google Calendar. <Link to="/integrations" className="text-ink underline underline-offset-2">Connect it</Link>.</>}
              </span>
            </span>
            <span className="flex items-center gap-2 pt-0.5">
              {saving === 'calendar' && <FiLoader className="animate-spin text-[12px] text-muted" />}
              <Switch on={!!state.calendar?.add_events} disabled={!state.calendar} label="Add confirmed interviews to Google Calendar"
                onChange={(v) => save('calendar', { calendar_add_events: v }, { ...state, calendar: { ...state.calendar, add_events: v } })} />
            </span>
          </li>
        </ul>
      </Section>

      {/* C. Writing preferences */}
      <Section title="Writing" description="Used every time the AI writes a resume, summary, cover letter or email for you.">
        <div className="space-y-6">
          <div>
            <p className="mb-2 text-[13px] font-medium">Default resume</p>
            <select value={writing.default_resume_id ?? ''} onChange={(e) => set('writing', 'default_resume_id', e.target.value ? Number(e.target.value) : null)}
              className="w-full max-w-sm rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none focus:border-subtle">
              <option value="">Your first resume</option>
              {resumes.map((r) => <option key={r.id} value={r.id}>{r.title || r.file_name}</option>)}
            </select>
            <p className="mt-1.5 text-[12px] text-muted">Picked first in AI Job Finder and when applying by email.</p>
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium">Professional summary</p>
            <Choice value={writing.summary_style} options={SUMMARY} onChange={(v) => set('writing', 'summary_style', v)} label="Professional summary style" />
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium">Tone of letters and emails</p>
            <Choice value={writing.letter_tone} options={TONES} onChange={(v) => set('writing', 'letter_tone', v)} label="Tone" />
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium">Cover letter length</p>
            <Choice value={writing.letter_length} options={LENGTHS} onChange={(v) => set('writing', 'letter_length', v)} label="Cover letter length" />
          </div>
        </div>
      </Section>

      {/* D. Gmail Assistant categories */}
      <Section title="Gmail Assistant" description="Kinds of employer email to leave out of Gmail Assistant and the bell. They stay in Gmail.">
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CATEGORIES).map(([key, [label, dot]]) => {
            const shown = !excluded.includes(key)
            return (
              <button key={key} type="button" aria-pressed={shown} onClick={() => set('email', 'excluded_categories', shown ? [...excluded, key] : excluded.filter((c) => c !== key))}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] ${shown ? 'border-line hover:bg-hover' : 'border-dashed border-line text-subtle line-through'}`}>
                <span aria-hidden="true" className={`size-1.5 rounded-full ${shown ? dot : 'bg-line'}`} /> {label}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[12px] text-muted">{excluded.length ? `${excluded.length} hidden. Click one to show it again.` : 'All shown. Click a kind to hide it.'}</p>
      </Section>

      {/* F. Safety: not settings */}
      <Section title="What the AI never does" description="These rules are built in and can’t be turned off.">
        <ul className="space-y-2.5">
          {RULES.map((r) => (
            <li key={r} className="flex gap-3 text-[13px] leading-relaxed"><FiLock className="mt-1 shrink-0 text-[12px] text-muted" aria-hidden="true" /> {r}</li>
          ))}
        </ul>
      </Section>

      <Section title="AI activity" description="Every action the AI took for you, newest first, with what it cost.">
        <Activity rate={rate} />
      </Section>
    </div>
  )
}
