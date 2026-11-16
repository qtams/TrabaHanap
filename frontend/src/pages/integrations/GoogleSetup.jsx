import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiArrowLeft, FiCheck, FiCopy, FiExternalLink, FiLoader, FiX } from 'react-icons/fi'
import { errorMessage } from '../../api/resumes.js'
import * as integrationsApi from '../../api/integrations.js'
import { Field, Text } from '../../components/fields.jsx'
import { toast } from '../../lib/toast.js'

const STEP_KEY = 'google-setup-step' // where they were, so coming back from a Google tab picks up there
const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
]

function readStep() {
  try {
    return Number(localStorage.getItem(STEP_KEY)) || 0
  } catch {
    return 0
  }
}

function Copy({ value, label = 'Copy' }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false) // clipboard blocked: the value is still selectable
    }
  }
  return (
    <button type="button" onClick={copy} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] hover:bg-hover focus-visible:outline-2 focus-visible:outline-ink/30">
      {copied ? <FiCheck className="text-green-700 dark:text-green-400" /> : <FiCopy />} {copied ? 'Copied' : label}
    </button>
  )
}

// A value to type in Google's form: what the field is called there, and what to put in it.
function Value({ field, value, copy }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-[12px] text-muted">{field}</p>
        <p className="text-[13px] break-all">{value}</p>
      </div>
      {copy && <Copy value={copy === true ? value : copy} />}
    </div>
  )
}

function Values({ children }) {
  return <div className="divide-y divide-line rounded-lg border border-line">{children}</div>
}

function Do({ items }) {
  return (
    <ol className="space-y-2 text-[13px]">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-hover text-[11px] tabular-nums text-muted">{i + 1}</span>
          <span className="leading-relaxed">{item}</span>
        </li>
      ))}
    </ol>
  )
}

const B = ({ children }) => <b className="font-medium">{children}</b>

