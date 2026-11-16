import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FiGlobe, FiLoader, FiRefreshCw } from 'react-icons/fi'
import { FaLinkedin } from 'react-icons/fa6'
import { SiClaude, SiGlassdoor, SiGmail, SiGooglecalendar, SiIndeed } from 'react-icons/si'
import { errorMessage } from '../../api/resumes.js'
import * as integrationsApi from '../../api/integrations.js'
import SidePanel from '../../components/SidePanel.jsx'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import GoogleApp from './GoogleApp.jsx'

// Each service: brand logo (with its own colour), name, and one line on what it does for the user.
const SERVICES = {
  claude: { name: 'Claude AI', icon: SiClaude, color: '#D97757', text: 'Reads resumes, analyses jobs, checks fit and writes cover letters' },
  gmail: { name: 'Gmail', icon: SiGmail, color: '#EA4335', text: 'Finds application confirmations, interview invites and replies from employers' },
  calendar: { name: 'Google Calendar', icon: SiGooglecalendar, color: '#4285F4', text: 'Puts your interviews on your calendar, with a Google Meet link when online' },
}
const COMPOSE = 'https://www.googleapis.com/auth/gmail.compose'

// What each Google permission lets TrabaHanap do, in plain words.
const PERMISSIONS = {
  'https://www.googleapis.com/auth/gmail.readonly': 'Read your emails (it can’t delete anything)',
  'https://www.googleapis.com/auth/gmail.compose': 'Save reply drafts and send the replies you approve',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly': 'See the list of your calendars',
  'https://www.googleapis.com/auth/calendar.events': 'Add and update events (interviews) in your calendars',
}
const BTN = 'inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] font-medium hover:bg-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ink/30'

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : null)
const num = (n) => new Intl.NumberFormat('en-PH').format(n ?? 0)

function Logo({ service }) {
  const { icon: Icon, color } = SERVICES[service]
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-surface text-[19px]" style={{ color }}>
      <Icon aria-hidden="true" />
    </span>
  )
}

// What the row says under the name: needs reconnecting, connected as …, or not connected.
function statusOf(service, data) {
  if (service === 'claude') return data.claude.configured ? ['ok', `Model ${data.claude.model}`] : ['bad', 'API key missing on the server']
  const link = data[service]
  if (!link) return ['off', 'Not connected']
  if (link.status === 'expired') return ['warn', 'Needs reconnecting']
  if (service === 'gmail' && !link.scopes?.includes(COMPOSE)) return ['warn', `${link.email}, reading only (press Allow sending)`]
  return ['ok', link.email]
}

