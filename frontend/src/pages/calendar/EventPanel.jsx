import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FiAlertTriangle, FiBell, FiCalendar, FiClock, FiEdit2, FiExternalLink, FiMapPin, FiTrash2, FiVideo } from 'react-icons/fi'
import * as calendarApi from '../../api/calendar.js'
import { errorMessage } from '../../api/resumes.js'
import SidePanel from '../../components/SidePanel.jsx'
import { Field, Text, TextArea } from '../../components/fields.jsx'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import { KINDS, REMINDERS, addDays, dayKey, fmt, fromKeys, sameDay, timeKey, timeLabel } from './lib.js'

const INPUT = 'w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none focus:border-subtle'
const OWN_KINDS = Object.entries(KINDS).filter(([k]) => k !== 'google')

// "Thu, Nov 20 · 2pm – 3pm", "Mon, Nov 30 · All day", or a range of days.
function when(e) {
  const day = (d) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  if (e.all_day) {
    const last = addDays(e.end, -1)
    return sameDay(e.start, last) ? `${day(e.start)} · All day` : `${day(e.start)} – ${day(last)}`
  }
  return sameDay(e.start, e.end) ? `${day(e.start)} · ${timeLabel(e.start)} – ${timeLabel(e.end)}` : `${day(e.start)} ${timeLabel(e.start)} – ${day(e.end)} ${timeLabel(e.end)}`
}

// The form's values from an event, or from the day / minute the user clicked.
function toForm(e, at) {
  if (e) {
    const lastDay = e.all_day ? addDays(e.end, -1) : e.end
    return {
      kind: e.kind, title: e.title, company: e.company ?? '', position: e.position ?? '', all_day: e.all_day,
      date: dayKey(e.start), end_date: dayKey(lastDay), start: timeKey(e.start), end: timeKey(e.end),
      location: e.location ?? '', meeting_link: e.meeting_link ?? '', description: e.description ?? '',
      reminder: e.reminder_minutes === null || e.reminder_minutes === undefined ? '' : String(e.reminder_minutes),
    }
  }
  const minutes = at.minutes ?? 9 * 60
  const start = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  const endMin = Math.min(minutes + 60, 23 * 60 + 59)
  return {
    kind: 'personal', title: '', company: '', position: '', all_day: false, date: dayKey(at.day), end_date: dayKey(at.day), start,
    end: `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`,
    location: '', meeting_link: '', description: '', reminder: '30',
  }
}

