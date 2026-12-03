import { useRef, useState } from 'react'
import { FiArchive, FiDownload, FiEdit2, FiExternalLink, FiLoader, FiMail, FiPaperclip, FiTrash2, FiX } from 'react-icons/fi'
import * as appsApi from '../../api/applications.js'
import { errorMessage } from '../../api/resumes.js'
import SidePanel from '../../components/SidePanel.jsx'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import ApplicationForm from './ApplicationForm.jsx'
import { METHODS, SOURCES, STATUSES, STATUS_OPTIONS, TYPES, formatDate, gmailLink, toPayload } from './labels.js'

const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'
const when = (iso) => new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

function Section({ title, children, action }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Facts({ items }) {
  const shown = items.filter(([, v]) => v)
  if (!shown.length) return <p className="text-[13px] text-subtle">Nothing added yet.</p>
  return (
    <dl className="divide-y divide-line rounded-lg border border-line">
      {shown.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 px-3.5 py-2.5 text-[13px]">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="min-w-0 text-right break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// Long text (description, cover letter, answers): a few lines, with "Show all".
function LongText({ text }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  const long = text.length > 400
  return (
    <div>
      <p className={`text-[13px] leading-relaxed whitespace-pre-line text-ink/85 ${long && !open ? 'line-clamp-5' : ''}`}>{text}</p>
      {long && <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">{open ? 'Show less' : 'Show all'}</button>}
    </div>
  )
}

const INPUT = 'w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none placeholder:text-subtle focus:border-subtle'

// Quick details at the top of the panel: the job link, location and salary, saved together.
function QuickDetails({ app, onSave }) {
  const initial = { posting_url: app.posting_url ?? '', location: app.location ?? '', salary_text: app.salary_text ?? '' }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const dirty = Object.keys(initial).some((k) => form[k].trim() !== initial[k])
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    setErrors({})
    try {
      await onSave(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null])))
    } catch (err) {
      const fieldErrors = err.response?.data?.errors
      if (fieldErrors) setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v[0]])))
      else toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const field = (key, label, placeholder, type = 'text') => (
    <label className="block">
      <span className={`text-[12px] ${errors[key] ? 'text-red-600 dark:text-red-400' : 'text-muted'}`}>{label}</span>
      <input type={type} value={form[key]} onChange={set(key)} placeholder={placeholder} className={`${INPUT} mt-1 ${errors[key] ? 'border-red-500' : ''}`} />
      {errors[key] && <span className="drop-in mt-1 block text-[12px] text-red-600 dark:text-red-400">{errors[key]}</span>}
    </label>
  )

  return (
    <form onSubmit={save} className="drop-in space-y-3 rounded-lg border border-line p-4">
      {field('posting_url', 'Job details link', 'https://ph.jobstreet.com/job/…', 'url')}
      <div className="grid gap-3 sm:grid-cols-2">
        {field('location', 'Location', 'e.g. Makati City, Hybrid')}
        {field('salary_text', 'Salary range', 'e.g. PHP 40,000 – 50,000 / month')}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {app.posting_url ? <Ext href={app.posting_url}>Open the job details</Ext> : <span className="text-[12px] text-subtle">Paste the job’s link to open it from here.</span>}
        <button type="submit" disabled={!dirty || saving} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
          {saving && <FiLoader className="animate-spin" />} Save
        </button>
      </div>
    </form>
  )
}

const Ext = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline">{children} <FiExternalLink className="text-[11px]" /></a>
)

// D. The timeline: oldest first, a line joining the steps; emails link to Gmail, notes can be removed.
function Timeline({ events, onDeleteNote }) {
  return (
    <ol className="relative space-y-4 border-l border-line pl-5">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden="true" className={`absolute top-1.5 -left-[24.5px] size-2 rounded-full ring-4 ring-surface ${STATUSES[e.type]?.[1] ?? (e.type === 'note' ? 'bg-ink' : 'bg-subtle')}`} />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium">{e.title}</p>
              <p className="text-[12px] text-muted">{when(e.occurred_at)}</p>
            </div>
            {e.type === 'note' && (
              <button type="button" onClick={() => onDeleteNote(e)} aria-label="Remove note" className="grid size-6 shrink-0 place-items-center rounded text-subtle hover:bg-hover hover:text-ink"><FiX /></button>
            )}
          </div>
          {e.detail && <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-line">{e.detail}</p>}
          {e.gmail_message_id && (
            <a href={gmailLink(e.gmail_message_id)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">
              <FiMail /> {e.email?.subject || 'View email'}
            </a>
          )}
        </li>
      ))}
    </ol>
  )
}