// The steps. link: the Google Cloud page for it. body: what to do there.
function steps({ redirectUri, email }) {
  const you = email || 'your Gmail address'
  return [
    {
      title: 'Before you start',
      short: 'What you need',
      body: (
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed">You’ll make a free “Google app” of your own, so TrabaHanap can read your job emails and add interviews to your calendar. Only you use it.</p>
          <Values>
            <Value field="You need" value="A Google account (the Gmail you want to connect)" />
            <Value field="Time" value="About 10 minutes" />
            <Value field="Cost" value="Free, no credit card" />
          </Values>
          <p className="text-[12px] text-muted">Each step opens the right Google page in a new tab. Keep this window open and come back for the next step.</p>
        </div>
      ),
    },
    {
      title: 'Create a project',
      short: 'Create a project',
      link: 'https://console.cloud.google.com/projectcreate',
      body: (
        <div className="space-y-4">
          <Do items={[
            <>Sign in with <B>{you}</B> if Google asks.</>,
            <>Type a project name, then press <B>Create</B>.</>,
            <>Wait a few seconds until the project is ready, and check its name shows at the top of the page.</>,
          ]} />
          <Values><Value field="Project name" value="TrabaHanap" copy /></Values>
        </div>
      ),
    },
    {
      title: 'Turn on the Gmail API',
      short: 'Gmail API',
      link: 'https://console.cloud.google.com/apis/library/gmail.googleapis.com',
      body: <Do items={[<>Check the project at the top is <B>TrabaHanap</B>.</>, <>Press <B>Enable</B>.</>]} />,
    },
    {
      title: 'Turn on the Google Calendar API',
      short: 'Calendar API',
      link: 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com',
      body: <Do items={[<>Check the project at the top is <B>TrabaHanap</B>.</>, <>Press <B>Enable</B>.</>]} />,
    },
    {
      title: 'Set up the sign-in screen',
      short: 'Sign-in screen',
      link: 'https://console.cloud.google.com/auth/overview',
      body: (
        <div className="space-y-4">
          <Do items={[<>Press <B>Get started</B>.</>, <>Fill in each part with the values below, pressing <B>Next</B> after each.</>, <>Tick the agreement, then press <B>Create</B>.</>]} />
          <Values>
            <Value field="App name" value="TrabaHanap" copy />
            <Value field="User support email" value={you} />
            <Value field="Audience" value="External" />
            <Value field="Contact information" value={you} />
          </Values>
        </div>
      ),
    },
    {
      title: 'Add yourself as a test user',
      short: 'Test user',
      link: 'https://console.cloud.google.com/auth/audience',
      body: (
        <div className="space-y-4">
          <Do items={[<>Under <B>Test users</B>, press <B>Add users</B>.</>, <>Type your Gmail address and press <B>Save</B>.</>]} />
          {email && <Values><Value field="Test user" value={email} copy /></Values>}
          <p className="text-[12px] text-muted">Skipping this gives “Access blocked” when you connect. Leave the app in <B>Testing</B>; don’t press Publish.</p>
        </div>
      ),
    },
    {
      title: 'Allow the permissions',
      short: 'Permissions',
      link: 'https://console.cloud.google.com/auth/scopes',
      body: (
        <div className="space-y-4">
          <Do items={[
            <>Press <B>Add or remove scopes</B>.</>,
            <>At the bottom, under <B>Manually add scopes</B>, paste the lines below and press <B>Add to table</B>.</>,
            <>Press <B>Update</B>, then <B>Save</B>.</>,
          ]} />
          <div className="rounded-lg border border-line">
            <div className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2">
              <p className="text-[12px] text-muted">Scopes to paste</p>
              <Copy value={SCOPES.join('\n')} label="Copy all" />
            </div>
            <ul className="space-y-1 px-3.5 py-2.5 text-[12px] break-all">{SCOPES.map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        </div>
      ),
    },
    {
      title: 'Create the client',
      short: 'Create client',
      link: 'https://console.cloud.google.com/auth/clients/create',
      body: (
        <div className="space-y-4">
          <Do items={[
            <>Set <B>Application type</B> to <B>Web application</B>.</>,
            <>Under <B>Authorized redirect URIs</B>, press <B>Add URI</B> and paste the address below exactly.</>,
            <>Press <B>Create</B>. Google shows your <B>Client ID</B> and <B>Client secret</B>: keep that window open.</>,
          ]} />
          <Values>
            <Value field="Application type" value="Web application" />
            <Value field="Name" value="TrabaHanap" copy />
            <Value field="Authorized redirect URI" value={redirectUri} copy />
          </Values>
        </div>
      ),
    },
    { title: 'Paste your keys', short: 'Paste your keys', form: true },
  ]
}

/**
 * Centre modal that walks the user through making their own Google app, then saves its client ID and
 * secret. Steps on the left (any can be opened), one step at a time on the right.
 */
export default function GoogleSetup({ app, email, startAtForm = false, onClose, onSaved }) {
  const list = steps({ redirectUri: app.redirect_uri, email })
  const last = list.length - 1
  const [step, setStep] = useState(() => (startAtForm ? last : Math.min(readStep(), last)))
  const [form, setForm] = useState({ client_id: app.client_id ?? '', client_secret: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const dialog = useRef(null)
  const current = list[step]

  useEffect(() => {
    try {
      localStorage.setItem(STEP_KEY, String(step))
    } catch {
      // storage blocked: it starts at step 1 next time
    }
  }, [step])

  // Escape closes; the page behind doesn't scroll; focus moves into the dialog.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    dialog.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  async function save() {
    setSaving(true)
    setErrors({})
    try {
      await integrationsApi.saveGoogleApp(form)
      try {
        localStorage.removeItem(STEP_KEY)
      } catch {
        // nothing to clean
      }
      toast.success('Your Google app is saved. Now press Connect on Gmail and Google Calendar.')
      onSaved()
    } catch (err) {
      const fieldErrors = err.response?.data?.errors
      if (fieldErrors) setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v[0]])))
      else toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value.trim() }))

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="google-setup-title">
      <button type="button" aria-label="Close" onClick={onClose} className="fade-in absolute inset-0 bg-black/30 dark:bg-black/60" />

      <div ref={dialog} tabIndex={-1} className="drop-in relative flex max-h-[min(640px,calc(100vh-2rem))] w-full max-w-3xl overflow-hidden rounded-xl border border-line bg-surface shadow-2xl outline-none">
        {/* Steps: any one can be opened; done ones are ticked. */}
        <nav aria-label="Steps" className="hidden w-56 shrink-0 overflow-y-auto border-r border-line bg-hover/50 p-3 md:block">
          <p className="px-2 pt-1 pb-3 text-[13px] font-medium">Set up Gmail and Calendar</p>
          <ol className="space-y-0.5">
            {list.map((s, i) => (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  aria-current={i === step ? 'step' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-ink/30 ${i === step ? 'bg-surface font-medium shadow-sm' : 'text-muted hover:text-ink'}`}
                >
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] tabular-nums ${i < step ? 'bg-ink text-on-ink' : i === step ? 'border border-ink' : 'border border-line'}`}>
                    {i < step ? <FiCheck /> : i + 1}
                  </span>
                  {s.short}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-start justify-between gap-4 px-6 pt-5">
            <div className="min-w-0">
              <p className="text-[12px] text-muted">Step {step + 1} of {list.length}</p>
              <h2 id="google-setup-title" className="mt-0.5 text-[17px] font-semibold tracking-tight">{current.title}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink">
              <FiX />
            </button>
          </header>
          {/* Phones have no step list: a thin progress bar instead. */}
          <div className="mx-6 mt-3 h-1 overflow-hidden rounded-full bg-hover md:hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-ink transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${((step + 1) / list.length) * 100}%` }} />
          </div>

          <div key={step} className="drop-in flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {current.link && (
              <a href={current.link} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 rounded-lg border border-ink px-4 py-3 text-[13px] font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/40">
                Open this page in Google Cloud <FiExternalLink />
              </a>
            )}
            {current.body}
            {current.form && (
              <div className="space-y-4">
                <p className="text-[13px] leading-relaxed">Copy the two values Google showed after you pressed Create. Lost them? Open <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer" className="underline underline-offset-2">your clients</a> and click the TrabaHanap client.</p>
                <Field label="Client ID" hint="ends with .apps.googleusercontent.com" error={errors.client_id}>
                  <Text value={form.client_id} onChange={set('client_id')} placeholder="1234567890-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
                </Field>
                <Field label="Client secret" hint="starts with GOCSPX-" error={errors.client_secret}>
                  <Text type="password" value={form.client_secret} onChange={set('client_secret')} placeholder="GOCSPX-…" autoComplete="new-password" spellCheck={false} />
                </Field>
                <p className="text-[12px] text-muted">The secret is stored encrypted, only used for your account, and never shown again. Saving disconnects Gmail and Calendar if they’re connected; connect them again after.</p>
              </div>
            )}
          </div>

          <footer className="flex items-center justify-between gap-3 border-t border-line px-6 py-3">
            <button type="button" onClick={() => setStep((s) => s - 1)} disabled={step === 0} className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink disabled:invisible">
              <FiArrowLeft /> Back
            </button>
            {current.form ? (
              <button type="button" onClick={save} disabled={saving || !form.client_id || !form.client_secret} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
                {saving && <FiLoader className="animate-spin" />} Save my Google app
              </button>
            ) : (
              <button type="button" onClick={() => setStep((s) => s + 1)} className="rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-on-ink hover:opacity-85">
                {step === 0 ? 'Start' : 'Done, next step'}
              </button>
            )}
          </footer>
        </div>
      </div>
    </div>,
    document.body,
  )
}