function EventForm({ value, errors, onChange }) {
  const set = (k) => (v) => onChange({ ...value, [k]: v })
  return (
    <div className="drop-in grid grid-cols-2 gap-4">
      <Field label="Title" className="col-span-2" error={errors.title}><Text value={value.title} onChange={set('title')} placeholder="e.g. Final interview with Acme" autoFocus /></Field>
      <Field label="Type" className="col-span-2" group>
        <div className="flex flex-wrap gap-1.5">
          {OWN_KINDS.map(([k, [label, c]]) => (
            <button key={k} type="button" onClick={() => onChange({ ...value, kind: k, all_day: k === 'deadline' ? true : value.all_day })} aria-pressed={value.kind === k}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] ${value.kind === k ? 'border-ink bg-hover font-medium' : 'border-line text-muted hover:text-ink'}`}>
              <span aria-hidden="true" className="size-2 rounded-full" style={{ background: c }} /> {label}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Company" error={errors.company}><Text value={value.company} onChange={set('company')} /></Field>
      <Field label="Position" error={errors.position}><Text value={value.position} onChange={set('position')} /></Field>

      <label className="col-span-2 inline-flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={value.all_day} onChange={(e) => set('all_day')(e.target.checked)} className="size-4 accent-current" /> All day
      </label>
      <Field label={value.all_day ? 'From' : 'Date'} error={errors.starts_at}>
        <input type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value, end_date: e.target.value > value.end_date ? e.target.value : value.end_date })} className={INPUT} />
      </Field>
      {value.all_day ? (
        <Field label="To" error={errors.ends_at}><input type="date" value={value.end_date} min={value.date} onChange={(e) => set('end_date')(e.target.value)} className={INPUT} /></Field>
      ) : (
        <Field label="Time" group error={errors.ends_at}>
          <div className="flex items-center gap-1.5">
            <input type="time" value={value.start} onChange={(e) => set('start')(e.target.value)} aria-label="Starts" className={INPUT} />
            <span className="text-muted">–</span>
            <input type="time" value={value.end} onChange={(e) => set('end')(e.target.value)} aria-label="Ends" className={INPUT} />
          </div>
        </Field>
      )}

      <Field label="Location" error={errors.location}><Text value={value.location} onChange={set('location')} placeholder="Office address" /></Field>
      <Field label="Meeting link" error={errors.meeting_link}><Text value={value.meeting_link} onChange={set('meeting_link')} placeholder="https://" /></Field>
      <Field label="Description" className="col-span-2"><TextArea value={value.description} onChange={set('description')} rows={3} /></Field>
      <Field label="Reminder" className="col-span-2">
        <select value={value.reminder} onChange={(e) => set('reminder')(e.target.value)} className={INPUT}>
          {REMINDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
    </div>
  )
}

/** One event in the right-side panel (read, edit, delete), or the form for a new one. */
export default function EventPanel({ event, at, clashWith, google, onClose, onSaved, onDeleted }) {
  const [editing, setEditing] = useState(!event)
  const [form, setForm] = useState(() => toForm(event, at))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const own = !event || event.source === 'trabahanap'

  async function save() {
    setSaving(true)
    setErrors({})
    const starts = form.all_day ? fromKeys(form.date) : fromKeys(form.date, form.start)
    const ends = form.all_day ? new Date(fromKeys(form.end_date, '23:59').getTime() + 59_000) : fromKeys(form.date, form.end)
    const body = {
      kind: form.kind, title: form.title.trim(), company: form.company || null, position: form.position || null, all_day: form.all_day,
      starts_at: starts.toISOString(), ends_at: ends.toISOString(), location: form.location || null, meeting_link: form.meeting_link || null,
      description: form.description || null, reminder_minutes: form.reminder === '' ? null : Number(form.reminder),
    }
    try {
      const r = event ? await calendarApi.updateEvent(event.record_id, body) : await calendarApi.createEvent(body)
      if (r.sync_error) toast.warn(r.sync_error)
      else toast.success(google ? `${event ? 'Saved' : 'Added'} in TrabaHanap and Google Calendar.` : event ? 'Event saved.' : 'Event added.')
      onSaved()
    } catch (err) {
      const e = err.response?.data?.errors
      if (e) {
        setErrors(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v[0]])))
        setTimeout(() => document.querySelector('[data-error="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
      } else toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    const ok = await confirm({ title: `Delete “${event.title}”?`, text: event.synced ? 'It is also removed from your Google Calendar.' : undefined, confirmText: 'Delete', tone: 'danger' })
    if (!ok) return
    await calendarApi.deleteEvent(event.record_id).then(() => { toast.success('Event deleted.'); onDeleted() }, (err) => toast.error(errorMessage(err)))
  }

  if (editing) {
    return (
      <SidePanel title={event ? 'Edit event' : 'New event'} description={google ? `Also added to ${google.name || 'your Google Calendar'}.` : null} width="max-w-[560px]"
        onClose={onClose} onCancel={event ? () => setEditing(false) : onClose} primaryLabel={saving ? 'Saving…' : event ? 'Save' : 'Add event'} onPrimary={save} primaryDisabled={saving || !form.title.trim()}>
        <EventForm value={form} errors={errors} onChange={setForm} />
      </SidePanel>
    )
  }

  const [label, c] = KINDS[event.kind] ?? KINDS.personal
  const reminder = REMINDERS.find(([v]) => v === String(event.reminder_minutes ?? ''))?.[1]
  const rows = [
    ['when', FiClock, when(event)],
    ['where', FiMapPin, event.location],
    ['link', FiVideo, event.meeting_link && <a key="l" href={event.meeting_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline">{event.meeting_link.replace(/^https?:\/\//, '').slice(0, 48)} <FiExternalLink className="text-[11px]" /></a>],
    ['reminder', FiBell, event.source !== 'google' && reminder],
    ['sync', FiCalendar, event.source === 'google' ? `From ${google?.name || 'Google Calendar'}` : event.synced ? 'In your Google Calendar' : 'Only in TrabaHanap'],
  ].filter(([, , v]) => v)

  return (
    <SidePanel
      title={event.title}
      description={[event.position, event.company].filter(Boolean).join(', ') || null}
      width="max-w-[520px]"
      onClose={onClose}
      footer={own ? (
        <div className="mr-auto flex items-center gap-1">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[13px] text-muted hover:bg-hover hover:text-ink"><FiEdit2 /> Edit</button>
          <button type="button" onClick={remove} aria-label="Delete event" title="Delete" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-red-700 dark:hover:text-red-400"><FiTrash2 /></button>
        </div>
      ) : event.source === 'interview' ? (
        <Link to={`/interviews?open=${event.record_id}`} className="mr-auto inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">Manage in Interview Scheduler <FiExternalLink className="text-[12px]" /></Link>
      ) : event.html_link && (
        <a href={event.html_link} target="_blank" rel="noreferrer" className="mr-auto inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">Open in Google Calendar <FiExternalLink className="text-[12px]" /></a>
      )}
    >
      <div className="space-y-6">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5 text-[12px]">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: c }} /> {label}
          {event.status === 'completed' && <span className="text-muted">· done</span>}
        </span>

        {clashWith?.length > 0 && (
          <p className="flex gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800 dark:bg-red-950/40 dark:text-red-300">
            <FiAlertTriangle className="mt-0.5 shrink-0" /> Clashes with {clashWith.map((t) => `“${t}”`).join(', ')}. Move one of them, or ask to reschedule.
          </p>
        )}

        <ul className="space-y-2.5">
          {rows.map(([key, Icon, v]) => (
            <li key={key} className="flex gap-3 text-[13px]"><Icon className="mt-0.5 shrink-0 text-muted" aria-hidden="true" /> <span className="min-w-0 break-words">{v}</span></li>
          ))}
        </ul>

        {event.description && <p className="border-t border-line pt-5 text-[13px] leading-relaxed whitespace-pre-line">{event.description}</p>}
        {event.tentative && <p className="rounded-lg bg-hover/70 px-3.5 py-2.5 text-[13px]">One of the times the employer offered. Pick one in Interview Scheduler; the others disappear and it’s added to Google Calendar.</p>}
        {event.source === 'interview' && <p className="text-[12px] text-subtle">Interviews are confirmed, moved and cancelled in Interview Scheduler, so the employer gets a reply.</p>}
      </div>
    </SidePanel>
  )
}
