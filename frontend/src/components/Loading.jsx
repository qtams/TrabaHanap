import scan from '../assets/animation/scan.webp'

/** Page and section loading state: the TrabaHanap scanner with a short label. */
export default function Loading({ children = 'Loading…' }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-2 py-16 text-[13px] text-muted">
      <img src={scan} alt="" width="80" height="76" className="h-[76px] w-20 select-none" draggable="false" />
      <p>{children}</p>
    </div>
  )
}
