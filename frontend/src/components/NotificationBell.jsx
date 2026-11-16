import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FiBell, FiBriefcase, FiCheck, FiEdit3, FiMail } from 'react-icons/fi'
import api from '../api/client.js'

// "2m", "3h", "2d", or the date.
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d`
  return new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
}

/**
 * The bell: employer replies and new applications not opened yet (red count), and drafts waiting
 * for approval. Checked on every page change and every 2 minutes.
 */
export default function NotificationBell({ className }) {
  const [data, setData] = useState({ items: [], counts: {}, unseen: 0 })
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null) // where the dropdown sits, from the bell's position
  const button = useRef(null)
  const panel = useRef(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const load = () => api.get('/notifications').then((r) => setData(r.data), () => {})
    load()
    const t = setInterval(load, 2 * 60 * 1000)
    return () => clearInterval(t)
  }, [pathname])

  // Click outside or Escape closes.
  useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.type === 'mousedown' && (panel.current?.contains(e.target) || button.current?.contains(e.target))) return
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  async function seenAll() {
    await api.post('/notifications/seen').catch(() => {})
    setData((d) => ({ ...d, items: [], unseen: 0, counts: { ...d.counts, replies: 0, applications: 0 } }))
  }

  function go(link) {
    setOpen(false)
    navigate(link)
  }

  const drafts = data.counts.drafts ?? 0
  const toggle = () => {
    const r = button.current.getBoundingClientRect()
    setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) })
    setOpen((o) => !o)
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={data.unseen ? `${data.unseen} new notifications` : 'Notifications'}
        className={`${className} relative`}
      >
        <FiBell className="text-[15px]" />
        {data.unseen > 0 && (
          <span key={data.unseen} className="drop-in absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white tabular-nums">
            {data.unseen > 9 ? '9+' : data.unseen}
          </span>
        )}
      </button>

      {open && pos && createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label="Notifications"
          style={pos}
          className="drop-in fixed z-[60] w-[360px] max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border border-line bg-surface shadow-xl"
        >
          <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <p className="text-[13px] font-medium">Notifications</p>
            {data.unseen > 0 && (
              <button type="button" onClick={seenAll} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink"><FiCheck /> Mark all as seen</button>
            )}
          </header>

          {drafts > 0 && (
            <button type="button" onClick={() => go('/gmail-assistant?view=drafts')} className="flex w-full items-center gap-3 border-b border-line bg-blue-50/50 px-4 py-3 text-left hover:bg-blue-50 dark:bg-blue-950/20">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-600 text-white"><FiEdit3 className="text-[13px]" /></span>
              <span className="text-[13px]"><b className="font-medium">{drafts} {drafts === 1 ? 'reply is' : 'replies are'} ready to approve</b><span className="block text-[12px] text-muted">Written by AI. Nothing is sent until you approve.</span></span>
            </button>
          )}

          <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">
            {data.items.map((n) => (
              <li key={`${n.type}-${n.id}`}>
                <button type="button" onClick={() => go(n.link)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-hover">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-full ${n.type === 'reply' ? 'bg-hover text-ink' : 'bg-red-50 text-red-600 dark:bg-red-950/40'}`}>
                    {n.type === 'reply' ? <FiMail className="text-[13px]" /> : <FiBriefcase className="text-[13px]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">{n.title}</span>
                      <span className="shrink-0 text-[11px] text-subtle">{ago(n.at)}</span>
                    </span>
                    <span className="block text-[12px] text-muted">{n.type === 'reply' ? (n.needs_reply ? 'Replied, waiting for your answer' : 'New message') : 'Application update'}</span>
                    <span className="line-clamp-2 text-[12px]">{n.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!data.items.length && !drafts && <p className="px-4 py-8 text-center text-[13px] text-muted">You’re all caught up.</p>}

          <footer className="flex border-t border-line text-[12px]">
            <Link to="/gmail-assistant" onClick={() => setOpen(false)} className="flex-1 px-4 py-2.5 text-center text-muted hover:bg-hover hover:text-ink">Gmail Assistant</Link>
            <Link to="/applications" onClick={() => setOpen(false)} className="flex-1 border-l border-line px-4 py-2.5 text-center text-muted hover:bg-hover hover:text-ink">Applications</Link>
          </footer>
        </div>,
        document.body,
      )}
    </>
  )
}
