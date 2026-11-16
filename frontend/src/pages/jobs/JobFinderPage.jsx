import { useCallback, useEffect, useState } from 'react'
import { FiExternalLink, FiLoader } from 'react-icons/fi'
import * as jobsApi from '../../api/jobs.js'
import { errorMessage, listResumes } from '../../api/resumes.js'
import { promptText } from '../../lib/alerts.js'
import { toast } from '../../lib/toast.js'
import JobCard from './component/JobCard.jsx'
import JobDetails from './component/JobDetails.jsx'
import SearchForm from './component/SearchForm.jsx'
import SearchHistory from './component/SearchHistory.jsx'
import TieredResults from './component/TieredResults.jsx'
import { getProfile } from '../../api/profile.js'
import { useAuth } from '../../auth/context.js'
import { searchFromResume } from './fromResume.js'
import { useJobActions } from './useJobActions.js'
import { describeSearch, emptySearch, externalLinks, formFromParams, searchParams } from './labels.js'

// "Continue on JobStreet / Indeed": their search page with the same query, in a new tab.
function ExternalLinks({ links }) {
  if (!links?.length) return null
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {links.map((l) => (
        <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" className="group flex items-center justify-between gap-3 rounded-lg border border-line px-4 py-3 hover:bg-hover">
          <span>
            <span className="block text-[13px] font-medium">Continue on {l.name}</span>
            <span className="block text-[12px] text-muted">Same search, opens {l.name} in a new tab</span>
          </span>
          <FiExternalLink className="shrink-0 text-muted group-hover:text-ink" />
        </a>
      ))}
    </div>
  )
}

const TABS = [['search', 'Search'], ['saved', 'Saved jobs'], ['history', 'Search history']]
function JobGrid({ jobs, openId, onOpen, onToggleSave, empty, skills }) {
  if (!jobs.length) return <p className="rounded-lg border border-dashed border-line px-4 py-12 text-center text-[13px] text-muted">{empty}</p>
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {jobs.map((job) => <JobCard key={job.id} job={job} selected={job.id === openId} onOpen={onOpen} onToggleSave={onToggleSave} skills={skills} />)}
    </div>
  )
}

// The page as the user left it (form, results, tab), so coming back doesn't search again.
// In memory only: a full reload starts fresh. Keyed by user, so another account never sees it.
let lastVisit = null

