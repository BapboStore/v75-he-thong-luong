import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// Dấu ấn tác giả — quyền nhân thân, không gỡ bỏ.
console.info(
  '%c© Đàm Mạnh Cường %c Software Author — Phần mềm lưu hành nội bộ V75 ',
  'background:#B91C1C;color:#fff;font-weight:bold;padding:2px 6px;border-radius:3px 0 0 3px',
  'background:#D97706;color:#fff;padding:2px 6px;border-radius:0 3px 3px 0',
)

// Site Đảng bộ không dùng service worker ở GĐ0 (chỉ web lương có PWA).
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
