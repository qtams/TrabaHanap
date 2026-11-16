import api from './client.js'

const data = (r) => r.data

// Gmail Assistant. Thread calls return the conversation with its messages.
export const getInbox = ({ archived = false } = {}) => api.get('/assistant', { params: archived ? { archived: 1 } : {} }).then(data) // { threads, counts, needs_reply, archived_count, gmail }
// { archived: bool } / { deleted: bool }: in TrabaHanap only, Gmail is not changed.
export const updateThread = (id, fields) => api.patch(`/assistant/threads/${id}`, fields).then(data)
export const getDrafts = () => api.get('/assistant/drafts').then(data) // { drafts, write: [thread ids needing a draft] }
export const getSummary =() => api.get('/assistant/summary').then(data) // { needs_reply }
export const getThread = (id) => api.get(`/assistant/threads/${id}`).then(data)
export const syncStatus = () => api.get('/assistant/sync').then(data) // { pending, batch } (free)
export const syncInbox = () => api.post('/assistant/sync').then(data) // { read, remaining, drafted }
export const generateReply = (id, instruction) => api.post(`/assistant/threads/${id}/generate`, { instruction: instruction || null }).then(data)
export const saveDraft = (id, draft) => api.put(`/assistant/threads/${id}/draft`, { draft }).then(data)
export const saveGmailDraft = (id, draft) => api.post(`/assistant/threads/${id}/gmail-draft`, { draft }).then(data)
export const sendReply = (id, draft) => api.post(`/assistant/threads/${id}/send`, { draft }).then(data)
export const markDone = (id) => api.post(`/assistant/threads/${id}/done`).then(data)

// New email (apply by email): the AI writes { subject, body, to_fill }; then save as Gmail draft or send.
export const composeEmail = (job) => api.post('/assistant/compose/generate', job).then(data)
export const sendComposed = (email) => api.post('/assistant/compose/send', email).then(data) // email.send: true = send
