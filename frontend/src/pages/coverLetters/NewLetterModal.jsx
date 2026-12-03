import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiArrowLeft, FiBriefcase, FiCheck, FiFileText, FiSearch, FiUser, FiX, FiZap } from 'react-icons/fi'
import { listApplications } from '../../api/applications.js'
import { listJobs } from '../../api/jobs.js'
import { listResumes } from '../../api/resumes.js'
import { useAuth } from '../../auth/context.js'
import { Field, Text, TextArea } from '../../components/fields.jsx'
import { Card, Sheet } from '../resume/component/ResumeOptionsModal.jsx'
import { PAPER } from '../resume/resumeFile.js'
import Loading from '../../components/Loading.jsx'

const SOURCES = [['saved', 'Saved job', FiBriefcase], ['application', 'Application', FiFileText], ['typed', 'Type it in', FiSearch]]
const TONES = [['formal', 'Formal', 'Respectful and traditional: banks, government, big companies.'], ['warm', 'Warm', 'Friendly but professional: most jobs.'], ['direct', 'Direct', 'Confident, no filler: startups, tech, sales.']]
const LENGTHS = [['short', 'Short', 'About 150–200 words.'], ['standard', 'Standard', 'About 250–300 words.'], ['long', 'Long', 'About 350–400 words.']]
const STEPS = ['Job', 'Resume', 'Style', 'Paper', 'Review']
const TITLES = ['Which job is it for?', 'Which resume should it use?', 'How should it sound?', 'Which paper size?', 'Ready to write']

