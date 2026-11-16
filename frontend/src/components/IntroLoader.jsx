import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import arc from '../assets/intro/arc.webp'
import l0 from '../assets/intro/l0.webp'
import l1 from '../assets/intro/l1.webp'
import l2 from '../assets/intro/l2.webp'
import l3 from '../assets/intro/l3.webp'
import l4 from '../assets/intro/l4.webp'
import l5 from '../assets/intro/l5.webp'
import l6 from '../assets/intro/l6.webp'
import l7 from '../assets/intro/l7.webp'
import mag from '../assets/intro/mag.webp'
import tie from '../assets/intro/tie.webp'

// Where each piece sits on the stage (% of the logo), from animationcode.jsx. navy: "raba" (white in dark mode).
const LETTERS = [
  [l0, 14.094, 26.582, 6.275, 44.81, true], [l1, 19.821, 25.823, 9.462, 46.329, true],
  [l2, 29.781, 10.127, 9.512, 62.025, true], [l3, 39.343, 25.823, 9.412, 46.329, true],
  [l4, 49.104, 12.911, 10.06, 58.481], [l5, 59.363, 25.823, 9.412, 46.329],
  [l6, 69.173, 26.076, 8.566, 45.316], [l7, 77.938, 25.823, 9.412, 46.329],
]
const box = (left, top, width, height) => ({ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` })

const SHOW_MS = 4100 // the scan finishes, then the loader fades (0.55 s, index.css)
const FADE_MS = 550

/**
 * The TrabaHanap intro (after sign-in): tie, letters, magnifier scan. Calls onDone once it has faded out.
 * Styles and keyframes: #th-loader in index.css.
 */
// onDone: once it has faded out completely (the app's entrance animations start then).
export default function IntroLoader({ onDone }) {
  const [done, setDone] = useState(false)

  useEffect(() => {
    const fade = setTimeout(() => setDone(true), SHOW_MS)
    const end = setTimeout(onDone, SHOW_MS + FADE_MS)
    return () => { clearTimeout(fade); clearTimeout(end) }
  }, [onDone])

  return createPortal(
    <div id="th-loader" role="status" aria-label="Loading TrabaHanap" className={done ? 'th-done' : ''}>
      <div className="th-stage">
        <img className="th-p th-tie" src={tie} alt="" style={box(-0.149, -0.759, 16.036, 92.152)} />
        {LETTERS.map(([src, ...pos], i) => (
          <img key={src} className={`th-p th-l ${pos[4] ? 'navy' : ''}`} src={src} alt="" style={{ ...box(...pos.slice(0, 4)), '--i': i }} />
        ))}
        <div className="th-p th-mag" style={box(88.396, 17.722, 11.753, 83.038)}>
          <div className="th-mag-in">
            {/* The glass: an enlarged copy of the letters slides under it */}
            <div className="th-lens" style={box(13.771, 9.146, 72.881, 52.439)}>
              <div className="th-zoom">
                <div className="th-copy" style={box(-1050.872, -58.14, 1167.442, 229.651)}>
                  {LETTERS.map(([src, ...pos]) => <img key={src} className={pos[4] ? 'navy' : ''} src={src} alt="" style={box(...pos.slice(0, 4))} />)}
                </div>
              </div>
            </div>
            <img className="navy" src={mag} alt="" style={box(0, 0, 100, 100)} />
            <img className="th-arc" src={arc} alt="" style={box(47.458, 14.634, 32.203, 23.476)} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
