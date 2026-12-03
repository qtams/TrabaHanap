import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiArrowLeft, FiCheck, FiX, FiZap } from 'react-icons/fi'
import { PAGE_COUNTS, PAPER } from '../resumeFile.js'

const PAGE_HINTS = {
  1: ['One page', 'Recommended for most jobs, fresh graduates and up to about 5 years of experience.'],
  2: ['Two pages', 'For longer careers: 5+ years, many projects or certifications.'],
  3: ['Three pages', 'Senior, academic or technical roles with a long track record.'],
}

const COPY = {
  build: { title: 'Build your resume', start: 'Build my resume', about: 'The AI writes it from your Professional Profile, using only what’s there.' },
  improve: { title: 'Make it stronger', start: 'Make it stronger', about: 'The AI rewrites this version as a new one; the original stays as it is.' },
}

// A choice card: title, one-line hint, and a small drawing (pages stacked, or the paper's shape).
export function Card({ on, onClick, title, hint, art }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`flex w-full items-center gap-4 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ink/30 ${on ? 'border-ink bg-hover' : 'border-line hover:bg-hover/60'}`}>
      <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center">{art}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-snug text-muted">{hint}</span>
      </span>
      <span className={`grid size-5 shrink-0 place-items-center rounded-full ${on ? 'bg-ink text-on-ink' : 'border border-line'}`}>{on && <FiCheck className="text-[11px]" />}</span>
    </button>
  )
}

export const Sheet = ({ w, h, offset = 0 }) => (
  <span className="absolute rounded-[2px] border border-subtle bg-surface" style={{ width: w, height: h, transform: `translate(${offset}px, ${-offset}px)` }} />
)

/**
 * Before the AI builds or strengthens a resume: step 1 how many pages, step 2 paper size, step 3 review.
 * onStart({ pages, paper }) runs the action; the choices are also kept for downloads.
 */
export default function ResumeOptionsModal({ action, pages: startPages, paper: startPaper, onStart, onClose }) {
  const [step, setStep] = useState(0)
  const [pages, setPages] = useState(startPages)
  const [paper, setPaper] = useState(startPaper)
  const dialog = useRef(null)
  const copy = COPY[action]
  const steps = ['Pages', 'Paper size', 'Review']
  const last = step === steps.length - 1
  const next = () => (last ? onStart({ pages, paper }) : setStep((s) => s + 1))

  useEffect(() => {
    dialog.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="resume-options-title">
      <button type="button" aria-label="Close" onClick={onClose} className="fade-in absolute inset-0 bg-black/30 dark:bg-black/60" />
      <div ref={dialog} tabIndex={-1} className="drop-in relative w-full max-w-lg rounded-xl border border-line bg-surface shadow-2xl outline-none">
        <header className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <p className="text-[12px] text-muted">{copy.title} · step {step + 1} of {steps.length}</p>
            <h2 id="resume-options-title" className="mt-0.5 text-[17px] font-semibold tracking-tight">
              {['How many pages?', 'Which paper size?', 'Ready to start'][step]}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"><FiX /></button>
        </header>

        {/* Progress: one bar per step */}
        <ol className="mt-4 flex gap-1.5 px-6" aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s} className="flex-1">
              <button type="button" onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined} className="w-full text-left">
                <span className={`block h-1 rounded-full transition-colors ${i <= step ? 'bg-ink' : 'bg-line'}`} />
                <span className={`mt-1.5 block text-[11px] ${i === step ? 'font-medium text-ink' : 'text-subtle'}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        <div key={step} className="drop-in space-y-2 px-6 pt-4 pb-5" role={last ? undefined : 'radiogroup'} aria-label={steps[step]}>
          {step === 0 && PAGE_COUNTS.map((n) => (
            <Card key={n} on={pages === n} onClick={() => setPages(n)} title={PAGE_HINTS[n][0]} hint={PAGE_HINTS[n][1]}
              art={<span className="relative grid place-items-center">{[...Array(n)].map((_, i) => <Sheet key={i} w={22} h={28} offset={(i - (n - 1) / 2) * 4} />)}</span>} />
          ))}

          {step === 1 && Object.entries(PAPER).map(([key, p]) => (
            <Card key={key} on={paper === key} onClick={() => setPaper(key)} title={p.label} hint={p.hint}
              art={<span className="relative grid place-items-center"><Sheet w={30} h={30 * (p.h / p.w)} /></span>} />
          ))}

          {last && (
            <div className="space-y-3">
              <dl className="divide-y divide-line rounded-lg border border-line text-[13px]">
                {[['Pages', PAGE_HINTS[pages][0], 0], ['Paper', `${PAPER[paper].label} (${PAPER[paper].hint})`, 1], ['Margins', '0.5 in on all sides', null]].map(([k, v, s]) => (
                  <div key={k} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-muted">{k}</dt>
                    <dd className="flex items-center gap-3 text-right">
                      {v}
                      {s !== null && <button type="button" onClick={() => setStep(s)} className="text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">Change</button>}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-[12px] leading-relaxed text-muted">{copy.about} It’s written to fit {pages === 1 ? 'one page' : `${pages} pages`} and never adds experience, numbers or skills you don’t have.</p>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-6 py-3">
          {step > 0
            ? <button type="button" onClick={() => setStep((s) => s - 1)} className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink"><FiArrowLeft /> Back</button>
            : <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink">Cancel</button>}
          <button type="button" onClick={next} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-on-ink hover:opacity-85">
            {last ? <><FiZap /> {copy.start}</> : 'Next'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
