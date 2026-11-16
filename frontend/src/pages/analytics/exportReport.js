import { METHODS, STATUS_OPTIONS } from '../applications/labels.js'

const today = () => new Date().toISOString().slice(0, 10)

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The filters in words, for file headers.
export function filterText(f) {
  const parts = [
    f.from || f.to ? `Applied ${f.from || 'any time'} to ${f.to || 'today'}` : 'All dates',
    f.company ? `Company: ${f.company}` : null,
    f.methods?.length ? `Platforms: ${f.methods.map((m) => METHODS[m] ?? m).join(', ')}` : null,
  ]
  return parts.filter(Boolean).join('. ')
}

/** F. The filtered applications as a CSV (opens in Excel / Google Sheets). */
export function exportCsv(rows) {
  const head = ['Company', 'Position', 'Platform', 'Status', 'Applied on', 'Location', 'Salary']
  const cell = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
  const lines = rows.map((r) => [r.company, r.position, METHODS[r.method] ?? r.method, STATUS_OPTIONS[r.status] ?? r.status, r.applied_at, r.location, r.salary_text].map(cell).join(','))
  // BOM: Excel reads it as UTF-8 (ñ, peso sign).
  download(new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }), `trabahanap-applications-${today()}.csv`)
}

/** F. A one-to-three page PDF report of what the page shows (Letter size). */
export async function exportPdf(data, filters) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'letter' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 54
  let y = M

  const room = (h) => { if (y + h > H - M) { doc.addPage(); y = M } }
  const text = (s, { size = 10, bold = false, color = 23, gap = 4, x = M, width = W - 2 * M } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color)
    const lines = doc.splitTextToSize(String(s), width)
    room(lines.length * size * 1.3)
    doc.text(lines, x, y + size)
    y += lines.length * size * 1.3 + gap
  }
  const heading = (s) => { y += 14; room(40); text(s, { size: 12, bold: true, gap: 8 }) }
  // A row: label, a bar for the count, and the count.
  const bars = (rows) => {
    const top = Math.max(1, ...rows.map((r) => r.n))
    for (const r of rows) {
      room(18)
      doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(23)
      doc.text(doc.splitTextToSize(r.label, 170)[0], M, y + 10)
      doc.setFillColor(240, 240, 240).rect(M + 180, y + 3, 250, 8, 'F')
      if (r.n) doc.setFillColor(42, 120, 214).rect(M + 180, y + 3, Math.max(2, (r.n / top) * 250), 8, 'F')
      doc.text(`${r.n}${r.note ? `  ${r.note}` : ''}`, M + 440, y + 10)
      y += 17
    }
  }

  const a = data.applications
  const i = data.interviews
  const pct = (n) => (n === null || n === undefined ? '—' : `${Math.round(n * 100)}%`)

  text('Job search report', { size: 18, bold: true, gap: 2 })
  text(`TrabaHanap · ${new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}`, { size: 9, color: 115, gap: 2 })
  text(filterText(filters), { size: 9, color: 115, gap: 10 })

  heading('Summary')
  ;[
    ['Applications', a.total],
    ['Got a reply', `${a.responses} (${pct(a.total ? a.responses / a.total : null)})`],
    ['Interviews', `${i.total} (${i.completed} completed, ${i.upcoming} upcoming)`],
    ['Interview conversion', `${pct(i.conversion_rate)} of applications reached an interview`],
    ['Offers', i.offers],
    ['Average match score', data.matching.average_score ?? '—'],
  ].forEach(([k, v]) => { room(16); doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(115).text(k, M, y + 10); doc.setTextColor(23).text(String(v), M + 160, y + 10); y += 16 })

  heading('Status')
  bars(Object.entries(data.statuses).map(([s, n]) => ({ label: STATUS_OPTIONS[s] ?? s, n })))
  heading('By platform')
  bars(a.by_platform.map((p) => ({ label: METHODS[p.method] ?? p.method, n: p.n, note: `${p.responses} replied` })))
  heading('By position')
  bars(a.by_position.slice(0, 15).map((p) => ({ label: p.position, n: p.n, note: `${p.responses} replied, ${p.interviews} interviews` })))

  if (data.matching.missing_skills.length) {
    heading('Skills most often missing in job matches')
    bars(data.matching.missing_skills.map((s) => ({ label: s.skill, n: s.n })))
  }

  const ins = data.insights
  if (ins) {
    heading('Career insights (written by Claude)')
    text(ins.summary, { gap: 8 })
    ins.insights.forEach((x) => { text(x.title, { bold: true, gap: 1 }); text(x.detail, { color: 82, gap: 7 }) })
    if (ins.next_steps.length) {
      text('Next steps', { bold: true, gap: 2 })
      ins.next_steps.forEach((s) => text(`•  ${s}`, { color: 82, gap: 3, x: M + 6, width: W - 2 * M - 6 }))
    }
  }

  doc.save(`trabahanap-report-${today()}.pdf`)
}
