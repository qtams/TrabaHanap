import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ToastContainer } from 'react-toastify'
import AOS from 'aos'
import 'aos/dist/aos.css'
import 'react-datepicker/dist/react-datepicker.css' // before index.css, which restyles it
import './index.css'
import App from './App.jsx'
import AuthProvider from './auth/AuthProvider.jsx'
import { dropIn } from './lib/toast.js'

// Entrance animations (sidebar, header, each page's sections; delays set in MainLayout / Sidebar).
// Slow enough to see; off for people who ask their computer for less motion.
AOS.init({ once: true, duration: 900, easing: 'ease-out-cubic', offset: 20, disable: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
    <ToastContainer position="top-right" transition={dropIn} autoClose={3000} newestOnTop hideProgressBar theme="light" />
  </StrictMode>,
)
