// A cover letter as a PDF or Word file, on the chosen paper with 0.5 in margins (like the resume).
// jsPDF and docx are loaded only when someone downloads.
import { MARGIN, PAPER } from '../resume/resumeFile.js'

const fileName = (l) => `Cover letter – ${[l.position, l.company].filter(Boolean).join(', ')}`.replace(/[\\/:*?"<>|]+/g, '').trim()
// The built-in PDF fonts can't draw every character; swap the common ones.
const clean = (t) => String(t ?? '').replace(/₱/g, 'PHP ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E -ÿ–—•·\n]/g, '')
const SIZES = [11, 10.5, 10, 9.5, 9] // pt, tried in order until it fits one page

export async function downloadLetterPdf(letter) {
  const { jsPDF } = await import('jspdf')
  const paper = PAPER[letter.paper] ?? PAPER.letter
  const [W, H, M] = [paper.w * 72, paper.h * 72, MARGIN * 72]
  const make = (size) => {
    const doc = new jsPDF({ unit: 'pt', format: [W, H] })
    doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(23, 23, 23)
    const lineH = size * 1.45
    let y = M
    let pages = 1
    for (const para of clean(letter.body).split(/\n/)) {
      const lines = para.trim() ? doc.splitTextToSize(para, W - 2 * M) : ['']
      for (const line of lines) {
        if (y + lineH > H - M) { doc.addPage(); pages++; y = M }
        doc.text(line, M, y, { baseline: 'top' })
        y += lineH
      }
    }
    return { doc, pages }
  }
  let result
  for (const s of SIZES) {
    result = make(s)
    if (result.pages === 1) break
  }
  result.doc.setProperties({ title: fileName(letter), creator: 'TrabaHanap' })
  result.doc.save(`${fileName(letter)}.pdf`)
  return result.pages
}

export async function downloadLetterDocx(letter) {
  const { Document, Packer, Paragraph, TextRun } = await import('docx')
  const paper = PAPER[letter.paper] ?? PAPER.letter
  const m = MARGIN * 1440 // twips
  const doc = new Document({
    sections: [{
      properties: { page: { size: { width: paper.twips[0], height: paper.twips[1] }, margin: { top: m, bottom: m, left: m, right: m } } },
      children: letter.body.split(/\n/).map((line) => new Paragraph({ children: [new TextRun({ text: line, font: 'Calibri', size: 22 })], spacing: { after: line.trim() ? 0 : 120 } })),
    }],
  })
  const blob = await Packer.toBlob(doc)
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${fileName(letter)}.docx` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
