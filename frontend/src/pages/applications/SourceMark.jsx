import { FiCircle, FiGlobe, FiMail, FiUsers } from 'react-icons/fi'
import { SiGreenhouse, SiIndeed } from 'react-icons/si'

// Where an application came from, as a small logo tile. JobStreet has no icon set: a "J" in its blue.
const MARKS = {
  jobstreet: { node: <span className="text-[10px] leading-none font-bold">J</span>, className: 'bg-[#0d3880] text-white' },
  indeed: { node: <SiIndeed />, className: 'bg-white text-[#003a9b] border border-line' },
  // AI Job Finder's sources (no icon sets for Himalayas, Remotive, Lever: their first letter).
  himalayas: { node: <span className="text-[10px] leading-none font-bold">H</span>, className: 'bg-[#1e2a4a] text-white' },
  remotive: { node: <span className="text-[10px] leading-none font-bold">R</span>, className: 'bg-[#0f9d8c] text-white' },
  greenhouse: { node: <SiGreenhouse />, className: 'bg-white text-[#24a47f] border border-line' },
  lever: { node: <span className="text-[10px] leading-none font-bold">L</span>, className: 'bg-ink text-on-ink' },
  email: { node: <FiMail />, className: 'bg-red-50 text-[#ea4335] dark:bg-red-950/50' },
  company_site: { node: <FiGlobe />, className: 'bg-hover text-muted' },
  referral: { node: <FiUsers />, className: 'bg-hover text-muted' },
  other: { node: <FiCircle />, className: 'bg-hover text-muted' },
}

export default function SourceMark({ method }) {
  const mark = MARKS[method] ?? MARKS.other
  return (
    <span aria-hidden="true" className={`grid size-4.5 shrink-0 place-items-center rounded text-[11px] ${mark.className}`}>
      {mark.node}
    </span>
  )
}
