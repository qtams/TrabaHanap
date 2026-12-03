import { MARGIN, PAPER } from '../resume/resumeFile.js'

/**
 * The letter on paper, like the resume sheet: same paper sizes and 0.5 in margins, text scaled to the sheet
 * (cqw), so a narrow screen shows a smaller sheet of the same shape. print-area / paper-page: printResume prints it.
 */
export default function LetterSheet({ body, paper = 'letter' }) {
  const size = PAPER[paper] ?? PAPER.letter
  const inch = (n) => `calc(100cqw * ${n / size.w})`
  return (
    <div className="paper-desk rounded-lg bg-neutral-100 p-3 sm:p-8 dark:bg-neutral-900">
      <article
        className="print-area paper mx-auto w-full bg-white text-neutral-900 shadow-[0_1px_3px_rgb(0_0_0/0.08),0_8px_30px_-8px_rgb(0_0_0/0.25)] ring-1 ring-black/5"
        style={{ maxWidth: `${size.w}in`, containerType: 'inline-size' }}
      >
        <div className="paper-page whitespace-pre-line" style={{ minHeight: inch(size.h), padding: inch(MARGIN), fontSize: inch(11 / 72), lineHeight: 1.45 }}>
          {body}
        </div>
      </article>
    </div>
  )
}