function Row({ service, data, busy, onConnect, onView }) {
  const { name, text } = SERVICES[service]
  const [tone, status] = statusOf(service, data)
  const link = data[service]
  const dot = { ok: 'bg-online', warn: 'bg-amber-500', off: 'bg-subtle', bad: 'bg-red-500' }[tone]
  const canConnect = service !== 'claude' && (!link || link.status === 'expired')

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:flex-nowrap">
      <Logo service={service} />
      <div className="min-w-0 flex-1">
        <h3 className="text-[14px] font-medium">{name}</h3>
        <p className="text-[13px] text-muted">{text}</p>
        <p className="mt-1 flex items-center gap-1.5 truncate text-[12px] text-muted">
          <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dot}`} /> {status}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3 max-sm:w-full max-sm:justify-end">
        {canConnect ? (
          <button type="button" onClick={onConnect} disabled={!data.google_configured || busy === 'connect'} title={data.google_configured ? undefined : 'Add a Google app first (above)'} className={BTN}>
            {busy === 'connect' && <FiLoader className="animate-spin" />} {link ? 'Reconnect' : 'Connect'}
          </button>
        ) : (
          <>
            {/* Connected before sending existed: one click asks Google for the extra permission (no disconnect). */}
            {service === 'gmail' && !link.scopes?.includes(COMPOSE) && (
              <button type="button" onClick={onConnect} disabled={busy === 'connect'} title="Lets Gmail Assistant save drafts and send the replies you approve"
                className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85 disabled:opacity-50">
                {busy === 'connect' && <FiLoader className="animate-spin" />} Allow sending
              </button>
            )}
            <button type="button" onClick={onView} className={BTN}>View</button>
          </>
        )}
      </div>
    </li>
  )
}

function Facts({ items }) {
  return (
    <dl className="divide-y divide-line rounded-lg border border-line">
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 px-3.5 py-2.5 text-[13px]">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 truncate text-right">{v ?? <span className="text-subtle">Never</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

// Calendar: which calendar interview events go to, and whether they're added automatically.
function CalendarSettings({ calendars, settings, onSave }) {
  const [calendarId, setCalendarId] = useState(settings?.calendar_id ?? calendars.find((c) => c.primary)?.id ?? calendars[0]?.id ?? '')
  const [sync, setSync] = useState(settings?.sync_events ?? true)
  const [saving, setSaving] = useState(false)
  const dirty = calendarId !== settings?.calendar_id || sync !== settings?.sync_events

  async function save() {
    setSaving(true)
    await onSave({ calendar_id: calendarId, calendar_name: calendars.find((c) => c.id === calendarId)?.name ?? calendarId, sync_events: sync })
    setSaving(false)
  }

  if (!calendars.length) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading your calendars…</p>
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-[13px] font-medium">Calendar for interviews</span>
        <select value={calendarId} onChange={(e) => setCalendarId(e.target.value)} className="mt-1.5 block w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] outline-none focus:border-subtle">
          {calendars.map((c) => <option key={c.id} value={c.id}>{c.name}{c.primary ? ' (main)' : ''}</option>)}
        </select>
      </label>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} className="mt-0.5 size-4 accent-current" />
        Add interviews to this calendar automatically, with a Google Meet link when online
      </label>
      <button type="button" onClick={save} disabled={!dirty || saving} className={BTN}>{saving && <FiLoader className="animate-spin" />} Save calendar settings</button>
    </div>
  )
}

// View: everything about one service, in the right-side panel.
function Details({ service, data, calendars, busy, onClose, onTest, onCheck, onDisconnect, onSaveCalendar }) {
  const { name, text } = SERVICES[service]
  const summary = data.summary[service]

  if (service === 'claude') {
    const u = data.claude.usage
    const all = data.claude.usage_all
    return (
      <SidePanel title={name} description={text} onClose={onClose}>
        <div className="space-y-6">
          <Facts items={[
            ['Status', data.claude.configured ? 'Connected' : 'API key missing'],
            ['Model', data.claude.model],
            ['API key', data.claude.configured ? 'Stored on the server' : 'Add it to backend/.env'],
            ['Last successful call', when(summary.last_success_at)],
          ]} />
          <section className="space-y-2">
            <h3 className="text-[13px] font-medium">Your usage this month</h3>
            <Facts items={[
              ['AI calls', num(u.calls)],
              ['Tokens in', num(u.input_tokens)],
              ['Tokens out', num(u.output_tokens)],
              ['Failed calls', num(u.failed)],
              all && ['Everyone, AI calls', num(all.calls)],
              all && ['Everyone, tokens in / out', `${num(all.input_tokens)} / ${num(all.output_tokens)}`],
            ]} />
          </section>
          <button type="button" onClick={onTest} disabled={busy === 'test' || !data.claude.configured} className={BTN}>
            {busy === 'test' ? <FiLoader className="animate-spin" /> : <FiRefreshCw />} Test connection
          </button>
        </div>
      </SidePanel>
    )
  }

  const link = data[service]
  if (!link) return null
  return (
    <SidePanel title={name} description={text} onClose={onClose}>
      <div className="space-y-6">
        <Facts items={[
          ['Account', link.email],
          ['Status', link.status === 'expired' ? 'Needs reconnecting' : 'Connected'],
          ['Connected', when(link.connected_at)],
          ['Last successful connection', when(link.last_checked_at)],
          ['Last synchronization', when(link.last_synced_at)],
          ['Failed requests (7 days)', String(summary.failed_7_days)],
        ]} />
        <section className="space-y-2">
          <h3 className="text-[13px] font-medium">Permissions</h3>
          <ul className="space-y-1 text-[13px] text-muted">
            {(link.scopes ?? []).filter((s) => PERMISSIONS[s]).map((s) => <li key={s}>{PERMISSIONS[s]}</li>)}
          </ul>
        </section>
        {service === 'calendar' && (
          <section className="space-y-2 border-t border-line pt-5">
            <CalendarSettings key={calendars.length} calendars={calendars} settings={link.settings} onSave={onSaveCalendar} />
          </section>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <button type="button" onClick={onCheck} disabled={busy === 'check'} className={BTN}>
            {busy === 'check' ? <FiLoader className="animate-spin" /> : <FiRefreshCw />} Check connection
          </button>
          <button type="button" onClick={onDisconnect} disabled={busy === 'disconnect'} className={`${BTN} text-red-700 dark:text-red-400`}>Disconnect</button>
        </div>
      </div>
    </SidePanel>
  )
}

// D. Honest status per platform: only sources with a public API are searched inside TrabaHanap.
const PLATFORMS = [
  [SiIndeed, 'Indeed', 'Opens your search on Indeed', 'Link only', 'No public API for job seekers; applying happens on Indeed.'],
  [FiGlobe, 'JobStreet', 'Opens your search on JobStreet', 'Link only', 'No public API; applying happens on JobStreet.'],
  [FaLinkedin, 'LinkedIn', 'Not available', 'Not available', 'Job search API is for LinkedIn partners only.'],
  [SiGlassdoor, 'Glassdoor', 'Not available', 'Not available', 'No public jobs API.'],
  [FiGlobe, 'Company websites', 'Searched in AI Job Finder', 'Connected', 'Himalayas, Remotive, and company career pages on Greenhouse and Lever.'],
]

function Platforms() {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-[14px] font-medium">Job platforms</h3>
        <p className="text-[13px] text-muted">Where AI Job Finder gets jobs. Applications you send on these sites are tracked through Gmail.</p>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {PLATFORMS.map(([Icon, name, use, status, note]) => (
          <li key={name} className="grid items-center gap-x-4 gap-y-0.5 px-5 py-3 sm:grid-cols-[180px_1fr_110px]">
            <span className="flex items-center gap-2 text-[13px] font-medium"><Icon className="text-[15px] text-muted" /> {name}</span>
            <span className="text-[13px]">
              {use}
              <span className="block text-[12px] text-muted">{note}</span>
            </span>
            <span className="text-[12px] text-muted sm:text-right">{status}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Logs({ logs, filter, onFilter }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-medium">Integration logs</h3>
          <p className="text-[13px] text-muted">Your last 100 calls to outside services, including failed ones.</p>
        </div>
        <select value={filter} onChange={(e) => onFilter(e.target.value)} aria-label="Service" className="rounded-md border border-line bg-surface px-2 py-1 text-[13px] outline-none focus:border-subtle">
          <option value="">All services</option>
          {Object.entries(SERVICES).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}
        </select>
      </div>
      {logs.length ? (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line text-[12px] text-muted">
              <tr><th className="px-4 py-2 font-normal">Time</th><th className="px-4 py-2 font-normal">Service</th><th className="px-4 py-2 font-normal">Action</th><th className="px-4 py-2 font-normal">Result</th><th className="px-4 py-2 font-normal">Details</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 whitespace-nowrap text-muted">{when(l.created_at)}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{SERVICES[l.service]?.name ?? l.service}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{l.action.replace(/([A-Z])/g, ' $1').toLowerCase()}</td>
                  <td className={`px-4 py-2 whitespace-nowrap ${l.ok ? '' : 'text-red-700 dark:text-red-400'}`}>{l.ok ? 'OK' : 'Failed'}</td>
                  <td className="max-w-md px-4 py-2 text-muted">
                    {l.message ?? (l.input_tokens != null ? `${num(l.input_tokens)} in, ${num(l.output_tokens)} out` : '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">Nothing logged yet.</p>
      )}
    </section>
  )
}

export default function IntegrationsPage() {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [logs, setLogs] = useState([])
  const [logFilter, setLogFilter] = useState('')
  const [calendars, setCalendars] = useState([])
  const [busy, setBusy] = useState({}) // { claude: 'test', gmail: 'check', … }
  const [viewing, setViewing] = useState(null) // service shown in the side panel

  const reload = useCallback(() => integrationsApi.getIntegrations().then(setData, (err) => toast.error(errorMessage(err))), [])
  const reloadLogs = useCallback(() => integrationsApi.listIntegrationLogs(logFilter || undefined).then(setLogs, () => {}), [logFilter])

  useEffect(() => { reload() }, [reload])
  useEffect(() => { reloadLogs() }, [reloadLogs])

  // Back from Google: say how it went, then clean the address bar.
  useEffect(() => {
    const connected = params.get('connected')
    const error = params.get('error')
    if (!connected && !error) return
    if (connected) toast.success(`${SERVICES[connected]?.name ?? 'Google'} connected.`)
    if (error) toast.error(error)
    setParams({}, { replace: true })
  }, [params, setParams])

  // Run one action for a service: shows its spinner, reports errors, then refreshes the page data.
  async function act(service, action, fn) {
    setBusy((b) => ({ ...b, [service]: action }))
    try {
      return await fn()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy((b) => ({ ...b, [service]: null }))
      reload()
      reloadLogs()
    }
  }

  const connect = (service) => act(service, 'connect', async () => {
    const { url } = await integrationsApi.connectGoogle(service)
    window.location.assign(url) // to Google; it sends the browser back here
  })

  const check = (service) => act(service, 'check', async () => {
    const res = await integrationsApi.checkGoogle(service)
    if (res.calendars) setCalendars(res.calendars)
    toast.success(service === 'gmail' ? `Gmail works (${num(res.messages_total)} emails in all folders, including sent and archived).` : 'Google Calendar works.')
  })

  async function disconnect(service) {
    const ok = await confirm({
      title: `Disconnect ${SERVICES[service].name}?`,
      text: 'TrabaHanap loses access right away. You can connect again any time.',
      confirmText: 'Disconnect',
      tone: 'danger',
    })
    if (ok) await act(service, 'disconnect', async () => {
      await integrationsApi.disconnectGoogle(service)
      if (service === 'calendar') setCalendars([])
      setViewing(null)
      toast.success(`${SERVICES[service].name} disconnected.`)
    })
  }

  // The calendar picker needs the calendar list: load it when the Calendar panel opens.
  useEffect(() => {
    if (viewing === 'calendar' && !calendars.length) integrationsApi.checkGoogle('calendar').then((res) => setCalendars(res.calendars ?? []), (err) => toast.error(errorMessage(err)))
  }, [viewing, calendars.length])

  const closeView = useCallback(() => setViewing(null), [])

  if (!data) return <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Loading integrations…</p>

  return (
    <div className="space-y-10">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Integrations</h2>
        <p className="mt-1 text-[13px] text-muted">Services connected to TrabaHanap. Each one only gets the access shown under View.</p>
      </div>

      <section className="space-y-3">
        <GoogleApp app={data.google_app} onChanged={() => { setCalendars([]); reload(); reloadLogs() }} />
        <ul className="divide-y divide-line rounded-xl border border-line">
          {Object.keys(SERVICES).map((service) => (
            <Row
              key={service}
              service={service}
              data={data}
              busy={busy[service]}
              onConnect={() => connect(service)}
              onView={() => setViewing(service)}
            />
          ))}
        </ul>
      </section>

      <Platforms />
      <Logs logs={logs} filter={logFilter} onFilter={setLogFilter} />

      {viewing && (
        <Details
          service={viewing}
          data={data}
          calendars={calendars}
          busy={busy[viewing]}
          onClose={closeView}
          onTest={() => act('claude', 'test', async () => {
            await integrationsApi.testClaude()
            toast.success('Claude is connected.')
          })}
          onCheck={() => check(viewing)}
          onDisconnect={() => disconnect(viewing)}
          onSaveCalendar={(s) => act('calendar', 'save', async () => {
            await integrationsApi.saveCalendarSettings(s)
            toast.success('Calendar settings saved.')
          })}
        />
      )}
    </div>
  )
}