// A list item to pick (a saved job or an application).
function Pick({ on, onClick, title, sub }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left ${on ? 'bg-hover' : 'hover:bg-hover/60'}`}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{title}</span>
        <span className="block truncate text-[12px] text-muted">{sub}</span>
      </span>
      {on && <FiCheck className="drop-in shrink-0" />}
    </button>
  )
}

/** New cover letter, step by step: the job, the resume, tone and length, paper, then review. onWrite(payload). */
export default function NewLetterModal({ onWrite, onClose }) {
  const writing = useAuth().user?.ai_settings?.writing ?? {}
  const [step, setStep] = useState(0)
  const [source, setSource] = useState('saved')
  const [saved, setSaved] = useState(null)
  const [apps, setApps] = useState(null)
  const [resumes, setResumes] = useState([])
  const [query, setQuery] = useState('')
  const [form, setForm] = useState({ job_posting_id: null, application_id: null, company: '', position: '', job_description: '' })
  const [resumeId, setResumeId] = useState(null) // null: the Professional Profile
  const [tone, setTone] = useState(writing.letter_tone ?? 'warm')
  const [length, setLength] = useState(writing.letter_length ?? 'standard')
  const [paper, setPaper] = useState('letter')
  const [instruction, setInstruction] = useState('')
  const dialog = useRef(null)

  useEffect(() => {
    listJobs({ saved: true }).then(setSaved, () => setSaved([]))
    listApplications().then((r) => setApps(r.applications), () => setApps([]))
    listResumes().then((list) => {
      const usable = list.filter((r) => r.data)
      setResumes(usable)
      setResumeId(usable.find((r) => r.id === writing.default_resume_id)?.id ?? usable.find((r) => !r.tailored_from_id)?.id ?? null)
    }, () => {})
  }, [writing.default_resume_id])

  useEffect(() => {
    dialog.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const choose = (fields) => setForm({ job_posting_id: null, application_id: null, company: '', position: '', job_description: '', ...fields })
  const jobChosen = source === 'typed' ? form.position.trim() : form.job_posting_id || form.application_id
  const last = step === STEPS.length - 1
  const q = query.trim().toLowerCase()
  const match = (...t) => !q || t.join(' ').toLowerCase().includes(q)
  const resume = resumes.find((r) => r.id === resumeId)

  function next() {
    if (!last) return setStep((s) => s + 1)
    onWrite({ ...form, resume_id: resumeId, tone, length, paper, instruction: instruction.trim() || null })
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="new-letter-title">
      <button type="button" aria-label="Close" onClick={onClose} className="fade-in absolute inset-0 bg-black/30 dark:bg-black/60" />
      <div ref={dialog} tabIndex={-1} className="drop-in relative flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-2xl outline-none">
        <header className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <p className="text-[12px] text-muted">New cover letter · step {step + 1} of {STEPS.length}</p>
            <h2 id="new-letter-title" className="mt-0.5 text-[17px] font-semibold tracking-tight">{TITLES[step]}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"><FiX /></button>
        </header>

        <ol className="mt-4 flex gap-1.5 px-6" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1">
              <button type="button" onClick={() => (i === 0 || jobChosen) && setStep(i)} aria-current={i === step ? 'step' : undefined} className="w-full text-left">
                <span className={`block h-1 rounded-full transition-colors ${i <= step ? 'bg-ink' : 'bg-line'}`} />
                <span className={`mt-1.5 block text-[11px] ${i === step ? 'font-medium text-ink' : 'text-subtle'}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        <div key={step} className="drop-in min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pt-4 pb-5">
          {step === 0 && (
            <>
              <div role="tablist" aria-label="Where the job comes from" className="grid grid-cols-3 rounded-lg border border-line p-0.5">
                {SOURCES.map(([k, label, Icon]) => (
                  <button key={k} type="button" role="tab" aria-selected={source === k} onClick={() => { setSource(k); choose({}); setQuery('') }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] ${source === k ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:text-ink'}`}>
                    <Icon /> {label}
                  </button>
                ))}
              </div>
              {source !== 'typed' && (
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by job title or company" aria-label="Search"
                  className="w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
              )}
              {source === 'saved' && (
                <div role="radiogroup" aria-label="Saved jobs" className="max-h-64 space-y-0.5 overflow-y-auto">
                  {saved === null ? <Loading>Loading…</Loading>
                    : saved.filter((j) => match(j.title, j.company)).map((j) => (
                      <Pick key={j.id} on={form.job_posting_id === j.id} onClick={() => choose({ job_posting_id: j.id })} title={j.title} sub={[j.company, j.location].filter(Boolean).join(' · ')} />
                    ))}
                  {saved?.length === 0 && <p className="py-6 text-center text-[13px] text-muted">No saved jobs yet. Save jobs in AI Job Finder, or type one in.</p>}
                </div>
              )}
              {source === 'application' && (
                <div role="radiogroup" aria-label="Applications" className="max-h-64 space-y-0.5 overflow-y-auto">
                  {apps === null ? <Loading>Loading…</Loading>
                    : apps.filter((a) => match(a.position, a.company)).slice(0, 100).map((a) => (
                      <Pick key={a.id} on={form.application_id === a.id} onClick={() => choose({ application_id: a.id })} title={a.position} sub={a.company} />
                    ))}
                  {apps?.length === 0 && <p className="py-6 text-center text-[13px] text-muted">No applications yet.</p>}
                </div>
              )}
              {source === 'typed' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Job title"><Text value={form.position} onChange={(v) => setForm((f) => ({ ...f, position: v }))} placeholder="e.g. Web Developer" /></Field>
                  <Field label="Company" hint="optional"><Text value={form.company} onChange={(v) => setForm((f) => ({ ...f, company: v }))} /></Field>
                  <Field label="Job description" hint="paste it, so the letter fits the job" className="sm:col-span-2">
                    <TextArea value={form.job_description} onChange={(v) => setForm((f) => ({ ...f, job_description: v }))} rows={6} />
                  </Field>
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <div role="radiogroup" aria-label="Resume" className="space-y-2">
              {resumes.map((r) => (
                <Card key={r.id} on={resumeId === r.id} onClick={() => setResumeId(r.id)} title={r.title || r.file_name}
                  hint={r.tailored_from_id ? `Tailored${r.job_title ? ` for ${r.job_title}` : ''}` : 'Your resume'} art={<FiFileText className="text-[20px] text-muted" />} />
              ))}
              <Card on={resumeId === null} onClick={() => setResumeId(null)} title="My Professional Profile" hint="Use everything in your profile instead of one resume." art={<FiUser className="text-[20px] text-muted" />} />
            </div>
          )}

          {step === 2 && (
            <>
              <p className="text-[12px] font-medium text-muted">Tone</p>
              <div role="radiogroup" aria-label="Tone" className="space-y-2">
                {TONES.map(([k, t, h]) => <Card key={k} on={tone === k} onClick={() => setTone(k)} title={t} hint={h} art={<span className="text-[18px]">{{ formal: 'Aa', warm: 'Hi', direct: '→' }[k]}</span>} />)}
              </div>
              <p className="pt-2 text-[12px] font-medium text-muted">Length</p>
              <div role="radiogroup" aria-label="Length" className="grid grid-cols-3 gap-2">
                {LENGTHS.map(([k, t, h]) => (
                  <button key={k} type="button" role="radio" aria-checked={length === k} onClick={() => setLength(k)} title={h}
                    className={`rounded-lg border px-3 py-2 text-left ${length === k ? 'border-ink bg-hover' : 'border-line hover:bg-hover/60'}`}>
                    <span className="block text-[13px] font-medium">{t}</span>
                    <span className="block text-[11px] text-muted">{h}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <div role="radiogroup" aria-label="Paper size" className="space-y-2">
              {Object.entries(PAPER).map(([key, p]) => (
                <Card key={key} on={paper === key} onClick={() => setPaper(key)} title={p.label} hint={`${p.hint} · one page, 0.5 in margins`}
                  art={<span className="relative grid place-items-center"><Sheet w={30} h={30 * (p.h / p.w)} /></span>} />
              ))}
            </div>
          )}

          {last && (
            <div className="space-y-3">
              <dl className="divide-y divide-line rounded-lg border border-line text-[13px]">
                {[
                  ['Job', form.position || [saved?.find((j) => j.id === form.job_posting_id), apps?.find((a) => a.id === form.application_id)].filter(Boolean).map((x) => `${x.title ?? x.position}${x.company ? `, ${x.company}` : ''}`)[0], 0],
                  ['Resume', resume ? resume.title || resume.file_name : 'My Professional Profile', 1],
                  ['Style', `${TONES.find(([k]) => k === tone)[1]}, ${LENGTHS.find(([k]) => k === length)[1].toLowerCase()}`, 2],
                  ['Paper', `${PAPER[paper].label}, one page, 0.5 in margins`, 3],
                ].map(([k, v, s]) => (
                  <div key={k} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-muted">{k}</dt>
                    <dd className="flex min-w-0 items-center gap-3 text-right"><span className="truncate">{v}</span>
                      <button type="button" onClick={() => setStep(s)} className="shrink-0 text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">Change</button>
                    </dd>
                  </div>
                ))}
              </dl>
              <Field label="Anything to mention?" hint="optional">
                <Text value={instruction} onChange={setInstruction} placeholder="e.g. I can start right away, I’m open to relocating" maxLength={300} />
              </Field>
              <p className="text-[12px] leading-relaxed text-muted">Written only from your resume: no invented experience, numbers or skills, and no [brackets] to fill in.</p>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-6 py-3">
          {step > 0
            ? <button type="button" onClick={() => setStep((s) => s - 1)} className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink"><FiArrowLeft /> Back</button>
            : <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink">Cancel</button>}
          <button type="button" onClick={next} disabled={!jobChosen} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
            {last ? <><FiZap /> Write my cover letter</> : 'Next'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
