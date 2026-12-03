import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/context.js'
import { FaFilePdf, FaFileWord } from 'react-icons/fa6'
import { FiCheck, FiGithub, FiGlobe, FiLinkedin, FiLoader, FiRefreshCw, FiSend, FiSlash, FiZap } from 'react-icons/fi'
import { Link } from 'react-router-dom'
import * as assistantApi from '../../api/assistant.js'
import { getProfile } from '../../api/profile.js'
import { listLetters } from '../../api/coverLetters.js'
import { errorMessage, listResumes } from '../../api/resumes.js'
import { Field, Text, TextArea } from '../../components/fields.jsx'
import SidePanel from '../../components/SidePanel.jsx'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'

const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'
// Profile links that can go in the signature: [key in profile.personal, label, icon].
const LINKS = [['portfolio', 'Portfolio', FiGlobe], ['github', 'GitHub', FiGithub], ['linkedin', 'LinkedIn', FiLinkedin]]
const fieldErrors =(err) => Object.fromEntries(Object.entries(err.response?.data?.errors ?? {}).map(([k, v]) => [k, v[0]]))

/**
 * New email: apply for a job by email. The user gives the employer's address and the job; the AI
 * writes the email; the resume goes along as an attachment; the user approves, then sends.
 */
export default function ComposePanel({ canSend, onClose, onSent }) {
  const [job, setJob] = useState({ to: '', company: '', job_title: '', job_description: '' })
  const [resumes, setResumes] = useState([])
  const [resumeId, setResumeId] = useState('')
  const [email, setEmail] = useState(null) // { subject, body, to_fill }
  const [instruction, setInstruction] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(null)

  const [profileLinks, setProfileLinks] = useState({}) // portfolio / github / linkedin from My Professional Profile
  const [links, setLinks] = useState([]) // the ones going in the signature
  const [letters, setLetters] = useState([]) // Cover Letters: one can become the message
  useEffect(() => { listLetters().then(setLetters, () => {}) }, [])
  const preferred = useAuth().user?.ai_settings?.writing?.default_resume_id // AI Settings → Default resume

  // Only resumes with an uploaded file can be attached.
  useEffect(() => {
    listResumes().then((list) => {
      const files = list.filter((r) => r.file_name)
      setResumes(files)
      setResumeId((id) => id || files.find((r) => r.id === preferred)?.id || files.find((r) => !r.tailored_from_id)?.id || files[0]?.id || '')
    }, () => {})
  }, [preferred])

  // The user's links: all on by default, when the profile has them.
  useEffect(() => {
    getProfile().then((p) => {
      const found = Object.fromEntries(LINKS.map(([k]) => [k, p.data?.personal?.[k]]).filter(([, v]) => v))
      setProfileLinks(found)
      setLinks(Object.keys(found))
    }, () => {})
  }, [])

  const set = (key) => (value) => setJob((j) => ({ ...j, [key]: value }))
  const resume = resumes.find((r) => r.id === Number(resumeId))
  const text = email ? `${email.subject}\n${email.body}` : ''
  const missing = text.match(/\[[^\]]{2,60}\]/g) ?? []

  async function generate() {
    setBusy('generate')
    setErrors({})
    try {
      setEmail(await assistantApi.composeEmail({ ...job, resume_id: resumeId || null, links, instruction: instruction.trim() || null }))
      setInstruction('')
    } catch (err) {
      setErrors(fieldErrors(err))
      if (!err.response?.data?.errors) toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function deliver(send) {
    if (send) {
      const ok = await confirm({ title: `Send your application to ${job.to}?`, text: `From your Gmail${resume ? `, with ${resume.file_name} attached` : ''}. It’s also added to Applications.`, confirmText: 'Send email' })
      if (!ok) return
    }
    setBusy(send ? 'send' : 'draft')
    setErrors({})
    try {
      await assistantApi.sendComposed({ ...job, subject: email.subject, body: email.body, resume_id: resumeId || null, send })
      toast.success(send ? 'Application sent and added to Applications.' : 'Saved as a draft in Gmail.')
      if (send) onSent()
    } catch (err) {
      setErrors(fieldErrors(err))
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <SidePanel title="New email" description="Apply for a job by email. The AI writes it from your resume; you check it and send." width="max-w-[640px]" onClose={onClose} onCancel={onClose} primaryLabel="Close">
      <div className="space-y-6">
        <section className="space-y-4">
          <Field label="To" hint="the employer’s or recruiter’s email" error={errors.to}>
            <Text type="email" value={job.to} onChange={set('to')} placeholder="hr@company.com" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company" hint="optional" error={errors.company}><Text value={job.company} onChange={set('company')} placeholder="From the email address if blank" /></Field>
            <Field label="Job title" error={errors.job_title}><Text value={job.job_title} onChange={set('job_title')} placeholder="e.g. Web Developer" /></Field>
          </div>
          <Field label="Job description" hint="paste it, so the email fits the job" error={errors.job_description}>
            <TextArea value={job.job_description} onChange={set('job_description')} rows={6} />
          </Field>
          <Field label="Resume to attach" hint="pick one" group>
            {resumes.length ? (
              <div role="radiogroup" aria-label="Resume to attach" className="grid gap-2 sm:grid-cols-2">
                {[...resumes, null].map((r) => {
                  const on = r ? Number(resumeId) === r.id : !resumeId
                  const pdf = r?.file_name?.toLowerCase().endsWith('.pdf')
                  const Icon = r ? (pdf ? FaFilePdf : FaFileWord) : FiSlash
                  return (
                    <button key={r?.id ?? 'none'} type="button" role="radio" aria-checked={on} onClick={() => setResumeId(r?.id ?? '')}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left ${on ? 'border-ink bg-hover' : 'border-line hover:bg-hover/60'}`}>
                      <Icon className={`shrink-0 ${r ? (pdf ? 'text-red-600' : 'text-blue-600') : 'text-muted'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{r ? r.title || r.file_name : 'No attachment'}</span>
                        <span className="block truncate text-[12px] text-muted">{r ? (r.tailored_from_id ? `Tailored · ${r.file_name}` : r.file_name) : 'Send the email only'}</span>
                      </span>
                      {on && <FiCheck className="drop-in shrink-0" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="text-[13px] text-muted">No resume file yet. Upload one in My Resume to attach it, or send the email only.</p>
            )}
          </Field>
          <Field label="Links in your signature" group>
            {Object.keys(profileLinks).length ? (
              <div className="flex flex-wrap gap-2">
                {LINKS.filter(([k]) => profileLinks[k]).map(([k, label, Icon]) => {
                  const on = links.includes(k)
                  return (
                    <button key={k} type="button" aria-pressed={on} onClick={() => setLinks((l) => (on ? l.filter((x) => x !== k) : [...l, k]))} title={profileLinks[k]}
                      className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] ${on ? 'border-ink bg-hover' : 'border-line text-muted line-through hover:bg-hover'}`}>
                      <Icon /> {label}
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="text-[13px] text-muted">Add your portfolio, GitHub or LinkedIn in <Link to="/profile" className="text-ink underline underline-offset-2">My Professional Profile</Link> to include them.</p>
            )}
          </Field>
        </section>

        {!email ? (
          <button type="button" onClick={generate} disabled={!!busy || !job.job_title.trim()} className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-4 py-4 text-left hover:bg-hover disabled:opacity-50">
            {busy === 'generate' ? <FiLoader className="shrink-0 animate-spin text-muted" /> : <FiZap className="shrink-0 text-muted" />}
            <span>
              <span className="block text-[13px] font-medium">{busy === 'generate' ? 'Writing your email…' : 'Write the email with AI'}</span>
              <span className="block text-[12px] text-muted">Uses only what’s in your resume. Add the job title at least.</span>
            </span>
          </button>
        ) : (
          <section key={email.subject + email.body.length} className="drop-in space-y-3 border-t border-line pt-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[13px] font-medium">Your email</h3>
              <span className="text-[12px] text-subtle">Written by AI. Read it before sending.</span>
            </div>
            <Field label="Subject" error={errors.subject}>
              <Text value={email.subject} onChange={(v) => setEmail((e) => ({ ...e, subject: v }))} />
            </Field>
            {letters.length > 0 && (
              <label className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                Use a cover letter as the message
                <select value="" onChange={(e) => { const l = letters.find((x) => x.id === Number(e.target.value)); if (l) setEmail((em) => ({ ...em, body: l.body })) }}
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-subtle">
                  <option value="">Choose one from Cover Letters…</option>
                  {letters.map((l) => <option key={l.id} value={l.id}>{[l.position, l.company].filter(Boolean).join(', ')}</option>)}
                </select>
              </label>
            )}
            <Field label="Message" error={errors.body}>
              <TextArea value={email.body} onChange={(v) => setEmail((e) => ({ ...e, body: v }))} rows={11} />
            </Field>
            {resume && (
              <p className="inline-flex items-center gap-2 rounded-md bg-hover/70 px-2.5 py-1.5 text-[12px]">
                <FaFilePdf className="text-red-600" /> {resume.file_name} attached
              </p>
            )}
            {missing.length > 0 && <p className="text-[12px] text-amber-700 dark:text-amber-400">Fill in before sending: {missing.join(', ')}</p>}
            {email.to_fill?.length > 0 && (
              <p className="drop-in text-[12px] text-muted">Left out because it isn’t in your profile (add it yourself if it’s true): {email.to_fill.join('; ')}.</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Change it, e.g. “shorter” or “mention I can start right away”"
                className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
              <button type="button" onClick={generate} disabled={!!busy} className={BTN}>
                {busy === 'generate' ? <FiLoader className="animate-spin" /> : <FiRefreshCw />} Regenerate
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {!canSend && <p className="mr-auto text-[12px] text-muted">To send from here, reconnect Gmail in Integrations.</p>}
              <button type="button" onClick={() => deliver(false)} disabled={!!busy || !canSend || missing.length > 0} className={BTN}>
                {busy === 'draft' && <FiLoader className="animate-spin" />} Save draft in Gmail
              </button>
              <button type="button" onClick={() => deliver(true)} disabled={!!busy || !canSend || missing.length > 0 || !job.to.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
                {busy === 'send' ? <FiLoader className="animate-spin" /> : <FiSend />} Send email
              </button>
            </div>
          </section>
        )}
      </div>
    </SidePanel>
  )
}
