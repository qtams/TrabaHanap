import api from './client.js'

const data = (r) => r.data

// Integrations page. service: 'gmail' | 'calendar'.
export const getIntegrations = () => api.get('/integrations').then(data)
export const listIntegrationLogs = (service) => api.get('/integrations/logs', { params: service ? { service } : {} }).then(data)
export const testClaude = () => api.post('/integrations/claude/test').then(data)
// Returns { url }: the Google sign-in page; Google sends the browser back to /integrations.
export const connectGoogle = (service) => api.post(`/integrations/${service}/connect`).then(data)
export const checkGoogle = (service) => api.post(`/integrations/${service}/check`).then(data)
export const saveCalendarSettings = (settings) => api.put('/integrations/calendar', settings).then(data)
export const disconnectGoogle =(service) => api.delete(`/integrations/${service}`)
// The user's own Google OAuth client; saving or removing it disconnects Gmail and Calendar.
export const saveGoogleApp = (app) => api.put('/integrations/google-app', app).then(data)
export const removeGoogleApp = () => api.delete('/integrations/google-app')
