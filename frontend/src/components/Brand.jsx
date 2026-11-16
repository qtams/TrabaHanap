import iconUrl from '../assets/logos/icon.webp'
import darkUrl from '../assets/logos/wordmark-dark.webp'
import lightUrl from '../assets/logos/wordmark-light.webp'

// TrabaHanap's logo: the wordmark (dark text in light mode, white text in dark mode), or just the icon.
// Files in assets/logos are trimmed and sized for 28px at 3x (the originals were 2,000+ px wide).
// width/height reserve the space, so nothing jumps while the image loads.
export function Wordmark({ className = 'h-7' }) {
  return (
    <>
      <img src={lightUrl} alt="TrabaHanap" width={427} height={84} decoding="async" className={`${className} w-auto dark:hidden`} />
      <img src={darkUrl} alt="TrabaHanap" width={427} height={84} decoding="async" className={`${className} hidden w-auto dark:block`} />
    </>
  )
}

export function BrandIcon({ className = 'size-7' }) {
  return <img src={iconUrl} alt="TrabaHanap" width={128} height={128} decoding="async" className={`${className} rounded-md`} />
}