export default function JobFinderPage() {
  const { user } = useAuth()
  // Left before the first results came: start over (search again) rather than show an empty page.
  const [kept] = useState(() => (lastVisit?.userId === user?.id && lastVisit.results ? lastVisit : null))
  const [tab, setTab] = useState(kept?.tab ?? 'search')
  const [sources, setSources] = useState(kept?.sources ?? [])
  const [form, setForm] = useState(kept?.form ?? emptySearch())
  const [results, setResults] = useState(kept?.results ?? null) // { title, jobs, notes, search }
  const [saved, setSaved] = useState([])
  const [searches, setSearches] = useState([])
  const [resumes, setResumes] = useState(kept?.resumes ?? [])
  const [openJob, setOpenJob] = useState(null)
  const [searching, setSearching] = useState(false)

  const [suggested, setSuggested] = useState(kept?.suggested ?? null) // { form, basedOn } from the profile / resume

  useEffect(() => {
    lastVisit = { userId: user?.id, tab, sources, form, results, resumes, suggested }
  }, [user?.id, tab, sources, form, results, resumes, suggested])

  // On open: fill the search from the profile or latest resume, and show related jobs right away.
  // Coming back: keep what was there; only the small lists are refreshed.
  useEffect(() => {
    jobsApi.listJobs({ saved: true }).then(setSaved, () => {})
    jobsApi.listSearches().then(setSearches, () => {})
    if (kept) {
      listResumes().then(setResumes, () => {})
      return
    }
    Promise.all([jobsApi.listSources(), listResumes().catch(() => []), getProfile().catch(() => null)]).then(
      ([list, resumeList, profile]) => {
        setSources(list)
        setResumes(resumeList)
        const resume = resumeList.find((r) => !r.tailored_from_id && r.data)
        const s = searchFromResume({ profile: profile?.data, resume, sources: list })
        setSuggested(s)
        setForm(s?.form ?? emptySearch(list))
        if (s) search(s.form)
      },
      (err) => toast.error(errorMessage(err)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, [])

  // Put an updated job everywhere it is shown.
  const replaceJob = useCallback((job) => {
    const swap = (list) => list.map((j) => (j.id === job.id ? job : j))
    setResults((r) => r && { ...r, jobs: swap(r.jobs) })
    setSaved((list) => (job.saved_at ? [job, ...list.filter((j) => j.id !== job.id)] : list.filter((j) => j.id !== job.id)))
    setOpenJob((open) => (open?.id === job.id ? job : open))
  }, [])
  const { busyFor, toggleSave, runAction } = useJobActions(replaceJob)

  async function search(params = form) {
    const body = searchParams(params)
    const links = externalLinks(params)
    if (!params.sources.length) return toast.error('Pick at least one platform.')
    setTab('search')
    // Only JobStreet / Indeed picked: nothing to search here, just the links to their sites.
    if (!body.sources) return setResults({ jobs: [], notes: [], links, title: `Search on ${links.map((l) => l.name).join(' and ')}` })

    setSearching(true)
    try {
      const res = await jobsApi.searchJobs(body)
      setResults({ ...res, links, title: `${res.jobs.length} ${res.jobs.length === 1 ? 'job' : 'jobs'}, most relevant first` })
      setSearches((list) => [res.search, ...list.filter((x) => x.id !== res.search.id)])
      res.notes.forEach((n) => toast.info(n))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSearching(false)
    }
  }

  async function openSearch(s) {
    try {
      const res = await jobsApi.getSearch(s.id)
      const f = formFromParams(s.params, sources)
      setForm(f)
      setResults({ ...res, notes: [], links: externalLinks(f), title: `${s.name || describeSearch(s.params)}, searched ${new Date(s.created_at).toLocaleDateString('en-PH')}` })
      setTab('search')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function nameSearch(s) {
    let name = null
    if (!s.name) {
      name = await promptText({ title: 'Save search', label: 'Search name', value: describeSearch(s.params).slice(0, 80), confirmText: 'Save' })
      if (!name) return
    }
    try {
      const updated = await jobsApi.nameSearch(s.id, name)
      setSearches((list) => list.map((x) => (x.id === s.id ? updated : x)))
      setResults((r) => (r?.search?.id === s.id ? { ...r, search: updated } : r))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function removeSearch(s) {
    try {
      await jobsApi.deleteSearch(s.id)
      setSearches((list) => list.filter((x) => x.id !== s.id))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function showDiscovered() {
    try {
      const jobs = await jobsApi.listJobs()
      setResults({ jobs, notes: [], title: `Previously discovered jobs (${jobs.length})` })
      setTab('search')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const closeJob = useCallback(() => setOpenJob(null), [])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Find jobs</h2>
        <p className="mt-1 text-[13px] text-muted">
          Searches job boards and company career sites that allow it. Open a job to have the AI break it down or check how well it fits you.
        </p>
      </div>

      <nav className="flex gap-5 border-b border-line text-[13px]">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`-mb-px border-b-2 pb-2.5 ${tab === key ? 'border-ink font-medium' : 'border-transparent text-muted hover:text-ink'}`}>
            {label}{key === 'saved' && saved.length ? ` (${saved.length})` : ''}
          </button>
        ))}
      </nav>

      <div key={tab} className="drop-in space-y-6">
        {tab === 'search' && (
          <>
            <SearchForm
              value={form}
              onChange={setForm}
              onSubmit={() => search()}
              sources={sources}
              busy={searching}
              suggested={suggested}
            />
            {results && (
              <section key={results.search?.id ?? results.title} className="drop-in space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[14px] font-medium">{results.title}</h3>
                  {results.search && (
                    <button type="button" onClick={() => nameSearch(results.search)} className="text-[13px] text-muted underline-offset-4 hover:text-ink hover:underline">
                      {results.search.name ? `Saved as "${results.search.name}"` : 'Save this search'}
                    </button>
                  )}
                </div>
                <ExternalLinks links={results.links} />
                <TieredResults
                  key={results.search?.id ?? results.title}
                  jobs={results.jobs}
                  counts={results.counts}
                  filtered={results.filtered}
                  setups={form.work_setups}
                  skills={form.keywords}
                  openId={openJob?.id}
                  onOpen={setOpenJob}
                  onToggleSave={toggleSave}
                />
              </section>
            )}
            {!results && searching && (
              <p className="flex items-center gap-2 text-[13px] text-muted"><FiLoader className="animate-spin" /> Finding jobs for your profile…</p>
            )}
            {!results && !searching && (
              <p className="text-[12px] text-muted">
                Searched here: Himalayas and Remotive (remote jobs), plus company career sites on Greenhouse and Lever. JobStreet and Indeed have no public search API, so they open on their own site with your search.
              </p>
            )}
          </>
        )}

        {tab === 'saved' && (
          <JobGrid jobs={saved} openId={openJob?.id} onOpen={setOpenJob} onToggleSave={toggleSave} empty="Jobs you save will show here." />
        )}

        {tab === 'history' && (
          <SearchHistory searches={searches} onOpen={openSearch} onRerun={(s) => { const f = formFromParams(s.params, sources); setForm(f); search(f) }} onName={nameSearch} onDelete={removeSearch} onShowDiscovered={showDiscovered} />
        )}
      </div>

      {openJob && (
        <JobDetails key={openJob.id} job={openJob} resumes={resumes} busy={busyFor(openJob)} onClose={closeJob} onToggleSave={toggleSave} onAction={runAction} />
      )}
    </div>
  )
}
