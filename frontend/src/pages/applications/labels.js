// Application statuses in pipeline order: [label, dot colour].
export const STATUSES = {
  submitted: ['Submitted', 'bg-subtle'],
  pending: ['Pending', 'bg-amber-500'],
  under_review: ['Under review', 'bg-sky-500'],
  assessment: ['Assessment', 'bg-violet-500'],
  interview: ['Interview', 'bg-blue-600'],
  offer: ['Offer', 'bg-green-600'],
  declined: ['Declined', 'bg-zinc-500'], // the user turned it down
  rejected: ['Rejected', 'bg-red-500'],
}
export const STATUS_OPTIONS = Object.fromEntries(Object.entries(STATUSES).map(([k, [label]]) => [k, label]))

// Where the user applied. himalayas … lever: AI Job Finder's sources.
export const METHODS = {
  jobstreet: 'JobStreet', indeed: 'Indeed', himalayas: 'Himalayas', remotive: 'Remotive', greenhouse: 'Greenhouse', lever: 'Lever',
  email: 'Employer email', company_site: 'Company website', referral: 'Referral', other: 'Other',
}

export const SOURCES = { gmail: 'From Gmail', manual: 'Added by you', job_finder: 'From AI Job Finder' }
export const TYPES = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship' }

// The editable fields (ApplicationForm). Empty strings go to the API as null, so cleared fields are cleared.
export const FIELDS = [
  'company', 'company_website', 'location', 'recruiter_name', 'recruiter_email', 'recruiter_phone',
  'position', 'job_description', 'salary_text', 'employment_type', 'posting_url',
  'applied_at', 'method', 'status', 'resume_id', 'cover_letter', 'screening_answers', 'reference_number',
]
export const toPayload = (form) => Object.fromEntries(FIELDS.map((k) => [k, form[k] === '' || form[k] === undefined ? null : form[k]]))

export const formatDate = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : null)
export const gmailLink = (messageId) => `https://mail.google.com/mail/u/0/#all/${messageId}`
