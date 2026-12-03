import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FaFilePdf, FaFileWord, FaPrint } from 'react-icons/fa6'
import { FiEdit2, FiLoader, FiMail, FiPlus, FiRefreshCw, FiTrash2 } from 'react-icons/fi'
import * as lettersApi from '../../api/coverLetters.js'
import { errorMessage } from '../../api/resumes.js'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import { timeAgo } from '../jobs/labels.js'
import { PAPER, printResume } from '../resume/resumeFile.js'
import LetterSheet from './LetterSheet.jsx'
import NewLetterModal from './NewLetterModal.jsx'
import { downloadLetterDocx, downloadLetterPdf } from './letterFile.js'
import Loading from '../../components/Loading.jsx'

const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'

// Where a letter is used, as small tags in the list and above the letter.
function Tags({ l }) {
  return (
    <span className="flex flex-wrap gap-1">
      {l.application && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">In Applications</span>}
      {l.job_posting_id && <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted">AI Job Finder</span>}
    </span>
  )
}

export default function CoverLettersPage() {
  const [letters, setLetters] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(null) // write | rewrite | save | pdf | word
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [instruction, setInstruction] = useState('')

  useEffect(() => {
    lettersApi.listLetters().then((list) => { setLetters(list); setOpenId(list[0]?.id ?? null) }, (err) => { toast.error(errorMessage(err)); setLetters([]) })
  }, [])

  const letter = letters?.find((l) => l.id === openId)
  const put = (l) => setLetters((list) => [l, ...list.filter((x) => x.id !== l.id)])

  async function act(key, fn, done) {
    setBusy(key)
    try {
      const l = await fn()
      if (l?.id) put(l)
      if (done) toast.success(done)
      return l
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function write(payload) {
    setCreating(false)
    const l = await act('write', () => lettersApi.createLetter(payload), 'Cover letter written. Read it, then download or send it.')
    if (l) { setOpenId(l.id); setEditing(false) }
  }

  const open = (id) => { setOpenId(id); setEditing(false); setInstruction('') }
  const startEdit = () => { setDraft(letter.body); setEditing(true) }
  const save = () => act('save', () => lettersApi.updateLetter(letter.id, { body: draft }), 'Saved.').then((l) => l && setEditing(false))
  const rewrite = () => act('rewrite', () => lettersApi.rewriteLetter(letter.id, instruction.trim()), 'Rewritten.').then((l) => l && setInstruction(''))
  const setPaper = (paper) => act('paper', () => lettersApi.updateLetter(letter.id, { paper }))

  async function download(kind) {
    setBusy(kind)
    try {
      if (kind === 'pdf') {
        const pages = await downloadLetterPdf(letter)
        toast.success(pages > 1 ? `PDF downloaded (${pages} pages: shorten it to fit one).` : 'PDF downloaded.')
      } else {
        await downloadLetterDocx(letter)
        toast.success('Word file downloaded.')
      }
    } catch {
      toast.error('Could not make the file.')
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    const ok = await confirm({ title: 'Delete this cover letter?', text: 'Applications that use it keep their copy.', confirmText: 'Delete', tone: 'danger' })
    if (!ok) return
    try {
      await lettersApi.deleteLetter(letter.id)
      const rest = letters.filter((x) => x.id !== letter.id)
      setLetters(rest)
      setOpenId(rest[0]?.id ?? null)
      toast.success('Cover letter deleted.')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const modal = creating && <NewLetterModal onWrite={write} onClose={() => setCreating(false)} />

  if (letters === null) return <Loading>Loading cover letters…</Loading>

  if (!letters.length && busy !== 'write') {
    return (
      <div className="mx-auto max-w-xl pt-10 text-center">
        <h2 className="text-xl font-semibold tracking-tight">Cover letters</h2>
        <p className="mx-auto mt-2 max-w-md text-[13px] text-muted">One letter per job, written by the AI from your resume, ready to download or send. Letters you write in AI Job Finder show up here too.</p>
        <button type="button" onClick={() => setCreating(true)} className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-on-ink hover:opacity-85"><FiPlus /> New cover letter</button>
        {modal}
      </div>
    )
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
      {modal}
      <aside className="space-y-3">
        <button type="button" onClick={() => setCreating(true)} disabled={!!busy} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-2 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-50">
          <FiPlus /> New cover letter
        </button>
        <ul className="space-y-1">
          {busy === 'write' && (
            <li className="drop-in flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 text-[13px] text-muted"><FiLoader className="animate-spin" /> Writing your letter…</li>
          )}
          {letters.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => open(l.id)} aria-current={l.id === openId ? 'true' : undefined}
                className={`w-full rounded-lg px-3 py-2.5 text-left ${l.id === openId ? 'bg-hover' : 'hover:bg-hover/60'}`}>
                <span className="block truncate text-[13px] font-medium">{l.position}</span>
                <span className="block truncate text-[12px] text-muted">{l.company || 'Company not stated'} · {timeAgo(l.updated_at)}</span>
                <span className="mt-1 block"><Tags l={l} /></span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {letter && (
        <section key={letter.id} className="drop-in min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold tracking-tight">{letter.position}</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                {letter.company || 'Company not stated'}
                {letter.resume && <> · from {letter.resume.title || letter.resume.file_name}</>}
                {letter.application && <> · <Link to={`/applications?open=${letter.application.id}`} className="underline underline-offset-2 hover:text-ink">open application</Link></>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => download('pdf')} disabled={!!busy || editing} className={BTN}>{busy === 'pdf' ? <FiLoader className="animate-spin" /> : <FaFilePdf className="text-red-600" />} PDF</button>
              <button type="button" onClick={() => download('word')} disabled={!!busy || editing} className={BTN}>{busy === 'word' ? <FiLoader className="animate-spin" /> : <FaFileWord className="text-blue-600" />} Word</button>
              <button type="button" onClick={() => printResume(letter.paper)} disabled={!!busy || editing} className={BTN}><FaPrint className="text-muted" /> Print</button>
              <Link to="/gmail-assistant" className={BTN} title="New email in Gmail Assistant can use this letter as the message"><FiMail /> Send</Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-subtle">Paper</span>
              <div role="radiogroup" aria-label="Paper size" className="inline-flex rounded-md border border-line p-0.5">
                {Object.entries(PAPER).map(([key, p]) => (
                  <button key={key} type="button" role="radio" aria-checked={letter.paper === key} title={p.hint} onClick={() => setPaper(key)} disabled={!!busy}
                    className={`rounded px-2.5 py-1 text-[12px] transition-colors ${letter.paper === key ? 'bg-ink font-medium text-on-ink' : 'text-muted hover:text-ink'}`}>
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="text-[12px] text-subtle">One page · 0.5 in margins</span>
            </div>
            <div className="flex items-center gap-1">
              {editing ? (
                <>
                  <button type="button" onClick={() => setEditing(false)} className="rounded-md px-3 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink">Cancel</button>
                  <button type="button" onClick={save} disabled={busy === 'save' || !draft.trim()} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
                    {busy === 'save' && <FiLoader className="animate-spin" />} Save
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={startEdit} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink"><FiEdit2 /> Edit</button>
                  <button type="button" onClick={remove} disabled={!!busy} aria-label="Delete cover letter" title="Delete" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-red-700 dark:hover:text-red-400"><FiTrash2 /></button>
                </>
              )}
            </div>
          </div>

          {editing ? (
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={22} aria-label="Cover letter"
              className="drop-in w-full resize-y rounded-lg border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed outline-none focus:border-subtle" />
          ) : (
            <div key={letter.body} className={`drop-in transition-opacity ${busy === 'rewrite' ? 'opacity-50' : ''}`}><LetterSheet body={letter.body} paper={letter.paper} /></div>
          )}

          {!editing && (
            <div className="flex flex-wrap items-center gap-2">
              <input value={instruction} onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && rewrite()}
                placeholder="Change it, e.g. “shorter”, “more formal”, “mention I can start right away”" maxLength={300}
                className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] outline-none placeholder:text-subtle focus:border-subtle" />
              <button type="button" onClick={rewrite} disabled={!!busy} className={BTN}>
                {busy === 'rewrite' ? <FiLoader className="animate-spin" /> : <FiRefreshCw />} {busy === 'rewrite' ? 'Rewriting…' : 'Rewrite with AI'}
              </button>
            </div>
          )}

          {letter.add_if_true?.length > 0 && (
            <div className="rounded-lg bg-hover/60 px-4 py-3">
              <p className="text-[12px] font-medium">Add these if they’re true</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-muted">{letter.add_if_true.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
