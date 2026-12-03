import api from './client.js'

const data = (r) => r.data

// Interview Scheduler. Calls on one interview return it with its conversation (thread: subject, draft, …).
export const listInterviews = () => api.get('/interviews').then(data) // { interviews, stats, unscanned, calendar, can_send }
export const getInterview = (id) => api.get(`/interviews/${id}`).then(data)
export const createInterview = (fields) => api.post('/interviews', fields).then(data)
export const updateInterview = (id, fields) => api.put(`/interviews/${id}`, fields).then(data)
export const deleteInterview = (id) => api.delete(`/interviews/${id}`)
export const scanInterviews = () => api.post('/interviews/scan').then(data) // { read, found, remaining } (AI, cheap model)
export const checkAvailability = (id) => api.post(`/interviews/${id}/availability`).then(data) // { calendar, interview }
export const confirmInterview = (id, startsAt) => api.post(`/interviews/${id}/confirm`, { starts_at: startsAt }).then(data)
// action: request-other | reschedule | cancel. Each writes a reply draft (sent only when the user presses Send).
export const actOnInterview = (id, action, note) => api.post(`/interviews/${id}/${action}`, { note: note || null }).then(data)
export const addToCalendar = (id) => api.post(`/interviews/${id}/calendar`).then(data)
export const prepareInterview = (id) => api.post(`/interviews/${id}/prepare`).then(data)
export const researchCompany = (id) => api.post(`/interviews/${id}/research`).then(data)
