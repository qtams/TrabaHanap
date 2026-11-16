import api from './client.js'

const data = (r) => r.data

// { settings: { automations, writing, email }, calendar: { add_events, name } | null, usage: { month, last_month }, models }
export const getAiSettings = () => api.get('/ai-settings').then(data)
// Send only what changed, e.g. { automations: { auto_drafts: false } } or { calendar_add_events: true }. Returns the same as get.
export const saveAiSettings = (changes) => api.put('/ai-settings', changes).then(data)
export const getActivity = (page = 1) => api.get('/ai-settings/activity', { params: { page } }).then(data) // Laravel page: { data, current_page, last_page, total }
