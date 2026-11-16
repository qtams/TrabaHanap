import { Field, Select, Text, TextArea } from '../../components/fields.jsx'
import { METHODS, STATUS_OPTIONS, TYPES } from './labels.js'

function Group({ title, children }) {
  return (
    <section className="space-y-4">
      <h3 className="border-b border-line pb-2 text-[13px] font-medium">{title}</h3>
      {children}
    </section>
  )
}

/** Add / edit an application: company, job, and application details. errors: from the API (422). */
export default function ApplicationForm({ form, onChange, errors = {}, resumes = [] }) {
  const set = (key) => (value) => onChange({ ...form, [key]: value })
  const text = (key, props = {}) => <Text value={form[key]} onChange={set(key)} {...props} />

  return (
    <div className="space-y-8">
      <Group title="Company">
        <Field label="Company name" error={errors.company}>{text('company', { placeholder: 'e.g. ABC Corp' })}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Website" error={errors.company_website}>{text('company_website', { placeholder: 'https://', type: 'url' })}</Field>
          <Field label="Location" error={errors.location}>{text('location', { placeholder: 'e.g. Makati City' })}</Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Recruiter" error={errors.recruiter_name}>{text('recruiter_name', { placeholder: 'Name' })}</Field>
          <Field label="Recruiter email" error={errors.recruiter_email}>{text('recruiter_email', { type: 'email' })}</Field>
          <Field label="Recruiter phone" error={errors.recruiter_phone}>{text('recruiter_phone')}</Field>
        </div>
      </Group>

      <Group title="Job">
        <Field label="Position title" error={errors.position}>{text('position', { placeholder: 'e.g. React Developer' })}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Salary range" error={errors.salary_text}>{text('salary_text', { placeholder: 'e.g. PHP 40,000 – 60,000 / month' })}</Field>
          <Field label="Employment type" error={errors.employment_type}><Select value={form.employment_type} onChange={set('employment_type')} options={TYPES} /></Field>
        </div>
        <Field label="Original job posting" error={errors.posting_url}>{text('posting_url', { placeholder: 'https://', type: 'url' })}</Field>
        <Field label="Job description" error={errors.job_description}><TextArea value={form.job_description} onChange={set('job_description')} rows={5} /></Field>
      </Group>

      <Group title="Application">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Status" error={errors.status}><Select value={form.status} onChange={set('status')} options={STATUS_OPTIONS} /></Field>
          <Field label="Applied on" error={errors.applied_at}>{text('applied_at', { type: 'date' })}</Field>
          <Field label="Applied through" error={errors.method}><Select value={form.method} onChange={set('method')} options={METHODS} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Resume you sent" error={errors.resume_id}>
            <Select value={form.resume_id ?? ''} onChange={(v) => set('resume_id')(v ? Number(v) : null)} options={Object.fromEntries(resumes.map((r) => [r.id, r.title]))} placeholder="None" />
          </Field>
          <Field label="Reference number" error={errors.reference_number}>{text('reference_number')}</Field>
        </div>
        <Field label="Cover letter" error={errors.cover_letter}><TextArea value={form.cover_letter} onChange={set('cover_letter')} rows={5} /></Field>
        <Field label="Screening question answers" error={errors.screening_answers}><TextArea value={form.screening_answers} onChange={set('screening_answers')} rows={4} /></Field>
      </Group>
    </div>
  )
}
