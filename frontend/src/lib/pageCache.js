// Last data each page loaded, so going back to a page shows it at once while it refreshes in the background.
// In memory only: cleared on sign-out and on a full page reload.
const cache = new Map()

export const cached = (key) => cache.get(key) ?? null
export const remember = (key) => (data) => { cache.set(key, data); return data }
export const clearCache = () => cache.clear()
