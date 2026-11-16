import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiCheck, FiLoader, FiSend, FiZap } from 'react-icons/fi'
import * as assistantApi from '../../api/assistant.js'
import { errorMessage } from '../../api/resumes.js'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import { CATEGORIES, shortDate } from './labels.js'

// One reply waiting for approval: what they wrote, the AI's reply (editable), and the decision.
function DraftCard({ d, canSend, onOpen, onDone }) {
  const [text, setText] = useState(d.draft)
  const [busy, setBusy] = useState(null)
  const [showTheirs, setShowTheirs] = useState(false)
  const missing = text.match(/\[[^\]]{2,60}\]/g) ?? []
  const [, dot] = CATEGORIES[d.category] ?? CATEGORIES.other

  async function approve() {
    setBusy('send')
    try {
      await assistantApi.sendReply(d.id, text)
      toast.success(`Sent to ${d.sender_name || d.sender_email}.`)
      onDone(d)
    } catch (err) {
      toast.error(errorMessage(err))
      setBusy(null)
    }
  }

  async function discard() {
    setBusy('discard')
    try {
      await assistantApi.saveDraft(d.id, null)
      toast('Draft discarded. The conversation stays in your inbox.')
      onDone(d)
    } catch (err) {
      toast.error(errorMessage(err))
      setBusy(null)
    }
  }

  return (
    <article className="drop-in overflow-hidden rounded-xl border border-line">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13px]">
            <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dot}`} />
            <span className="font-medium">To {d.sender_name || d.sender_email}</span>
            {d.company && <span className="truncate text-muted">{d.company}</span>}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-muted">Re: {d.subject}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-[12px]">
          {d.deadline && <span className="text-amber-700 dark:text-amber-400">Reply by {d.deadline}</span>}
          <span className="text-muted">{shortDate(d.last_message_at)}</span>
        </div>
      </header>

      <div className="space-y-4 px-5 py-4">
        {/* What they asked, so the reply can be judged without opening the conversation. */}
        <div className="rounded-lg bg-hover/60 px-3.5 py-2.5 text-[13px]">
          <p><span className="text-muted">They wrote: </span>{d.summary}</p>
          {d.requested_action && <p className="mt-0.5"><span className="text-muted">Asked of you: </span>{d.requested_action}</p>}
          {d.their_message && (
            <>
              <button type="button" onClick={() => setShowTheirs(!showTheirs)} className="mt-1 text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">
                {showTheirs ? 'Hide their email' : 'Show their email'}
              </button>
              {showTheirs && <p className="drop-in mt-2 border-l-2 border-line pl-3 text-[12px] leading-relaxed whitespace-pre-line text-muted">{d.their_message}</p>}
            </>
          )}
        </div>

        <label className="block">
          <span className="flex items-center justify-between gap-3 text-[12px]">
            <span className="font-medium">Your reply</span>
            <span className="text-subtle">Written by AI. Edit anything before you approve.</span>
          </span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(14, Math.max(6, text.split('\n').length + 1))}
            onBlur={() => text !== d.draft && assistantApi.saveDraft(d.id, text).catch(() => {})}
            className="mt-1.5 w-full resize-y rounded-lg border border-line bg-surface px-3.5 py-3 text-[13px] leading-relaxed outline-none focus:border-subtle" />
        </label>
        {missing.length > 0 && <p className="text-[12px] text-amber-700 dark:text-amber-400">Fill in before sending: {missing.join(', ')}</p>}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        <button type="button" onClick={() => onOpen(d)} className="rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink">Open conversation</button>
        <button type="button" onClick={discard} disabled={!!busy} className="rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink disabled:opacity-50">
          {busy === 'discard' ? 'Discarding…' : 'Discard'}
        </button>
        <button
          type="button"
          onClick={approve}
          disabled={!!busy || !canSend || missing.length > 0 || !text.trim()}
          title={!canSend ? 'Reconnect Gmail in Integrations to send' : missing.length ? 'Fill in the [brackets] first' : 'Send this reply from your Gmail'}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-40"
        >
          {busy === 'send' ? <FiLoader className="animate-spin" /> : <FiCheck />} Approve and send
        </button>
      </footer>
    </article>
  )
}

/** Every AI-written reply in one place, waiting for the user's approval. */
export default function DraftsView({ canSend, onOpen, onChanged }) {
  const [data, setData] = useState(null) // { drafts, write }
  const [writing, setWriting] = useState(null) // { done, total }

  const load = useCallback(() => assistantApi.getDrafts().then(setData, (err) => { toast.error(errorMessage(err)); setData({ drafts: [], write: [] }) }), [])
  useEffect(() => { load() }, [load])

  const done = (d) => {
    setData((x) => ({ ...x, drafts: x.drafts.filter((y) => y.id !== d.id) }))
    onChanged()
  }

  // Drafts for every conversation that needs a reply and has none yet (one AI call each).
  async function writeAll() {
    const ids = data.write
    const ok = await confirm({
      title: `Write ${ids.length} ${ids.length === 1 ? 'reply' : 'replies'}?`,
      text: 'The AI writes a draft for each conversation that needs your reply (about ₱1 each). Nothing is sent until you approve it.',
      confirmText: 'Write drafts',
    })
    if (!ok) return
    try {
      for (const [i, id] of ids.entries()) {
        setWriting({ done: i, total: ids.length })
        await assistantApi.generateReply(id)
      }
      toast.success('Drafts are ready for review.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setWriting(null)
      await load()
      onChanged()
    }
  }

  if (!data) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading drafts…</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {data.drafts.length ? `${data.drafts.length} ${data.drafts.length === 1 ? 'reply is' : 'replies are'} waiting for your approval. Nothing is sent until you press Approve and send.` : 'No drafts waiting.'}
        </p>
        {data.write.length > 0 && (
          <button type="button" onClick={writeAll} disabled={!!writing} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-70">
            {writing ? <FiLoader className="animate-spin" /> : <FiZap />}
            {writing ? `Writing ${writing.done + 1} of ${writing.total}…` : `Write drafts for ${data.write.length} more`}
          </button>
        )}
      </div>
      {!canSend && data.drafts.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-2.5 text-[13px] dark:border-amber-900 dark:bg-amber-950/30">
          To send approved replies, <Link to="/integrations" className="underline underline-offset-2">reconnect Gmail</Link> and allow “Manage drafts and send emails”.
        </p>
      )}
      {data.drafts.length ? (
        <div className="space-y-4">
          {data.drafts.map((d) => <DraftCard key={d.id} d={d} canSend={canSend} onOpen={onOpen} onDone={done} />)}
        </div>
      ) : (
        <p className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-line px-4 py-12 text-center text-[13px] text-muted">
          <FiSend className="text-subtle" />
          {data.write.length ? 'Press “Write drafts” and the AI prepares a reply for each conversation that needs one.' : 'When an employer needs an answer, the AI writes a reply here for you to approve.'}
        </p>
      )}
    </div>
  )
}
