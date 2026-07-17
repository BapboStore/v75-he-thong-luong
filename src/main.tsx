import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { initTheme } from './lib/theme'

// Áp theme sáng/tối trước khi render để tránh nháy màu (FOUC).
initTheme()

// E1 (v0.19) — PWA: đăng ký service worker (network-first, chỉ bản build).
// Dev không đăng ký để tránh cache che mất HMR.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* PWA là tính năng phụ */ })
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
