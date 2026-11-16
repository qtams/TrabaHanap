import api from './client.js'

const data = (r) => r.data

// filters: { from, to, company, methods: [] }. Returns applications, statuses, interviews, matching, insights, rows.
export const getAnalytics = (filters) => api.get('/analytics', { params: filters }).then(data)
export const getInsights = () => api.post('/analytics/insights').then(data) // Claude: { summary, insights, next_steps, written_at }
