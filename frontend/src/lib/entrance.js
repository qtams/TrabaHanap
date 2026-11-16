import AOS from 'aos'

const DURATION = 1400 // ms per element: slow enough to see

/**
 * Start the AOS entrance of elements that were already on screen when they got their data-aos.
 * Without this they'd *transition* towards hidden and straight back (so nothing seems to animate):
 * hide them at once with transitions off, then on the next frame let AOS fade them in.
 */
export function play(nodes) {
  const list = [...nodes]
  list.forEach((el) => { el.style.transition = 'none' })
  void document.body.offsetHeight // apply the hidden state now, without animating to it
  list.forEach((el) => { el.style.transition = '' })
  void document.body.offsetHeight
  requestAnimationFrame(() => AOS.refreshHard())
}

/**
 * Per-element AOS entrance for a page (the Dashboard): every heading, card, list row and chart bar fades up
 * on its own. Delay follows where it sits on screen (top first, then left to right), so it reads as one wave;
 * elements below the fold get a short delay and fade up as they're scrolled to.
 */
export function enterItems(root) {
  const items = root.querySelectorAll('h2, h2 + p, li, section > a, section > div:not(:has(li)), section > header')
  items.forEach((el) => {
    const r = el.getBoundingClientRect()
    const across = (r.left / window.innerWidth) * 300
    const delay = r.top < window.innerHeight ? (r.top / window.innerHeight) * 1100 + across : across
    el.setAttribute('data-aos', 'fade-up')
    el.setAttribute('data-aos-duration', String(DURATION))
    el.setAttribute('data-aos-delay', String(Math.round(delay / 50) * 50)) // AOS delays come in steps of 50
  })
  play(items)
}

export const ENTRANCE_DURATION = DURATION
