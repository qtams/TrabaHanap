import api from './client.js'

const data = (r) => r.data

// Calendar. Saving returns { event, sync_error } (sync_error: saved here, but Google Calendar refused).
export const getCalendar = (from, to) => api.get('/calendar', { params: { from: from.toISOString(), to: to.toISOString() } }).then(data) // { events, google }
export const createEvent = (fields) => api.post('/calendar/events', fields).then(data)
export const updateEvent = (id, fields) => api.put(`/calendar/events/${id}`, fields).then(data)
export const deleteEvent = (id) => api.delete(`/calendar/events/${id}`)
