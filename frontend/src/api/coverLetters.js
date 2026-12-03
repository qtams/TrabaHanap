import api from './client.js'

const data = (r) => r.data

// Cover Letters. A letter: { id, company, position, body, add_if_true, tone, length, paper, application, resume, job_posting_id }.
export const listLetters = () => api.get('/cover-letters').then(data)
// job: { job_posting_id | application_id | company, position, job_description } + resume_id, tone, length, paper, instruction. Calls Claude.
export const createLetter = (job) => api.post('/cover-letters', job).then(data)
export const updateLetter = (id, fields) => api.put(`/cover-letters/${id}`, fields).then(data) // body, company, position, paper
export const rewriteLetter = (id, instruction) => api.post(`/cover-letters/${id}/rewrite`, { instruction: instruction || null }).then(data) // Claude
export const deleteLetter = (id) => api.delete(`/cover-letters/${id}`)
