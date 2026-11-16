// Email categories, in the order of the inbox tabs: [label, dot colour].
export const CATEGORIES = {
  interview: ['Interview invitations', 'bg-blue-600'],
  confirmation: ['Application confirmations', 'bg-subtle'],
  assessment: ['Assessments', 'bg-violet-500'],
  follow_up: ['Follow-ups', 'bg-amber-500'],
  rejection: ['Rejections', 'bg-red-500'],
  offer: ['Job offers', 'bg-green-600'],
  other: ['Other', 'bg-line'],
}

// "2:41 PM" today, "Nov 12" this year, "Nov 12, 2025" before.
export function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) })
}