/**
 * C–E. One application in the right-side panel: details, timeline, notes, documents, related emails,
 * and actions. app null + creating: the add form.
 */
export default function ApplicationPanel({ app, resumes, onClose, onChanged, onDeleted }) {
  const creating = !app
  const [editing, setEditing] = useState(creating)
  const [form, setForm] = useState(() => app ?? { status: 'submitted', applied_at: new Date().toISOString().slice(0, 10) })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(null)
  const [note, setNote] = useState('')
  const fileInput = useRef(null)

  async function run(action, fn) {
    setBusy(action)
    try {
      const updated = await fn()
      if (updated) onChanged(updated)
      return updated
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    setBusy('save')
    setErrors({})
    try {
      const saved = creating ? await appsApi.createApplication(toPayload(form)) : await appsApi.updateApplication(app.id, toPayload(form))
      onChanged(saved)
      setEditing(false)
      toast.success(creating ? 'Application added.' : 'Changes saved.')
    } catch (err) {
      const fieldErrors = err.response?.data?.errors
      if (fieldErrors) {
        setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v[0]])))
        setTimeout(() => document.querySelector('[data-error="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
      } else toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    const ok = await confirm({ title: 'Delete this application?', text: `${app.position} at ${app.company}, with its timeline, notes and documents. This can’t be undone.`, confirmText: 'Delete', tone: 'danger' })
    if (!ok) return
    try {
      await appsApi.deleteApplication(app.id)
      toast.success('Application deleted.')
      onDeleted(app)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (editing) {
    return (
      <SidePanel
        title={creating ? 'Add application' : 'Edit application'}
        description={creating ? 'A job you applied for outside TrabaHanap.' : `${app.position} at ${app.company}`}
        width="max-w-[640px]"
        onClose={onClose}
        onCancel={creating ? onClose : () => { setForm(app); setErrors({}); setEditing(false) }}
        primaryLabel={busy === 'save' ? 'Saving…' : creating ? 'Add application' : 'Save changes'}
        onPrimary={save}
        primaryDisabled={busy === 'save'}
      >
        <ApplicationForm form={form} onChange={setForm} errors={errors} resumes={resumes} />
      </SidePanel>
    )
  }

  const emails = app.events.filter((e) => e.gmail_message_id)
  const interviews = app.events.filter((e) => e.type === 'interview')
  const resume = app.resume ?? resumes.find((r) => r.id === app.resume_id)

  return (
    <SidePanel title={app.position} description={[app.company, app.location].filter(Boolean).join(', ')} width="max-w-[640px]" onClose={onClose}>
      <div className="space-y-8">
        {/* E. Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px]">
            <span className="sr-only">Status</span>
            <span aria-hidden="true" className={`size-2 rounded-full ${STATUSES[app.status]?.[1]}`} />
            <select
              value={app.status}
              onChange={(e) => run('status', () => appsApi.updateApplication(app.id, { status: e.target.value }))}
              disabled={busy === 'status'}
              className="rounded-md border border-line bg-surface px-2 py-1.5 text-[13px] font-medium outline-none focus:border-subtle"
            >
              {Object.entries(STATUS_OPTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" onClick={() => { setForm(app); setEditing(true) }} className={BTN}><FiEdit2 /> Edit</button>
            <button type="button" onClick={() => run('archive', () => appsApi.updateApplication(app.id, { archived: !app.archived_at }))} disabled={busy === 'archive'} className={BTN}>
              {/* Icon only on phones, so the actions stay on the status row. */}
              <FiArchive /> <span className="sr-only sm:not-sr-only">{app.archived_at ? 'Unarchive' : 'Archive'}</span>
            </button>
            <button type="button" onClick={remove} aria-label="Delete application" className={`${BTN} text-red-700 dark:text-red-400`}><FiTrash2 /></button>
          </div>
        </div>

        <QuickDetails
          key={`${app.posting_url}|${app.location}|${app.salary_text}`}
          app={app}
          onSave={async (fields) => {
            onChanged(await appsApi.updateApplication(app.id, fields))
            toast.success('Saved.')
          }}
        />

        <Section title="Timeline">
          <Timeline events={app.events} onDeleteNote={(e) => run('note', () => appsApi.deleteNote(app.id, e.id))} />
          <div className="space-y-2 pt-1">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Add a note, e.g. “Called HR, they’ll reply Friday”" className="w-full resize-y rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
            <button type="button" onClick={async () => { if (await run('note', () => appsApi.addNote(app.id, note.trim()))) setNote('') }} disabled={!note.trim() || busy === 'note'} className={BTN}>
              {busy === 'note' && <FiLoader className="animate-spin" />} Add note
            </button>
          </div>
        </Section>

        {interviews.length > 0 && (
          <Section title="Interview history">
            <ul className="divide-y divide-line rounded-lg border border-line text-[13px]">
              {interviews.map((e) => <li key={e.id} className="px-3.5 py-2.5"><span className="text-muted">{formatDate(e.occurred_at)}</span> {e.detail}</li>)}
            </ul>
          </Section>
        )}

        <Section title="Company">
          <Facts items={[
            ['Company', app.company],
            ['Website', app.company_website && <Ext key="website" href={app.company_website}>{app.company_website.replace(/^https?:\/\//, '')}</Ext>],
            ['Location', app.location],
            ['Recruiter', [app.recruiter_name, app.recruiter_email, app.recruiter_phone].filter(Boolean).join(', ')],
          ]} />
        </Section>

        <Section title="Job">
          <Facts items={[
            ['Position', app.position],
            ['Salary range', app.salary_text],
            ['Employment type', TYPES[app.employment_type]],
          ]} />
          <LongText text={app.job_description} />
        </Section>

        <Section title="Application">
          <Facts items={[
            ['Applied on', formatDate(app.applied_at)],
            ['Applied through', METHODS[app.method]],
            ['Added', SOURCES[app.source]],
            ['Resume sent', resume?.title],
            ['Reference number', app.reference_number],
          ]} />
          {app.cover_letter && <div className="space-y-1"><p className="text-[12px] text-muted">Cover letter</p><LongText text={app.cover_letter} /></div>}
          {app.screening_answers && <div className="space-y-1"><p className="text-[12px] text-muted">Screening question answers</p><LongText text={app.screening_answers} /></div>}
        </Section>

        <Section
          title="Documents"
          action={
            <>
              <input ref={fileInput} type="file" accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.txt" className="hidden" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) run('upload', () => appsApi.uploadDocument(app.id, f)) }} />
              <button type="button" onClick={() => fileInput.current.click()} disabled={busy === 'upload'} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink">
                {busy === 'upload' ? <FiLoader className="animate-spin" /> : <FiPaperclip />} Upload
              </button>
            </>
          }
        >
          {app.documents.length ? (
            <ul className="divide-y divide-line rounded-lg border border-line text-[13px]">
              {app.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <span className="min-w-0 truncate">{d.name}</span>
                  <span className="flex shrink-0 gap-1">
                    <a href={appsApi.documentUrl(app.id, d.id)} aria-label={`Download ${d.name}`} className="grid size-7 place-items-center rounded text-muted hover:bg-hover hover:text-ink"><FiDownload /></a>
                    <button type="button" onClick={() => run('doc', () => appsApi.deleteDocument(app.id, d.id))} aria-label={`Remove ${d.name}`} className="grid size-7 place-items-center rounded text-muted hover:bg-hover hover:text-ink"><FiTrash2 /></button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-subtle">Certificates, portfolio, signed offer… PDF, Word, images, up to 10 MB.</p>
          )}
        </Section>

        <Section title="Related emails">
          {emails.length ? (
            <ul className="divide-y divide-line rounded-lg border border-line text-[13px]">
              {emails.map((e) => (
                <li key={e.id}>
                  <a href={gmailLink(e.gmail_message_id)} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-hover">
                    <span className="min-w-0">
                      <span className="block truncate">{e.email?.subject || e.title}</span>
                      <span className="block truncate text-[12px] text-muted">{e.email?.from} · {formatDate(e.occurred_at)}</span>
                    </span>
                    <FiExternalLink className="shrink-0 text-muted" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-subtle">Emails about this application show here after a Gmail sync.</p>
          )}
        </Section>
      </div>
    </SidePanel>
  )
}
