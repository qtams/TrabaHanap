import api from './client.js'

const data = (r) => r.data

// Applications page. Most calls return the full application (with events, documents, resume).
export const listApplications = ({ archived = false } = {}) => api.get('/applications', { params: archived ? { archived: 1 } : {} }).then(data) // { applications, counts, archived_count }
export const getApplication = (id) => api.get(`/applications/${id}`).then(data)
export const createApplication = (fields) => api.post('/applications', fields).then(data)
export const updateApplication = (id, fields) => api.patch(`/applications/${id}`, fields).then(data) // also { archived: true|false }
export const deleteApplication = (id) => api.delete(`/applications/${id}`)
export const addNote = (id, note) => api.post(`/applications/${id}/notes`, { note }).then(data)
export const deleteNote = (id, eventId) => api.delete(`/applications/${id}/events/${eventId}`).then(data)
export const uploadDocument = (id, file) => {
  const body = new FormData()
  body.append('file', file)
  return api.post(`/applications/${id}/documents`, body).then(data)
}
export const deleteDocument = (id, docId) => api.delete(`/applications/${id}/documents/${docId}`).then(data)
export const documentUrl = (id, docId) => `${api.defaults.baseURL}/applications/${id}/documents/${docId}`
// From AI Job Finder (Prepare application): the job's details and cover letter.
export const addFromJob = (jobId, resumeId) => api.post(`/jobs/${jobId}/application`, { resume_id: resumeId || null }).then(data)

// Gmail: { pending, last_synced_at, batch } (free), then sync() reads the next batch with the AI.
export const syncStatus = () => api.get('/applications/sync').then(data)
export const syncGmail = () => api.post('/applications/sync').then(data) // { read, remaining, created, updated }
