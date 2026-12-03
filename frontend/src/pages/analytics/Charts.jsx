import { useState } from 'react'

// One data colour (--color-series), thin marks, recessive grid; numbers stay in text colours.

// A round axis top: 1, 2, 5 × 10ⁿ, at least the largest value.
function niceMax(n) {
  if (n <= 4) return Math.max(1, n)
  const p = 10 ** Math.floor(Math.log10(n))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= n)
}

/**
 * Columns over time (applications per week / month). points: [{ label, long, n }]. Hover (or focus)
 * shows the period and count; a hidden table carries the same numbers for screen readers.
 */
export function Columns({ points, unit = 'applications', height = 168 }) {
  const [hover, setHover] = useState(null)
  const top = niceMax(Math.max(0, ...points.map((p) => p.n)))
  const ticks = [top, top / 2, 0]
  const every = Math.ceil(points.length / 8) // x labels: at most about 8
  return (
    <figure className="relative">
      <div className="flex" style={{ height }}>
        <div className="relative w-7 shrink-0 text-[11px] text-subtle tabular-nums" aria-hidden="true">
          {ticks.map((t) => <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: `${(1 - t / top) * 100}%` }}>{Number.isInteger(t) ? t : ''}</span>)}
        </div>
        <div className="relative flex flex-1 items-end gap-[2px] border-b border-line" onMouseLeave={() => setHover(null)}>
          {ticks.slice(0, -1).map((t) => <span key={t} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${(1 - t / top) * 100}%` }} />)}
          {points.map((p, i) => (
            <button key={p.long} type="button" aria-label={`${p.long}: ${p.n} ${unit}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              className="group relative flex h-full flex-1 items-end justify-center outline-none">
              <span className={`w-full max-w-7 rounded-t-[4px] transition-opacity ${hover !== null && hover !== i ? 'opacity-40' : ''} ${p.n ? 'bg-series' : 'bg-line'}`}
                style={{ height: p.n ? `${(p.n / top) * 100}%` : 2 }} />
              {hover === i && (
                <span className="drop-in pointer-events-none absolute bottom-full z-10 mb-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-left text-[12px] whitespace-nowrap shadow-lg">
                  <span className="block text-muted">{p.long}</span>
                  <span className="block font-medium tabular-nums">{p.n} {p.n === 1 ? unit.replace(/s$/, '') : unit}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="ml-7 flex gap-[2px] pt-1.5 text-[11px] text-subtle" aria-hidden="true">
        {points.map((p, i) => <span key={p.long} className="flex w-0 flex-1 justify-center whitespace-nowrap">{i % every === 0 ? p.label : ''}</span>)}
      </div>
      <table className="sr-only">
        <tbody>{points.map((p) => <tr key={p.long}><th>{p.long}</th><td>{p.n}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/**
 * A ranked list with a bar per row (platforms, statuses, positions, skills). rows: [{ key, label, mark, n, note }].
 * The count is written on every row: these are short lists read value by value.
 */
export function BarList({ rows, max, empty = 'Nothing yet.' }) {
  if (!rows.length) return <p className="py-6 text-center text-[13px] text-muted">{empty}</p>
  const top = max ?? Math.max(1, ...rows.map((r) => r.n))
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,13rem)_1fr_auto]">
          <span className="flex min-w-0 items-center gap-2">{r.mark}<span className="truncate" title={r.label}>{r.label}</span></span>
          <span className="h-2 rounded-full bg-hover" aria-hidden="true">
            <span className="block h-full rounded-full bg-series" style={{ width: r.n ? `max(4px, ${(r.n / top) * 100}%)` : 0 }} />
          </span>
          <span className="min-w-8 text-right tabular-nums"><span className="font-medium">{r.n}</span>{r.note && <span className="ml-1.5 text-[12px] text-muted">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  )
}

/** Each step as a share of the first (applications → replies → interviews → offers). */
export function Funnel({ steps }) {
  const first = steps[0]?.n || 0
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => {
        const share = first ? s.n / first : 0
        return (
          <li key={s.label} className="grid grid-cols-[7rem_1fr_4.5rem] items-center gap-3 text-[13px]">
            <span className="text-muted">{s.label}</span>
            <span className="h-6 rounded-[4px] bg-hover" aria-hidden="true">
              <span className="block h-full rounded-[4px] bg-series" style={{ width: s.n ? `max(4px, ${share * 100}%)` : 0, opacity: 1 - i * 0.18 }} />
            </span>
            <span className="text-right tabular-nums"><span className="font-medium">{s.n}</span>{i > 0 && first > 0 && <span className="ml-1.5 text-[12px] text-muted">{Math.round(share * 100)}%</span>}</span>
          </li>
        )
      })}
    </ol>
  )
}
