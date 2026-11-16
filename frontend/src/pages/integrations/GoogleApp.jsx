import { useState } from 'react'
import { FiKey } from 'react-icons/fi'
import { errorMessage } from '../../api/resumes.js'
import * as integrationsApi from '../../api/integrations.js'
import { useAuth } from '../../auth/context.js'
import { confirm } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import GoogleSetup from './GoogleSetup.jsx'

// Which Google app this user's Gmail / Calendar use, with buttons to set up, change or remove their own.
export default function GoogleApp({ app, onChanged }) {
  const { user } = useAuth()
  const [setup, setSetup] = useState(null) // null | 'guide' | 'form'

  async function useServer() {
    const ok = await confirm({
      title: 'Stop using your own Google app?',
      text: app.server ? 'Gmail and Calendar are disconnected; connect them again with the server’s app.' : 'Gmail and Calendar are disconnected, and the server has no Google app, so they can’t connect until you add one again.',
      confirmText: 'Remove my app',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await integrationsApi.removeGoogleApp()
      toast.success('Removed your Google app.')
      onChanged()
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const status = app.own
    ? <>Using <b className="font-medium">your own Google app</b> <span className="text-muted">({app.client_id.split('.')[0].slice(0, 18)}…)</span></>
    : app.server ? <>Using <b className="font-medium">the server’s Google app</b></> : <>To connect Gmail and Calendar, set up your own Google app first.</>

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-hover/60 px-4 py-3">
      <p className="flex items-center gap-2 text-[13px]"><FiKey className="shrink-0 text-muted" /> <span>{status}</span></p>
      <div className="flex flex-wrap items-center gap-1">
        {app.own && <button type="button" onClick={() => setSetup('guide')} className="rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink">Setup guide</button>}
        {app.own && <button type="button" onClick={useServer} className="rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink">Remove</button>}
        <button
          type="button"
          onClick={() => setSetup(app.own ? 'form' : 'guide')}
          className={app.own ? 'rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] hover:bg-hover' : 'rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-on-ink hover:opacity-85'}
        >
          {app.own ? 'Change keys' : 'Set up my Google app'}
        </button>
      </div>
      {setup && (
        <GoogleSetup
          app={app}
          email={user?.email}
          startAtForm={setup === 'form'}
          onClose={() => setSetup(null)}
          onSaved={() => { setSetup(null); onChanged() }}
        />
      )}
    </div>
  )
}
