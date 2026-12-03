import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiCalendar, FiCheck, FiEdit2, FiExternalLink, FiLoader, FiMapPin, FiRefreshCw, FiSearch, FiSend, FiTrash2, FiVideo, FiX, FiZap } from 'react-icons/fi'
import * as assistantApi from '../../api/assistant.js'
import * as api from '../../api/interviews.js'
import { errorMessage } from '../../api/resumes.js'
import SidePanel from '../../components/SidePanel.jsx'
import { Field, Text, TextArea } from '../../components/fields.jsx'
import { confirm, promptText } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import { TIMEZONES, statusOf, TYPES, inZone, isPast, localInput } from './labels.js'

const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40'
const INPUT = 'w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none focus:border-subtle'
const BLANK = { company: '', position: '', interviewer: '', recruiter_email: '', starts_at: '', timezone: 'Asia/Manila', duration_minutes: 60, type: 'video', meeting_link: '', location: '', notes: '' }

// B. Details, editable. Also the form for adding an interview by hand.
function DetailsForm({ value, errors, onChange }) {
  const set = (k) => (v) => onChange({ ...value, [k]: v })
  return (
    <div className="drop-in grid gap-4 sm:grid-cols-2">
      <Field label="Company" error={errors.company}><Text value={value.company} onChange={set('company')} /></Field>
      <Field label="Position" error={errors.position}><Text value={value.position} onChange={set('position')} /></Field>
      <Field label="Date and time" error={errors.starts_at}>
        <input type="datetime-local" value={value.starts_at ?? ''} onChange={(e) => set('starts_at')(e.target.value)} className={INPUT} />
      </Field>
      <Field label="Time zone" error={errors.timezone}>
        <select value={value.timezone} onChange={(e) => set('timezone')(e.target.value)} className={INPUT}>
          {[...new Set([value.timezone, ...TIMEZONES])].map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}
        </select>
      </Field>
      <Field label="Type">
        <select value={value.type} onChange={(e) => set('type')(e.target.value)} className={INPUT}>
          {Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      <Field label="Length" hint="minutes" error={errors.duration_minutes}><Text type="number" min={5} max={480} value={value.duration_minutes} onChange={(v) => set('duration_minutes')(Number(v))} /></Field>
      <Field label="Meeting link" className="sm:col-span-2" error={errors.meeting_link}><Text value={value.meeting_link} onChange={set('meeting_link')} placeholder="https://" /></Field>
      <Field label="Address" className="sm:col-span-2" error={errors.location}><Text value={value.location} onChange={set('location')} placeholder="For in-person interviews" /></Field>
      <Field label="Interviewer" error={errors.interviewer}><Text value={value.interviewer} onChange={set('interviewer')} /></Field>
      <Field label="Recruiter email" error={errors.recruiter_email}><Text type="email" value={value.recruiter_email} onChange={set('recruiter_email')} /></Field>
      <Field label="Notes" className="sm:col-span-2"><TextArea value={value.notes} onChange={set('notes')} rows={2} /></Field>
    </div>
  )
}

function Details({ i }) {
  const rows = [
    ['Company', i.company],
    ['Position', i.position],
    ['Interviewer', i.interviewer],
    ['Date', inZone(i.starts_at, i.timezone, 'date')],
    ['Time', i.starts_at && `${inZone(i.starts_at, i.timezone, 'time')} (${i.duration_minutes} min)`],
    ['Time zone', i.timezone.replace('_', ' ')],
    ['Type', TYPES[i.type]],
    ['Meeting link', i.meeting_link && <a key="l" href={i.meeting_link} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline"><span className="truncate">{i.meeting_link.replace(/^https?:\/\//, '')}</span> <FiExternalLink className="shrink-0 text-[11px]" /></a>],
    ['Address', i.location],
    ['Recruiter email', i.recruiter_email && <a key="r" href={`mailto:${i.recruiter_email}`} className="block truncate underline-offset-2 hover:underline">{i.recruiter_email}</a>],
    ['Notes', i.notes],
  ].filter(([, v]) => v)
  return (
    <dl className="divide-y divide-line rounded-lg border border-line">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 px-3.5 py-2 text-[13px]">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="min-w-0 text-right break-words whitespace-pre-line">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// C. The times the employer offered, checked against the calendar; the first free one is suggested.
function Options({ i, calendar, busy, onConfirm, onCheck }) {
  const options = (i.options ?? []).filter((o) => !isPast(o.starts_at))
  const suggested = options.find((o) => !o.conflict)?.starts_at
  if (!options.length) return null
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">Times they offered</h3>
        {calendar && (
          <button type="button" onClick={onCheck} disabled={!!busy} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink">
            {busy === 'check' ? <FiLoader className="animate-spin" /> : <FiRefreshCw />} Check my calendar again
          </button>
        )}
      </div>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {options.map((o) => (
          <li key={o.starts_at} className={`flex items-center gap-3 px-3.5 py-2.5 ${o.starts_at === suggested ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}`}>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{inZone(o.starts_at, i.timezone)}</span>
              <span className={`block text-[12px] ${o.conflict ? 'text-red-600 dark:text-red-400' : calendar ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'}`}>
                {o.conflict ? `Clashes with “${o.conflict}”` : calendar ? 'Free in your calendar' : 'Calendar not checked'}
                {o.starts_at === suggested && calendar && ' · Suggested'}
              </span>
            </span>
            <button type="button" onClick={() => onConfirm(o.starts_at)} disabled={!!busy} className={o.starts_at === suggested ? PRIMARY : BTN}>
              {busy === o.starts_at ? <FiLoader className="animate-spin" /> : <FiCheck />} Confirm
            </button>
          </li>
        ))}
      </ul>
      {!calendar && <p className="text-[12px] text-muted"><Link to="/integrations" className="text-ink underline underline-offset-2">Connect Google Calendar</Link> to see which times you’re free.</p>}
    </section>
  )
}

// D. The reply the actions write, in the employer's conversation. Sent only with the user's Send.
function Reply({ i, canSend, onSent, replyRef }) {
  const t = i.thread
  const [draft, setDraft] = useState(t?.draft ?? '')
  const [sending, setSending] = useState(false)
  const [writing, setWriting] = useState(false)
  if (!t) return null

  async function write() {
    setWriting(true)
    try {
      await assistantApi.generateReply(t.id)
      onSent() // reloads the interview; the new draft shows here
    } catch (err) {
      toast.error(errorMessage(err))
      setWriting(false)
    }
  }
  const missing = draft.match(/\[[^\]]{2,60}\]/g) ?? []

  async function send() {
    const ok = await confirm({ title: `Send this reply to ${t.sender_name || t.sender_email}?`, text: 'It is sent from your Gmail, in the same conversation.', confirmText: 'Send reply' })
    if (!ok) return
    setSending(true)
    try {
      await assistantApi.sendReply(t.id, draft)
      toast.success('Reply sent.')
      setDraft('')
      onSent()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <section ref={replyRef} className="space-y-3 border-t border-line pt-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">Your reply</h3>
        <Link to={`/gmail-assistant?thread=${t.id}`} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink">Open conversation <FiExternalLink className="text-[11px]" /></Link>
      </div>
      {draft ? (
        <div key={t.draft} className="drop-in space-y-3">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== (t.draft ?? '') && assistantApi.saveDraft(t.id, draft).catch(() => {})} rows={8}
            className="w-full resize-y rounded-lg border border-line bg-surface px-3.5 py-3 text-[13px] leading-relaxed outline-none focus:border-subtle" />
          {missing.length > 0 && <p className="text-[12px] text-amber-700 dark:text-amber-400">Fill in before sending: {missing.join(', ')}</p>}
          <div className="flex items-center justify-end gap-2">
            {!canSend && <p className="mr-auto text-[12px] text-muted">To send from here, press Allow sending on Gmail in <Link to="/integrations" className="underline">Integrations</Link>.</p>}
            <span className="mr-auto text-[12px] text-subtle">{canSend && 'Written by AI. Read it before sending.'}</span>
            <button type="button" onClick={send} disabled={sending || !canSend || missing.length > 0 || !draft.trim()} className={PRIMARY}>
              {sending ? <FiLoader className="animate-spin" /> : <FiSend />} Send reply
            </button>
          </div>
        </div>
      ) : (
        <div key={t.last_from_me ? 'sent' : 'none'} className="drop-in space-y-3">
          <p className="text-[13px] text-muted">
            {t.last_from_me
              ? 'You’ve replied. When they answer, a new reply is written here for you to check and send.'
              : 'Confirm a time or choose an action above, and the reply is written here for you to check and send.'}
          </p>
          {/* Also the way back after discarding a draft. */}
          <button type="button" onClick={write} disabled={writing} className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-4 py-3.5 text-left hover:bg-hover disabled:opacity-60">
            {writing ? <FiLoader className="shrink-0 animate-spin text-muted" /> : <FiZap className="shrink-0 text-muted" />}
            <span>
              <span className="block text-[13px] font-medium">{writing ? 'Writing your reply…' : 'Write a reply with AI'}</span>
              <span className="block text-[12px] text-muted">Answers their last message. You check it before it’s sent.</span>
            </span>
          </button>
        </div>
      )}
    </section>
  )
}

// The text comes back as "## Heading" and "- bullet" lines; group them into sections.
function sections(text) {
  const out = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#')) out.push({ title: line.replace(/^#+\s*/, ''), items: [] })
    else {
      if (!out.length) out.push({ title: '', items: [] })
      out.at(-1).items.push(line.replace(/^[-*]\s*/, ''))
    }
  }
  return out
}

// Company research: AI searches the web, with the sources it used.
function Research({ i, busy, onResearch }) {
  const r = i.research
  return (
    <section className="space-y-4 border-t border-line pt-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">Company research</h3>
        <button type="button" onClick={onResearch} disabled={!!busy || !i.company} title={i.company ? '' : 'Add the company name in Edit details'} className={BTN}>
          {busy === 'research' ? <FiLoader className="animate-spin" /> : r ? <FiRefreshCw /> : <FiSearch />} {busy === 'research' ? 'Searching the web…' : r ? 'Research again' : 'Research company'}
        </button>
      </div>
      {!r ? (
        <p className="text-[13px] text-muted">{i.company ? `What ${i.company} does, recent news, culture, and smart questions to ask. Found on the web, with sources.` : 'Add the company name first to research it.'}</p>
      ) : (
        <div key={r.written_at} className="drop-in space-y-5 text-[13px] leading-relaxed">
          {sections(r.text).map((s, n) => (
            <div key={n}>
              {s.title && <h4 className="text-[12px] font-medium text-muted">{s.title}</h4>}
              <ul className="mt-1 list-disc space-y-0.5 pl-5">{s.items.map((x, k) => <li key={k}>{x}</li>)}</ul>
            </div>
          ))}
          {r.sources?.length > 0 && (
            <div>
              <h4 className="text-[12px] font-medium text-muted">Sources</h4>
              <ul className="mt-1 space-y-0.5">
                {r.sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink hover:underline">
                      <FiExternalLink className="shrink-0" /> <span className="truncate">{s.title || new URL(s.url).hostname}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[12px] text-subtle">From public web pages. Check the sources: details can be out of date.</p>
        </div>
      )}
    </section>
  )
}

// E. Preparation notes, written by AI on request.
function Prep({ i, busy, onPrepare }) {
  const p = i.prep
  return (
    <section className="space-y-4 border-t border-line pt-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">Preparation</h3>
        <button type="button" onClick={onPrepare} disabled={!!busy} className={BTN}>
          {busy === 'prep' ? <FiLoader className="animate-spin" /> : p ? <FiRefreshCw /> : <FiZap />} {busy === 'prep' ? 'Writing notes…' : p ? 'Write again' : 'Prepare with AI'}
        </button>
      </div>
      {!p ? (
        <p className="text-[13px] text-muted">Notes on the company and the job, likely questions, and suggested answers from your own profile.</p>
      ) : (
        <div key={p.written_at} className="drop-in space-y-5 text-[13px] leading-relaxed">
          <div>
            <h4 className="text-[12px] font-medium text-muted">Company background</h4>
            <p className="mt-1">{p.company_background}</p>
          </div>
          {[['What to look up', p.research], ['What the job needs', p.job_focus]].map(([h, list]) => list?.length > 0 && (
            <div key={h}>
              <h4 className="text-[12px] font-medium text-muted">{h}</h4>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">{list.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
          <div>
            <h4 className="text-[12px] font-medium text-muted">Likely questions</h4>
            <div className="mt-1.5 divide-y divide-line rounded-lg border border-line">
              {p.questions.map((q) => (
                <details key={q.question} className="group px-3.5 py-2.5">
                  <summary className="cursor-pointer list-none font-medium marker:hidden">{q.question}</summary>
                  <p className="mt-1.5 text-muted whitespace-pre-line">{q.answer}</p>
                </details>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-subtle">Suggested answers use only your profile. Fill in the parts in [brackets] with real examples.</p>
          </div>
          {(i.interviewer || i.recruiter_email) && (
            <div>
              <h4 className="text-[12px] font-medium text-muted">Recruiter</h4>
              <p className="mt-1">{[i.interviewer, i.recruiter_email].filter(Boolean).join(' · ')}</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** One interview in the right-side panel, or the form for a new one (interview = null). */
export default function InterviewPanel({ interview, calendar, canSend, onClose, onChanged, onDeleted }) {
  const [i, setI] = useState(interview)
  const [editing, setEditing] = useState(!interview)
  const [form, setForm] = useState(BLANK)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(null)
  const replyRef = useRef(null)

  async function run(key, fn, done, toReply = false) {
    setBusy(key)
    try {
      const updated = await fn()
      setI(updated)
      onChanged(updated)
      const message = typeof done === 'function' ? done(updated) : done // can depend on the answer
      if (message) toast.success(message)
      if (toReply) setTimeout(() => replyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  function startEdit() {
    setForm({ ...BLANK, ...Object.fromEntries(Object.entries(i).filter(([k, v]) => k in BLANK && v !== null)), starts_at: localInput(i.starts_at, i.timezone) })
    setErrors({})
    setEditing(true)
  }

  async function save() {
    setBusy('save')
    try {
      const body = { ...form, starts_at: form.starts_at ? form.starts_at.replace('T', ' ') : null, meeting_link: form.meeting_link || null, recruiter_email: form.recruiter_email || null }
      const saved = i ? await api.updateInterview(i.id, body) : await api.createInterview(body)
      setI(saved)
      onChanged(saved)
      setEditing(false)
      toast.success(i ? 'Interview updated.' : 'Interview added.')
    } catch (err) {
      const e = err.response?.data?.errors
      if (e) {
        setErrors(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v[0]])))
        setTimeout(() => document.querySelector('[data-error="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
      } else toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  // Request another schedule / reschedule / cancel: an optional note goes into the reply.
  async function act(action) {
    const copy = {
      'request-other': ['Ask for another schedule?', 'Optional: when you’re free, e.g. “weekdays after 3 PM”.', 'Write the reply'],
      reschedule: ['Reschedule this interview?', 'Optional: your reason or the times you can do.', 'Write the reply'],
      cancel: ['Cancel this interview?', 'It is removed from your calendar. Optional: a reason for the reply.', 'Cancel interview'],
    }[action]
    const note = await promptText({ title: copy[0], text: copy[1], label: 'Note', confirmText: copy[2], maxLength: 300, optional: true })
    if (note === null) return
    run(action, () => api.actOnInterview(i.id, action, note), i.thread ? 'Reply written. Read it, then press Send.' : action === 'cancel' ? 'Interview cancelled.' : null, true)
  }

  async function remove() {
    const ok = await confirm({ title: 'Delete this interview?', text: 'It is removed from TrabaHanap and your calendar. The emails stay in Gmail.', confirmText: 'Delete', tone: 'danger' })
    if (!ok) return
    await api.deleteInterview(i.id).then(() => { toast.success('Interview deleted.'); onDeleted(i) }, (err) => toast.error(errorMessage(err)))
  }

  if (editing) {
    return (
      <SidePanel title={i ? 'Edit interview' : 'Add interview'} description={i ? null : 'For an interview arranged outside Gmail, e.g. by phone.'} width="max-w-[640px]"
        onClose={onClose} onCancel={i ? () => setEditing(false) : onClose} primaryLabel={busy === 'save' ? 'Saving…' : 'Save'} onPrimary={save} primaryDisabled={busy === 'save'}>
        <DetailsForm value={form} errors={errors} onChange={setForm} />
      </SidePanel>
    )
  }

  const [label, dot] = statusOf(i)
  const open = i.status === 'invited' || i.status === 'confirmed'

  return (
    <SidePanel
      title={i.position || 'Interview'}
      description={[i.company, i.starts_at && inZone(i.starts_at, i.timezone)].filter(Boolean).join(' · ')}
      width="max-w-[680px]"
      onClose={onClose}
      footer={
        <div className="mr-auto flex items-center gap-1">
          <button type="button" onClick={startEdit} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink"><FiEdit2 /> Edit details</button>
          <button type="button" onClick={remove} aria-label="Delete interview" title="Delete" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-red-700 dark:hover:text-red-400"><FiTrash2 /></button>
        </div>
      }
    >
      <div className="space-y-7">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5"><span className={`size-1.5 rounded-full ${dot}`} /> {label}</span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5">{i.type === 'onsite' ? <FiMapPin /> : <FiVideo />} {TYPES[i.type]}</span>
          {i.rescheduled > 0 && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Rescheduled {i.rescheduled}×</span>}
          {i.calendar_event_id && <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><FiCalendar /> In your calendar</span>}
        </div>

        {i.status === 'invited' && (
          <Options i={i} calendar={calendar} busy={busy}
            onConfirm={(at) => run(at, () => api.confirmInterview(i.id, at), (u) => (u.thread?.draft ? 'Confirmed. The reply is written, ready to send.' : u.calendar_event_id ? 'Confirmed and added to your calendar.' : 'Confirmed.'), true)}
            onCheck={() => run('check', async () => (await api.checkAvailability(i.id)).interview, 'Checked against your calendar.')} />
        )}
        {i.status === 'invited' && !(i.options ?? []).some((o) => !isPast(o.starts_at)) && (
          <p className="rounded-lg bg-hover/70 px-3.5 py-2.5 text-[13px]">
            {i.starts_at ? 'They set this time.' : 'They didn’t give a time yet.'} {i.starts_at ? 'Confirm it, or ask for another.' : 'Ask for a schedule, or add the time with Edit details.'}
          </p>
        )}

        {/* D. Scheduling actions */}
        {open && (
          <div className="flex flex-wrap gap-2">
            {i.status === 'invited' && i.starts_at && !(i.options ?? []).length && (
              <button type="button" onClick={() => run('confirm', () => api.confirmInterview(i.id, i.starts_at), 'Confirmed.', true)} disabled={!!busy} className={PRIMARY}><FiCheck /> Confirm interview</button>
            )}
            {i.status === 'invited' && <button type="button" onClick={() => act('request-other')} disabled={!!busy} className={BTN}>{busy === 'request-other' && <FiLoader className="animate-spin" />} Request another schedule</button>}
            {i.status === 'confirmed' && (
              <button type="button" onClick={() => run('calendar', () => api.addToCalendar(i.id), i.calendar_event_id ? 'Calendar event updated.' : 'Added to your calendar.')} disabled={!!busy || !calendar} title={calendar ? '' : 'Connect Google Calendar in Integrations'} className={BTN}>
                {busy === 'calendar' ? <FiLoader className="animate-spin" /> : <FiCalendar />} {i.calendar_event_id ? 'Update calendar event' : 'Add to calendar'}
              </button>
            )}
            {i.status === 'confirmed' && <button type="button" onClick={() => act('reschedule')} disabled={!!busy} className={BTN}>{busy === 'reschedule' && <FiLoader className="animate-spin" />} Reschedule</button>}
            <button type="button" onClick={() => act('cancel')} disabled={!!busy} className={`${BTN} text-red-700 dark:text-red-400`}>{busy === 'cancel' ? <FiLoader className="animate-spin" /> : <FiX />} Cancel interview</button>
          </div>
        )}

        <Details i={i} />
        <Reply key={i.thread?.draft ?? 'none'} i={i} canSend={canSend} replyRef={replyRef} onSent={() => api.getInterview(i.id).then((u) => { setI(u); onChanged(u) })} />
        <Research i={i} busy={busy} onResearch={() => run('research', () => api.researchCompany(i.id), 'Company research ready.')} />
        <Prep i={i} busy={busy} onPrepare={() => run('prep', () => api.prepareInterview(i.id), 'Preparation notes ready.')} />
      </div>
    </SidePanel>
  )
}
