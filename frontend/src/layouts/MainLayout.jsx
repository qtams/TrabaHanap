import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { play } from '../lib/entrance.js'
import Header from '../components/Header.jsx'
import IntroLoader from '../components/IntroLoader.jsx'
import Sidebar from '../components/Sidebar.jsx'

const COLLAPSED_KEY = 'sidebar-collapsed'
const WIDE = ['/applications'] // pages with wide tables use more of the screen
const SKELETON_MS = 2000 // skeleton shown on every page change (index.css .skeleton)

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

export default function MainLayout() {
  const [menuOpen, setMenuOpen] = useState(false) // mobile drawer
  const [collapsed, setCollapsed] = useState(readCollapsed) // desktop icon-only sidebar
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  // The intro plays every time the user signs in (LoginPage passes state.intro), then the page drops in.
  const [intro, setIntro] = useState(() => !!state?.intro)
  // AOS entrances (sidebar, header, page). With the intro, they wait until it's completely gone.
  const [aosOn, setAosOn] = useState(() => !state?.intro)
  const endIntro = useCallback(() => {
    setIntro(false)
    setAosOn(true) // only now: the entrances play in plain view, not behind the fading intro
    navigate(pathname, { replace: true, state: null }) // so a refresh doesn't play it again
  }, [navigate, pathname])
  // The page shows as a skeleton until its path is "shown" (SKELETON_MS after arriving), and while the intro plays.
  const [shownPath, setShownPath] = useState(null)
  const loading = intro || shownPath !== pathname
  useEffect(() => {
    const t = setTimeout(() => setShownPath(pathname), SKELETON_MS)
    return () => clearTimeout(t)
  }, [pathname])

  // Sidebar and header (they got data-aos in this render).
  useLayoutEffect(() => { if (aosOn) play(document.querySelectorAll('[data-aos]:not(.aos-animate)')) }, [aosOn])

  // Each page, once its skeleton goes: its sections fade up one after another (lower ones as you scroll).
  const mainRef = useRef(null)
  useLayoutEffect(() => { // before paint, so the page doesn't flash before it fades up
    const page = mainRef.current?.firstElementChild
    // data-aos-items: the page animates element by element itself (lib/entrance.js), e.g. the Dashboard.
    if (loading || !aosOn || !page || page.hasAttribute('data-aos-items')) return
    ;[...page.children].forEach((el, i) => {
      el.setAttribute('data-aos', 'fade-up')
      el.setAttribute('data-aos-delay', String(Math.min(i * 120, 720)))
    })
    play(page.children)
  }, [loading, aosOn, pathname])

  function toggleCollapsed() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      } catch {
        // storage blocked: the choice just lasts for this visit
      }
      return !c
    })
  }

  return (
    // --sidebar-w lets fixed bars on pages (e.g. the profile save bar) sit beside the sidebar.
    <div className="min-h-screen" style={{ '--sidebar-w': collapsed ? '3.5rem' : '14rem' }}>
      {intro && <IntroLoader onDone={endIntro} />}
      {/* Hidden during the intro: as it fades you see an empty page, then the app comes in. */}
      <div className={intro ? 'invisible' : ''}>
      <Sidebar open={menuOpen} collapsed={collapsed} onClose={() => setMenuOpen(false)} aos={aosOn} />
      <div className={`transition-[padding] duration-200 ease-out ${collapsed ? 'lg:pl-14' : 'lg:pl-56'}`}>
        <Header onMenuClick={() => setMenuOpen(true)} onCollapseClick={toggleCollapsed} aos={aosOn} />
        {/* Only the page gets the skeleton; its sections fade up (AOS) when it goes. key = path: fresh per page. */}
        <main ref={mainRef} key={pathname} aria-busy={loading} className={`mx-auto ${WIDE.includes(pathname) ? 'max-w-[1600px]' : 'max-w-6xl'} px-4 py-8 lg:px-8 ${loading ? 'skeleton' : ''}`}>
          {/* revealed: the skeleton (and intro) are gone; pages that animate themselves start then. */}
          <Outlet context={{ revealed: !loading && aosOn }} />
        </main>
      </div>
      </div>
    </div>
  )
}
