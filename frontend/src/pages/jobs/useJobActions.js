import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as jobsApi from '../../api/jobs.js'
import { errorMessage, tailorResume } from '../../api/resumes.js'
import { toast } from '../../lib/toast.js'

const AI = {
  analyze: (job) => jobsApi.analyzeJob(job.id),
  compatibility: (job) => jobsApi.checkCompatibility(job.id),
  compare: (job, resumeId) => jobsApi.compareWithResume(job.id, resumeId),
  cover_letter: (job, resumeId) => jobsApi.writeCoverLetter(job.id, resumeId),
}

/**
 * Save / AI actions on one job, used by AI Job Finder. replaceJob puts the
 * updated job everywhere the page shows it. busyFor(job): the AI actions running for that job, so
 * several can run at once (e.g. cover letter and tailored resume) without blocking each other.
 */
export function useJobActions(replaceJob) {
  const navigate = useNavigate()
  const [running, setRunning] = useState([]) // `${jobId}:${action}`
  const busyFor = (job) => running.filter((k) => k.startsWith(`${job.id}:`)).map((k) => k.slice(k.indexOf(':') + 1))

  async function toggleSave(job) {
    try {
      replaceJob(await (job.saved_at ? jobsApi.unsaveJob(job.id) : jobsApi.saveJob(job.id)))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function runAction(action, job, resumeId) {
    const key = `${job.id}:${action}`
    if (running.includes(key)) return
    setRunning((list) => [...list, key])
    try {
      if (action === 'prepare') {
        // Within the tailor endpoint's limits (title 160, description 20,000 characters).
        await tailorResume(resumeId, `${job.title} at ${job.company}`.slice(0, 160), `${job.title}\n${job.company}\n\n${job.description}`.slice(0, 20000))
        // No auto-redirect: another action (e.g. the cover letter) may still be running in the panel.
        toast.success('Tailored resume saved in My Resume. Click to open it.', { onClick: () => navigate('/resume') })
        return
      }
      replaceJob(await AI[action](job, resumeId))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setRunning((list) => list.filter((k) => k !== key))
    }
  }

  return { busyFor, toggleSave, runAction }
}
