import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FiArchive, FiCalendar, FiCheck, FiExternalLink, FiInbox, FiLoader, FiRefreshCw, FiSend, FiTrash2, FiZap } from 'react-icons/fi'
import * as assistantApi from '../../api/assistant.js'
import { errorMessage } from '../../api/resumes.js'
import SidePanel from '../../components/SidePanel.jsx'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import { gmailLink } from '../applications/labels.js'
import { CATEGORIES, shortDate } from './labels.js'

const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50'

// C. What the AI read in the conversation. Rows without a value are left out.
function Analysis({ t }) {
  const rows = [
    ['From', [t.sender_name, t.sender_email && `<${t.sender_email}>`].filter(Boolean).join(' ')],
    ['Company', t.company],
    ['Position', t.position],
    ['Interview', [t.interview_date, t.interview_time].filter(Boolean).join(', ')],
    ['Meeting link', t.meeting_link && <a key="m" href={t.meeting_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline">{t.meeting_link.replace(/^https?:\/\//, '').slice(0, 40)} <FiExternalLink className="text-[11px]" /></a>],
    ['Reply by', t.deadline],
  ].filter(([, v]) => v)
  return (
    <section className="space-y-3">
      <p className="text-[14px] leading-relaxed">{t.summary}</p>
      {t.requested_action && (
        <p className="rounded-lg bg-hover/70 px-3.5 py-2.5 text-[13px]"><span className="text-muted">Asked of you: </span>{t.requested_action}</p>
      )}
      {rows.length > 0 && (
        <dl className="divide-y divide-line rounded-lg border border-line">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-3.5 py-2 text-[13px]">
              <dt className="shrink-0 text-muted">{k}</dt>
              <dd className="min-w-0 text-right break-words">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

// The conversation, oldest first; the user's own messages are marked "You".
function Messages({ messages }) {
  const [all, setAll] = useState(false)
  const shown = all ? messages : messages.slice(-3)
  return (
    <section className="space-y-3">
      {messages.length > 3 && !all && (
        <button type="button" onClick={() => setAll(true)} className="text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">Show {messages.length - 3} earlier messages</button>
      )}
      {shown.map((m) => (
        <article key={m.id} className={`rounded-lg border px-4 py-3 ${m.from_me ? 'border-line bg-hover/50' : 'border-line'}`}>
          <header className="flex items-baseline justify-between gap-3 text-[12px]">
            <span className="min-w-0 truncate font-medium">{m.from_me ? 'You' : m.from_name || m.from_email}</span>
            <span className="shrink-0 text-muted">{shortDate(m.sent_at)}</span>
          </header>
          <p className="mt-1.5 line-clamp-[12] text-[13px] leading-relaxed whitespace-pre-line">{m.body || '(no text)'}</p>
        </article>
      ))}
    </section>
  )
}

/** One conversation in the right-side panel: what it says, the messages, and D. the reply. */
export default function ThreadPanel({ thread, canSend, archived, onClose, onChanged, onArchive, onDelete }) {
  const [t, setT] = useState(thread)
  const [draft, setDraft] = useState(thread.draft ?? '')
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState(null)
  const missing = draft.match(/\[[^\]]{2,60}\]/g) ?? []

  async function run(action, fn, done) {
    setBusy(action)
    try {
      const updated = await fn()
      setT(updated)
      onChanged(updated)
      if (done) toast.success(done)
      return updated
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const generate = () => run('generate', async () => {
    const updated = await assistantApi.generateReply(t.id, instruction.trim())
    setDraft(updated.draft ?? '')
    setInstruction('')
    return updated
  })

  async function send() {
    const ok = await confirm({ title: `Send this reply to ${t.sender_name || t.sender_email}?`, text: 'It is sent from your Gmail, in this conversation.', confirmText: 'Send reply' })
    if (ok) run('send', () => assistantApi.sendReply(t.id, draft), 'Reply sent.').then((u) => u && setDraft(''))
  }

  const [catLabel, catDot] = CATEGORIES[t.category] ?? CATEGORIES.other
  const lastId = t.messages?.at(-1)?.message_id

  return (
    <SidePanel
      title={t.subject || '(no subject)'}
      description={[t.company, t.position].filter(Boolean).join(', ') || t.sender_email}
      width="max-w-[680px]"
      onClose={onClose}
      footer={
        <div className="mr-auto flex items-center gap-1">
          <button type="button" onClick={() => onArchive(t)} title={archived ? 'Move to inbox' : 'Archive'} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink">
            {archived ? <FiInbox /> : <FiArchive />} {archived ? 'Move to inbox' : 'Archive'}
          </button>
          <button type="button" onClick={() => onDelete(t)} title="Delete from TrabaHanap" aria-label="Delete" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-red-700 dark:hover:text-red-400">
            <FiTrash2 />
          </button>
          {lastId && <a href={gmailLink(lastId)} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">Open in Gmail <FiExternalLink className="text-[12px]" /></a>}
        </div>
      }
    >
      <div className="space-y-7">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5"><span className={`size-1.5 rounded-full ${catDot}`} /> {catLabel}</span>
          {t.category === 'interview' && <Link to="/interviews" className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 hover:bg-hover"><FiCalendar /> Interview Scheduler</Link>}
          {t.needs_reply && <span className="rounded-md bg-blue-50 px-2 py-0.5 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">Needs your reply</span>}
          {t.needs_reply && (
            <button type="button" onClick={() => run('done', () => assistantApi.markDone(t.id), 'Marked as done.')} disabled={!!busy} className="ml-auto inline-flex items-center gap-1 text-muted hover:text-ink">
              <FiCheck /> No reply needed
            </button>
          )}
        </div>

        <Analysis t={t} />
        <Messages messages={t.messages ?? []} />

        {/* D. The reply: the AI writes it, the user edits and approves it. */}
        <section className="space-y-3 border-t border-line pt-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium">Your reply</h3>
            {draft && <span className="text-[12px] text-subtle">Written by AI. Read it before sending.</span>}
          </div>

          {draft || busy === 'generate' ? (
            <div key={t.draft} className="drop-in space-y-3">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => draft !== (t.draft ?? '') && assistantApi.saveDraft(t.id, draft).then(setT, () => {})}
                rows={9}
                disabled={busy === 'generate'}
                className="w-full resize-y rounded-lg border border-line bg-surface px-3.5 py-3 text-[13px] leading-relaxed outline-none focus:border-subtle disabled:opacity-50"
              />
              {missing.length > 0 && (
                <p className="text-[12px] text-amber-700 dark:text-amber-400">Fill in before sending: {missing.join(', ')}</p>
              )}
            </div>
          ) : (
            <button type="button" onClick={generate} disabled={!!busy} className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-4 py-4 text-left hover:bg-hover">
              <FiZap className="shrink-0 text-muted" />
              <span>
                <span className="block text-[13px] font-medium">Write a reply with AI</span>
                <span className="block text-[12px] text-muted">Answers what they asked, using only what you’ve told TrabaHanap. You approve before it’s sent.</span>
              </span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={draft ? 'Change it, e.g. “ask to move it to Friday”' : 'Optional: what to say, e.g. “accept and confirm”'}
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] outline-none placeholder:text-subtle focus:border-subtle"
            />
            <button type="button" onClick={generate} disabled={!!busy} className={BTN}>
              {busy === 'generate' ? <FiLoader className="animate-spin" /> : draft ? <FiRefreshCw /> : <FiZap />} {draft ? 'Regenerate' : 'Generate reply'}
            </button>
          </div>

          {draft && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {!canSend && <p className="mr-auto text-[12px] text-muted">To send from here, reconnect Gmail in Integrations.</p>}
              <button type="button" onClick={() => run('gdraft', () => assistantApi.saveGmailDraft(t.id, draft), 'Saved as a draft in Gmail.')} disabled={!!busy || !canSend || missing.length > 0} className={BTN}>
                {busy === 'gdraft' && <FiLoader className="animate-spin" />} Save draft in Gmail
              </button>
              <button type="button" onClick={send} disabled={!!busy || !canSend || missing.length > 0 || !draft.trim()} className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40">
                {busy === 'send' ? <FiLoader className="animate-spin" /> : <FiSend />} Send reply
              </button>
            </div>
          )}
        </section>
      </div>
    </SidePanel>
  )
}
